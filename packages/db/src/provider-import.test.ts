import { expect, test } from "bun:test";

import { previewImport } from "./import-preview";
import { parseProviderRange } from "./provider-import";
import { convert } from "./units";
const observation = {
  display: "Hemoglobin",
  codeSystem: "http://loinc.org",
  code: "718-7",
  effective: "2030-04-12",
  value: "14.2 g/dL",
  referenceRange: ">= 12 g/dL, <= 16 g/dL",
  source: "Synthetic provider",
  sourceRecordId: "synthetic-1",
};

test("provider observations preserve exact originals, identifiers and source without inventing a laboratory", () => {
  const p = previewImport([observation], "provider");
  expect(p.errors).toEqual([]);
  expect(p.rows[0]).toMatchObject({
    value: "14.2",
    unit: "g/dL",
    date: "2030-04-12",
    refMin: 12,
    refMax: 16,
    laboratory: "",
    source: "Synthetic provider",
    sourceRecordId: "synthetic-1",
    code: "718-7",
    original: observation,
  });
});
test("strict grouped thousands become chart numbers while original reported text is retained", () => {
  const raw = {
    ...observation,
    display: "White blood cell count",
    code: "6690-2",
    value: "1,234 {cells}/uL",
    referenceRange: ">= 1,000 {cells}/uL, <= 9,000 {cells}/uL",
  };
  const p = previewImport([raw], "provider");
  expect(p.errors).toEqual([]);
  expect(p.rows[0]).toMatchObject({
    value: "1234",
    unit: "{cells}/uL",
    refMin: 1000,
    refMax: 9000,
    original: raw,
  });
  expect(p.warnings.some((w) => w.message.includes("Thousands"))).toBe(true);
  expect(
    previewImport([{ ...raw, value: "1,23 {cells}/uL" }], "provider").errors
      .length,
  ).toBeGreaterThan(0);
});
test("thresholds, qualitative values and local collection date are preserved", () => {
  const threshold = previewImport(
    [
      {
        ...observation,
        value: "<5 g/dL",
        effective: "2030-04-12T23:30:00-05:00",
      },
    ],
    "provider",
  );
  expect(threshold.errors).toEqual([]);
  expect(threshold.rows[0].value).toBe("<5");
  expect(threshold.rows[0].date).toBe("2030-04-12");
  const qualitative = previewImport(
    [
      {
        display: "Urine Protein",
        effective: "2030-04-12",
        value: "Negative",
        source: "Synthetic",
      },
    ],
    "provider",
  );
  expect(qualitative.errors).toEqual([]);
  expect(qualitative.rows[0].value).toBe("Negative");
});
test("inclusive ranges require matching units and do not reinterpret exclusive bounds", () => {
  expect(parseProviderRange(">= 3 mg/dL", "mg/dL")).toEqual({ min: 3 });
  expect(parseProviderRange("<= 5 mg/dL", "mg/dL")).toEqual({ max: 5 });
  expect(parseProviderRange("3 - 5 mg/dL", "mg/dL")).toEqual({
    min: 3,
    max: 5,
  });
  expect(parseProviderRange("<= 5 mmol/L", "mg/dL").error).toContain("differs");
  expect(parseProviderRange("<5 mg/dL", "mg/dL").warning).toContain("verbatim");
});
test("unknown and contradictory codes or unrecognized markers are reviewable errors, not guessed equivalences", () => {
  expect(
    previewImport([{ ...observation, display: "Hematocrit" }], "provider")
      .errors[0].message,
  ).toContain("different biomarkers");
  const unknown = previewImport(
    [
      {
        ...observation,
        display: "Unrecognized source observation",
        code: "unknown",
      },
    ],
    "provider",
  );
  expect(unknown.rows[0].original).toEqual({
    ...observation,
    display: "Unrecognized source observation",
    code: "unknown",
  });
  expect(unknown.errors.some((e) => e.message.includes("Unmatched"))).toBe(
    true,
  );
  expect(
    previewImport([{ ...observation, effective: "2030-02-30" }], "provider")
      .errors.length,
  ).toBeGreaterThan(0);
});
test("UCUM spellings retain exact dimensions without changing stored unit strings", () => {
  expect(convert(1, "K/uL", "×10⁹/l")).toBe(1);
  expect(convert(1, "10*3/uL", "×10⁹/l")).toBe(1);
  expect(convert(1000, "{cells}/uL", "×10⁹/l")).toBe(1);
  expect(convert(1, "u[IU]/mL", "µIU/ml")).toBe(1);
  expect(convert(1, "m[IU]/mL", "µIU/ml")).toBe(1000);
  expect(convert(1, "m[IU]/L", "µIU/ml")).toBe(1);
  expect(convert(1, "[IU]/mL", "IU/ml")).toBe(1);
  expect(convert(60, "mL/min/1.73.m2", "ml/s/1.73m²")).toBe(1);
});

test("redundant agreeing ranges are usable; conflicting assertions stay verbatim with no chosen bounds", () => {
  expect(
    parseProviderRange(">= 100 K/uL, <= 400 K/uL, 100 - 400 K/uL", "K/uL"),
  ).toEqual({ min: 100, max: 400 });
  const conflict = parseProviderRange(
    ">= 100 K/uL, <= 400 K/uL, 110 - 410 K/uL",
    "K/uL",
  );
  expect(conflict.warning).toContain("disagree");
  expect(conflict.min).toBeUndefined();
  expect(conflict.max).toBeUndefined();
  expect(parseProviderRange(">= 1 (calc), <= 2.5 (calc)", "")).toEqual({
    min: 1,
    max: 2.5,
  });
});
test("differential names resolve absolute versus percent only through compatible units", () => {
  const p = previewImport(
    [
      { display: "Neutrophils", effective: "2030-06-01", value: "40 %" },
      { display: "Neutrophils", effective: "2030-07-01", value: "2 K/uL" },
    ],
    "provider",
  );
  expect(p.errors).toEqual([]);
  expect(p.rows.map((r) => r.biomarkerId)).toEqual(["B-neu", "B-NEabs"]);
});

test("provider count, mass concentration and international-unit spellings scale exactly", () => {
  expect(convert(4.5, "M/uL", "×10¹²/l")).toBe(4.5);
  expect(convert(2, "ug/mL", "µg/dL")).toBe(200);
  expect(convert(200, "µg/dL", "ug/mL")).toBe(2);
  expect(convert(3, "m[IU]/mL", "IU/l")).toBe(3);
  const p = previewImport(
    [{ display: "PSA, Total", effective: "2030-01-15", value: "2 ng/mL" }],
    "provider",
  );
  expect(p.errors).toEqual([]);
  expect(p.rows[0].biomarkerId).toBe("S-PSA");
});

test("distinct source-coded Omega-3 observations never collapse into the generic marker", () => {
  const input = ["90908-5", "90911-9"].map((code) => ({
    display: "Omega-3%",
    codeSystem: "http://loinc.org",
    code,
    effective: "2030-08-01",
    value: "3 %",
    source: "Synthetic provider",
  }));
  const p = previewImport(input, "provider");
  expect(p.errors).toEqual([]);
  expect(p.rows.map((r) => r.biomarkerId)).toEqual([
    "P-OMEGA3-90908",
    "P-OMEGA3-90911",
  ]);
  expect(
    p.rows.map((r) => (r.original as (typeof input)[number]).code),
  ).toEqual(["90908-5", "90911-9"]);
});

test("ratio and titer strings are never truncated to an apparent numeric measurement", () => {
  for (const value of [
    "1:80",
    "4.5:1",
    "1/80",
    "4.5 : 1",
    "1 : 80 speckled",
    "1:80 speckled",
    "1 / 160 homogeneous",
    "1/160 homogeneous",
  ]) {
    const p = previewImport(
      [{ display: "ANA", effective: "2030-01-01", value }],
      "provider",
    );
    expect(p.errors).toEqual([]);
    expect(p.rows[0].value).toBe(value);
    expect(p.rows[0].unit).toBe("");
    expect(p.warnings.some((w) => w.message.includes("no scalar"))).toBe(true);
  }
});
test("UTC and timezone-free timestamps require date confirmation rather than assuming collection timezone", () => {
  const utc = previewImport(
    [{ ...observation, effective: "2030-01-01T00:30:00Z" }],
    "provider",
  );
  expect(utc.rows[0].date).toBe("2030-01-01");
  expect(
    utc.warnings.some(
      (w) => w.message.includes("UTC") && w.message.includes("Confirm"),
    ),
  ).toBe(true);
  const unspecified = previewImport(
    [{ ...observation, effective: "2030-01-01T00:30:00" }],
    "provider",
  );
  expect(
    unspecified.warnings.some(
      (w) => w.message.includes("no timezone") && w.message.includes("confirm"),
    ),
  ).toBe(true);
});

test("count units beginning with a slash remain numeric measurements", () => {
  const original = {
    display: "NRBC %",
    effective: "2030-01-01",
    value: "0 /100 WBC",
  };
  const p = previewImport([original], "provider");
  expect(p.errors).toEqual([]);
  expect(p.rows[0].biomarkerId).toBe("P-NRBC");
  expect(p.rows[0].value).toBe("0");
  expect(p.rows[0].unit).toBe("/100 WBC");
  expect(p.rows[0].original).toEqual(original);
  expect(p.warnings.some((w) => w.message.includes("no scalar"))).toBe(false);
});
