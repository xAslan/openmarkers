import { UnitSystem } from "./types";

interface Formula {
  from: string;
  to: string;
  needsMW: boolean;
  convert: (value: number, mw?: number) => number;
}

const FORMULAS: Formula[] = [
  { from: "mIU/mL", to: "IU/l", needsMW: false, convert: (v) => v },
  { from: "µg/mL", to: "µg/dL", needsMW: false, convert: (v) => v * 100 },
  { from: "mIU/mL", to: "µIU/ml", needsMW: false, convert: (v) => v * 1000 },
  {
    from: "ml/min/1.73m²",
    to: "ml/s/1.73m²",
    needsMW: false,
    convert: (v) => v / 60,
  },
  { from: "ng/dL", to: "pg/mL", needsMW: false, convert: (v) => v * 10 },
  { from: "x10E3/µL", to: "×10⁹/l", needsMW: false, convert: (v) => v },
  { from: "mIU/L", to: "µIU/ml", needsMW: false, convert: (v) => v },
  { from: "mU/L", to: "µIU/ml", needsMW: false, convert: (v) => v },
  { from: "cells/µL", to: "×10⁹/l", needsMW: false, convert: (v) => v / 1000 },
  { from: "thousands/uL", to: "×10⁹/l", needsMW: false, convert: (v) => v },
  { from: "x10E6/µL", to: "×10¹²/l", needsMW: false, convert: (v) => v },
  { from: "µIU/L", to: "µIU/ml", needsMW: false, convert: (v) => v / 1000 },
  {
    from: "mg/dL",
    to: "mmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 10) / mw!,
  },
  {
    from: "mg/dL",
    to: "µmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 10000) / mw!,
  },
  {
    from: "g/L",
    to: "mmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 1000) / mw!,
  },
  {
    from: "ng/mL",
    to: "nmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 1000) / mw!,
  },
  {
    from: "ng/dL",
    to: "nmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 10) / mw!,
  },
  {
    from: "µg/dL",
    to: "µmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 10) / mw!,
  },
  {
    from: "µg/dL",
    to: "nmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 10000) / mw!,
  },
  {
    from: "µg/mL",
    to: "µmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 1000) / mw!,
  },
  {
    from: "pg/mL",
    to: "pmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 1000) / mw!,
  },
  {
    from: "ng/dL",
    to: "pmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 10000) / mw!,
  },
  {
    from: "ng/mL",
    to: "pmol/l",
    needsMW: true,
    convert: (v, mw) => (v * 1000000) / mw!,
  },
  {
    from: "pg/mL",
    to: "nmol/l",
    needsMW: true,
    convert: (v, mw) => v / mw!,
  },
  { from: "%", to: "l/l", needsMW: false, convert: (v) => v / 100 },
  { from: "mmol/l", to: "mEq/L", needsMW: false, convert: (v) => v },
  { from: "U/L", to: "µkat/l", needsMW: false, convert: (v) => v / 60 },
  { from: "IU/l", to: "µkat/l", needsMW: false, convert: (v) => v / 60 },
  { from: "g/L", to: "g/dL", needsMW: false, convert: (v) => v / 10 },
  { from: "g/L", to: "mg/dL", needsMW: false, convert: (v) => v * 100 },
  { from: "mg/L", to: "mg/dL", needsMW: false, convert: (v) => v / 10 },
  { from: "µg/L", to: "ng/mL", needsMW: false, convert: (v) => v },
  { from: "ng/L", to: "pg/mL", needsMW: false, convert: (v) => v },
  { from: "mmol/l", to: "µmol/l", needsMW: false, convert: (v) => v * 1000 },
  { from: "µmol/l", to: "nmol/l", needsMW: false, convert: (v) => v * 1000 },
  { from: "nmol/l", to: "pmol/l", needsMW: false, convert: (v) => v * 1000 },
];

function round(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  // Preserve small concentrations/counts; decimal-place rounding can alter them by 40%.
  // Presentation can round further, but converted measurements retain eight significant digits.
  return Number(value.toPrecision(8));
}

export function normalizeUnit(unit: string): string {
  return unit
    .trim()
    .replace(/^M\/[uµμ][lL]$/, "x10e6/µl")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/μ/g, "µ")
    .replace(/\[iu\]/g, "iu")
    .replace(/\{cells\}/g, "cells")
    .replace(/u(?=mol|kat|iu|g|l$)/g, "µ")
    .replace(/^(?:k|thousands|10\*3)\/µl$/, "x10e3/µl")
    .replace(/^10\*6\/µl$/, "x10e6/µl")
    .replace(/1\.73\.?m2$/, "1.73m²");
}

const forwardMap = new Map<string, Formula>();
const reverseMap = new Map<string, Formula>();
for (const f of FORMULAS) {
  const key = `${normalizeUnit(f.from)}|${normalizeUnit(f.to)}`;
  forwardMap.set(key, f);
  reverseMap.set(`${normalizeUnit(f.to)}|${normalizeUnit(f.from)}`, f);
}

export function convert(
  value: number,
  fromUnit: string,
  toUnit: string,
  molecularWeight?: number | null,
  canonicalUnit?: string | null,
): number | null {
  if (!Number.isFinite(value)) return null;
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);

  if (from === to) return value;

  const key = `${from}|${to}`;

  const forward = forwardMap.get(key);
  if (forward) {
    if (forward.needsMW && !molecularWeight) return null;
    return round(forward.convert(value, molecularWeight ?? undefined));
  }

  const reverse = reverseMap.get(key);
  if (reverse) {
    if (reverse.needsMW && !molecularWeight) return null;
    const oneForward = reverse.convert(1, molecularWeight ?? undefined);
    if (oneForward === 0) return null;
    return round(value / oneForward);
  }

  // Only bridge through this biomarker's known canonical unit, never guess a path.
  if (
    canonicalUnit &&
    normalizeUnit(canonicalUnit) !== from &&
    normalizeUnit(canonicalUnit) !== to
  ) {
    const canonical = convert(value, fromUnit, canonicalUnit, molecularWeight);
    if (canonical != null)
      return convert(canonical, canonicalUnit, toUnit, molecularWeight);
  }
  return null;
}

export function convertRange(
  refMin: number | null | undefined,
  refMax: number | null | undefined,
  fromUnit: string,
  toUnit: string,
  molecularWeight?: number | null,
  canonicalUnit?: string | null,
): { refMin: number | null; refMax: number | null } {
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);

  if (from === to) {
    return { refMin: refMin ?? null, refMax: refMax ?? null };
  }

  return {
    refMin:
      refMin != null
        ? (convert(refMin, fromUnit, toUnit, molecularWeight, canonicalUnit) ??
          refMin)
        : null,
    refMax:
      refMax != null
        ? (convert(refMax, fromUnit, toUnit, molecularWeight, canonicalUnit) ??
          refMax)
        : null,
  };
}

export function getDisplayUnit(
  storedUnit: string,
  conventionalUnit: string | null | undefined,
  targetSystem: UnitSystem,
): string | null {
  if (!conventionalUnit) return null;

  if (targetSystem === UnitSystem.Conventional) {
    if (normalizeUnit(storedUnit) === normalizeUnit(conventionalUnit))
      return null;
    return conventionalUnit;
  } else {
    if (normalizeUnit(storedUnit) === normalizeUnit(conventionalUnit))
      return null;
    return null;
  }
}

export function canConvert(
  fromUnit: string,
  toUnit: string,
  hasMolecularWeight: boolean = false,
): boolean {
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);
  if (from === to) return true;

  const key = `${from}|${to}`;
  const forward = forwardMap.get(key);
  if (forward) return !forward.needsMW || hasMolecularWeight;

  const reverse = reverseMap.get(key);
  if (reverse) return !reverse.needsMW || hasMolecularWeight;

  return false;
}

/** Convert a threshold for display without treating it as an exact numeric observation. */
export function convertThreshold(
  value: string,
  fromUnit: string,
  toUnit: string,
  molecularWeight?: number | null,
  canonicalUnit?: string | null,
): string | null {
  const match = value
    .trim()
    .match(
      /^(<=|>=|<|>|≤|≥)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/,
    );
  if (!match) return null;
  const converted = convert(
    Number(match[2]),
    fromUnit,
    toUnit,
    molecularWeight,
    canonicalUnit,
  );
  return converted == null ? null : `${match[1]}${converted}`;
}
