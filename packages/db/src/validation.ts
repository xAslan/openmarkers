import { z } from "zod";

import { Sex, BiomarkerType } from "./types";

export const sexEnum = z.nativeEnum(Sex);
export const biomarkerTypeEnum = z.nativeEnum(BiomarkerType);
export const publicHandleSchema = z
  .string()
  .min(3)
  .max(40)
  .regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/,
    "Lowercase alphanumeric and hyphens, must start/end with alphanumeric",
  );

export const sourceRecordSchema = z
  .object({
    kind: z.literal("manual-baseline").optional(),
    name: z.string().max(500).optional(),
    unit: z.string().max(500).optional(),
    date: z.string().date().optional(),
    value: z.string().max(500).optional(),
    referenceRange: z.string().max(500).optional(),
    laboratory: z.string().max(500).optional(),
    method: z.string().max(500).optional(),
    manualEdit: z
      .object({
        changedAt: z.string().datetime(),
        fields: z.array(z.string().max(40)).max(10),
        rangeStatus: z.enum([
          "retained",
          "converted",
          "replaced",
          "unavailable",
        ]),
        rangeUnit: z.string().max(500).nullable(),
        referenceRange: z.string().max(500).optional(),
      })
      .optional(),
    manualEdits: z.array(z.unknown()).optional(),
    verification: z
      .object({
        status: z.literal("matched-report"),
        sourceName: z.string().min(1).max(500),
        note: z.string().max(2000),
      })
      .optional(),
    original: z.unknown().optional(),
    biomarkerId: z.string().max(200).optional(),
    refMin: z.number().finite().optional(),
    refMax: z.number().finite().optional(),
  })
  .passthrough();
export const importDocumentSchema = z.object({
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  format: z.enum(["history", "csv", "native", "provider"]),
  sourceName: z.string().min(1).max(200),
  payload: z.string().max(20 * 1024 * 1024),
  mappings: z.string().max(100000),
  createdAt: z.string().datetime().nullable().optional(),
});

export const importDataSchema = z.object({
  importDocuments: z.array(importDocumentSchema).max(1000).optional(),
  user: z.object({
    name: z.string().min(1).max(200),
    dateOfBirth: z.string().date().optional(),
    sex: sexEnum.optional(),
  }),
  categories: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        biomarkers: z
          .array(
            z.object({
              id: z.string().min(1).max(200),
              unit: z.string().max(500).nullish(),
              refMinM: z.number().finite().nullish(),
              refMaxM: z.number().finite().nullish(),
              refMinF: z.number().finite().nullish(),
              refMaxF: z.number().finite().nullish(),
              conventionalUnit: z.string().max(500).nullish(),
              type: biomarkerTypeEnum.optional(),
              results: z
                .array(
                  z
                    .object({
                      sourceRecord: sourceRecordSchema.optional(),
                      date: z.string().date(),
                      value: z.union([
                        z.number().finite(),
                        z.string().max(500),
                      ]),
                      refMin: z.number().finite().nullish(),
                      refMax: z.number().finite().nullish(),
                      unit: z.string().max(500).nullish(),
                    })
                    .refine(
                      (r) =>
                        r.refMin == null ||
                        r.refMax == null ||
                        r.refMin <= r.refMax,
                      {
                        message: "refMin must be <= refMax",
                      },
                    ),
                )
                .max(10000),
            }),
          )
          .max(500),
      }),
    )
    .max(100),
});
