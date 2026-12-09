import { expect, test } from "bun:test";

import { parseImportFile } from "./import-file";

test("provider object arrays and history row arrays use distinct import formats", () => {
  const provider = [
    {
      name: "Synthetic marker",
      date: "2030-01-15",
      value: "600",
      unit: "mg/L",
    },
  ];
  const history = [
    ["Synthetic marker", "mg/L", "2030-01-15", "600", "100 - 900"],
  ];
  expect(parseImportFile(JSON.stringify(provider), "records.json")).toEqual({
    format: "provider",
    input: provider,
  });
  expect(parseImportFile(JSON.stringify(history), "history.json")).toEqual({
    format: "history",
    input: history,
  });
});

test("native exports and CSV retain their original payloads", () => {
  const native = { user: { name: "Synthetic owner" }, categories: [] };
  expect(parseImportFile(JSON.stringify(native), "export.json")).toEqual({
    format: "native",
    input: native,
  });
  const csv =
    "biomarker,unit,date,value,reference range\nSynthetic,mg/L,2030-01-15,600,100 - 900";
  expect(parseImportFile(csv, "results.CSV")).toEqual({
    format: "csv",
    input: csv,
  });
});

test("mixed row structures and primitive JSON are rejected before preview", () => {
  expect(() => parseImportFile("[{}, []]", "mixed.json")).toThrow(
    "consistently",
  );
  expect(() => parseImportFile("[null]", "invalid.json")).toThrow(
    "consistently",
  );
  expect(() => parseImportFile("42", "invalid.json")).toThrow("Choose");
  expect(() => parseImportFile("null", "invalid.json")).toThrow("Choose");
});
