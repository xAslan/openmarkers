import { getAllBiomarkers } from "./biomarkerRegistry";
import { convert } from "./units";
import { importDataSchema } from "./validation";

export type ImportRow = {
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

function flatten(
  input: unknown,
  format: "history" | "csv" | "native",
): ImportRow[] {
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
  format: "history" | "csv" | "native",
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
    const candidates = [...(names.get(key) ?? [])];
    const mapped = Object.hasOwn(mappings, row.name)
      ? mappings[row.name]
      : aliases[key];
    row.biomarkerId =
      row.biomarkerId ??
      mapped ??
      (candidates.length === 1 ? candidates[0] : undefined);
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
      if (!row.unit.trim()) issue("Unit required for quantitative biomarker");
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
    if (format !== "native" && row.referenceRange.trim()) {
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
