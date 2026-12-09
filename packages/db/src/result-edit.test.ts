import { expect, test } from "bun:test";

import { prepareMeasurementEdit, type StoredMeasurement } from "./result-edit";
const marker = { id: "S-TESTO", unit: "nmol/l", molecularWeight: 288.42 };
const source = {
  name: "Synthetic",
  date: "2030-01-01",
  value: "500",
  unit: "ng/dL",
  referenceRange: "See source note",
  laboratory: "Synthetic lab",
  method: "Synthetic method",
  original: { sensitive: "original synthetic source" },
  verification: {
    status: "matched-report",
    sourceName: "synthetic.json",
    note: "Matched synthetic source",
  },
};
const stored: StoredMeasurement = {
  date: "2030-01-01",
  value: "500",
  unit: "ng/dL",
  refMin: null,
  refMax: null,
  sourceRecord: JSON.stringify(source),
};

test("no-op updates preserve source verification byte for byte", () => {
  expect(
    prepareMeasurementEdit(
      stored,
      { date: stored.date, value: 500, unit: "NG/DL", ref_min: null },
      marker,
    ),
  ).toEqual({});
});
test("date-only edits retain full original provenance and invalidate only current matched status", () => {
  const updates = prepareMeasurementEdit(
    stored,
    { date: "2030-01-02" },
    marker,
    "2030-02-01T00:00:00.000Z",
  );
  const edited = JSON.parse(updates.sourceRecord!);
  expect(edited.original).toEqual(source.original);
  expect(edited.referenceRange).toBe("See source note");
  expect(edited.laboratory).toBe(source.laboratory);
  expect(edited.method).toBe(source.method);
  expect(edited.verification).toBeUndefined();
  expect(edited.manualEdits[0].previousVerification).toEqual(
    source.verification,
  );
  expect(edited.manualEdit.fields).toEqual(["date"]);
  expect(updates.refMin).toBeUndefined();
});
test("value edits retain unparsed lab ranges and source evidence instead of creating registry fallback", () => {
  const updates = prepareMeasurementEdit(stored, { value: "501" }, marker);
  const edited = JSON.parse(updates.sourceRecord!);
  expect(updates.value).toBe("501");
  expect(edited.value).toBe("500");
  expect(edited.referenceRange).toBe("See source note");
  expect(edited.manualEdit.rangeStatus).toBe("retained");
  expect(edited.verification).toBeUndefined();
});
test("compatible unit edits convert retained numeric bounds; incompatible edits remove them", () => {
  const bounded = { ...stored, refMin: 200, refMax: 1000 };
  const converted = prepareMeasurementEdit(
    bounded,
    { value: "5000", unit: "pg/mL", ref_min: 200, ref_max: 1000 },
    marker,
  );
  expect(converted.refMin).toBe(2000);
  expect(converted.refMax).toBe(10000);
  expect(JSON.parse(converted.sourceRecord!).manualEdit.rangeStatus).toBe(
    "converted",
  );
  const incompatible = prepareMeasurementEdit(
    bounded,
    { unit: "unknown-unit" },
    marker,
  );
  expect(incompatible.refMin).toBeNull();
  expect(incompatible.refMax).toBeNull();
  expect(JSON.parse(incompatible.sourceRecord!).manualEdit.rangeStatus).toBe(
    "unavailable",
  );
  expect(JSON.parse(incompatible.sourceRecord!).referenceRange).toBe(
    source.referenceRange,
  );
});
