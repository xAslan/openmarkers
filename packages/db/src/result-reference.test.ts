import { expect, test } from "bun:test";

import { getDateSnapshot } from "./analytics";
import { enrichUserData } from "./enrich";
import { resultReference } from "./result-reference";
import { Sex, type UserData } from "./types";

test("one-sided laboratory bounds never inherit the opposite registry bound", () => {
  expect(resultReference({ refMax: 8 }, 10, 20)).toEqual({
    refMin: undefined,
    refMax: 8,
  });
  expect(resultReference({ refMin: 30 }, 10, 20)).toEqual({
    refMin: 30,
    refMax: undefined,
  });
});
test("a supplied unparsed range suppresses registry reference status", () => {
  expect(
    resultReference({ sourceRecord: { referenceRange: "See report" } }, 10, 20),
  ).toEqual({ refMin: undefined, refMax: undefined });
  expect(resultReference({}, 10, 20)).toEqual({ refMin: 10, refMax: 20 });
});
test("enrichment, snapshots and trend interpretation use the same laboratory range pair", () => {
  const data: UserData = {
    user: { id: 1, name: "Synthetic", dateOfBirth: "", sex: Sex.Male },
    categories: [
      {
        id: "synthetic",
        biomarkers: [
          {
            id: "one-sided",
            refMin: 10,
            refMax: 20,
            results: [{ date: "2030-01-01", value: 5, refMax: 8 }],
          },
          {
            id: "unparsed",
            refMin: 10,
            refMax: 20,
            results: [
              {
                date: "2030-01-01",
                value: 90,
                sourceRecord: {
                  referenceRange: "Conflicting source intervals",
                },
              },
              {
                date: "2030-02-01",
                value: 100,
                sourceRecord: {
                  referenceRange: "Conflicting source intervals",
                },
              },
            ],
          },
        ],
      },
    ],
  };
  enrichUserData(data);
  const [oneSided, unparsed] = data.categories[0].biomarkers;
  expect(oneSided.latestOutOfRange).toBe(false);
  expect(unparsed.results.every((r) => r.outOfRange === undefined)).toBe(true);
  expect(unparsed.latestOutOfRange).toBeUndefined();
  expect(unparsed.trend?.improving).toBeNull();
  expect(unparsed.trend?.trendWarning).toBe(false);
  const snapshot = getDateSnapshot(data.categories, "2030-01-01");
  expect(snapshot[0].refMin).toBeUndefined();
  expect(snapshot[0].outOfRange).toBe(false);
  expect(snapshot[1].refMin).toBeUndefined();
  expect(snapshot[1].refMax).toBeUndefined();
});

test("explicitly cleared or incompatible edited ranges never revert to registry bounds", () => {
  for (const rangeStatus of ["replaced", "unavailable"] as const) {
    const reference = resultReference(
      {
        sourceRecord: {
          referenceRange: "",
          manualEdit: {
            changedAt: "2030-01-01T00:00:00Z",
            fields: ["unit"],
            rangeStatus,
            rangeUnit: "unknown",
          },
        },
      },
      10,
      20,
    );
    expect(reference.refMin).toBeUndefined();
    expect(reference.refMax).toBeUndefined();
  }
});
