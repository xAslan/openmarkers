import type { ImportPreview } from "@openmarkers/db/src/import-preview";
import { useEffect, useState } from "react";

import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Preview = ImportPreview & {
  previewHash: string;
  statuses: string[];
  newCount: number;
  duplicateCount: number;
};
type Payload = {
  profileId: number;
  format: "history" | "csv" | "native";
  input: unknown;
  sourceName: string;
  mappings: Record<string, string>;
};
async function post(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Import request failed");
  return result;
}
export default function ReviewedImport({
  profileId,
  initialFile,
  onImported,
}: {
  profileId: number;
  initialFile?: File;
  onImported: () => void;
}) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mappingText, setMappingText] = useState("{}");
  async function select(file: File) {
    setError("");
    setPreview(null);
    setPayload(null);
    setBusy(true);
    try {
      if (file.size > 10 * 1024 * 1024)
        throw new Error("Maximum file size is 10 MB");
      const text = await file.text();
      const csv = file.name.toLowerCase().endsWith(".csv");
      const input = csv ? text : JSON.parse(text);
      const next: Payload = {
        profileId,
        format: csv ? "csv" : Array.isArray(input) ? "history" : "native",
        input,
        sourceName: file.name,
        mappings: {},
      };
      setMappingText("{}");
      setPayload(next);
      setPreview(await post("/api/import/preview", next));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (initialFile) void select(initialFile);
  }, [initialFile, profileId]);
  async function review() {
    if (!payload) return;
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      const mappings = JSON.parse(mappingText);
      const next = { ...payload, mappings };
      setPayload(next);
      setPreview(await post("/api/import/preview", next));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!payload || !preview) return;
    setBusy(true);
    setError("");
    try {
      await post("/api/import/apply", {
        ...payload,
        reviewedHash: preview.previewHash,
        confirmed: true,
      });
      setPreview(null);
      setPayload(null);
      onImported();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 rounded-xl border p-4">
      <div>
        <h2 className="font-semibold">Import laboratory history</h2>
        <p className="text-sm text-muted-foreground">
          Choose history JSON, OpenMarkers JSON, or CSV. Review every result
          before saving. Files stay on this server.
        </p>
      </div>
      <Input
        aria-label="Laboratory data file"
        type="file"
        accept=".json,.csv"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void select(file);
        }}
      />
      <p className="text-xs text-muted-foreground">
        CSV columns: biomarker,unit,date,value,reference
        range,laboratory,method. The last two are optional.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {payload && (
        <details>
          <summary className="text-sm cursor-pointer">
            Explicit biomarker mappings
          </summary>
          <p className="text-xs">
            JSON object mapping original names to canonical IDs. Consult{" "}
            <a
              className="underline"
              href="/schema.json"
              target="_blank"
              rel="noreferrer"
            >
              the local biomarker schema
            </a>
            .
          </p>
          <textarea
            className="w-full border rounded p-2 font-mono text-xs"
            value={mappingText}
            onChange={(e) => {
              setMappingText(e.target.value);
              setPreview(null);
            }}
            aria-label="Biomarker mappings"
          />
          <Button variant="outline" disabled={busy} onClick={review}>
            Refresh preview
          </Button>
        </details>
      )}
      {preview && (
        <>
          <p className="text-sm">
            {preview.rows.length} results · {preview.newCount} new ·{" "}
            {preview.duplicateCount} duplicates · {preview.errors.length} errors
          </p>
          <p className="text-xs text-muted-foreground">
            Imported values still require verification against original
            laboratory reports.
          </p>
          {!!preview.errors.length && (
            <ul className="text-sm text-destructive max-h-32 overflow-auto">
              {preview.errors.map((e, i) => (
                <li key={i}>
                  Row {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
          {!!preview.warnings.length && (
            <ul className="text-xs text-amber-700 dark:text-amber-400 max-h-24 overflow-auto">
              {preview.warnings.map((e, i) => (
                <li key={i}>
                  Row {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  {[
                    "Row",
                    "Biomarker",
                    "Date",
                    "Reported",
                    "Unit",
                    "Lab range",
                    "Status",
                  ].map((s) => (
                    <th className="text-left p-2" key={s}>
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r, i) => (
                  <tr key={i} className="border-t">
                    <td className="p-2">{i + 1}</td>
                    <td>
                      {r.name}
                      <br />
                      <span className="text-muted-foreground">
                        {r.biomarkerId}
                      </span>
                    </td>
                    <td>{r.date}</td>
                    <td>{r.value}</td>
                    <td>{r.unit}</td>
                    <td>{r.referenceRange}</td>
                    <td>{preview.statuses[i]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            disabled={busy || !!preview.errors.length || !preview.rows.length}
            onClick={apply}
          >
            Confirm reviewed import ({preview.newCount} new results)
          </Button>
        </>
      )}
    </section>
  );
}
