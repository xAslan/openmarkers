// Run against a disposable, migrated database: DATABASE_URL=...openmarkers_import_test bun packages/db/src/import-integration.ts
import { strict as assert } from "node:assert";

import { eq } from "drizzle-orm";

import { db } from "./db";
import {
  previewStoredImport,
  applyReviewedImport,
  type ImportRequest,
} from "./import-service";
import {
  syncBiomarkers,
  exportProfileData,
  getProfileData,
  getPublicProfileByHandle,
  addResult,
  updateResult,
  batchAddResults,
  updateUserPreferences,
} from "./index";
import {
  profiles,
  results,
  importDocuments,
  userPreferences,
} from "./schema/app";
import { Sex, UnitSystem } from "./types";

const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
if (!url.pathname.endsWith("_import_test"))
  throw new Error(
    "Refusing integration tests outside a dedicated *_import_test database",
  );
await syncBiomarkers();
const userId = `synthetic-import-test-${crypto.randomUUID()}`;
const [profile] = await db
  .insert(profiles)
  .values({
    authUserId: userId,
    name: "Synthetic import test",
    dateOfBirth: "1990-01-01",
    sex: Sex.Male,
  })
  .returning();
let failed = false;
try {
  const request: ImportRequest = {
    profileId: profile.id,
    format: "history",
    sourceName: "synthetic.json",
    input: [
      ["Testosterone", "ng/dL", "2024-01-01", "500", "200 - 1000"],
      ["Testosterone", "ng/dL", "2024-02-01", "<5", "200 - 1000"],
    ],
  };
  const first = await previewStoredImport(userId, request);
  assert.equal(first.newCount, 2);
  assert.equal(first.errors.length, 0);
  assert.equal(
    (await db.select().from(results).where(eq(results.profileId, profile.id)))
      .length,
    0,
    "preview must not mutate results",
  );
  await assert.rejects(
    () => applyReviewedImport(userId, request, "0".repeat(64)),
    /Preview changed/,
  );
  await assert.rejects(
    () => previewStoredImport("other-user", request),
    /Profile not found/,
  );
  assert.deepEqual(
    await applyReviewedImport(userId, request, first.previewHash),
    { inserted: 2, duplicates: 0, total: 2 },
  );
  const second = await previewStoredImport(userId, request);
  assert.equal(second.duplicateCount, 2);
  assert.equal(second.newCount, 0);
  assert.deepEqual(
    await applyReviewedImport(userId, request, second.previewHash),
    { inserted: 0, duplicates: 2, total: 2 },
  );
  const conflicting: ImportRequest = {
    ...request,
    input: [
      ["Testosterone", "ng/dL", "2024-01-01", "600", "200 - 1000"],
      ["Testosterone", "ng/dL", "2024-03-01", "700", "200 - 1000"],
    ],
  };
  const conflict = await previewStoredImport(userId, conflicting);
  assert.equal(conflict.errors.length, 1);
  await assert.rejects(
    () => applyReviewedImport(userId, conflicting, conflict.previewHash),
    /Resolve all validation/,
  );
  const saved = await db
    .select()
    .from(results)
    .where(eq(results.profileId, profile.id));
  assert.equal(saved.length, 2, "conflict must roll back the entire batch");
  assert.equal(saved.find((r) => r.date === "2024-01-01")?.value, "500");
  assert.equal(saved.find((r) => r.date === "2024-02-01")?.value, "<5");
  assert.equal(JSON.parse(saved[0].sourceRecord!).referenceRange, "200 - 1000");
  assert.equal(
    (
      await db
        .select()
        .from(importDocuments)
        .where(eq(importDocuments.profileId, profile.id))
    ).length,
    1,
  );
  const exported = (await exportProfileData(profile.id, userId)) as {
    categories: {
      biomarkers: { results: { value: string; unit: string }[] }[];
    }[];
  };
  const exportedResults = exported.categories.flatMap((c) =>
    c.biomarkers.flatMap((b) => b.results),
  );
  assert.equal(
    exportedResults.find((r) => r.value === "500")?.unit,
    "ng/dL",
    "exports preserve reported units rather than SI display units",
  );
  // H1: an absent per-result unit must inherit storage units, never display preferences.
  await addResult(userId, {
    profile_id: profile.id,
    biomarker_id: "P-P-GLU",
    date: "2024-01-01",
    value: "5.5",
  });
  await updateUserPreferences(userId, { unit_system: UnitSystem.Conventional });
  const rawExport = JSON.parse(
    JSON.stringify(await exportProfileData(profile.id, userId)),
  );
  const glucose = rawExport.categories
    .flatMap((c: any) => c.biomarkers)
    .find((b: any) => b.id === "P-P-GLU");
  assert.equal(glucose.unit, "mmol/l");
  assert.equal(glucose.results[0].unit, "mmol/l");
  assert.equal(glucose.results[0].value, "5.5");
  const rawReplay: ImportRequest = {
    ...request,
    format: "native",
    sourceName: "roundtrip.json",
    input: rawExport,
  };
  const rawPreview = await previewStoredImport(userId, rawReplay);
  assert.equal(rawPreview.errors.length, 0);
  assert.equal(rawPreview.duplicateCount, 3);

  // M7: laboratory/method/verbatim range and original documents survive native round trips.
  const csv: ImportRequest = {
    ...request,
    format: "csv",
    sourceName: "synthetic.csv",
    input:
      "biomarker,unit,date,value,reference range,laboratory,method\nTestosterone,ng/dL,2024-04-01,500,See note,Synthetic lab,Synthetic method",
  };
  const csvPreview = await previewStoredImport(userId, csv);
  await applyReviewedImport(userId, csv, csvPreview.previewHash);
  const provenanceExport = JSON.parse(
    JSON.stringify(await exportProfileData(profile.id, userId)),
  );
  const native: ImportRequest = { ...rawReplay, input: provenanceExport };
  const nativePreview = await previewStoredImport(userId, native);
  assert.equal(nativePreview.errors.length, 0);
  assert.equal(nativePreview.duplicateCount, 4);
  const [copy] = await db
    .insert(profiles)
    .values({
      authUserId: userId,
      name: "Synthetic copy",
      dateOfBirth: "1990-01-01",
      sex: Sex.Male,
    })
    .returning();
  const copyRequest = { ...native, profileId: copy.id };
  const copyPreview = await previewStoredImport(userId, copyRequest);
  assert.equal(copyPreview.errors.length, 0);
  assert.equal(
    (await applyReviewedImport(userId, copyRequest, copyPreview.previewHash))
      .inserted,
    4,
  );
  const copyRows = await db
    .select()
    .from(results)
    .where(eq(results.profileId, copy.id));
  const csvSource = JSON.parse(
    copyRows.find((r) => r.date === "2024-04-01")!.sourceRecord!,
  );
  assert.equal(csvSource.laboratory, "Synthetic lab");
  assert.equal(csvSource.method, "Synthetic method");
  assert.equal(csvSource.referenceRange, "See note");
  const copyDocuments = await db
    .select()
    .from(importDocuments)
    .where(eq(importDocuments.profileId, copy.id));
  for (const document of provenanceExport.importDocuments)
    assert(
      copyDocuments.some(
        (d) => d.digest === document.digest && d.payload === document.payload,
      ),
    );
  assert.equal(
    copyDocuments.length,
    provenanceExport.importDocuments.length + 1,
  );
  const repeatRequest = {
    ...copyRequest,
    input: JSON.parse(JSON.stringify(await exportProfileData(copy.id, userId))),
  };
  const repeatPreview = await previewStoredImport(userId, repeatRequest);
  assert.equal(repeatPreview.errors.length, 0);
  assert.equal(repeatPreview.duplicateCount, 4);
  assert.equal(
    (
      await applyReviewedImport(
        userId,
        repeatRequest,
        repeatPreview.previewHash,
      )
    ).inserted,
    0,
  );
  assert.equal(
    (
      await db
        .select()
        .from(importDocuments)
        .where(eq(importDocuments.profileId, copy.id))
    ).length,
    copyDocuments.length,
    "repeated native round trips must not nest source documents",
  );
  // R4: native additions accompanying old documents need their own non-nested source audit.
  const modifiedEnvelope = structuredClone(copyRequest);
  const modifiedInput = modifiedEnvelope.input as any;
  const modifiedMarker = modifiedInput.categories
    .flatMap((c: any) => c.biomarkers)
    .find((b: any) => b.id === "S-TESTO");
  modifiedMarker.results.push({
    date: "2024-05-01",
    value: "501",
    unit: "ng/dL",
    refMin: 200,
    refMax: 1000,
  });
  const modifiedPreview = await previewStoredImport(userId, modifiedEnvelope);
  assert.equal(modifiedPreview.newCount, 1);
  assert.equal(modifiedPreview.errors.length, 0);
  await applyReviewedImport(
    userId,
    modifiedEnvelope,
    modifiedPreview.previewHash,
  );
  const modifiedAudits = await db
    .select()
    .from(importDocuments)
    .where(eq(importDocuments.profileId, copy.id));
  const newAudit = modifiedAudits.find(
    (d) =>
      d.format === "native" &&
      JSON.parse(d.payload).categories.some((c: any) =>
        c.biomarkers.some((b: any) =>
          b.results.some((r: any) => r.date === "2024-05-01"),
        ),
      ),
  );
  assert(newAudit, "new native observations must have their own source audit");
  assert.equal(JSON.parse(newAudit.payload).importDocuments, undefined);
  const modifiedReplay = await previewStoredImport(userId, modifiedEnvelope);
  await applyReviewedImport(
    userId,
    modifiedEnvelope,
    modifiedReplay.previewHash,
  );
  assert.equal(
    (
      await db
        .select()
        .from(importDocuments)
        .where(eq(importDocuments.profileId, copy.id))
    ).length,
    modifiedAudits.length,
  );
  const conflictingDocument = structuredClone(copyRequest);
  (conflictingDocument.input as any).importDocuments[0].payload =
    "tampered source";
  const documentPreview = await previewStoredImport(
    userId,
    conflictingDocument,
  );
  assert(
    documentPreview.errors.some((e) => e.message.includes("source document")),
  );
  await assert.rejects(
    () =>
      applyReviewedImport(
        userId,
        conflictingDocument,
        documentPreview.previewHash,
      ),
    /Resolve all validation/,
  );

  // H2: batches cannot overwrite imports; explicit edits detach stale provenance.
  const beforeBatch = await db
    .select()
    .from(results)
    .where(eq(results.profileId, profile.id));
  await assert.rejects(
    () =>
      batchAddResults(userId, {
        profile_id: profile.id,
        date: "2024-04-01",
        entries: [
          { biomarker_id: "S-TESTO", value: "600" },
          { biomarker_id: "P-P-GLU", value: "6" },
        ],
      }),
    /already exist/,
  );
  const afterBatch = await db
    .select()
    .from(results)
    .where(eq(results.profileId, profile.id));
  assert.deepEqual(
    afterBatch,
    beforeBatch,
    "a conflicting manual batch must leave every original field untouched",
  );
  const target = afterBatch.find((r) => r.date === "2024-04-01")!;
  const originalSource = JSON.parse(target.sourceRecord!);
  originalSource.verification = {
    status: "matched-report",
    sourceName: "synthetic-report.json",
    note: "Synthetic matching check",
  };
  const verifiedSource = JSON.stringify(originalSource);
  await db
    .update(results)
    .set({ sourceRecord: verifiedSource })
    .where(eq(results.id, target.id));
  await updateResult(userId, target.id, {
    date: target.date,
    value: target.value,
    unit: target.unit,
  });
  const [noOp] = await db
    .select()
    .from(results)
    .where(eq(results.id, target.id));
  assert.equal(
    noOp.sourceRecord,
    verifiedSource,
    "no-op edits must preserve verification exactly",
  );
  await updateResult(userId, target.id, { date: "2030-04-02" });
  const [dateEdited] = await db
    .select()
    .from(results)
    .where(eq(results.id, target.id));
  const dateSource = JSON.parse(dateEdited.sourceRecord!);
  assert.deepEqual(dateSource.original, originalSource.original);
  assert.equal(dateSource.referenceRange, "See note");
  assert.equal(dateSource.laboratory, "Synthetic lab");
  assert.equal(dateSource.method, "Synthetic method");
  assert.equal(dateSource.verification, undefined);
  assert.deepEqual(
    dateSource.manualEdits[0].previousVerification,
    originalSource.verification,
  );
  const movedReplay = await previewStoredImport(userId, csv);
  assert.deepEqual(movedReplay.statuses, ["conflict"]);
  assert.equal(movedReplay.newCount, 0);
  assert.match(movedReplay.errors[0].message, /manually edited date/);
  await assert.rejects(
    applyReviewedImport(userId, csv, movedReplay.previewHash),
    /Resolve all validation errors/,
  );
  const distinctSource = {
    ...csv,
    input: String(csv.input).replace(
      "Synthetic method",
      "Different synthetic method",
    ),
  };
  const distinctPreview = await previewStoredImport(userId, distinctSource);
  assert.deepEqual(distinctPreview.statuses, ["new"]);
  assert.equal(distinctPreview.errors.length, 0);
  await updateResult(userId, target.id, { value: "601" });
  const [edited] = await db
    .select()
    .from(results)
    .where(eq(results.id, target.id));
  const editedSource = JSON.parse(edited.sourceRecord!);
  assert.equal(editedSource.value, "500");
  assert.equal(edited.value, "601");
  assert.equal(editedSource.referenceRange, "See note");
  assert.equal(editedSource.manualEdits.length, 2);
  assert.equal(editedSource.verification, undefined);
  assert.equal(edited.unit, "ng/dL");
  const editedDisplay = (await getProfileData(profile.id, userId))!.categories
    .flatMap((c) => c.biomarkers)
    .find((b) => b.id === "S-TESTO")!
    .results.find((r) => r.id === target.id)!;
  assert.equal(
    editedDisplay.outOfRange,
    undefined,
    "an unparsed lab range must remain unknown after editing",
  );
  const bounded = afterBatch.find(
    (r) => r.date === "2024-01-01" && r.biomarkerId === "S-TESTO",
  )!;
  await updateResult(userId, bounded.id, {
    value: "5000",
    unit: "pg/mL",
    ref_min: 200,
    ref_max: 1000,
  });
  const [convertedEdit] = await db
    .select()
    .from(results)
    .where(eq(results.id, bounded.id));
  assert.equal(convertedEdit.refMin, 2000);
  assert.equal(convertedEdit.refMax, 10000);
  assert.equal(JSON.parse(convertedEdit.sourceRecord!).unit, "ng/dL");
  await updateResult(userId, bounded.id, { unit: "unknown-unit" });
  const [incompatibleEdit] = await db
    .select()
    .from(results)
    .where(eq(results.id, bounded.id));
  assert.equal(incompatibleEdit.refMin, null);
  assert.equal(incompatibleEdit.refMax, null);
  assert.equal(
    JSON.parse(incompatibleEdit.sourceRecord!).manualEdit.rangeStatus,
    "unavailable",
  );
  assert.equal(
    (
      await db
        .select()
        .from(importDocuments)
        .where(eq(importDocuments.profileId, profile.id))
    ).length,
    2,
    "explicit edits retain original audit documents",
  );
  // Conventional/SI display must convert values and ranges together without touching originals.
  await addResult(userId, {
    profile_id: profile.id,
    biomarker_id: "S-fTESTO",
    date: "2024-01-01",
    value: "5",
    unit: "ng/dL",
    ref_min: 2,
    ref_max: 10,
  });
  await addResult(userId, {
    profile_id: profile.id,
    biomarker_id: "S-fTESTO",
    date: "2024-02-01",
    value: "60",
    unit: "pg/mL",
    ref_min: 20,
    ref_max: 100,
  });
  await updateUserPreferences(userId, { unit_system: UnitSystem.Conventional });
  const conventional = (await getProfileData(profile.id, userId))!.categories
    .flatMap((c) => c.biomarkers)
    .find((b) => b.id === "S-fTESTO")!;
  assert.equal(conventional.unit, "pg/mL");
  assert.deepEqual(
    conventional.results.map((r) => [r.value, r.refMin, r.refMax]),
    [
      [50, 20, 100],
      [60, 20, 100],
    ],
  );
  assert.equal(conventional.results[0].reportedValue, "5");
  assert.equal(conventional.results[0].reportedUnit, "ng/dL");
  await updateUserPreferences(userId, { unit_system: UnitSystem.SI });
  const si = (await getProfileData(profile.id, userId))!.categories
    .flatMap((c) => c.biomarkers)
    .find((b) => b.id === "S-fTESTO")!;
  assert.equal(si.unit, "pmol/l");
  assert(Math.abs(Number(si.results[0].value) - 50000 / 288.42) < 0.00001);
  assert(Math.abs(Number(si.results[1].value) - 60000 / 288.42) < 0.00001);
  assert(Math.abs(si.results[0].refMin! - 20000 / 288.42) < 0.00001);
  await addResult(userId, {
    profile_id: profile.id,
    biomarker_id: "S-fTESTO",
    date: "2024-03-01",
    value: "7",
    unit: "unrecognized-unit",
  });
  const unsupported = (await getProfileData(profile.id, userId))!.categories
    .flatMap((c) => c.biomarkers)
    .find((b) => b.id === "S-fTESTO")!;
  assert.equal(unsupported.unit, undefined);
  assert.equal(unsupported.refMin, undefined);
  assert(unsupported.results.every((r) => typeof r.value === "string"));
  assert.equal(unsupported.results[0].value, "5 ng/dL");
  assert.equal(unsupported.results[2].value, "7 unrecognized-unit");
  assert(unsupported.note?.includes("cannot be converted safely"));
  const unaffectedExport = JSON.parse(
    JSON.stringify(await exportProfileData(profile.id, userId)),
  );
  const freeTExport = unaffectedExport.categories
    .flatMap((c: any) => c.biomarkers)
    .find((b: any) => b.id === "S-fTESTO");
  assert.equal(freeTExport.unit, "pmol/l");
  assert.equal(freeTExport.results[0].value, "5");
  assert.equal(freeTExport.results[0].unit, "ng/dL");
  // Disputed reported TSH units are preserved without converting them into alarming artifacts.
  await addResult(userId, {
    profile_id: profile.id,
    biomarker_id: "S-TSH",
    date: "2030-06-01",
    value: "6",
    unit: "µIU/L",
  });
  await addResult(userId, {
    profile_id: profile.id,
    biomarker_id: "S-TSH",
    date: "2030-07-01",
    value: "5",
    unit: "µIU/mL",
  });
  const disputedTsh = (await getProfileData(profile.id, userId))!.categories
    .flatMap((c) => c.biomarkers)
    .find((b) => b.id === "S-TSH")!;
  assert.deepEqual(
    disputedTsh.results.map((r) => r.value),
    ["6 µIU/L", "5 µIU/mL"],
  );
  assert.equal(disputedTsh.unit, undefined);
  assert.equal(disputedTsh.trend, null);
  assert(disputedTsh.note?.includes("Reported TSH unit needs verification"));

  const handEntered = await addResult(userId, {
    profile_id: profile.id,
    biomarker_id: "S-fTESTO",
    date: "2031-01-01",
    value: "8",
    unit: "ng/dL",
    ref_min: 2,
    ref_max: 10,
  });
  await updateResult(userId, handEntered.id, { value: "9" });
  const [handEdited] = await db
    .select()
    .from(results)
    .where(eq(results.id, handEntered.id));
  const manualSource = JSON.parse(handEdited.sourceRecord!);
  assert.equal(manualSource.kind, "manual-baseline");
  assert.deepEqual(manualSource.original, {
    date: "2031-01-01",
    value: "8",
    unit: "ng/dL",
    refMin: 2,
    refMax: 10,
  });
  assert.equal(manualSource.verification, undefined);
  assert.equal(handEdited.value, "9");
  assert.equal(manualSource.manualEdit.rangeStatus, "retained");

  const [providerProfile] = await db
    .insert(profiles)
    .values({
      authUserId: userId,
      name: "Synthetic provider import",
      dateOfBirth: "1990-01-01",
      sex: Sex.Male,
    })
    .returning();
  const providerInput = [
    {
      display: "White blood cell count",
      codeSystem: "http://loinc.org",
      code: "6690-2",
      effective: "2030-06-01",
      value: "1,234 {cells}/uL",
      referenceRange: ">= 1,000 {cells}/uL, <= 9,000 {cells}/uL",
      source: "Synthetic provider",
      sourceRecordId: "synthetic-observation-1",
    },
    {
      display: "Urine Protein",
      effective: "2030-06-01",
      value: "Negative",
      source: "Synthetic provider",
      sourceRecordId: "synthetic-observation-2",
    },
  ];
  const providerRequest: ImportRequest = {
    profileId: providerProfile.id,
    format: "provider",
    input: providerInput,
    sourceName: "synthetic-provider.json",
  };
  const providerPreview = await previewStoredImport(userId, providerRequest);
  assert.equal(providerPreview.errors.length, 0);
  assert.equal(providerPreview.newCount, 2);
  await applyReviewedImport(
    userId,
    providerRequest,
    providerPreview.previewHash,
  );
  const providerReplay = await previewStoredImport(userId, providerRequest);
  assert.equal(providerReplay.duplicateCount, 2);
  const providerRows = await db
    .select()
    .from(results)
    .where(eq(results.profileId, providerProfile.id));
  const providerSource = JSON.parse(
    providerRows.find((r) => r.biomarkerId === "B-WBC")!.sourceRecord!,
  );
  assert.deepEqual(providerSource.original, providerInput[0]);
  assert.equal(providerSource.laboratory, "");
  assert.equal(providerSource.sourceRecordId, "synthetic-observation-1");
  const providerDocs = await db
    .select()
    .from(importDocuments)
    .where(eq(importDocuments.profileId, providerProfile.id));
  assert.deepEqual(JSON.parse(providerDocs[0].payload), providerInput);
  const providerExport = JSON.parse(
    JSON.stringify(await exportProfileData(providerProfile.id, userId)),
  );
  const providerNative = await previewStoredImport(userId, {
    ...providerRequest,
    format: "native",
    input: providerExport,
  });
  assert.equal(providerNative.errors.length, 0);
  assert.equal(providerNative.duplicateCount, 2);
  // Hosted public projection must never expose private source or audit payloads.
  const publicHandle = `synthetic-${crypto.randomUUID()}`;
  await db
    .update(profiles)
    .set({ isPublic: true, publicHandle })
    .where(eq(profiles.id, providerProfile.id));
  const publicProfile = await getPublicProfileByHandle(publicHandle);
  assert(publicProfile);
  const publicJson = JSON.stringify(publicProfile);
  for (const privateField of [
    "sourceRecord",
    "reportedValue",
    "reportedUnit",
    "importDocuments",
    "synthetic-observation-1",
  ])
    assert(
      !publicJson.includes(privateField),
      `public profile leaked ${privateField}`,
    );
  const privateExport = JSON.stringify(
    await exportProfileData(providerProfile.id, userId),
  );
  assert(
    privateExport.includes("sourceRecord") &&
      privateExport.includes("synthetic-observation-1"),
    "private exports must retain full provenance",
  );
  console.log(
    "Import integration passed: preview, ownership, stale preview, apply, duplicate replay, atomic conflicts, thresholds, source audit, raw export, null-unit preference, provenance roundtrip, document conflicts, manual overwrite refusal, explicit-edit provenance.",
  );
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await db.delete(profiles).where(eq(profiles.authUserId, userId));
  await db
    .delete(userPreferences)
    .where(eq(userPreferences.authUserId, userId));
}
process.exit(failed ? 1 : 0);
