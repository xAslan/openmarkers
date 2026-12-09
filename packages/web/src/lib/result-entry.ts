import type { BiomarkerResult } from "../types";

export interface ResultDraft {
  date: string;
  value: string;
  unit: string | null;
}

// Edits use the original report, not the unit-converted chart presentation.
export function resultDraft(
  result: BiomarkerResult,
  displayUnit?: string | null,
): ResultDraft {
  return {
    date: result.date,
    value: result.reportedValue ?? String(result.value),
    unit: result.reportedUnit ?? result.unit ?? displayUnit ?? null,
  };
}

export function resultValuePayload(value: string, unit?: string | null) {
  if (!value.trim()) throw new Error("A result value is required.");
  // Keep thresholds, qualitative results, precision and original spelling intact.
  return { value, unit: unit ?? null };
}

export function manualEntryUnit(
  displayUnit: string | null | undefined,
  catalogMarker?: { unit: string | null },
) {
  if (displayUnit) return { ready: true, unit: displayUnit };
  if (catalogMarker) return { ready: true, unit: catalogMarker.unit };
  return { ready: false, unit: null };
}
