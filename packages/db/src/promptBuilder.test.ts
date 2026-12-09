import { expect, test } from "bun:test";

import { getDateSnapshot } from "./analytics";
import { makeI18n } from "./i18n";
import { buildPrompt } from "./promptBuilder";
import { Sex, type UserData } from "./types";
const data: UserData = {
  user: { name: "Synthetic person", dateOfBirth: "", sex: Sex.Male },
  categories: [
    {
      id: "synthetic",
      biomarkers: [
        {
          id: "one-sided",
          unit: "mg/L",
          refMin: 10,
          refMax: 20,
          results: [{ date: "2030-01-15", value: 5, refMax: 8 }],
        },
        {
          id: "unparsed",
          unit: "mg/L",
          refMin: 10,
          refMax: 20,
          results: [
            {
              date: "2030-01-15",
              value: 5,
              sourceRecord: { referenceRange: "See supplied report" },
            },
          ],
        },
        {
          id: "quarantined",
          results: [
            {
              date: "2030-01-15",
              value: "4.5",
              reportedValue: "4.5",
              reportedUnit: "disputed unit",
            },
          ],
          note: "Unit not confirmed; numeric interpretation unavailable.",
        },
        { id: "no-range", results: [{ date: "2030-01-15", value: 6 }] },
      ],
    },
  ],
};

test("snapshots classify only numeric values with applicable ranges", () => {
  const snapshot = getDateSnapshot(data.categories, "2030-01-15");
  expect(snapshot.map((row) => row.outOfRange)).toEqual([
    false,
    undefined,
    undefined,
    undefined,
  ]);
  expect(snapshot[0].refMin).toBeUndefined();
  expect(snapshot[0].refMax).toBe(8);
  expect(JSON.parse(JSON.stringify(snapshot))[1]).not.toHaveProperty(
    "outOfRange",
  );
});

test("analysis prompts preserve laboratory range precedence and explicitly mark unknown results", () => {
  const prompt = buildPrompt(data, makeI18n("en"), "en");
  expect(prompt).toContain("[in range; laboratory range: max: 8 mg/L]");
  expect(prompt).not.toContain("min: 10");
  expect(prompt).not.toContain("max: 20");
  expect(prompt).toContain("[UNCLASSIFIED; no applicable numeric range]");
  expect(prompt).toContain(
    "Originally supplied laboratory range: See supplied report",
  );
  expect(prompt).toContain("Reported: 4.5 disputed unit");
  expect(prompt).toContain(
    "Unit not confirmed; numeric interpretation unavailable.",
  );
});

test("display-converted thresholds use display units while quarantined strings do not duplicate units", () => {
  const prompt = buildPrompt(
    {
      ...data,
      categories: [
        {
          id: "synthetic",
          biomarkers: [
            {
              id: "threshold",
              unit: "nmol/L",
              results: [
                {
                  date: "2030-01-15",
                  value: "<0.17",
                  reportedValue: "<5",
                  reportedUnit: "ng/dL",
                },
              ],
            },
            {
              id: "quarantined",
              results: [
                {
                  date: "2030-01-15",
                  value: "4.5 disputed-unit",
                  reportedValue: "4.5",
                  reportedUnit: "disputed-unit",
                },
              ],
            },
          ],
        },
      ],
    },
    makeI18n("en"),
    "en",
  );
  expect(prompt).toContain("<0.17 nmol/L [UNCLASSIFIED");
  expect(prompt).not.toContain("<0.17 ng/dL");
  expect(prompt).toContain("Reported: <5 ng/dL");
  expect(prompt).not.toContain("disputed-unit disputed-unit");
});

test("manual baseline and adjusted bounds never claim laboratory extraction", () => {
  const prompt = buildPrompt(
    {
      ...data,
      categories: [
        {
          id: "synthetic",
          biomarkers: [
            {
              id: "manual",
              unit: "mg/L",
              results: [
                {
                  date: "2030-01-15",
                  value: 5,
                  refMin: 2,
                  refMax: 8,
                  sourceRecord: {
                    kind: "manual-baseline",
                    value: "4",
                    unit: "mg/L",
                    referenceRange: "1 - 7",
                    manualEdit: {
                      changedAt: "2030-01-15T00:00:00Z",
                      fields: ["value", "refMin"],
                      rangeStatus: "replaced",
                      rangeUnit: "mg/L",
                      referenceRange: "2 - 8",
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    makeI18n("en"),
    "en",
  );
  expect(prompt).toContain("manually adjusted range: min: 2, max: 8 mg/L");
  expect(prompt).toContain("Previous manual-entry range: 1 - 7 mg/L");
  expect(prompt).toContain("Previous manual entry: 4 mg/L");
  expect(prompt).not.toContain("Original extraction:");
  expect(prompt).not.toContain("Originally supplied laboratory range:");
});

test("unchanged interval text retains its reported unit instead of the display unit", () => {
  const prompt = buildPrompt(
    {
      ...data,
      categories: [
        {
          id: "synthetic",
          biomarkers: [
            {
              id: "interval",
              unit: "nmol/L",
              results: [
                {
                  date: "2030-01-15",
                  value: "5-10",
                  reportedValue: "5-10",
                  reportedUnit: "ng/dL",
                },
              ],
            },
          ],
        },
      ],
    },
    makeI18n("en"),
    "en",
  );
  expect(prompt).toContain("5-10 ng/dL [UNCLASSIFIED");
  expect(prompt).not.toContain("5-10 nmol/L");
});
