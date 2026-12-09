import { expect, test } from "bun:test";

import type { BiomarkerResult } from "../types";
import { reportMatchSummary } from "./report-match";
const matched: BiomarkerResult = {
  date: "2030-01-15",
  value: "600",
  sourceRecord: {
    verification: {
      status: "matched-report",
      sourceName: "Synthetic consolidated report",
      note: "Compared with supplied summary only.",
    },
  },
};
test("only a nonempty set of entirely matched results receives a report match label", () => {
  expect(reportMatchSummary([]).allMatched).toBe(false);
  expect(
    reportMatchSummary([{ date: "2030-01-15", value: "600" }]).allMatched,
  ).toBe(false);
  expect(reportMatchSummary([matched]).allMatched).toBe(true);
  expect(
    reportMatchSummary([matched, { date: "2030-02-15", value: "601" }])
      .allMatched,
  ).toBe(false);
});
test("report comparison provenance remains visible without claiming clinical validation", () => {
  expect(reportMatchSummary([matched, matched])).toEqual({
    allMatched: true,
    matchedCount: 2,
    totalCount: 2,
    sourceNames: ["Synthetic consolidated report"],
  });
});

test("manual baseline records cannot claim a supplied-report match", () => {
  expect(
    reportMatchSummary([
      {
        ...matched,
        sourceRecord: { ...matched.sourceRecord, kind: "manual-baseline" },
      },
    ]),
  ).toMatchObject({ allMatched: false, matchedCount: 0 });
});
