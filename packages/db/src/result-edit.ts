import { convert, normalizeUnit } from "./units";

export type StoredMeasurement = {
  date: string;
  value: string;
  unit: string | null;
  refMin: number | null;
  refMax: number | null;
  sourceRecord: string | null;
};
export type MeasurementEdit = Partial<{
  date: string;
  value: string | number;
  unit: string | null;
  ref_min: number | null;
  ref_max: number | null;
}>;
export type ManualEdit = {
  changedAt: string;
  fields: string[];
  rangeStatus: "retained" | "converted" | "replaced" | "unavailable";
  rangeUnit: string | null;
  referenceRange?: string;
};
const rangeText = (min: number | null, max: number | null) =>
  [min != null ? `>= ${min}` : "", max != null ? `<= ${max}` : ""]
    .filter(Boolean)
    .join(", ");

/** Preserve immutable source evidence while annotating intentional changes to the current measurement. */
export function prepareMeasurementEdit(
  existing: StoredMeasurement,
  edit: MeasurementEdit,
  marker: { unit: string | null; molecularWeight?: number | null; id: string },
  changedAt = new Date().toISOString(),
) {
  const updates: Partial<StoredMeasurement> = {};
  const oldUnit = existing.unit ?? marker.unit;
  const newUnit =
    edit.unit === undefined ? oldUnit : (edit.unit ?? marker.unit);
  const unitChanged =
    normalizeUnit(oldUnit ?? "") !== normalizeUnit(newUnit ?? "");
  if (edit.date !== undefined && edit.date !== existing.date)
    updates.date = edit.date;
  if (edit.value !== undefined && String(edit.value) !== existing.value)
    updates.value = String(edit.value);
  if (unitChanged) updates.unit = edit.unit!;
  if (edit.ref_min !== undefined && edit.ref_min !== existing.refMin)
    updates.refMin = edit.ref_min;
  if (edit.ref_max !== undefined && edit.ref_max !== existing.refMax)
    updates.refMax = edit.ref_max;
  const fields = Object.keys(updates);
  if (!fields.length) return updates;
  const source = existing.sourceRecord
    ? JSON.parse(existing.sourceRecord)
    : {
        kind: "manual-baseline",
        name: marker.id,
        date: existing.date,
        value: existing.value,
        unit: oldUnit ?? "",
        referenceRange: rangeText(existing.refMin, existing.refMax),
        laboratory: "",
        method: "",
        original: {
          date: existing.date,
          value: existing.value,
          unit: oldUnit,
          refMin: existing.refMin,
          refMax: existing.refMax,
        },
      };
  if (!source || typeof source !== "object" || Array.isArray(source))
    throw new Error(
      "Invalid original source record; manual edit was not applied",
    );
  const previousVerification = source.verification;
  const boundsEdited = fields.includes("refMin") || fields.includes("refMax");
  let rangeStatus: ManualEdit["rangeStatus"] =
    source.manualEdit?.rangeStatus ?? "retained";
  if (boundsEdited) rangeStatus = "replaced";
  if (unitChanged) {
    const convertible =
      !!oldUnit &&
      !!newUnit &&
      convert(1, oldUnit, newUnit, marker.molecularWeight, marker.unit) != null;
    for (const key of ["refMin", "refMax"] as const) {
      // Unchanged bounds automatically sent by an editor still belong to the old unit.
      if (updates[key] !== undefined) continue;
      updates[key] =
        convertible && existing[key] != null
          ? convert(
              existing[key],
              oldUnit!,
              newUnit!,
              marker.molecularWeight,
              marker.unit,
            )
          : null;
    }
    rangeStatus = boundsEdited
      ? "replaced"
      : convertible
        ? "converted"
        : "unavailable";
  }
  const finalMin =
    updates.refMin !== undefined ? updates.refMin : existing.refMin;
  const finalMax =
    updates.refMax !== undefined ? updates.refMax : existing.refMax;
  const manualEdit: ManualEdit = {
    changedAt,
    fields,
    rangeStatus,
    rangeUnit: newUnit,
    ...(rangeStatus !== "retained"
      ? { referenceRange: rangeText(finalMin, finalMax) }
      : {}),
  };
  delete source.verification;
  source.manualEdits = [
    ...(Array.isArray(source.manualEdits) ? source.manualEdits : []),
    {
      ...manualEdit,
      previous: {
        date: existing.date,
        value: existing.value,
        unit: oldUnit,
        refMin: existing.refMin,
        refMax: existing.refMax,
      },
      ...(previousVerification ? { previousVerification } : {}),
    },
  ];
  source.manualEdit = manualEdit;
  updates.sourceRecord = JSON.stringify(source);
  return updates;
}
