import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { and, eq } from "drizzle-orm";

import { db } from "./db";
import {
  previewImport,
  rowKey,
  sameResult,
  type ImportRow,
} from "./import-preview";
import { profiles, results, importDocuments, biomarkers } from "./schema/app";
import { importDataSchema } from "./validation";

export type ImportRequest = {
  profileId: number;
  format: "history" | "csv" | "native" | "provider";
  input: unknown;
  sourceName: string;
  mappings?: Record<string, string>;
};
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

function classify(
  request: ImportRequest,
  existing: (typeof results.$inferSelect)[],
  storedUnits: Map<string, string | null>,
  documents: (typeof importDocuments.$inferSelect)[],
) {
  const preview = previewImport(
    request.input,
    request.format,
    request.mappings,
  );
  const incoming =
    request.format === "native"
      ? importDataSchema.safeParse(request.input)
      : null;
  const incomingDocuments = incoming?.success
    ? (incoming.data.importDocuments ?? [])
    : [];
  const audits = new Map<
    string,
    { payload: string; mappings: string; format: string; sourceName: string }
  >(documents.map((d) => [d.digest, d]));
  for (const document of incomingDocuments) {
    const old = audits.get(document.digest);
    if (
      old &&
      (old.payload !== document.payload ||
        old.mappings !== document.mappings ||
        old.format !== document.format ||
        old.sourceName !== document.sourceName)
    )
      preview.errors.push({
        row: 0,
        message:
          "Conflicting source document digest; no data will be overwritten",
      });
    audits.set(document.digest, document);
  }
  const shiftedSources = new Map<string, unknown[]>();
  const seen = new Map<string, ImportRow>();
  for (const r of existing) {
    const source = r.sourceRecord
      ? (JSON.parse(r.sourceRecord) as ImportRow)
      : null;
    // An explicitly moved observation still owns its original source identity.
    // Only exact source matches are blocked; unrelated observations remain new.
    if (
      source?.original != null &&
      source.date &&
      source.date !== r.date &&
      (source as ImportRow & { manualEdit?: unknown }).manualEdit
    ) {
      const key = rowKey({ biomarkerId: r.biomarkerId, date: source.date });
      shiftedSources.set(key, [
        ...(shiftedSources.get(key) ?? []),
        source.original,
      ]);
    }
    seen.set(rowKey({ biomarkerId: r.biomarkerId, date: r.date }), {
      name: r.biomarkerId,
      biomarkerId: r.biomarkerId,
      date: r.date,
      value: r.value,
      unit: r.unit ?? storedUnits.get(r.biomarkerId) ?? "",
      refMin: r.refMin ?? undefined,
      refMax: r.refMax ?? undefined,
      referenceRange:
        source?.referenceRange ??
        (r.refMin == null && r.refMax == null
          ? ""
          : `${r.refMin ?? ""} - ${r.refMax ?? ""}`),
      laboratory: source?.laboratory ?? "",
      method: source?.method ?? "",
      original: null,
    });
  }
  const statuses = preview.rows.map((row, i) => {
    if (preview.errors.some((e) => e.row === i + 1)) return "invalid" as const;
    const key = rowKey(row);
    const old = seen.get(key);
    if (old) {
      if (sameResult(old, row)) return "duplicate" as const;
      preview.errors.push({
        row: i + 1,
        message:
          "Conflicting result for this biomarker/date; no data will be overwritten. Different laboratories/methods require review.",
      });
      return "conflict" as const;
    }
    const original = row.sourceRecord?.original ?? row.original;
    if (
      original != null &&
      shiftedSources
        .get(key)
        ?.some((source) => isDeepStrictEqual(source, original))
    ) {
      preview.errors.push({
        row: i + 1,
        message:
          "This original observation has a manually edited date; review the existing result before reimporting. No duplicate will be added.",
      });
      return "conflict" as const;
    }
    seen.set(key, row);
    return "new" as const;
  });
  const previewHash = digest({ request, preview, statuses });
  return {
    ...preview,
    statuses,
    previewHash,
    newCount: statuses.filter((s) => s === "new").length,
    duplicateCount: statuses.filter((s) => s === "duplicate").length,
  };
}

export async function previewStoredImport(
  userId: string,
  request: ImportRequest,
) {
  const [profile] = await db
    .select()
    .from(profiles)
    .where(
      and(eq(profiles.id, request.profileId), eq(profiles.authUserId, userId)),
    )
    .limit(1);
  if (!profile) throw new Error("Profile not found");
  const existing = await db
    .select()
    .from(results)
    .where(eq(results.profileId, profile.id))
    .limit(100001);
  if (existing.length > 100000)
    throw new Error("Profile exceeds interactive import limit");
  const units = await db
    .select({ id: biomarkers.id, unit: biomarkers.unit })
    .from(biomarkers);
  const documents = await db
    .select()
    .from(importDocuments)
    .where(eq(importDocuments.profileId, profile.id));
  return classify(
    request,
    existing,
    new Map(units.map((b) => [b.id, b.unit])),
    documents,
  );
}

export async function applyReviewedImport(
  userId: string,
  request: ImportRequest,
  reviewedHash: string,
) {
  return db.transaction(async (tx) => {
    // Serialize imports for a profile; unique result constraints also protect against manual concurrent writes.
    const [profile] = await tx
      .select()
      .from(profiles)
      .where(
        and(
          eq(profiles.id, request.profileId),
          eq(profiles.authUserId, userId),
        ),
      )
      .limit(1)
      .for("update");
    if (!profile) throw new Error("Profile not found");
    const existing = await tx
      .select()
      .from(results)
      .where(eq(results.profileId, profile.id))
      .limit(100001);
    if (existing.length > 100000)
      throw new Error("Profile exceeds interactive import limit");
    const units = await tx
      .select({ id: biomarkers.id, unit: biomarkers.unit })
      .from(biomarkers);
    const documents = await tx
      .select()
      .from(importDocuments)
      .where(eq(importDocuments.profileId, profile.id));
    const preview = classify(
      request,
      existing,
      new Map(units.map((b) => [b.id, b.unit])),
      documents,
    );
    if (preview.previewHash !== reviewedHash)
      throw new Error("Preview changed; review again before importing");
    if (preview.errors.length)
      throw new Error("Resolve all validation errors before importing");
    const inserts = preview.rows
      .filter((_, i) => preview.statuses[i] === "new")
      .map((row) => ({
        profileId: profile.id,
        biomarkerId: row.biomarkerId!,
        date: row.date,
        value: row.value,
        unit: row.unit,
        refMin: row.refMin ?? null,
        refMax: row.refMax ?? null,
        sourceRecord: JSON.stringify(row.sourceRecord ?? row),
      }));
    for (let i = 0; i < inserts.length; i += 500)
      await tx.insert(results).values(inserts.slice(i, i + 500));
    // Restore exported source documents as first-class audit records, scoped to the destination profile.
    const importedDocuments =
      request.format === "native"
        ? (importDataSchema.parse(request.input).importDocuments ?? [])
        : [];
    for (const document of importedDocuments) {
      await tx
        .insert(importDocuments)
        .values({
          ...document,
          profileId: profile.id,
          createdAt: document.createdAt
            ? new Date(document.createdAt)
            : undefined,
        })
        .onConflictDoNothing();
    }
    // Audit any newly applied native measurements even when prior source documents
    // accompany them. Strip that document collection to avoid recursive nesting.
    if (importedDocuments.length === 0 || inserts.length > 0) {
      const auditInput =
        request.format === "native"
          ? Object.fromEntries(
              Object.entries(request.input as Record<string, unknown>).filter(
                ([key]) => key !== "importDocuments",
              ),
            )
          : request.input;
      const auditRequest = { ...request, input: auditInput };
      const canonical = JSON.stringify(auditRequest, (_key, value) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
            )
          : value,
      );
      await tx
        .insert(importDocuments)
        .values({
          profileId: profile.id,
          digest:
            request.format === "native"
              ? createHash("sha256").update(canonical).digest("hex")
              : digest(request),
          format: request.format,
          sourceName: request.sourceName,
          payload: JSON.stringify(auditInput),
          mappings: JSON.stringify(request.mappings ?? {}),
        })
        .onConflictDoNothing();
    }
    return {
      inserted: inserts.length,
      duplicates: preview.duplicateCount,
      total: preview.rows.length,
    };
  });
}
