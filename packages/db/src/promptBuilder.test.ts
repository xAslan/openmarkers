import { expect, test } from "bun:test";
import { buildPrompt } from "./promptBuilder";
import { getDateSnapshot } from "./analytics";
import { makeI18n } from "./i18n";
import { Sex, type UserData } from "./types";
const data: UserData = {
  user: { name: "Synthetic person", dateOfBirth: "", sex: Sex.Male },
  categories: [{ id: "synthetic", biomarkers: [
    { id: "one-sided", unit: "mg/L", refMin: 10, refMax: 20, results: [{ date: "2030-01-15", value: 5, refMax: 8 }] },
    { id: "unparsed", unit: "mg/L", refMin: 10, refMax: 20, results: [{ date: "2030-01-15", value: 5, sourceRecord: { referenceRange: "See supplied report" } }] },
    { id: "quarantined", results: [{ date: "2030-01-15", value: "4.5", reportedValue: "4.5", reportedUnit: "disputed unit" }], note: "Unit not confirmed; numeric interpretation unavailable." },
    { id: "no-range", results: [{ date: "2030-01-15", value: 6 }] },
  ] }],
};

test("snapshots classify only numeric values with applicable ranges", () => {
  const snapshot = getDateSnapshot(data.categories, "2030-01-15");
  expect(snapshot.map(row => row.outOfRange)).toEqual([false, undefined, undefined, undefined]);
  expect(snapshot[0].refMin).toBeUndefined();
  expect(snapshot[0].refMax).toBe(8);
  expect(JSON.parse(JSON.stringify(snapshot))[1]).not.toHaveProperty("outOfRange");
});

test("analysis prompts preserve laboratory range precedence and explicitly mark unknown results", () => {
  const prompt = buildPrompt(data, makeI18n("en"), "en");
  expect(prompt).toContain("[in range; laboratory range: max: 8 mg/L]");
  expect(prompt).not.toContain("min: 10");
  expect(prompt).not.toContain("max: 20");
  expect(prompt).toContain("[UNCLASSIFIED; no applicable numeric range]");
  expect(prompt).toContain("Originally supplied laboratory range: See supplied report");
  expect(prompt).toContain("Reported: 4.5 disputed unit");
  expect(prompt).toContain("Unit not confirmed; numeric interpretation unavailable.");
});
