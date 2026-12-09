import { describe, expect, test } from "bun:test";

import { parseCsv, previewImport, sameResult } from "./import-preview";
const row = ["Testosterone", "ng/dL", "2030-01-15", "600", "250 - 1100"];
describe("reviewed laboratory import", () => {
  test("preserves original history values, units, collection dates and ranges", () => {
    const p = previewImport([row], "history");
    expect(p.errors).toEqual([]);
    expect(p.rows[0]).toMatchObject({
      biomarkerId: "S-TESTO",
      value: "600",
      unit: "ng/dL",
      date: "2030-01-15",
      refMin: 250,
      refMax: 1100,
      original: row,
    });
  });
  test("preserves thresholds and qualitative values without coercion", () => {
    for (const value of ["<5", ">90", "Not detected"]) {
      const p = previewImport([[...row.slice(0, 3), value, row[4]]], "history");
      expect(p.rows[0].value).toBe(value);
      expect(p.warnings.length).toBe(1);
    }
  });
  test("rejects impossible collection dates", () => {
    expect(
      previewImport([[row[0], row[1], "2024-02-30", row[3], row[4]]], "history")
        .errors.length,
    ).toBe(1);
  });
  test("unknown names and unsupported units require review", () => {
    expect(
      previewImport([["mystery", ...row.slice(1)]], "history").errors[0]
        .message,
    ).toContain("Unmatched");
    expect(
      previewImport([[row[0], "bananas", ...row.slice(2)]], "history").errors[0]
        .message,
    ).toContain("Unsupported unit");
  });
  test("explicit mappings identify canonical biomarkers without changing originals", () => {
    const p = previewImport([["Total T", ...row.slice(1)]], "history", {
      "Total T": "S-TESTO",
    });
    expect(p.errors).toEqual([]);
    expect(p.rows[0].name).toBe("Total T");
  });
  test("CSV handles quoted commas, escaped quotes and multiline cells", () => {
    expect(parseCsv('a,"b,c","d""e"\r\n1,"two\nlines",3')).toEqual([
      ["a", "b,c", 'd"e'],
      ["1", "two\nlines", "3"],
    ]);
    expect(() => parseCsv('a,"broken')).toThrow();
    expect(() => parseCsv('a,"x"junk')).toThrow();
  });
  test("CSV retains laboratory and method", () => {
    const p = previewImport(
      "biomarker,unit,date,value,reference range,laboratory,method\nTestosterone,ng/dL,2030-01-15,517,250 - 1100,Lab A,LC-MS",
      "csv",
    );
    expect(p.errors).toEqual([]);
    expect(p.rows[0].laboratory).toBe("Lab A");
    expect(p.rows[0].method).toBe("LC-MS");
  });
  test("inverted ranges fail and unparsed ranges remain verbatim", () => {
    expect(
      previewImport([[...row.slice(0, 4), "1100 - 250"]], "history").errors
        .length,
    ).toBe(1);
    const p = previewImport([[...row.slice(0, 4), "See note"]], "history");
    expect(p.rows[0].referenceRange).toBe("See note");
    expect(p.warnings.length).toBe(1);
  });
  test("different laboratories or reference ranges are conflicts, not duplicates", () => {
    const r = previewImport([row], "history").rows[0];
    expect(sameResult(r, { ...r })).toBe(true);
    expect(sameResult(r, { ...r, laboratory: "Other" })).toBe(false);
    expect(sameResult(r, { ...r, referenceRange: "Other" })).toBe(false);
  });
  test("native JSON keeps per-result units and bounds", () => {
    const p = previewImport(
      {
        user: { name: "Synthetic" },
        categories: [
          {
            id: "endocrinology",
            biomarkers: [
              {
                id: "S-TESTO",
                unit: "nmol/l",
                results: [
                  {
                    date: "2030-01-15",
                    value: 600,
                    unit: "ng/dL",
                    refMin: 250,
                    refMax: 1100,
                  },
                ],
              },
            ],
          },
        ],
      },
      "native",
    );
    expect(p.errors).toEqual([]);
    expect(p.rows[0]).toMatchObject({
      value: "600",
      unit: "ng/dL",
      refMin: 250,
    });
  });
});

test("native import preserves provenance while canonical ID wins over the original name", () => {
  const sourceRecord = {
    name: "Original lab name",
    unit: "ng/dL",
    date: "2024-01-01",
    value: "500",
    referenceRange: "See note",
    laboratory: "Synthetic lab",
    method: "Synthetic method",
    original: ["opaque", "record"],
  };
  const preview = previewImport(
    {
      user: { name: "Synthetic" },
      categories: [
        {
          id: "endocrinology",
          biomarkers: [
            {
              id: "S-TESTO",
              unit: "ng/dL",
              results: [{ date: "2024-01-01", value: "500", sourceRecord }],
            },
          ],
        },
      ],
    },
    "native",
  );
  expect(preview.errors).toEqual([]);
  expect(preview.rows[0]).toMatchObject({
    name: "Original lab name",
    biomarkerId: "S-TESTO",
    laboratory: "Synthetic lab",
    method: "Synthetic method",
    referenceRange: "See note",
    sourceRecord,
  });
});
test("native nonfinite values and overflowing numeric strings are rejected", () => {
  const native = {
    user: { name: "Synthetic" },
    categories: [
      {
        id: "endocrinology",
        biomarkers: [
          {
            id: "S-TESTO",
            unit: "ng/dL",
            results: [{ date: "2024-01-01", value: Infinity }],
          },
        ],
      },
    ],
  };
  expect(previewImport(native, "native").errors.length).toBeGreaterThan(0);
  expect(
    previewImport(
      [["Testosterone", "ng/dL", "2024-01-01", "1e309", ""]],
      "history",
    ).errors[0].message,
  ).toContain("finite");
});

test("long accepted reported values survive native export/import validation", () => {
  const value = "Qualitative observation ".repeat(15);
  const preview = previewImport(
    {
      user: { name: "Synthetic" },
      categories: [
        {
          id: "endocrinology",
          biomarkers: [
            {
              id: "S-TESTO",
              unit: "ng/dL",
              results: [{ date: "2024-01-01", value }],
            },
          ],
        },
      ],
    },
    "native",
  );
  expect(preview.errors).toEqual([]);
  expect(preview.rows[0].value).toBe(value);
});
