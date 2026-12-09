import type { Biomarker } from "../types";

// Missing applicable bounds, qualitative values and quarantined series are not normal results.
export function numericRangeStatus(value: unknown, outOfRange?: boolean): boolean | undefined {
  return typeof value === "number" && Number.isFinite(value) ? outOfRange : undefined;
}


export function classificationSummary(markers: Biomarker[]) {
  let flaggedCount = 0;
  let unknownCount = 0;
  for (const marker of markers) {
    const latest = marker.results.at(-1);
    const status = numericRangeStatus(latest?.value, latest?.outOfRange);
    if (status === true) flaggedCount++;
    if (status == null) unknownCount++;
  }
  return { flaggedCount, unknownCount, complete: markers.length > 0 && unknownCount === 0 };
}
