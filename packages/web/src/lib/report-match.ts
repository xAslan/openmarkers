import type { BiomarkerResult } from "../types";

export function reportMatchSummary(results: BiomarkerResult[]) {
  const matched = results.filter(
    (result) =>
      result.sourceRecord?.kind !== "manual-baseline" &&
      result.sourceRecord?.verification?.status === "matched-report",
  );
  return {
    allMatched: results.length > 0 && matched.length === results.length,
    matchedCount: matched.length,
    totalCount: results.length,
    sourceNames: [
      ...new Set(
        matched.map((result) => result.sourceRecord!.verification!.sourceName),
      ),
    ],
  };
}
