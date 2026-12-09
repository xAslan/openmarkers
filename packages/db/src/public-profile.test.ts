import { expect, test } from "bun:test";

import { publicProfileView } from "./public-profile";
import { Sex, type UserData } from "./types";
test("public profile projection cannot expose private source envelopes or raw audit fields", () => {
  const data = {
    user: {
      id: 42,
      name: "Shared synthetic profile",
      dateOfBirth: "1990-01-01",
      sex: Sex.Male,
    },
    categories: [
      {
        id: "synthetic",
        biomarkers: [
          {
            id: "synthetic",
            unit: "mg/dL",
            results: [
              {
                id: 7,
                date: "2030-01-01",
                value: 5,
                reportedValue: "private raw",
                reportedUnit: "private-unit",
                sourceRecord: {
                  referenceRange: "private-range",
                  original: { patient: "PII sentinel" },
                },
              },
            ],
          },
        ],
      },
    ],
    importDocuments: [{ payload: "PRIVATE DOCUMENT" }],
  } as UserData;
  const result = publicProfileView(data);
  const serialized = JSON.stringify(result);
  expect(result.categories[0].biomarkers[0].results[0].value).toBe(5);
  for (const forbidden of [
    "sourceRecord",
    "reportedValue",
    "reportedUnit",
    "importDocuments",
    "PII sentinel",
    "PRIVATE DOCUMENT",
    "private raw",
  ])
    expect(serialized).not.toContain(forbidden);
  expect(result.user.id).toBeUndefined();
  expect(
    data.categories[0].biomarkers[0].results[0].sourceRecord,
  ).toBeDefined();
});
