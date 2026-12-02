import { useEffect, useMemo, useState } from "react";
import {
  adminSubmissions,
  AdminApiError,
  type AdminSubmissionMarking,
  type MarkingCriterionEntry,
} from "../../lib/adminApi";
import {
  getCategoryMeta,
  isAwardCategory,
  MARKING_CRITERIA,
} from "../../lib/markingCriteria";

interface Props {
  applicationId: string;
  submissionStatus: string;
  projectCategory: string | null | undefined;
  initialMarking: AdminSubmissionMarking;
  onSaved: (updated: AdminSubmissionMarking) => void;
}

type RowDraft = {
  key: string;
  marksInput: string;
  remarks1: string;
  remarks2: string;
  juryRemarks: string;
};

function toDrafts(entries: MarkingCriterionEntry[]): RowDraft[] {
  const byKey = new Map(entries.map((e) => [e.key, e]));
  return MARKING_CRITERIA.map((c) => {
    const existing = byKey.get(c.key);
    return {
      key: c.key,
      marksInput:
        existing?.marks !== null && existing?.marks !== undefined
          ? String(existing.marks)
          : "",
      remarks1: existing?.remarks1 ?? "",
      remarks2: existing?.remarks2 ?? "",
      juryRemarks: existing?.juryRemarks ?? "",
    };
  });
}

export default function MarkingExcelTable({
  applicationId,
  submissionStatus,
  projectCategory,
  initialMarking,
  onSaved,
}: Props) {
  const isDraft = submissionStatus === "DRAFT";
  const validCategory = isAwardCategory(projectCategory) ? projectCategory : null;
  const categoryMeta = getCategoryMeta(validCategory);

  const [drafts, setDrafts] = useState<RowDraft[]>(() =>
    toDrafts(initialMarking.criteriaScores),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setDrafts(toDrafts(initialMarking.criteriaScores));
  }, [initialMarking]);

  const rowErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    if (!validCategory) return errs;
    for (const criterion of MARKING_CRITERIA) {
      const max = criterion.maxPoints[validCategory];
      const row = drafts.find((d) => d.key === criterion.key);
      if (!row || max === null) continue;
      const trimmed = row.marksInput.trim();
      if (trimmed === "") continue;
      const num = Number(trimmed);
      if (!Number.isFinite(num)) {
        errs[criterion.key] = "Invalid number";
      } else if (num < 0 || num > max) {
        errs[criterion.key] = `Must be 0–${max}`;
      }
    }
    return errs;
  }, [drafts, validCategory]);

  const liveTotal = useMemo(() => {
    if (!validCategory) return 0;
    let sum = 0;
    for (const criterion of MARKING_CRITERIA) {
      const max = criterion.maxPoints[validCategory];
      if (max === null) continue;
      const row = drafts.find((d) => d.key === criterion.key);
      const trimmed = row?.marksInput.trim() ?? "";
      if (trimmed === "") continue;
      const num = Number(trimmed);
      if (Number.isFinite(num) && num >= 0 && num <= max) {
        sum += num;
      }
    }
    return Math.round(sum * 100) / 100;
  }, [drafts, validCategory]);

  const isDirty = useMemo(() => {
    const baseline = toDrafts(initialMarking.criteriaScores);
    return JSON.stringify(drafts) !== JSON.stringify(baseline);
  }, [drafts, initialMarking]);

  if (isDraft) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-6">
        <h2 className="text-sm font-bold uppercase tracking-wide text-amber-900">
          Marking Locked — Not Yet Submitted
        </h2>
        <p className="mt-2 text-sm text-amber-800">
          This application is still in <span className="font-bold">DRAFT</span> status
          and has not been submitted by the applicant yet. Marking is only allowed once
          the submission has been submitted.
        </p>
      </section>
    );
  }

  if (!validCategory || !categoryMeta) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-6">
        <h2 className="text-sm font-bold uppercase tracking-wide text-amber-900">
          Marking Unavailable
        </h2>
        <p className="mt-2 text-sm text-amber-800">
          Marking is restricted by award category (Category 1: High Performance Concrete
          Structure, Category 2: Advanced Construction Technology &amp; Circularity, or
          Category 3: Visionary Design). This submission does not have a valid category
          selected yet.
        </p>
      </section>
    );
  }

  function updateRow(
    key: string,
    patch: Partial<Omit<RowDraft, "key">>,
  ) {
    setSavedNotice(null);
    setError(null);
    setDrafts((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  async function handleSave() {
    if (Object.keys(rowErrors).length > 0) {
      setError("Please fix the highlighted marks before saving.");
      return;
    }

    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const payload: MarkingCriterionEntry[] = MARKING_CRITERIA.map((criterion) => {
        const row = drafts.find((d) => d.key === criterion.key)!;
        const max = criterion.maxPoints[validCategory!];
        const trimmed = row.marksInput.trim();
        return {
          key: criterion.key,
          marks:
            max === null || trimmed === ""
              ? null
              : Math.round(Number(trimmed) * 100) / 100,
          remarks1: row.remarks1,
          remarks2: row.remarks2,
          juryRemarks: row.juryRemarks,
        };
      });

      const { marking } = await adminSubmissions.saveMarking(
        applicationId,
        payload,
      );
      onSaved(marking);
      setSavedNotice("Marking sheet saved.");
    } catch (err) {
      setError(
        err instanceof AdminApiError ? err.message : "Failed to save marking.",
      );
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setDrafts(toDrafts(initialMarking.criteriaScores));
    setError(null);
    setSavedNotice(null);
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6">
      {/* Category restriction & summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-navy-deep px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-white">
              {categoryMeta.numberLabel}
            </span>
            <h2 className="text-base font-bold text-navy-deep">
              {validCategory}
            </h2>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Marking is restricted strictly to{" "}
            <span className="font-semibold text-navy-deep">
              {categoryMeta.shortLabel}
            </span>{" "}
            criteria and point limits.
            {initialMarking.updatedAt && (
              <span className="ml-2 text-gray-400">
                · Last saved {new Date(initialMarking.updatedAt).toLocaleString()}
                {initialMarking.markedByName
                  ? ` by ${initialMarking.markedByName}`
                  : ""}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="rounded-lg border border-navy-deep/15 bg-gray-50 px-4 py-2 text-right">
            <p className="text-[10px] font-bold uppercase tracking-wide text-navy-deep/50">
              Total Score
            </p>
            <p className="text-xl font-bold text-navy-deep">
              {liveTotal} <span className="text-sm font-semibold text-gray-400">/ 100</span>
            </p>
          </div>
        </div>
      </div>

      {/* Excel-style evaluation table */}
      <div className="mt-5 overflow-x-auto rounded-lg border border-slate-300">
        <table className="w-full min-w-[960px] border-collapse text-sm">
          <thead>
            <tr className="bg-navy-deep text-white text-left text-xs font-bold uppercase tracking-wide">
              <th className="w-10 border-r border-white/15 px-3 py-3 text-center">
                #
              </th>
              <th className="w-72 border-r border-white/15 px-4 py-3">
                Criteria
              </th>
              <th className="w-28 border-r border-white/15 px-3 py-3 text-center">
                {categoryMeta.numberLabel} Points
              </th>
              <th className="w-32 border-r border-white/15 px-3 py-3 text-center">
                Marks
              </th>
              <th className="border-r border-white/15 px-3 py-3">
                Remarks 1
              </th>
              <th className="border-r border-white/15 px-3 py-3">
                Remarks 2
              </th>
              <th className="px-3 py-3">
                Jury Remarks
              </th>
            </tr>
          </thead>
          <tbody>
            {MARKING_CRITERIA.map((criterion, index) => {
              const maxPoints = criterion.maxPoints[validCategory];
              const isLocked = maxPoints === null;
              const row = drafts.find((d) => d.key === criterion.key)!;
              const rowError = rowErrors[criterion.key];

              return (
                <tr
                  key={criterion.key}
                  className="border-t border-slate-300 odd:bg-slate-50/70 hover:bg-blue-50/30"
                >
                  <td className="border-r border-slate-300 px-3 py-3 text-center font-mono text-xs text-slate-500">
                    {index + 1}
                  </td>
                  <th
                    scope="row"
                    className="border-r border-slate-300 px-4 py-3 text-left align-top font-semibold text-navy-deep"
                  >
                    <span className="block text-sm leading-snug">
                      {criterion.label}
                    </span>
                    {criterion.description && (
                      <span className="mt-1 block text-xs font-normal text-slate-500">
                        {criterion.description}
                      </span>
                    )}
                  </th>
                  <td className="border-r border-slate-300 px-3 py-3 text-center align-middle font-bold text-navy-deep">
                    {isLocked ? (
                      <span className="text-slate-400" title="Not applicable for this category">
                        —
                      </span>
                    ) : (
                      maxPoints
                    )}
                  </td>
                  <td className="border-r border-slate-300 p-1.5 align-middle">
                    {isLocked ? (
                      <div className="flex h-10 items-center justify-center rounded bg-slate-100 text-xs font-semibold text-slate-400 select-none">
                        —
                      </div>
                    ) : (
                      <div>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={maxPoints}
                          step="0.5"
                          placeholder={`0–${maxPoints}`}
                          aria-label={`${criterion.label} marks (max ${maxPoints})`}
                          value={row.marksInput}
                          onChange={(e) =>
                            updateRow(criterion.key, {
                              marksInput: e.target.value,
                            })
                          }
                          className={[
                            "w-full rounded border px-2.5 py-2 text-center font-mono text-sm font-semibold focus:outline-none",
                            rowError
                              ? "border-red-500 bg-red-50 text-red-700 focus:border-red-600"
                              : "border-slate-300 bg-white text-navy-deep focus:border-accent-cyan",
                          ].join(" ")}
                        />
                        {rowError && (
                          <p className="mt-1 text-center text-[11px] font-semibold text-red-600">
                            {rowError}
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="border-r border-slate-300 p-1.5 align-top">
                    <textarea
                      rows={2}
                      maxLength={2000}
                      placeholder="Remarks 1…"
                      aria-label={`${criterion.label} Remarks 1`}
                      value={row.remarks1}
                      onChange={(e) =>
                        updateRow(criterion.key, { remarks1: e.target.value })
                      }
                      className="w-full min-w-[150px] resize-y rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-navy-deep focus:border-accent-cyan focus:outline-none"
                    />
                  </td>
                  <td className="border-r border-slate-300 p-1.5 align-top">
                    <textarea
                      rows={2}
                      maxLength={2000}
                      placeholder="Remarks 2…"
                      aria-label={`${criterion.label} Remarks 2`}
                      value={row.remarks2}
                      onChange={(e) =>
                        updateRow(criterion.key, { remarks2: e.target.value })
                      }
                      className="w-full min-w-[150px] resize-y rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-navy-deep focus:border-accent-cyan focus:outline-none"
                    />
                  </td>
                  <td className="p-1.5 align-top">
                    <textarea
                      rows={2}
                      maxLength={2000}
                      placeholder="Jury remarks…"
                      aria-label={`${criterion.label} Jury Remarks`}
                      value={row.juryRemarks}
                      onChange={(e) =>
                        updateRow(criterion.key, {
                          juryRemarks: e.target.value,
                        })
                      }
                      className="w-full min-w-[160px] resize-y rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-navy-deep focus:border-accent-cyan focus:outline-none"
                    />
                  </td>
                </tr>
              );
            })}
            {/* Total row matching the image's navy + gold footer */}
            <tr className="border-t-2 border-amber-400 bg-navy-deep text-white">
              <td className="border-r border-white/15 px-3 py-3 text-center font-bold">
                Σ
              </td>
              <th
                scope="row"
                className="border-r border-white/15 px-4 py-3 text-left text-xs font-bold uppercase tracking-wide"
              >
                TOTAL
              </th>
              <td className="border-r border-white/15 px-3 py-3 text-center text-base font-bold text-amber-300">
                100
              </td>
              <td className="border-r border-white/15 px-3 py-3 text-center text-base font-bold text-amber-300">
                {liveTotal}
              </td>
              <td
                colSpan={3}
                className="px-4 py-3 text-xs text-white/70"
              >
                {initialMarking.isMarked || liveTotal > 0
                  ? `Scored ${liveTotal} out of 100 points`
                  : "Enter marks (within category limits) and remarks, then click Save Marking."}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Footer actions */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs">
          {error && <span className="font-semibold text-red-600">{error}</span>}
          {!error && savedNotice && (
            <span className="font-semibold text-emerald-600">
              ✓ {savedNotice}
            </span>
          )}
          {!error && !savedNotice && isDirty && (
            <span className="font-semibold text-amber-600">
              Unsaved changes
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleReset}
            disabled={!isDirty || saving}
            className="rounded-lg border border-navy-deep/20 px-4 py-2 text-xs font-bold uppercase tracking-wide text-navy-deep/70 hover:border-navy-deep/40 disabled:opacity-40"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || Object.keys(rowErrors).length > 0}
            className="rounded-lg bg-navy-deep px-5 py-2.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-navy-deep/90 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save Marking"}
          </button>
        </div>
      </div>
    </section>
  );
}
