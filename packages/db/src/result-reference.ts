import type { BiomarkerResult } from "./types";

/** A laboratory range is a pair: a missing bound never borrows from a registry. */
export function resultReference(
  result:
    | Pick<BiomarkerResult, "refMin" | "refMax" | "sourceRecord">
    | undefined,
  registryMin?: number | null,
  registryMax?: number | null,
) {
  const supplied =
    result?.refMin != null ||
    result?.refMax != null ||
    !!result?.sourceRecord?.referenceRange?.trim() ||
    result?.sourceRecord?.manualEdit?.rangeStatus === "unavailable" ||
    result?.sourceRecord?.manualEdit?.rangeStatus === "replaced";
  return {
    refMin: supplied ? result?.refMin : registryMin,
    refMax: supplied ? result?.refMax : registryMax,
  };
}
