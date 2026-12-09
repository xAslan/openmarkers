import { expect, test } from "bun:test";
import { classificationSummary, numericRangeStatus } from "./chart-status";

test("unknown laboratory bounds and nonnumeric results never receive a normal indicator", () => {
  expect(numericRangeStatus(600, undefined)).toBeUndefined();
  expect(numericRangeStatus("4.5", false)).toBeUndefined();
  expect(numericRangeStatus("<5", false)).toBeUndefined();
  expect(numericRangeStatus("Negative", false)).toBeUndefined();
  expect(numericRangeStatus(Infinity, false)).toBeUndefined();
  expect(numericRangeStatus(600, false)).toBe(false);
  expect(numericRangeStatus(600, true)).toBe(true);
});


test("overview, sidebar and correlated groups retain flags without treating unknown results as normal", () => {
  const normal = { id: "normal", results: [{ date: "2030-01-15", value: 5, outOfRange: false }] };
  const flagged = { id: "flagged", results: [{ date: "2030-01-15", value: 50, outOfRange: true }] };
  const quarantined = { id: "quarantined", results: [{ date: "2030-01-15", value: "4.5" }] };
  expect(classificationSummary([normal])).toEqual({ flaggedCount: 0, unknownCount: 0, complete: true });
  expect(classificationSummary([normal, quarantined])).toEqual({ flaggedCount: 0, unknownCount: 1, complete: false });
  expect(classificationSummary([normal, flagged, quarantined])).toEqual({ flaggedCount: 1, unknownCount: 1, complete: false });
  expect(classificationSummary([]).complete).toBe(false);
  expect(classificationSummary([{ id: "unparsed", refMin: 1, refMax: 10, results: [{ date: "2030-01-15", value: 5 }] }]).complete).toBe(false);
});
