import { z } from "zod";

import { getAllBiomarkers } from "./biomarkerRegistry";
import type { ImportRow } from "./import-preview";
import { normalizeUnit } from "./units";

const providerRecord = z
  .object({
    display: z.string().min(1).max(500),
    effective: z.string().max(100),
    value: z.union([z.string().max(500), z.number().finite()]),
    referenceRange: z.string().max(500).nullish(),
    codeSystem: z.string().max(200).nullish(),
    code: z.string().max(200).nullish(),
    sourceRecordId: z
      .union([z.string().max(500), z.number().finite()])
      .nullish(),
    source: z.unknown().optional(),
  })
  .passthrough();

// Deliberately small, verified mapping set. Source definitions and methods:
// https://loinc.org/718-7 https://loinc.org/4544-3 https://loinc.org/6690-2 https://loinc.org/789-8
export const providerLoinc: Record<string, string> = {
  "718-7": "B-HB",
  "4544-3": "B-HCT",
  "6690-2": "B-WBC",
  "789-8": "B-RBC",
};
export const isLoincSystem = (system?: string) =>
  /^(loinc|https?:\/\/loinc\.org\/?|urn:oid:2\.16\.840\.1\.113883\.6\.1)$/i.test(
    system ?? "",
  );
const NUMBER =
  "[+-]?(?:(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";

export function providerRows(input: unknown): ImportRow[] {
  if (!Array.isArray(input))
    throw new Error("Provider JSON must be an array of observation objects");
  return input.map((original) => {
    const parsed = providerRecord.safeParse(original);
    const row: ImportRow = {
      name: "",
      unit: "",
      date: "",
      value: "",
      referenceRange: "",
      laboratory: "",
      method: "",
      original,
      parsingErrors: [],
      parsingWarnings: [],
    };
    if (!parsed.success) {
      row.parsingErrors = parsed.error.issues.map(
        (i) => `Provider ${i.path.join(".")}: ${i.message}`,
      );
      return row;
    }
    const record = parsed.data;
    row.name = record.display;
    row.referenceRange = record.referenceRange ?? "";
    row.code = record.code ?? undefined;
    row.codeSystem = record.codeSystem ?? undefined;
    row.sourceRecordId =
      record.sourceRecordId == null ? undefined : String(record.sourceRecordId);
    row.source = record.source;
    // Keep the literal date component; timezone and collection-date uncertainty are explicit below.
    row.date = record.effective.slice(0, 10);
    if (
      !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(record.effective) ||
      !Number.isFinite(Date.parse(record.effective))
    )
      row.parsingErrors!.push("Invalid provider effective date/date-time");
    if (record.effective.length > 10) {
      row.parsingWarnings!.push(
        /Z$/i.test(record.effective)
          ? "Source timestamp is UTC; the local collection timezone is unknown. Confirm the displayed UTC date against the report. The full timestamp is preserved; no local timezone is assumed."
          : /[+-]\d{2}:\d{2}$/.test(record.effective)
            ? "Date taken from the supplied timestamp offset; confirm it is the laboratory collection date. The full timestamp is preserved."
            : "Source timestamp has no timezone; confirm the collection date and timezone against the report. No timezone is assumed; the full timestamp is preserved.",
      );
    }
    const reported = String(record.value).trim();
    // A slash may introduce a real count unit (for example /100 WBC).
    // Exempt only complete registered units; preserve annotated titers verbatim.
    const slashSuffix = reported.match(new RegExp(`^${NUMBER}\\s*(/.*)$`))?.[1];
    const registeredSlashUnit =
      slashSuffix != null &&
      getAllBiomarkers().some(
        (marker) =>
          marker.unit?.startsWith("/") &&
          normalizeUnit(marker.unit) === normalizeUnit(slashSuffix),
      );
    const ratioOrTiter =
      new RegExp(`^${NUMBER}\\s*:`).test(reported) ||
      (!registeredSlashUnit &&
        new RegExp(`^${NUMBER}\\s*/\\s*${NUMBER}`).test(reported));
    if (ratioOrTiter) {
      row.value = reported;
      row.parsingWarnings!.push(
        "Ratio/titer text retained in full; no scalar numeric interpretation has been made",
      );
      return row;
    }
    const numeric = reported.match(
      new RegExp(
        `^((?:<=|>=|<|>|≤|≥)?\\s*${NUMBER})(?:\\s+(.+)|([A-Za-zµμ%{\\[#×].*))?$`,
      ),
    );
    if (numeric) {
      row.value = numeric[1].replace(/,/g, "").replace(/\s+/g, "");
      row.unit = (numeric[2] ?? numeric[3] ?? "").trim();
      if (numeric[1].includes(","))
        row.parsingWarnings!.push(
          "Thousands separators normalized for charts; the exact reported string remains in the original source",
        );
    } else {
      row.value = reported;
      if (/^[<>≤≥=+\-\d.]/.test(reported))
        row.parsingErrors!.push(
          "Could not safely separate the numeric value and unit",
        );
    }
    return row;
  });
}

/** Parse only inclusive bounds; retain all raw range text regardless of parsing. */
export function parseProviderRange(
  text: string,
  unit: string,
): { min?: number; max?: number; error?: string; warning?: string } {
  if (!text.trim()) return {};
  const sameUnit = (rangeUnit: string) =>
    normalizeUnit(rangeUnit) === normalizeUnit(unit) ||
    ((!unit || unit === "1") && /^\(calc\)$/i.test(rangeUnit.trim()));
  const number = `(${NUMBER})`;
  // Do not split thousands separators. A later repeated interval is a separate assertion.
  const pieces = text.split(/;\s*|,\s*(?=[<>≤≥])|,\s+(?=[+\-\d.])|\s+and\s+/i);
  const result: {
    min?: number;
    max?: number;
    warning?: string;
    error?: string;
  } = {};
  for (const piece of pieces) {
    const pair = piece
      .trim()
      .match(new RegExp(`^${number}\\s*[-–]\\s*${number}(?:\\s+(.+))?$`));
    const bound = piece
      .trim()
      .match(new RegExp(`^(>=|<=|≥|≤)\\s*${number}(?:\\s+(.+))?$`));
    if (!pair && !bound)
      return {
        warning:
          "Reference range retained verbatim; numeric inclusive bounds could not be parsed",
      };
    const rangeUnit = pair?.[3] ?? bound?.[3];
    if (rangeUnit && !sameUnit(rangeUnit))
      return {
        error:
          "Reference-range unit differs from result unit; explicit review required",
      };
    const next = pair
      ? {
          min: Number(pair[1].replace(/,/g, "")),
          max: Number(pair[2].replace(/,/g, "")),
        }
      : bound![1] === ">=" || bound![1] === "≥"
        ? { min: Number(bound![2].replace(/,/g, "")) }
        : { max: Number(bound![2].replace(/,/g, "")) };
    for (const key of ["min", "max"] as const) {
      if (next[key] == null) continue;
      if (result[key] != null && result[key] !== next[key])
        return {
          warning:
            "Reference-range assertions disagree; original text retained without choosing numeric bounds",
        };
      result[key] = next[key];
    }
  }
  return result;
}
