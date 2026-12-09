import type { Biomarker, BiomarkerResult } from "../types";

export function referenceForResult(
  marker: Biomarker,
  result?: BiomarkerResult,
) {
  const lab =
    result?.refMin != null ||
    result?.refMax != null ||
    !!result?.sourceRecord?.referenceRange;
  // An unavailable backend classification must not acquire a normal-looking registry band.
  const registryAvailable = !result || result.outOfRange != null;
  const min = lab ? result?.refMin : registryAvailable ? marker.refMin : undefined;
  const max = lab ? result?.refMax : registryAvailable ? marker.refMax : undefined;
  const numericText = [
    min != null ? `Min ${min}` : "",
    max != null ? `Max ${max}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const reported = result?.sourceRecord?.referenceRange;
  return {
    lab,
    min,
    max,
    label: lab ? "Laboratory range" : registryAvailable ? "Registry reference (fallback)" : "Reference range unavailable",
    text: reported || numericText,
    unit: reported ? (result?.reportedUnit ?? marker.unit) : marker.unit,
  };
}

export function chartReference(marker: Biomarker) {
  const latest = marker.results[marker.results.length - 1];
  const reference = referenceForResult(marker, latest);
  const anyLab = marker.results.some((r) => referenceForResult(marker, r).lab);
  // A single full-width band is honest only when every collection has the same range.
  const commonLabRange =
    anyLab &&
    marker.results.every((r) => {
      const ref = referenceForResult(marker, r);
      return ref.lab && ref.min === reference.min && ref.max === reference.max;
    });
  const shade = !anyLab || commonLabRange;
  const imported = marker.results.some((r) => !!r.sourceRecord);
  const tshUnitWarning =
    marker.id === "S-TSH" &&
    marker.results.some(
      (r) =>
        !!r.sourceRecord && /[µμu]iu\/l$/i.test(r.reportedUnit?.trim() ?? ""),
    );
  return { ...reference, shade, anyLab, imported, tshUnitWarning };
}
