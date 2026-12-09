import { afterEach, expect, test } from "bun:test";

import { api } from "./api";
import {
  resultDraft,
  resultValuePayload,
  manualEntryUnit,
} from "./result-entry";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("saving only the date preserves a converted result's reported value and unit", async () => {
  const stored = { date: "2024-01-01", value: "500", unit: "ng/dL" };
  const draft = resultDraft(
    {
      id: 1,
      date: stored.date,
      value: 17.34,
      reportedValue: stored.value,
      reportedUnit: stored.unit,
    },
    "nmol/l",
  );
  draft.date = "2024-01-02";
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    Object.assign(stored, JSON.parse(String(init?.body)));
    return Response.json({ id: 1, ...stored });
  }) as typeof fetch;
  await api.updateResult(1, {
    date: draft.date,
    ...resultValuePayload(draft.value, draft.unit),
  });
  expect(stored).toEqual({ date: "2024-01-02", value: "500", unit: "ng/dL" });
});

test("editing thresholds preserves the original comparator, precision and unit", () => {
  const draft = resultDraft(
    {
      date: "2024-01-01",
      value: "<0.17",
      reportedValue: "<5.00",
      reportedUnit: "ng/dL",
    },
    "nmol/l",
  );
  expect(resultValuePayload(draft.value, draft.unit)).toEqual({
    value: "<5.00",
    unit: "ng/dL",
  });
  expect(resultValuePayload(">90", "mL/min/1.73m²")).toEqual({
    value: ">90",
    unit: "mL/min/1.73m²",
  });
});

test("new results and lab visits submit the exact unit shown beside the input", async () => {
  const requests: unknown[] = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ inserted: 1 });
  }) as typeof fetch;
  await api.addResult({
    profile_id: 1,
    biomarker_id: "synthetic",
    date: "2024-01-01",
    ...resultValuePayload("500.0", "ng/dL"),
  });
  await api.batchResults({
    profile_id: 1,
    date: "2024-01-01",
    entries: [
      { biomarker_id: "synthetic", ...resultValuePayload("<5", "nmol/l") },
    ],
  });
  expect(requests).toEqual([
    {
      profile_id: 1,
      biomarker_id: "synthetic",
      date: "2024-01-01",
      value: "500.0",
      unit: "ng/dL",
    },
    {
      profile_id: 1,
      date: "2024-01-01",
      entries: [{ biomarker_id: "synthetic", value: "<5", unit: "nmol/l" }],
    },
  ]);
});

test("qualitative text remains verbatim and blank entries cannot become zero", () => {
  expect(resultValuePayload("Not detected", null)).toEqual({
    value: "Not detected",
    unit: null,
  });
  expect(() => resultValuePayload("   ", "mg/dL")).toThrow("required");
});

test("new results cannot silently default to a unit when converted charts omit it", () => {
  expect(manualEntryUnit(undefined)).toEqual({ ready: false, unit: null });
  expect(manualEntryUnit(undefined, { unit: "ng/dL" })).toEqual({
    ready: true,
    unit: "ng/dL",
  });
  expect(manualEntryUnit(undefined, { unit: null })).toEqual({
    ready: true,
    unit: null,
  });
  expect(manualEntryUnit("nmol/L", { unit: "ng/dL" })).toEqual({
    ready: true,
    unit: "nmol/L",
  });
});
