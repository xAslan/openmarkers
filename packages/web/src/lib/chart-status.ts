// Missing applicable bounds, qualitative values and quarantined series are not normal results.
export function numericRangeStatus(value: unknown, outOfRange?: boolean): boolean | undefined {
  return typeof value === "number" && Number.isFinite(value) ? outOfRange : undefined;
}
