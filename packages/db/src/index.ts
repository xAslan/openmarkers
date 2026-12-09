import { eq, and, sql, gte, lte, inArray, getTableColumns } from "drizzle-orm";

import { isOutOfRange, analyzeTrend } from "./analytics";
import { calculatePhenoAge, getMissingPhenoAgeMarkers } from "./bioage";
import { db } from "./db";
import { enrichUserData } from "./enrich";
import { publicProfileView } from "./public-profile";
import { prepareMeasurementEdit } from "./result-edit";
import { resultReference } from "./result-reference";
import {
  profiles,
  categories,
  biomarkers,
  results,
  userPreferences,
  importDocuments,
} from "./schema/app";
import type {
  DbProfile,
  DbBiomarker,
  DbResult,
  ProfileSummary,
  UserData,
} from "./types";
import { Sex, BiomarkerType, UnitSystem } from "./types";
import {
  convert as convertUnit,
  convertRange,
  getDisplayUnit,
  convertThreshold,
  normalizeUnit,
} from "./units";

export type { DbProfile, DbBiomarker, DbResult, ProfileSummary, UserData };
export type {
  Sex,
  BiomarkerType,
  TrendDirection,
  BiomarkerResult,
  Biomarker,
  Category,
  TrendResult,
  BiomarkerTrend,
  SnapshotItem,
  ComparisonRow,
  CorrelationGroup,
  MatchedCorrelationGroup,
  PhenoAgeScore,
  PhenoAgeResult,
  DaysSinceResult,
  TranslationData,
  Lang,
  I18n,
} from "./types";

export { isLang, errorMessage } from "./types";

export {
  isOutOfRange,
  analyzeTrend,
  CORRELATION_GROUPS,
  getAllDates,
  getDateSnapshot,
  daysSinceLastTest,
  compareDates,
  getRelevantCorrelations,
} from "./analytics";

export {
  chronoAge,
  calculatePhenoAge,
  getMissingPhenoAgeMarkers,
} from "./bioage";
export { enrichUserData } from "./enrich";
export { LANGS, makeI18n } from "./i18n";
export { buildPrompt } from "./promptBuilder";
export { db } from "./db";
export {
  importDataSchema,
  sexEnum,
  biomarkerTypeEnum,
  publicHandleSchema,
} from "./validation";
export {
  convert as convertUnit,
  convertRange,
  canConvert,
  getDisplayUnit,
} from "./units";

export {
  getTimelineForProfile,
  getSnapshotForProfile,
  getTrendsForProfile,
  getDaysSinceForProfile,
  compareDatesForProfile,
  getCorrelationsForProfile,
  getBiologicalAgeForProfile,
  getAnalysisPromptForProfile,
} from "./services";

export async function listProfiles(
  authUserId: string,
): Promise<ProfileSummary[]> {
  const rows = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      dateOfBirth: profiles.dateOfBirth,
      sex: profiles.sex,
      isPublic: profiles.isPublic,
      publicHandle: profiles.publicHandle,
    })
    .from(profiles)
    .where(eq(profiles.authUserId, authUserId))
    .orderBy(profiles.displayOrder, profiles.name);
  return rows;
}

export async function getProfile(
  profileId: number,
  authUserId: string,
): Promise<DbProfile | undefined> {
  const [row] = await db
    .select(getTableColumns(profiles))
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.authUserId, authUserId)))
    .limit(1);
  if (!row) return undefined;
  return toProfile(row);
}

export async function createProfile(
  authUserId: string,
  data: { name: string; date_of_birth: string; sex: Sex },
): Promise<DbProfile> {
  const [row] = await db
    .insert(profiles)
    .values({
      authUserId,
      name: data.name,
      dateOfBirth: data.date_of_birth,
      sex: data.sex,
    })
    .returning();
  return toProfile(row);
}

export async function updateProfile(
  profileId: number,
  authUserId: string,
  data: Partial<{
    name: string;
    date_of_birth: string;
    sex: Sex;
    is_public: boolean;
    public_handle: string | null;
  }>,
): Promise<DbProfile | undefined> {
  const existing = await getProfile(profileId, authUserId);
  if (!existing) return undefined;

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (data.name !== undefined) updates.name = data.name;
  if (data.date_of_birth !== undefined)
    updates.dateOfBirth = data.date_of_birth;
  if (data.sex !== undefined) updates.sex = data.sex;
  if (data.is_public !== undefined) updates.isPublic = data.is_public;
  if (data.public_handle !== undefined)
    updates.publicHandle = data.public_handle;

  const [row] = await db
    .update(profiles)
    .set(updates)
    .where(and(eq(profiles.id, profileId), eq(profiles.authUserId, authUserId)))
    .returning();
  if (!row) return undefined;
  return toProfile(row);
}

export async function deleteProfile(
  profileId: number,
  authUserId: string,
): Promise<boolean> {
  const result = await db
    .delete(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.authUserId, authUserId)))
    .returning({ id: profiles.id });
  return result.length > 0;
}

export async function reorderProfiles(
  authUserId: string,
  profileIds: number[],
): Promise<void> {
  await db.transaction(async (tx) => {
    for (let i = 0; i < profileIds.length; i++) {
      await tx
        .update(profiles)
        .set({ displayOrder: i })
        .where(
          and(
            eq(profiles.id, profileIds[i]),
            eq(profiles.authUserId, authUserId),
          ),
        );
    }
  });
}

export async function findProfileByName(
  authUserId: string,
  name: string,
): Promise<DbProfile | undefined> {
  const [row] = await db
    .select(getTableColumns(profiles))
    .from(profiles)
    .where(and(eq(profiles.authUserId, authUserId), eq(profiles.name, name)))
    .limit(1);
  if (!row) return undefined;
  return toProfile(row);
}

function toProfile(row: typeof profiles.$inferSelect): DbProfile {
  return {
    id: row.id,
    auth_user_id: row.authUserId,
    name: row.name,
    date_of_birth: row.dateOfBirth,
    sex: row.sex,
    is_public: row.isPublic,
    public_handle: row.publicHandle,
    created_at: row.createdAt?.toISOString() ?? "",
    updated_at: row.updatedAt?.toISOString() ?? "",
  };
}

export async function listCategories(): Promise<string[]> {
  const rows = await db
    .select({ id: categories.id })
    .from(categories)
    .orderBy(categories.displayOrder, categories.id);
  return rows.map((r) => r.id);
}

export async function ensureCategory(id: string): Promise<void> {
  await db.insert(categories).values({ id }).onConflictDoNothing();
}

export async function listBiomarkers(
  categoryId?: string,
): Promise<DbBiomarker[]> {
  const query = categoryId
    ? db
        .select(getTableColumns(biomarkers))
        .from(biomarkers)
        .where(eq(biomarkers.categoryId, categoryId))
    : db
        .select(getTableColumns(biomarkers))
        .from(biomarkers)
        .orderBy(biomarkers.categoryId);
  const rows = await query;
  return rows.map(toBiomarker);
}

export async function getBiomarker(
  id: string,
): Promise<DbBiomarker | undefined> {
  const [row] = await db
    .select(getTableColumns(biomarkers))
    .from(biomarkers)
    .where(eq(biomarkers.id, id))
    .limit(1);
  return row ? toBiomarker(row) : undefined;
}

export async function createBiomarker(data: {
  id: string;
  category_id: string;
  unit?: string | null;
  ref_min_m?: number | null;
  ref_max_m?: number | null;
  ref_min_f?: number | null;
  ref_max_f?: number | null;
  type?: BiomarkerType;
}): Promise<DbBiomarker> {
  await ensureCategory(data.category_id);
  const [row] = await db
    .insert(biomarkers)
    .values({
      id: data.id,
      categoryId: data.category_id,
      unit: data.unit ?? null,
      refMinM: data.ref_min_m ?? null,
      refMaxM: data.ref_max_m ?? null,
      refMinF: data.ref_min_f ?? null,
      refMaxF: data.ref_max_f ?? null,
      type: data.type ?? BiomarkerType.Quantitative,
    })
    .returning();
  return toBiomarker(row);
}

export async function updateBiomarker(
  id: string,
  data: Partial<{
    unit: string | null;
    ref_min_m: number | null;
    ref_max_m: number | null;
    ref_min_f: number | null;
    ref_max_f: number | null;
  }>,
): Promise<DbBiomarker | undefined> {
  const existing = await getBiomarker(id);
  if (!existing) return undefined;

  const updates: Record<string, unknown> = {};
  if (data.unit !== undefined) updates.unit = data.unit;
  if (data.ref_min_m !== undefined) updates.refMinM = data.ref_min_m;
  if (data.ref_max_m !== undefined) updates.refMaxM = data.ref_max_m;
  if (data.ref_min_f !== undefined) updates.refMinF = data.ref_min_f;
  if (data.ref_max_f !== undefined) updates.refMaxF = data.ref_max_f;

  if (Object.keys(updates).length === 0) return existing;

  const [row] = await db
    .update(biomarkers)
    .set(updates)
    .where(eq(biomarkers.id, id))
    .returning();
  return row ? toBiomarker(row) : undefined;
}

function toBiomarker(row: typeof biomarkers.$inferSelect): DbBiomarker {
  return {
    id: row.id,
    category_id: row.categoryId,
    unit: row.unit,
    ref_min_m: row.refMinM,
    ref_max_m: row.refMaxM,
    ref_min_f: row.refMinF,
    ref_max_f: row.refMaxF,
    type: row.type,
    molecular_weight: row.molecularWeight,
  };
}

export async function addResult(
  authUserId: string,
  data: {
    profile_id: number;
    biomarker_id: string;
    date: string;
    value: string | number;
    ref_min?: number | null;
    ref_max?: number | null;
    unit?: string | null;
  },
): Promise<DbResult> {
  const profile = await getProfile(data.profile_id, authUserId);
  if (!profile) throw new Error("Profile not found or not owned by user");

  const [row] = await db
    .insert(results)
    .values({
      profileId: data.profile_id,
      biomarkerId: data.biomarker_id,
      date: data.date,
      value: String(data.value),
      refMin: data.ref_min ?? null,
      refMax: data.ref_max ?? null,
      unit: data.unit ?? null,
    })
    .returning();
  return toResult(row);
}

export async function updateResult(
  authUserId: string,
  id: number,
  data: Partial<{
    date: string;
    value: string | number;
    ref_min: number | null;
    ref_max: number | null;
    unit: string | null;
  }>,
): Promise<DbResult | undefined> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ result: results, profile: profiles })
      .from(results)
      .innerJoin(profiles, eq(results.profileId, profiles.id))
      .where(and(eq(results.id, id), eq(profiles.authUserId, authUserId)))
      .limit(1)
      .for("update");
    if (!existing) return undefined;

    const [marker] = await tx
      .select()
      .from(biomarkers)
      .where(eq(biomarkers.id, existing.result.biomarkerId))
      .limit(1);
    if (!marker) throw new Error("Biomarker not found");
    const updates = prepareMeasurementEdit(existing.result, data, marker);
    if (Object.keys(updates).length === 0) return toResult(existing.result);

    const [row] = await tx
      .update(results)
      .set(updates)
      .where(
        and(
          eq(results.id, id),
          sql`${results.profileId} IN (SELECT ${profiles.id} FROM ${profiles} WHERE ${profiles.authUserId} = ${authUserId})`,
        ),
      )
      .returning();
    return row ? toResult(row) : undefined;
  });
}

export async function deleteResult(
  authUserId: string,
  id: number,
): Promise<boolean> {
  const deleted = await db
    .delete(results)
    .where(
      and(
        eq(results.id, id),
        sql`${results.profileId} IN (SELECT ${profiles.id} FROM ${profiles} WHERE ${profiles.authUserId} = ${authUserId})`,
      ),
    )
    .returning({ id: results.id });
  return deleted.length > 0;
}

export async function getProfileResults(
  authUserId: string,
  profileId: number,
  filters?: {
    category_id?: string;
    biomarker_id?: string;
    date_from?: string;
    date_to?: string;
  },
): Promise<DbResult[]> {
  const profile = await getProfile(profileId, authUserId);
  if (!profile) return [];

  const conditions = [eq(results.profileId, profileId)];
  if (filters?.biomarker_id) {
    conditions.push(eq(results.biomarkerId, filters.biomarker_id));
  }
  if (filters?.date_from) {
    conditions.push(gte(results.date, filters.date_from));
  }
  if (filters?.date_to) {
    conditions.push(lte(results.date, filters.date_to));
  }

  let query = db
    .select({ result: results, biomarker: biomarkers })
    .from(results)
    .innerJoin(biomarkers, eq(results.biomarkerId, biomarkers.id))
    .where(and(...conditions))
    .orderBy(results.biomarkerId, results.date);

  if (filters?.category_id) {
    const rows = await query;
    return rows
      .filter((r) => r.biomarker.categoryId === filters.category_id)
      .map((r) => toResult(r.result));
  }

  const rows = await query;
  return rows.map((r) => toResult(r.result));
}

function toResult(row: typeof results.$inferSelect): DbResult {
  return {
    id: row.id,
    profile_id: row.profileId,
    biomarker_id: row.biomarkerId,
    date: row.date,
    value: row.value,
    ref_min: row.refMin,
    ref_max: row.refMax,
    unit: row.unit,
    created_at: row.createdAt?.toISOString() ?? "",
  };
}

export async function getProfileData(
  profileId: number,
  authUserId: string,
): Promise<UserData | undefined> {
  const [profileRow] = await db
    .select(getTableColumns(profiles))
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.authUserId, authUserId)))
    .limit(1);
  if (!profileRow) return undefined;

  const data = await assembleProfileData(profileId, profileRow);

  enrichUserData(data);

  const rawData = await assembleProfileData(profileId, profileRow, {
    skipUnitConversion: true,
  });
  const hasDob =
    profileRow.dateOfBirth &&
    !isNaN(new Date(profileRow.dateOfBirth).getTime());
  data.biologicalAge = {
    results: hasDob
      ? calculatePhenoAge(rawData.categories, profileRow.dateOfBirth)
      : [],
    missingMarkers: getMissingPhenoAgeMarkers(rawData.categories),
  };

  return data;
}

export async function getRawProfileData(
  profileId: number,
  authUserId: string,
): Promise<UserData | undefined> {
  const [profileRow] = await db
    .select(getTableColumns(profiles))
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.authUserId, authUserId)))
    .limit(1);
  if (!profileRow) return undefined;

  return assembleProfileData(profileId, profileRow, {
    skipUnitConversion: true,
  });
}

export async function exportProfileData(
  profileId: number,
  authUserId: string,
): Promise<object | undefined> {
  const data = await getRawProfileData(profileId, authUserId);
  if (!data) return undefined;
  const { id: _id, ...userWithoutId } = data.user;
  // Exports must contain the reported measurements, never display-unit conversions.
  const stored = await db
    .select()
    .from(results)
    .where(eq(results.profileId, profileId));
  const documents = await db
    .select()
    .from(importDocuments)
    .where(eq(importDocuments.profileId, profileId));
  const metadata = await db.select().from(biomarkers);
  const storedUnits = new Map(metadata.map((b) => [b.id, b.unit]));
  return {
    user: userWithoutId,
    categories: data.categories.map((category) => ({
      ...category,
      biomarkers: category.biomarkers.map((marker) => ({
        ...marker,
        unit: storedUnits.get(marker.id) ?? null,
        results: stored
          .filter((r) => r.biomarkerId === marker.id)
          .map((r) => ({
            date: r.date,
            value: r.value,
            unit: r.unit ?? storedUnits.get(marker.id) ?? null,
            refMin: r.refMin,
            refMax: r.refMax,
            ...(r.sourceRecord
              ? { sourceRecord: JSON.parse(r.sourceRecord) }
              : {}),
          })),
      })),
    })),
    importDocuments: documents.map(
      ({ id: _documentId, profileId: _profileId, ...document }) => document,
    ),
  };
}

function parseNumericValue(value: string): number | string {
  const num = Number(value);
  return Number.isFinite(num) ? num : value;
}

interface JsonUserData {
  user: { name: string; dateOfBirth?: string; sex?: Sex };
  categories: {
    id: string;
    biomarkers: {
      id: string;
      unit?: string | null;
      refMinM?: number | null;
      refMaxM?: number | null;
      refMinF?: number | null;
      refMaxF?: number | null;
      conventionalUnit?: string | null;
      type?: BiomarkerType;
      results: {
        date: string;
        value: number | string;
        refMin?: number | null;
        refMax?: number | null;
        unit?: string | null;
      }[];
    }[];
  }[];
}

export async function importProfileData(
  authUserId: string,
  jsonData: JsonUserData,
): Promise<number> {
  return await db.transaction(async (tx) => {
    const [profileRow] = await tx
      .insert(profiles)
      .values({
        authUserId,
        name: jsonData.user.name,
        dateOfBirth: jsonData.user.dateOfBirth ?? "",
        sex: jsonData.user.sex ?? Sex.Male,
      })
      .returning();
    const profileId = profileRow.id;

    const catValues: { id: string; displayOrder: number }[] = [];
    const bioValues: {
      id: string;
      categoryId: string;
      unit: string | null;
      refMinM: number | null;
      refMaxM: number | null;
      refMinF: number | null;
      refMaxF: number | null;
      conventionalUnit: string | null;
      type: BiomarkerType;
      displayOrder: number;
    }[] = [];
    const resValues: {
      profileId: number;
      biomarkerId: string;
      date: string;
      value: string;
      refMin: number | null;
      refMax: number | null;
      unit: string | null;
    }[] = [];

    for (let catIdx = 0; catIdx < jsonData.categories.length; catIdx++) {
      const cat = jsonData.categories[catIdx];
      catValues.push({ id: cat.id, displayOrder: catIdx });
      for (let bioIdx = 0; bioIdx < cat.biomarkers.length; bioIdx++) {
        const bio = cat.biomarkers[bioIdx];
        bioValues.push({
          id: bio.id,
          categoryId: cat.id,
          unit: bio.unit ?? null,
          refMinM: bio.refMinM ?? null,
          refMaxM: bio.refMaxM ?? null,
          refMinF: bio.refMinF ?? bio.refMinM ?? null,
          refMaxF: bio.refMaxF ?? bio.refMaxM ?? null,
          conventionalUnit: bio.conventionalUnit ?? null,
          type: bio.type ?? BiomarkerType.Quantitative,
          displayOrder: bioIdx,
        });
        for (const r of bio.results) {
          resValues.push({
            profileId,
            biomarkerId: bio.id,
            date: r.date,
            value: String(r.value),
            refMin: r.refMin ?? null,
            refMax: r.refMax ?? null,
            unit: r.unit ?? null,
          });
        }
      }
    }

    if (catValues.length > 0) {
      await tx.insert(categories).values(catValues).onConflictDoNothing();
    }
    if (bioValues.length > 0) {
      await tx.insert(biomarkers).values(bioValues).onConflictDoNothing();
    }
    if (resValues.length > 0) {
      for (let i = 0; i < resValues.length; i += 500) {
        await tx
          .insert(results)
          .values(resValues.slice(i, i + 500))
          .onConflictDoNothing();
      }
    }

    return profileId;
  });
}

export async function batchAddResults(
  authUserId: string,
  data: {
    profile_id: number;
    date: string;
    entries: Array<{
      biomarker_id: string;
      category_id?: string;
      value: string | number;
      ref_min?: number | null;
      ref_max?: number | null;
      unit?: string | null;
    }>;
  },
): Promise<{ inserted: number; skipped: number }> {
  return db.transaction(async (tx) => {
    const [profile] = await tx
      .select()
      .from(profiles)
      .where(
        and(
          eq(profiles.id, data.profile_id),
          eq(profiles.authUserId, authUserId),
        ),
      )
      .limit(1)
      .for("update");
    if (!profile) throw new Error("Profile not found or not owned by user");
    if (!data.entries.length) return { inserted: 0, skipped: 0 };
    const local = process.env.AUTH_MODE !== "hosted";
    if (local) {
      const ids = data.entries.map((e) => e.biomarker_id);
      if (new Set(ids).size !== ids.length)
        throw new Error("Duplicate biomarkers in lab visit; no results saved");
      const conflicts = await tx
        .select({ biomarkerId: results.biomarkerId })
        .from(results)
        .where(
          and(
            eq(results.profileId, profile.id),
            eq(results.date, data.date),
            inArray(results.biomarkerId, ids),
          ),
        );
      if (conflicts.length)
        throw new Error(
          `Results already exist for ${conflicts.map((r) => r.biomarkerId).join(", ")}; use explicit editing or reviewed import. No results saved.`,
        );
    }

    // Ensure categories and biomarkers exist before inserting results
    const catIds = new Set<string>();
    const bioIds = new Set<string>();
    for (const e of data.entries) {
      if (e.category_id) catIds.add(e.category_id);
      bioIds.add(e.biomarker_id);
    }

    if (catIds.size > 0) {
      await tx
        .insert(categories)
        .values([...catIds].map((id) => ({ id })))
        .onConflictDoNothing();
    }

    // Check which biomarkers already exist
    const existingBios = await tx
      .select({ id: biomarkers.id })
      .from(biomarkers)
      .where(inArray(biomarkers.id, [...bioIds]));
    const existingBioIds = new Set(existingBios.map((b) => b.id));

    // Create missing biomarkers (need category_id)
    const missingBios = data.entries
      .filter((e) => !existingBioIds.has(e.biomarker_id) && e.category_id)
      .reduce((acc, e) => {
        if (!acc.has(e.biomarker_id)) {
          acc.set(e.biomarker_id, {
            id: e.biomarker_id,
            categoryId: e.category_id!,
          });
        }
        return acc;
      }, new Map<string, { id: string; categoryId: string }>());

    if (missingBios.size > 0) {
      await tx
        .insert(biomarkers)
        .values([...missingBios.values()])
        .onConflictDoNothing();
    }

    const resValues = data.entries.map((e) => ({
      profileId: data.profile_id,
      biomarkerId: e.biomarker_id,
      date: data.date,
      value: String(e.value),
      refMin: e.ref_min ?? null,
      refMax: e.ref_max ?? null,
      unit: e.unit ?? null,
    }));
    const insert = tx.insert(results).values(resValues);
    const upserted = local
      ? await insert.returning({ id: results.id })
      : await insert
          .onConflictDoUpdate({
            target: [results.profileId, results.biomarkerId, results.date],
            set: {
              value: sql`excluded.value`,
              refMin: sql`excluded.ref_min`,
              refMax: sql`excluded.ref_max`,
              unit: sql`excluded.unit`,
              sourceRecord: null,
            },
          })
          .returning({ id: results.id });
    return {
      inserted: upserted.length,
      skipped: data.entries.length - upserted.length,
    };
  });
}

export async function checkHandleAvailability(
  handle: string,
  excludeProfileId?: number,
): Promise<boolean> {
  const conditions = [eq(profiles.publicHandle, handle)];
  if (excludeProfileId) {
    conditions.push(sql`${profiles.id} != ${excludeProfileId}`);
  }
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(profiles)
    .where(and(...conditions));
  return Number(row?.count ?? 0) === 0;
}

export async function listPublicProfiles(): Promise<
  { name: string; handle: string }[]
> {
  const rows = await db
    .select({ name: profiles.name, handle: profiles.publicHandle })
    .from(profiles)
    .where(
      and(
        eq(profiles.isPublic, true),
        sql`${profiles.publicHandle} IS NOT NULL`,
      ),
    )
    .orderBy(profiles.name);
  return rows.map((r) => ({ name: r.name, handle: r.handle! }));
}

export async function getPublicProfileByHandle(
  handle: string,
): Promise<UserData | undefined> {
  const [profile] = await db
    .select(getTableColumns(profiles))
    .from(profiles)
    .where(and(eq(profiles.publicHandle, handle), eq(profiles.isPublic, true)))
    .limit(1);
  if (!profile) return undefined;

  return publicProfileView(await assembleProfileData(profile.id, profile));
}

async function assembleProfileData(
  profileId: number,
  profileRow: typeof profiles.$inferSelect,
  opts?: { skipUnitConversion?: boolean },
): Promise<UserData> {
  const allCategories = await listCategories();
  const allBiomarkerRows = await db
    .select(getTableColumns(biomarkers))
    .from(biomarkers)
    .orderBy(biomarkers.categoryId, biomarkers.displayOrder, biomarkers.id);
  const allResults = await db
    .select(getTableColumns(results))
    .from(results)
    .where(eq(results.profileId, profileId))
    .orderBy(results.biomarkerId, results.date);

  const isFemale = profileRow.sex === Sex.Female;

  const resultsByBiomarker = new Map<string, (typeof results.$inferSelect)[]>();
  for (const r of allResults) {
    const arr = resultsByBiomarker.get(r.biomarkerId);
    if (arr) arr.push(r);
    else resultsByBiomarker.set(r.biomarkerId, [r]);
  }

  const biomarkersByCategory = new Map<
    string,
    (typeof biomarkers.$inferSelect)[]
  >();
  for (const b of allBiomarkerRows) {
    const arr = biomarkersByCategory.get(b.categoryId);
    if (arr) arr.push(b);
    else biomarkersByCategory.set(b.categoryId, [b]);
  }

  const skipConversion = opts?.skipUnitConversion === true;
  let unitSystem: UnitSystem = UnitSystem.SI;
  if (!skipConversion) {
    const [prefs] = await db
      .select({ unitSystem: userPreferences.unitSystem })
      .from(userPreferences)
      .where(eq(userPreferences.authUserId, profileRow.authUserId))
      .limit(1);
    if (prefs) unitSystem = prefs.unitSystem;
  }

  const userCategories = allCategories
    .map((catId) => {
      const bios = (biomarkersByCategory.get(catId) || [])
        .map((b) => {
          const storedUnit = b.unit;
          const mw = b.molecularWeight;

          let systemTarget: string | null = null;
          if (!skipConversion && storedUnit) {
            systemTarget = getDisplayUnit(
              storedUnit,
              b.conventionalUnit,
              unitSystem,
            );
            if (systemTarget) {
              const test = convertUnit(1, storedUnit, systemTarget, mw);
              if (test == null) systemTarget = null;
            }
          }
          const targetUnit = systemTarget ?? storedUnit;
          const markerResults = resultsByBiomarker.get(b.id) || [];
          // Unsupported legacy/manual units must never inherit another unit's label.
          // Keep the original observations readable, but suppress this mixed-unit chart.
          const disputedTshUnit =
            b.id === "S-TSH" &&
            markerResults.some(
              (r) => normalizeUnit(r.unit ?? storedUnit ?? "") === "µiu/l",
            );
          const conversionUnavailable =
            disputedTshUnit ||
            markerResults.some((r) => {
              const sourceUnit = r.unit ?? storedUnit;
              if (!sourceUnit && !targetUnit) return false;
              if (!sourceUnit || !targetUnit) return true;
              if (
                convertUnit(1, sourceUnit, targetUnit, mw, storedUnit) == null
              )
                return true;
              const raw = parseNumericValue(r.value);
              if (
                typeof raw === "number" &&
                convertUnit(raw, sourceUnit, targetUnit, mw, storedUnit) == null
              )
                return true;
              if (
                /^(<=|>=|<|>|≤|≥)\s*[+-]?(?:\d|\.)/.test(r.value.trim()) &&
                convertThreshold(
                  r.value,
                  sourceUnit,
                  targetUnit,
                  mw,
                  storedUnit,
                ) == null
              )
                return true;
              return [r.refMin, r.refMax].some(
                (bound) =>
                  bound != null &&
                  convertUnit(bound, sourceUnit, targetUnit, mw, storedUnit) ==
                    null,
              );
            });
          const displayUnit = conversionUnavailable ? null : targetUnit;

          let bioRefMin = isFemale ? (b.refMinF ?? b.refMinM) : b.refMinM;
          let bioRefMax = isFemale ? (b.refMaxF ?? b.refMaxM) : b.refMaxM;
          if (systemTarget && storedUnit) {
            const cr = convertRange(
              bioRefMin,
              bioRefMax,
              storedUnit,
              systemTarget,
              mw,
            );
            bioRefMin = cr.refMin;
            bioRefMax = cr.refMax;
          }

          if (conversionUnavailable) {
            bioRefMin = null;
            bioRefMax = null;
          }
          const ress = markerResults.map((r) => {
            const sourceRecord = r.sourceRecord
              ? JSON.parse(r.sourceRecord)
              : undefined;
            let value =
              b.type === BiomarkerType.Qualitative
                ? r.value
                : parseNumericValue(r.value);
            let rRefMin = r.refMin;
            let rRefMax = r.refMax;
            const resultUnit = r.unit ?? storedUnit;

            if (resultUnit && displayUnit && resultUnit !== displayUnit) {
              const converted =
                typeof value === "number"
                  ? convertUnit(value, resultUnit, displayUnit, mw, storedUnit)
                  : convertThreshold(
                      value,
                      resultUnit,
                      displayUnit,
                      mw,
                      storedUnit,
                    );
              if (converted != null) value = converted;
              if (rRefMin != null || rRefMax != null) {
                const cr = convertRange(
                  rRefMin,
                  rRefMax,
                  resultUnit,
                  displayUnit,
                  mw,
                  storedUnit,
                );
                rRefMin = cr.refMin;
                rRefMax = cr.refMax;
              }
            }

            if (conversionUnavailable) {
              value = `${r.value}${resultUnit ? ` ${resultUnit}` : ""}`;
              rRefMin = null;
              rRefMax = null;
            }
            const range = resultReference(
              { refMin: rRefMin, refMax: rRefMax, sourceRecord },
              bioRefMin,
              bioRefMax,
            );
            return {
              id: r.id,
              date: r.date,
              value,
              reportedValue: r.value,
              reportedUnit: resultUnit ?? undefined,
              sourceRecord,
              ...(rRefMin != null ? { refMin: rRefMin } : {}),
              ...(rRefMax != null ? { refMax: rRefMax } : {}),
              outOfRange:
                typeof value === "number" &&
                (range.refMin != null || range.refMax != null)
                  ? isOutOfRange(value, range.refMin, range.refMax)
                  : undefined,
            };
          });
          if (ress.length === 0) return null;
          const latest = ress[ress.length - 1];
          const range = resultReference(latest, bioRefMin, bioRefMax);
          const trend = analyzeTrend(ress, range.refMin, range.refMax);
          return {
            id: b.id,
            ...(conversionUnavailable
              ? {
                  note: disputedTshUnit
                    ? "Reported TSH unit needs verification; original values are shown without conversion. The combined chart and numeric trends are withheld until the source units are verified."
                    : "Chart and numeric trends are unavailable because one or more reported units cannot be converted safely. Original values and units are shown below.",
                }
              : {}),
            ...(displayUnit != null ? { unit: displayUnit } : {}),
            ...(bioRefMin != null ? { refMin: bioRefMin } : {}),
            ...(bioRefMax != null ? { refMax: bioRefMax } : {}),
            ...(b.type !== BiomarkerType.Quantitative ? { type: b.type } : {}),
            results: ress,
            trend,
            latestOutOfRange: latest?.outOfRange,
          };
        })
        .filter((b) => b !== null);
      if (bios.length === 0) return null;
      return { id: catId, biomarkers: bios };
    })
    .filter((c) => c !== null);

  return {
    user: {
      id: profileRow.id,
      name: profileRow.name,
      dateOfBirth: profileRow.dateOfBirth,
      sex: profileRow.sex,
      publicHandle: profileRow.isPublic ? profileRow.publicHandle : null,
    },
    categories: userCategories,
  };
}

export async function deleteUser(authUserId: string): Promise<boolean> {
  const deletedProfiles = await db
    .delete(profiles)
    .where(eq(profiles.authUserId, authUserId))
    .returning({ id: profiles.id });

  await db
    .delete(userPreferences)
    .where(eq(userPreferences.authUserId, authUserId));

  return deletedProfiles.length > 0;
}

export async function isDbEmpty(): Promise<boolean> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(profiles);
  return (row?.count ?? 0) === 0;
}

export async function getUserPreferences(
  authUserId: string,
): Promise<{ unitSystem: UnitSystem }> {
  const [row] = await db
    .select(getTableColumns(userPreferences))
    .from(userPreferences)
    .where(eq(userPreferences.authUserId, authUserId))
    .limit(1);
  return { unitSystem: row?.unitSystem ?? UnitSystem.SI };
}

export async function updateUserPreferences(
  authUserId: string,
  data: { unit_system: UnitSystem },
): Promise<{ unitSystem: UnitSystem }> {
  const [row] = await db
    .insert(userPreferences)
    .values({ authUserId, unitSystem: data.unit_system })
    .onConflictDoUpdate({
      target: userPreferences.authUserId,
      set: { unitSystem: data.unit_system },
    })
    .returning();
  return { unitSystem: row.unitSystem };
}

export async function syncBiomarkers(): Promise<{
  inserted: number;
  updated: number;
  unchanged: number;
  orphans: string[];
}> {
  const { getAllBiomarkers } = await import("./biomarkerRegistry");
  const defs = getAllBiomarkers();

  const catIds = new Set(defs.map((d) => d.category));
  for (const catId of catIds) {
    await db.insert(categories).values({ id: catId }).onConflictDoNothing();
  }

  let inserted = 0;
  let updated = 0;
  let unchanged = 0;

  for (const def of defs) {
    const [existing] = await db
      .select(getTableColumns(biomarkers))
      .from(biomarkers)
      .where(eq(biomarkers.id, def.id))
      .limit(1);

    const values = {
      id: def.id,
      categoryId: def.category,
      unit: def.unit ?? null,
      conventionalUnit: def.conventionalUnit ?? null,
      molecularWeight: def.molecularWeight ?? null,
      refMinM: def.refRanges?.male?.min ?? null,
      refMaxM: def.refRanges?.male?.max ?? null,
      refMinF: def.refRanges?.female?.min ?? null,
      refMaxF: def.refRanges?.female?.max ?? null,
      type:
        def.type === "qualitative"
          ? BiomarkerType.Qualitative
          : BiomarkerType.Quantitative,
    };

    if (!existing) {
      await db.insert(biomarkers).values(values);
      inserted++;
    } else {
      const needsUpdate =
        existing.categoryId !== values.categoryId ||
        existing.unit !== values.unit ||
        existing.conventionalUnit !== values.conventionalUnit ||
        existing.molecularWeight !== values.molecularWeight ||
        existing.refMinM !== values.refMinM ||
        existing.refMaxM !== values.refMaxM ||
        existing.refMinF !== values.refMinF ||
        existing.refMaxF !== values.refMaxF ||
        existing.type !== values.type;

      if (needsUpdate) {
        await db
          .update(biomarkers)
          .set(values)
          .where(eq(biomarkers.id, def.id));
        updated++;
      } else {
        unchanged++;
      }
    }
  }

  const dbBios = await db.select({ id: biomarkers.id }).from(biomarkers);
  const jsonIds = new Set(defs.map((d) => d.id));
  const orphans = dbBios.filter((b) => !jsonIds.has(b.id)).map((b) => b.id);

  return { inserted, updated, unchanged, orphans };
}
