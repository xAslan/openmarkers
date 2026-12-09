import { expect, test } from "bun:test";
import { numericRangeStatus } from "./chart-status";

test("unknown laboratory bounds and nonnumeric results never receive a normal indicator", () => {
  expect(numericRangeStatus(600, undefined)).toBeUndefined();
  expect(numericRangeStatus("4.5", false)).toBeUndefined();
  expect(numericRangeStatus("<5", false)).toBeUndefined();
  expect(numericRangeStatus("Negative", false)).toBeUndefined();
  expect(numericRangeStatus(Infinity, false)).toBeUndefined();
  expect(numericRangeStatus(600, false)).toBe(false);
  expect(numericRangeStatus(600, true)).toBe(true);
});
