import { expect, test } from "bun:test";

import type { Biomarker } from "../types";
import { chartReference, referenceForResult } from "./chart-reference";
const marker: Biomarker = {
  id: "synthetic",
  unit: "mg/dL",
  refMin: 1,
  refMax: 10,
  results: [
    { date: "2024-01-01", value: 4, refMin: 2, refMax: 8 },
    { date: "2024-02-01", value: 5, refMin: 2, refMax: 8 },
  ],
};
test("laboratory bounds override registry bounds in header and band", () => {
  expect(chartReference(marker)).toMatchObject({
    lab: true,
    min: 2,
    max: 8,
    shade: true,
  });
});
test("varying laboratory ranges suppress a misleading shared band", () => {
  expect(
    chartReference({
      ...marker,
      results: [marker.results[0], { ...marker.results[1], refMax: 9 }],
    }).shade,
  ).toBe(false);
});
test("one-sided laboratory ranges never borrow the missing bound from registry", () => {
  expect(
    referenceForResult(marker, { date: "2024-01-01", value: 4, refMax: 8 }),
  ).toMatchObject({ min: undefined, max: 8, lab: true });
});
test("unparsed reported ranges do not masquerade as registry ranges", () => {
  const r = referenceForResult(marker, {
    date: "2024-01-01",
    value: 4,
    sourceRecord: { referenceRange: "See report" },
  });
  expect(r).toMatchObject({
    lab: true,
    min: undefined,
    max: undefined,
    text: "See report",
  });
});
test("registry fallback is explicitly labelled", () => {
  expect(referenceForResult(marker)).toMatchObject({
    label: "Registry reference (fallback)",
    min: 1,
    max: 10,
  });
});
test("imported TSH units show source verification warning without reinterpretation", () => {
  expect(
    chartReference({
      ...marker,
      id: "S-TSH",
      results: [
        {
          date: "2024-01-01",
          value: 0.002,
          reportedUnit: "µIU/L",
          sourceRecord: {},
        },
      ],
    }),
  ).toMatchObject({ imported: true, tshUnitWarning: true });
});

test("unparsed supplied ranges stay labelled laboratory ranges in the chart header", () => {
  expect(
    chartReference({
      ...marker,
      results: [
        {
          date: "2030-01-15",
          value: 6,
          reportedValue: "6",
          reportedUnit: "synthetic-unit",
          sourceRecord: { referenceRange: "Morning: see supplied report" },
        },
      ],
    }),
  ).toMatchObject({
    label: "Laboratory range",
    text: "Morning: see supplied report",
    unit: "synthetic-unit",
    min: undefined,
    max: undefined,
  });
});
test("missing classification does not display a registry range as an applicable fallback", () => {
  expect(
    chartReference({
      ...marker,
      results: [{ date: "2030-01-15", value: "4.5", reportedValue: "4.5" }],
    }),
  ).toMatchObject({
    label: "Reference range unavailable",
    min: undefined,
    max: undefined,
    text: "",
  });
});

test("whitespace-only source ranges are not treated as supplied laboratory ranges", () => {
  expect(
    referenceForResult(marker, {
      date: "2030-01-15",
      value: 5,
      outOfRange: false,
      sourceRecord: { referenceRange: "   " },
    }),
  ).toMatchObject({
    lab: false,
    label: "Registry reference (fallback)",
    min: 1,
    max: 10,
  });
});

test("manual unit edits keep adjusted and immutable original ranges distinct", () => {
  const sourceRecord = {
    unit: "original-unit",
    referenceRange: "1 - 8",
    manualEdit: {
      changedAt: "2030-01-15T00:00:00Z",
      fields: ["unit"],
      rangeStatus: "converted" as const,
      rangeUnit: "new-unit",
      referenceRange: "10 - 80",
    },
  };
  expect(
    referenceForResult(marker, {
      date: "2030-01-15",
      value: 50,
      refMin: 10,
      refMax: 80,
      reportedUnit: "new-unit",
      sourceRecord,
    }),
  ).toMatchObject({
    label: "Manually adjusted range",
    text: "10 - 80",
    unit: "new-unit",
  });
  expect(
    referenceForResult(marker, {
      date: "2030-01-15",
      value: 50,
      sourceRecord: {
        ...sourceRecord,
        manualEdit: { ...sourceRecord.manualEdit, rangeStatus: "unavailable" },
      },
    }),
  ).toMatchObject({
    min: undefined,
    max: undefined,
    text: "",
    label: "Reference range unavailable after manual edit",
  });
});

test("a previous manual entry is not imported laboratory evidence", () => {
  const sourceRecord = {
    kind: "manual-baseline" as const,
    value: "4",
    unit: "mg/L",
    referenceRange: "1 - 8",
    manualEdit: {
      changedAt: "2030-01-15T00:00:00Z",
      fields: ["value"],
      rangeStatus: "retained" as const,
      rangeUnit: "mg/L",
    },
  };
  const reference = chartReference({
    ...marker,
    results: [
      { date: "2030-01-15", value: 5, refMin: 1, refMax: 8, sourceRecord },
    ],
  });
  expect(reference).toMatchObject({
    imported: false,
    label: "Previous manual-entry range",
    text: "1 - 8",
    unit: "mg/L",
  });
});
