import { getAllBiomarkers } from "./biomarkerRegistry";
import {
  providerRows,
  parseProviderRange,
  providerLoinc,
  isLoincSystem,
} from "./provider-import";
import { convert } from "./units";
import { importDataSchema } from "./validation";

export type ImportFormat = "history" | "csv" | "native" | "provider";
export type ImportRow = {
  codeSystem?: string;
  code?: string;
  sourceRecordId?: string;
  source?: unknown;
  parsingErrors?: string[];
  parsingWarnings?: string[];
  name: string;
  unit: string;
  date: string;
  value: string;
  referenceRange: string;
  laboratory: string;
  method: string;
  original: unknown;
  biomarkerId?: string;
  refMin?: number;
  refMax?: number;
  sourceRecord?: Record<string, unknown>;
};
export type ImportIssue = { row: number; message: string };
export type ImportPreview = {
  rows: ImportRow[];
  errors: ImportIssue[];
  warnings: ImportIssue[];
};
const normalize = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, " ");
const aliases: Record<string, string> = {
  testosterone: "S-TESTO",
  "total testosterone": "S-TESTO",
  "free testosterone": "S-fTESTO",
  "ldl-c": "S-LDL",
  "hdl-c": "S-HDL",
  "total cholesterol": "S-CHOL",
  hemoglobin: "B-HB",
  haemoglobin: "B-HB",
  hba1c: "B-HbA1c",
  alt: "S-ALT",
  ast: "S-AST",
  apob: "S-ApoB",
  crp: "S-CRP",
  hscrp: "S-hsCRP",
  ggt: "S-GGT",
  "creatine kinase": "S-CK",
  ferritin: "S-Feritin",
  folate: "S-FOL",
  glucose: "P-P-GLU",
  iron: "S-Fe",
  tibc: "S-TIBC",
  tsh: "S-TSH",
  shbg: "S-SHBG",
  "vitamin b12": "S-B12",
  "vitamin d": "S-VITD",
  "rbc magnesium": "B-Mg",
  "basophil count": "B-BAabs",
  "basophil percentage": "B-baso",
  "eosinophil count": "B-EOabs",
  "eosinophil percentage": "B-eo",
  "lymphocyte count": "B-LYabs",
  "lymphocyte percentage": "B-lymf",
  "monocyte count": "B-MOabs",
  "monocyte percentage": "B-mono",
  "neutrophil count": "B-NEabs",
  "neutrophil percentage": "B-neu",
  mch: "B-MCH",
  mchc: "B-MCHC",
  mcv: "B-MCV",
  mpv: "B-MPV",
  rbc: "B-RBC",
  rdw: "B-RDW",
  "alkaline phosphatase": "S-ALP",
  amylase: "S-AMS",
  "bilirubin, urine": "U-BILI",
  "c-reactive protein (crp)": "S-CRP",
  "c-reactive protein (hs-crp)": "S-hsCRP",
  estradiol: "S-E2",
  fsh: "S-FSH",
  "psa, total": "S-PSA",
  "iron saturation": "S-TransSat",
  "percent transferrin saturation": "S-TransSat",
  "ketones, urine": "U-KETO",
  "ldl particle number": "S-LDLP",
  lh: "S-LH",
  "leukocyte esterase, urine": "U-LEUC",
  "lipoprotein (a)": "S-Lpa",
  "magnesium, red blood cells": "B-Mg",
  "nitrite, urine": "U-NIT",
  "protein, urine": "U-PROT",
  "specific gravity, urine": "U-HUST",
  "t3, free": "S-fT3",
  "t4, free (ft4)": "S-fT4",
  "tpo antibody": "S-aTPO",
  "thyroglobulin antibody": "S-aTG",
  "ph, urine": "U-PH",
  "testosterone, total": "S-TESTO",
  "testosterone, free": "S-fTESTO",
  "hemoglobin a1c": "B-HbA1c",
  "white blood cell count": "B-WBC",
  wbc: "B-WBC",
  "red blood cell count": "B-RBC",
  "platelet count": "B-PLT",
  "neutrophils, absolute": "B-NEabs",
  "absolute neutrophils": "B-NEabs",
  "lymphocytes, absolute": "B-LYabs",
  "absolute lymphocytes": "B-LYabs",
  "monocytes, absolute": "B-MOabs",
  "absolute monocytes": "B-MOabs",
  "eosinophils, absolute": "B-EOabs",
  "absolute eosinophils": "B-EOabs",
  "basophils, absolute": "B-BAabs",
  "absolute basophils": "B-BAabs",
  "neutrophils %": "B-neu",
  "lymphocytes %": "B-lymf",
  "monocytes %": "B-mono",
  "eosinophils %": "B-eo",
  "basophils %": "B-baso",
  "apolipoprotein b": "S-ApoB",
  "apolipoprotein a1": "S-ApoA1",
  "c-reactive protein, high sensitivity": "S-hsCRP",
  "vitamin d, 25-hydroxy": "S-VITD",
};

const providerDifferentialNames: Record<string, string[]> = {
  prolactin: ["S-PRL", "P-PROLACTIN-MASS"],
  basophils: ["B-baso", "B-BAabs"],
  eosinophils: ["B-eo", "B-EOabs"],
  lymphocytes: ["B-lymf", "B-LYabs"],
  monocytes: ["B-mono", "B-MOabs"],
  neutrophils: ["B-neu", "B-NEabs"],
};

// RFC 4180 quoting, including quoted commas/newlines; malformed quotes are errors.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else value += c;
    } else if (c === '"') {
      if (value || closed) throw new Error("Unexpected CSV quote");
      quoted = true;
    } else if (c === "," || c === "\n" || c === "\r") {
      row.push(value);
      value = "";
      closed = false;
      if (c !== ",") {
        rows.push(row);
        row = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
      }
    } else {
      if (closed) throw new Error("Text after CSV closing quote");
      value += c;
    }
  }
  if (quoted) throw new Error("Unclosed CSV quote");
  if (value || row.length || closed) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function flatten(input: unknown, format: ImportFormat): ImportRow[] {
  if (format === "provider") return providerRows(input);
  if (format === "native") {
    const data = importDataSchema.parse(input);
    return data.categories.flatMap((c) =>
      c.biomarkers.flatMap((b) =>
        b.results.map((r) => ({
          sourceRecord: r.sourceRecord,
          name: r.sourceRecord?.name ?? b.id,
          biomarkerId: b.id,
          unit: r.unit ?? b.unit ?? "",
          date: r.date,
          value: String(r.value),
          referenceRange:
            r.sourceRecord?.referenceRange ??
            (r.refMin == null && r.refMax == null
              ? ""
              : `${r.refMin ?? ""} - ${r.refMax ?? ""}`),
          laboratory: r.sourceRecord?.laboratory ?? "",
          method: r.sourceRecord?.method ?? "",
          original: r.sourceRecord?.original ?? {
            category: c.id,
            biomarker: b.id,
            ...r,
          },
          refMin: r.refMin ?? undefined,
          refMax: r.refMax ?? undefined,
        })),
      ),
    );
  }
  let records = input;
  if (format === "csv") {
    if (typeof input !== "string") throw new Error("CSV input must be text");
    const csv = parseCsv(input.replace(/^\uFEFF/, ""));
    const header = csv.shift()?.map(normalize);
    const expected = ["biomarker", "unit", "date", "value", "reference range"];
    if (
      !header ||
      !expected.every((name, i) => header[i] === name) ||
      header.length < 5 ||
      header.length > 7
    )
      throw new Error(
        "CSV header: biomarker,unit,date,value,reference range[,laboratory,method]",
      );
    if (
      (header[5] && header[5] !== "laboratory") ||
      (header[6] && header[6] !== "method")
    )
      throw new Error("Optional CSV columns must be laboratory,method");
    records = csv;
  }
  if (!Array.isArray(records))
    throw new Error("History must be an array of rows");
  return records.map((r, i) => {
    if (
      !Array.isArray(r) ||
      r.length < 5 ||
      r.length > (format === "csv" ? 7 : 5) ||
      r.some((v) => typeof v !== "string")
    )
      throw new Error(
        `Row ${i + 1}: expected ${format === "csv" ? "5–7" : "5"} string fields`,
      );
    return {
      name: r[0],
      unit: r[1],
      date: r[2],
      value: r[3],
      referenceRange: r[4],
      laboratory: r[5] ?? "",
      method: r[6] ?? "",
      original: r,
    };
  });
}

export function previewImport(
  input: unknown,
  format: ImportFormat,
  mappings: Record<string, string> = {},
): ImportPreview {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  let rows: ImportRow[];
  try {
    rows = flatten(input, format);
  } catch (e) {
    return {
      rows: [],
      errors: [{ row: 0, message: (e as Error).message }],
      warnings,
    };
  }
  if (rows.length > 10000)
    return {
      rows: [],
      errors: [{ row: 0, message: "Maximum 10000 results per import" }],
      warnings,
    };
  const definitions = getAllBiomarkers();
  const names = new Map<string, Set<string>>();
  for (const def of definitions)
    for (const name of [def.id, ...Object.values(def.name)]) {
      const key = normalize(name);
      const ids = names.get(key) ?? new Set<string>();
      ids.add(def.id);
      names.set(key, ids);
    }
  rows.forEach((row, index) => {
    const issue = (message: string) => errors.push({ row: index + 1, message });
    const warn = (message: string) =>
      warnings.push({ row: index + 1, message });
    for (const message of row.parsingErrors ?? []) issue(message);
    for (const message of row.parsingWarnings ?? []) warn(message);
    if (
      [
        row.name,
        row.unit,
        row.value,
        row.referenceRange,
        row.laboratory,
        row.method,
      ].some((v) => v.length > 500)
    )
      issue("Field exceeds 500 characters");
    if (!row.name.trim() || !row.value.trim())
      issue("Biomarker name and reported value are required");
    if (
      /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(
        row.value.trim(),
      ) &&
      !Number.isFinite(Number(row.value))
    )
      issue(
        "Numeric value exceeds the supported finite range; source retained for review",
      );
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
      !Number.isFinite(Date.parse(row.date)) ||
      new Date(row.date).toISOString().slice(0, 10) !== row.date
    )
      issue("Invalid collection date; expected YYYY-MM-DD");
    const key = normalize(row.name);
    const candidates = [
      ...new Set([
        ...(names.get(key) ?? []),
        ...(format === "provider"
          ? (providerDifferentialNames[key] ?? [])
          : []),
      ]),
    ];
    const mapped = Object.hasOwn(mappings, row.name)
      ? mappings[row.name]
      : aliases[key];
    const compatible = candidates.filter((id) => {
      const candidate = definitions.find((d) => d.id === id);
      if (!candidate) return false;
      return !candidate.unit
        ? !row.unit
        : !!row.unit &&
            convert(1, row.unit, candidate.unit, candidate.molecularWeight) !=
              null;
    });
    const nameMatch =
      mapped ??
      (candidates.length === 1
        ? candidates[0]
        : compatible.length === 1
          ? compatible[0]
          : undefined);
    if (
      format === "provider" &&
      candidates.length > 1 &&
      !mapped &&
      compatible.length === 1
    )
      warn(
        "Display name is shared by several biomarkers; matched the only unit-compatible definition",
      );
    // Preserve these distinct source observations without claiming clinical equivalence.
    const sourceSpecificCode =
      format === "provider" &&
      isLoincSystem(row.codeSystem) &&
      normalize(row.name).replace(/\s/g, "") === "omega-3%"
        ? (
            {
              "90908-5": "P-OMEGA3-90908",
              "90911-9": "P-OMEGA3-90911",
            } as Record<string, string>
          )[row.code ?? ""]
        : undefined;
    const codeMatch =
      sourceSpecificCode ??
      (format === "provider" && row.code && isLoincSystem(row.codeSystem)
        ? providerLoinc[row.code]
        : undefined);
    if (
      codeMatch &&
      nameMatch &&
      codeMatch !== nameMatch &&
      !sourceSpecificCode
    )
      issue(
        "Provider code and display name map to different biomarkers; explicit source review required",
      );
    if (format === "provider" && row.code && !codeMatch)
      warn(
        "Provider code has no verified mapping; any match uses only the display name or an explicit user mapping",
      );
    row.biomarkerId = row.biomarkerId ?? codeMatch ?? nameMatch;
    if (row.biomarkerId === "S-TSH" && /[µμu]iu\/l$/i.test(row.unit.trim()))
      warn(
        "TSH unit is reported as µIU/L, 1000× smaller than µIU/mL. Verify the original report; no correction has been made.",
      );
    const definition = definitions.find((d) => d.id === row.biomarkerId);
    if (!definition)
      issue(
        candidates.length > 1
          ? `Ambiguous biomarker: ${candidates.join(", ")}`
          : "Unmatched biomarker; provide an explicit mapping",
      );
    else if (definition.type === "quantitative") {
      if (
        !row.unit.trim() &&
        definition.unit?.trim() &&
        definition.unit !== "1"
      )
        issue("Unit required for quantitative biomarker");
      else if (!row.unit.trim() && definition.unit === "1") row.unit = "1";
      else if (
        definition.unit &&
        convert(1, row.unit, definition.unit, definition.molecularWeight) ==
          null
      )
        issue(
          `Unsupported unit ${row.unit}; no verified conversion to ${definition.unit}`,
        );
      if (
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(
          row.value.trim(),
        )
      )
        warn(
          "Non-numeric/threshold result preserved verbatim; excluded from numeric trend calculations",
        );
    }
    if (format === "provider" && row.referenceRange.trim()) {
      const range = parseProviderRange(row.referenceRange, row.unit);
      if (range.error) issue(range.error);
      if (range.warning) warn(range.warning);
      row.refMin = range.min;
      row.refMax = range.max;
      if (
        [row.refMin, row.refMax].some(
          (bound) => bound != null && !Number.isFinite(bound),
        )
      )
        issue("Reference-range bound exceeds supported finite values");
    }
    if (
      format !== "native" &&
      format !== "provider" &&
      row.referenceRange.trim()
    ) {
      const number = "([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))";
      const range = row.referenceRange.match(
        new RegExp(`^\\s*${number}\\s*[-–]\\s*${number}\\s*$`),
      );
      if (range) {
        row.refMin = Number(range[1]);
        row.refMax = Number(range[2]);
      } else
        warn(
          "Reference range retained verbatim; numeric range could not be parsed",
        );
    }
    if (row.refMin != null && row.refMax != null && row.refMin > row.refMax)
      issue("Reference range minimum exceeds maximum");
  });
  return { rows, errors, warnings };
}

export function rowKey(row: Pick<ImportRow, "biomarkerId" | "date">): string {
  return JSON.stringify([row.biomarkerId, row.date]);
}
export function sameResult(a: ImportRow, b: ImportRow): boolean {
  return (
    a.value === b.value &&
    a.unit === b.unit &&
    a.refMin === b.refMin &&
    a.refMax === b.refMax &&
    a.referenceRange === b.referenceRange &&
    a.laboratory === b.laboratory &&
    a.method === b.method
  );
}
