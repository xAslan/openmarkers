import type { Biomarker, BiomarkerResult } from "../types";

export function referenceForResult(
  marker: Biomarker,
  result?: BiomarkerResult,
) {
  const manual = result?.sourceRecord?.manualEdit;
  const manualBaseline = result?.sourceRecord?.kind === "manual-baseline";
  const rangeUnavailable = manual?.rangeStatus === "unavailable";
  const adjusted =
    manual?.rangeStatus === "converted" || manual?.rangeStatus === "replaced";
  const lab =
    result?.refMin != null ||
    result?.refMax != null ||
    !!result?.sourceRecord?.referenceRange?.trim();
  // An unavailable backend classification must not acquire a normal-looking registry band.
  const registryAvailable = !result || result.outOfRange != null;
  const min = rangeUnavailable
    ? undefined
    : lab
      ? result?.refMin
      : registryAvailable
        ? marker.refMin
        : undefined;
  const max = rangeUnavailable
    ? undefined
    : lab
      ? result?.refMax
      : registryAvailable
        ? marker.refMax
        : undefined;
  const numericText = [
    min != null ? `Min ${min}` : "",
    max != null ? `Max ${max}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const reported = rangeUnavailable
    ? undefined
    : adjusted
      ? manual?.referenceRange?.trim()
      : result?.sourceRecord?.referenceRange?.trim();
  return {
    lab,
    min,
    max,
    label: rangeUnavailable
      ? "Reference range unavailable after manual edit"
      : adjusted
        ? "Manually adjusted range"
        : manualBaseline
          ? "Previous manual-entry range"
          : lab
            ? "Laboratory range"
            : registryAvailable
              ? "Registry reference (fallback)"
              : "Reference range unavailable",
    text: reported || numericText,
    unit: reported
      ? adjusted
        ? manual?.rangeUnit
        : (result?.sourceRecord?.unit ?? result?.reportedUnit ?? marker.unit)
      : marker.unit,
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
  const imported = marker.results.some(
    (r) => !!r.sourceRecord && r.sourceRecord.kind !== "manual-baseline",
  );
  const tshUnitWarning =
    marker.id === "S-TSH" &&
    marker.results.some(
      (r) =>
        !!r.sourceRecord && /[µμu]iu\/l$/i.test(r.reportedUnit?.trim() ?? ""),
    );
  return { ...reference, shade, anyLab, imported, tshUnitWarning };
}
