import { useQuery } from "@tanstack/react-query";
import { Pencil, Trash2, Plus, Check, XIcon } from "lucide-react";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";

import { api } from "../lib/api.ts";
import {
  resultDraft,
  resultValuePayload,
  manualEntryUnit,
} from "../lib/result-entry";
import type { BiomarkerResult, Biomarker, I18n } from "../types.ts";

interface ResultEditorProps {
  biomarker: Biomarker;
  profileId: number;
  i18n: I18n;
  onClose: () => void;
  onMutate: () => void;
}

export default function ResultEditor({
  biomarker,
  profileId,
  i18n,
  onClose,
  onMutate,
}: ResultEditorProps) {
  const { t, tBio } = i18n;
  const { data: catalog } = useQuery({
    queryKey: ["biomarkers-catalog"],
    queryFn: () => api.listBiomarkers(),
    staleTime: Infinity,
    enabled: !biomarker.unit,
  });
  const entryUnit = manualEntryUnit(
    biomarker.unit,
    catalog?.find((marker) => marker.id === biomarker.id),
  );
  const sorted = [...biomarker.results].sort((a, b) =>
    b.date.localeCompare(a.date),
  );

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editValue, setEditValue] = useState("");
  const [editUnit, setEditUnit] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newValue, setNewValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);

  function startEdit(result: BiomarkerResult) {
    if (result.id == null) return;
    const draft = resultDraft(result, biomarker.unit);
    setEditingId(result.id);
    setEditDate(draft.date);
    setEditValue(draft.value);
    setEditUnit(draft.unit);
    setError("");
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDate("");
    setEditValue("");
  }

  async function saveEdit() {
    if (editingId == null || !editDate || !editValue) return;
    setBusy(true);
    try {
      setError("");
      await api.updateResult(editingId, {
        date: editDate,
        ...resultValuePayload(editValue, editUnit),
      });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not save result",
      );
      return;
    } finally {
      setBusy(false);
    }
    cancelEdit();
    onMutate();
  }

  async function handleDelete(id: number) {
    setBusy(true);
    try {
      await api.deleteResult(id);
    } finally {
      setBusy(false);
    }
    setDeleteId(null);
    onMutate();
  }

  async function handleAdd() {
    if (!newDate || !newValue || !entryUnit.ready) return;
    setBusy(true);
    try {
      setError("");
      await api.addResult({
        profile_id: profileId,
        biomarker_id: biomarker.id,
        date: newDate,
        ...resultValuePayload(newValue, entryUnit.unit),
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not add result");
      return;
    } finally {
      setBusy(false);
    }
    setNewDate("");
    setNewValue("");
    onMutate();
  }

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>{tBio(biomarker.id, "name")}</DialogTitle>
            <p className="text-xs text-muted-foreground">
              {biomarker.id}
              {biomarker.unit ? ` \u00b7 ${biomarker.unit}` : ""}
            </p>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("resultDate")}</TableHead>
                  <TableHead>{t("resultValue")}</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((r) => (
                  <TableRow key={r.id ?? r.date}>
                    {editingId === r.id ? (
                      <>
                        <TableCell className="pr-2">
                          <DatePicker value={editDate} onChange={setEditDate} />
                        </TableCell>
                        <TableCell className="pr-2">
                          <Input
                            type="text"
                            step="any"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                          />
                          <p className="text-xs text-muted-foreground mt-1">
                            Original report{editUnit ? ` · ${editUnit}` : ""}
                          </p>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={saveEdit}
                              disabled={busy}
                              className="text-green-600 dark:text-green-400"
                            >
                              <Check className="w-4 h-4" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={cancelEdit}
                            >
                              <XIcon className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell className="pr-2 text-sm text-muted-foreground">
                          {r.date}
                        </TableCell>
                        <TableCell className="pr-2 text-sm font-mono">
                          {r.value}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => startEdit(r)}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => r.id != null && setDeleteId(r.id)}
                              disabled={busy}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="border-t pt-3">
            <p className="text-xs text-muted-foreground mb-2">
              New result
              {entryUnit.unit
                ? ` · ${entryUnit.unit}`
                : entryUnit.ready
                  ? " · unitless"
                  : ""}
              . Thresholds such as &lt;5 are accepted.
            </p>
            {!entryUnit.ready && (
              <p role="status" className="text-xs text-muted-foreground mb-2">
                New results are unavailable until the catalog confirms the input
                unit. Existing reported results can still be edited.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <DatePicker
                value={newDate}
                onChange={setNewDate}
                className="flex-1 min-w-[120px]"
              />
              <Input
                type="text"
                step="any"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder={t("resultValue")}
                className="flex-1 min-w-[80px]"
              />
              <Button
                size="sm"
                onClick={handleAdd}
                disabled={busy || !newDate || !newValue || !entryUnit.ready}
              >
                <Plus className="w-4 h-4" />
                {t("addResult")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteId !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteResultConfirm")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteResultConfirm")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => deleteId !== null && handleDelete(deleteId)}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
