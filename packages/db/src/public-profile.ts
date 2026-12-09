import type { UserData } from "./types";

/** Public profiles expose approved display fields, never private source/audit envelopes. */
export function publicProfileView(data: UserData): UserData {
  return {
    user: {
      name: data.user.name,
      dateOfBirth: data.user.dateOfBirth,
      sex: data.user.sex,
      publicHandle: data.user.publicHandle,
    },
    categories: data.categories.map((category) => ({
      id: category.id,
      biomarkers: category.biomarkers.map((marker) => ({
        id: marker.id,
        type: marker.type,
        unit: marker.unit,
        refMin: marker.refMin,
        refMax: marker.refMax,
        trend: marker.trend,
        latestOutOfRange: marker.latestOutOfRange,
        results: marker.results.map((result) => ({
          date: result.date,
          value: result.value,
          refMin: result.refMin,
          refMax: result.refMax,
          outOfRange: result.outOfRange,
        })),
      })),
    })),
  };
}
