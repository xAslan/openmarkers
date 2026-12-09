import {
  isOutOfRange,
  analyzeTrend,
  daysSinceLastTest,
  getRelevantCorrelations,
} from "./analytics";
import { calculatePhenoAge, getMissingPhenoAgeMarkers } from "./bioage";
import { resultReference } from "./result-reference";
import type { UserData } from "./types";

/**
 * Enrich UserData with computed fields (trends, outOfRange, daysSince, correlations, biologicalAge).
 * Pure function — no DB access. Can be used client-side for demo data.
 */
export function enrichUserData(data: UserData): UserData {
  for (const cat of data.categories) {
    for (const bio of cat.biomarkers) {
      for (const r of bio.results) {
        const range = resultReference(r, bio.refMin, bio.refMax);
        r.outOfRange =
          typeof r.value === "number" &&
          (range.refMin != null || range.refMax != null)
            ? isOutOfRange(r.value, range.refMin, range.refMax)
            : undefined;
      }
      const latest = bio.results[bio.results.length - 1];
      const range = resultReference(latest, bio.refMin, bio.refMax);
      bio.trend = analyzeTrend(bio.results, range.refMin, range.refMax);
      bio.latestOutOfRange = latest?.outOfRange;
    }
  }
  data.daysSince = daysSinceLastTest(data.categories);
  data.correlations = getRelevantCorrelations(data.categories);
  const hasDob =
    data.user.dateOfBirth && !isNaN(new Date(data.user.dateOfBirth).getTime());
  data.biologicalAge = {
    results: hasDob
      ? calculatePhenoAge(data.categories, data.user.dateOfBirth)
      : [],
    missingMarkers: getMissingPhenoAgeMarkers(data.categories),
  };
  return data;
}
