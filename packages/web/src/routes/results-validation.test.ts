import { expect, test } from "bun:test";

import {
  resultCreateSchema,
  resultUpdateSchema,
  batchResultsSchema,
} from "./results";

test("manual mutation routes preserve the same 500-character value and unit limits as reviewed imports", () => {
  const result = {
    biomarker_id: "synthetic",
    value: "v".repeat(500),
    unit: "u".repeat(500),
  };
  expect(
    resultCreateSchema.safeParse({
      profile_id: 1,
      date: "2030-01-15",
      ...result,
    }).success,
  ).toBe(true);
  expect(
    resultUpdateSchema.safeParse({ value: result.value, unit: result.unit })
      .success,
  ).toBe(true);
  expect(
    batchResultsSchema.safeParse({
      profile_id: 1,
      date: "2030-01-15",
      entries: [result],
    }).success,
  ).toBe(true);
  expect(resultUpdateSchema.safeParse({ value: "v".repeat(501) }).success).toBe(
    false,
  );
  expect(resultUpdateSchema.safeParse({ unit: "u".repeat(501) }).success).toBe(
    false,
  );
  expect(resultUpdateSchema.safeParse({ value: Infinity }).success).toBe(false);
});
