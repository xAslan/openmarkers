export type ImportFileFormat = "history" | "provider" | "csv" | "native";

export function parseImportFile(
  text: string,
  filename: string,
): { format: ImportFileFormat; input: unknown } {
  if (filename.toLowerCase().endsWith(".csv"))
    return { format: "csv", input: text };
  const input: unknown = JSON.parse(text);
  if (Array.isArray(input)) {
    if (input.every(Array.isArray)) return { format: "history", input };
    if (
      input.every(
        (row) => row !== null && typeof row === "object" && !Array.isArray(row),
      )
    )
      return { format: "provider", input };
    throw new Error(
      "JSON rows must consistently be history arrays or provider objects.",
    );
  }
  if (input !== null && typeof input === "object")
    return { format: "native", input };
  throw new Error(
    "Choose a history array, provider result array, or OpenMarkers JSON object.",
  );
}
