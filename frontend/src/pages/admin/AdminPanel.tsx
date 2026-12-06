import { useEffect, useState, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  adminSubmissions,
  type AdminSubmissionRow,
  AdminApiError,
} from "../../lib/adminApi";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { AWARD_CATEGORIES } from "../../lib/markingCriteria";

const STATUS_TABS = [
  { label: "All", value: "" },
  { label: "Draft", value: "DRAFT" },
  { label: "Submitted", value: "SUBMITTED" },
  { label: "Under Review", value: "UNDER_REVIEW" },
  { label: "Shortlisted", value: "SHORTLISTED" },
  { label: "Finalist", value: "FINALIST" },
  { label: "Winner", value: "WINNER" },
  { label: "Rejected", value: "REJECTED" },
] as const;

const CATEGORY_TABS = [
  { label: "All Categories", value: "" },
  ...AWARD_CATEGORIES.map((c) => ({
    label: c.shortLabel,
    value: c.value,
  })),
];

const MARKING_TABS = [
  { label: "All", value: "" },
  { label: "Marked", value: "MARKED" },
  { label: "Not Marked", value: "NOT_MARKED" },
] as const;

const COMMENT_TABS = [
  { label: "All", value: "" },
  { label: "Commented", value: "COMMENTED" },
  { label: "Not Commented", value: "NOT_COMMENTED" },
] as const;

const PAGE_SIZE = 25;

function statusBadgeClasses(status: string) {
  switch (status) {
    case "DRAFT":
      return "bg-gray-100 text-gray-600";
    case "SUBMITTED":
      return "bg-blue-100 text-blue-700";
    case "UNDER_REVIEW":
      return "bg-amber-100 text-amber-700";
    case "SHORTLISTED":
    case "FINALIST":
      return "bg-purple-100 text-purple-700";
    case "WINNER":
      return "bg-emerald-100 text-emerald-700";
    case "REJECTED":
      return "bg-red-100 text-red-700";
    default:
      return "bg-gray-100 text-gray-600";
  }
}

export default function AdminPanel() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { admin, logout } = useAdminAuth();

  const [status, setStatus] = useState(() => searchParams.get("status") ?? "");
  const [category, setCategory] = useState(
    () => searchParams.get("category") ?? "",
  );
  const [marking, setMarking] = useState(
    () => searchParams.get("marking") ?? "",
  );
  const [comments, setComments] = useState(
    () => searchParams.get("comments") ?? "",
  );
  const [search, setSearch] = useState(() => searchParams.get("search") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(
    () => searchParams.get("search") ?? "",
  );
  const [page, setPage] = useState(1);
  const [exportSubmittedOnly, setExportSubmittedOnly] = useState(false);

  const [rows, setRows] = useState<AdminSubmissionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sync filters to URL query params so navigating back preserves state.
  useEffect(() => {
    const next = new URLSearchParams();
    if (status) next.set("status", status);
    if (category) next.set("category", category);
    if (marking) next.set("marking", marking);
    if (comments) next.set("comments", comments);
    if (debouncedSearch) next.set("search", debouncedSearch);
    setSearchParams(next, { replace: true });
  }, [status, category, marking, comments, debouncedSearch, setSearchParams]);

  // Debounce search input so we don't fire a request per keystroke.
  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await adminSubmissions.list({
        status: status || undefined,
        category: category || undefined,
        marking: marking || undefined,
        comments: comments || undefined,
        search: debouncedSearch || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      setRows(result.rows);
      setTotal(result.total);
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to load submissions.",
      );
    } finally {
      setLoading(false);
    }
  }, [status, category, marking, comments, debouncedSearch, page]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleLogout() {
    await logout();
    navigate("/123456789/admin/login", { replace: true });
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="border-b border-gray-200 bg-white">
        <div className="mx-auto max-w-7xl px-6 py-5 flex items-center justify-between">
          <button
            onClick={() => navigate("/123456789/admin")}
            className="text-left"
          >
            <p className="text-xs font-bold uppercase tracking-wide text-navy-deep/50">
              HSEA 2026
            </p>
            <h1 className="text-xl font-bold text-navy-deep hover:text-accent-cyan transition-colors">
              Admin Panel
            </h1>
          </button>
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate("/123456789/admin")}
              className="text-xs font-bold uppercase tracking-wide text-navy-deep/60 hover:underline"
            >
              Dashboard
            </button>
            <button
              onClick={() => navigate("/123456789/admin/users")}
              className="text-xs font-bold uppercase tracking-wide text-navy-deep/60 hover:underline"
            >
              Users
            </button>
            <button
              onClick={() => navigate("/123456789/admin/accounts")}
              className="text-xs font-bold uppercase tracking-wide text-navy-deep/60 hover:underline"
            >
              Admin Accounts
            </button>
            <p className="text-sm text-gray-500">{admin?.fullName}</p>
            <button
              onClick={handleLogout}
              className="text-xs font-bold uppercase tracking-wide text-red-600 hover:underline"
            >
              Log Out
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-6 py-8 space-y-5">
        {/* Status tabs */}
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-navy-deep/50">
            Submission Status
          </p>
          <div className="flex flex-wrap gap-2">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                onClick={() => {
                  setStatus(tab.value);
                  setPage(1);
                }}
                className={[
                  "rounded-lg px-3.5 py-2 text-xs font-bold uppercase tracking-wide transition-colors",
                  status === tab.value
                    ? "bg-navy-deep text-white"
                    : "bg-white text-navy-deep/70 border border-navy-deep/15 hover:border-navy-deep/40",
                ].join(" ")}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category-wise choosing tabs */}
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-navy-deep/50">
            Category
          </p>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.value}
                onClick={() => {
                  setCategory(tab.value);
                  setPage(1);
                }}
                className={[
                  "rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wide transition-colors",
                  category === tab.value
                    ? "bg-accent-cyan text-white"
                    : "bg-white text-navy-deep/70 border border-navy-deep/15 hover:border-navy-deep/40",
                ].join(" ")}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Marking & comment filters */}
        <div className="flex flex-wrap gap-x-10 gap-y-5">
          {[
            { title: "Marking", tabs: MARKING_TABS, value: marking, set: setMarking },
            { title: "Comments", tabs: COMMENT_TABS, value: comments, set: setComments },
          ].map((group) => (
            <div key={group.title}>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-navy-deep/50">
                {group.title}
              </p>
              <div className="flex flex-wrap gap-2">
                {group.tabs.map((tab) => (
                  <button
                    key={tab.value}
                    onClick={() => {
                      group.set(tab.value);
                      setPage(1);
                    }}
                    className={[
                      "rounded-lg px-3.5 py-2 text-xs font-bold uppercase tracking-wide transition-colors",
                      group.value === tab.value
                        ? "bg-navy-deep text-white"
                        : "bg-white text-navy-deep/70 border border-navy-deep/15 hover:border-navy-deep/40",
                    ].join(" ")}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Search & Category-wise Excel Download bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4">
          <input
            type="text"
            placeholder="Search by Application ID, name, email, or project name…"
            value={search}
            maxLength={200}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full max-w-md rounded-lg border border-navy-deep/15 px-4 py-2.5 text-sm focus:border-accent-cyan focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <label className="mr-2 inline-flex items-center gap-1.5 text-xs font-medium text-navy-deep/70 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={exportSubmittedOnly}
                onChange={(e) => setExportSubmittedOnly(e.target.checked)}
                className="rounded border-gray-300 text-navy-deep focus:ring-accent-cyan"
              />
              Submitted only
            </label>

            <a
              href={adminSubmissions.exportUrl({
                category: category || undefined,
                status: exportSubmittedOnly
                  ? "ALL_SUBMITTED"
                  : status || undefined,
                marking: marking || undefined,
                comments: comments || undefined,
                search: debouncedSearch || undefined,
              })}
              className="rounded-lg bg-navy-deep px-3.5 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-navy-deep/90"
            >
              ↓ Download Excel (Current View)
            </a>

            {AWARD_CATEGORIES.map((cat, idx) => (
              <a
                key={cat.value}
                href={adminSubmissions.exportUrl({
                  category: cat.value,
                  status: exportSubmittedOnly ? "ALL_SUBMITTED" : undefined,
                  marking: marking || undefined,
                  comments: comments || undefined,
                })}
                title={`Download ${cat.value} Excel (.xlsx)`}
                className="rounded-lg border border-navy-deep/20 bg-gray-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-navy-deep hover:border-navy-deep/40 hover:bg-gray-100"
              >
                ↓ Cat {idx + 1} (.xlsx)
              </a>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs font-bold uppercase tracking-wide text-navy-deep/50">
                <th className="px-4 py-3">Application ID</th>
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Marks</th>
                <th className="px-4 py-3">Comments</th>
                <th className="px-4 py-3">Docs</th>
                <th className="px-4 py-3">Team</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-gray-400">
                    Loading…
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td
                    colSpan={11}
                    className="px-4 py-10 text-center text-red-600 font-semibold"
                  >
                    {error}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-gray-400">
                    No submissions found.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.application_id}
                    className="border-b border-gray-100 hover:bg-gray-50"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-navy-deep">
                      {row.application_id}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-navy-deep">
                        {row.full_name || "—"}
                      </p>
                      <p className="text-xs text-gray-400">
                        {row.email || "no email yet"}
                      </p>
                      {row.phone && (
                        <p className="text-xs text-gray-400">{row.phone}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-navy-deep">{row.project_name || "—"}</p>
                      <p className="text-xs text-gray-400">
                        {row.project_category || ""}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500">
                      {row.applicant_type === "IAB_MEMBER"
                        ? "IEB Member"
                        : "Student"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${statusBadgeClasses(
                          row.status,
                        )}`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {row.status === "DRAFT" ? (
                        <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-400">
                          Not Submitted
                        </span>
                      ) : row.is_marked ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                          {row.total_marks} / 100
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-500">
                          Not Marked
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 max-w-[200px]">
                      {row.latest_comment ? (
                        <div>
                          <p className="text-xs font-medium text-navy-deep break-words">
                            {row.latest_comment}
                          </p>
                          {row.comment_count > 1 && (
                            <span className="mt-0.5 inline-block text-[10px] font-semibold text-blue-700">
                              +{row.comment_count - 1} more
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-navy-deep">
                      {row.document_count}
                    </td>
                    <td className="px-4 py-3 text-center text-navy-deep">
                      {row.member_count}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-400">
                      {new Date(row.updated_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() =>
                            navigate(
                              `/123456789/admin/submissions/${row.application_id}`,
                            )
                          }
                          className="text-xs font-bold uppercase tracking-wide text-accent-cyan hover:underline"
                        >
                          View
                        </button>
                        {row.status !== "DRAFT" && (
                          <button
                            onClick={() =>
                              navigate(
                                `/123456789/admin/submissions/${row.application_id}?tab=marking`,
                              )
                            }
                            className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline"
                          >
                            Marking
                          </button>
                        )}
                        <button
                          onClick={() =>
                            navigate(
                              `/123456789/admin/submissions/${row.application_id}?tab=comments`,
                            )
                          }
                          className="text-xs font-bold uppercase tracking-wide text-blue-700 hover:underline"
                        >
                          Comment
                        </button>
                        <a
                          href={adminSubmissions.downloadUrl(row.application_id)}
                          className="text-xs font-bold uppercase tracking-wide text-navy-deep hover:underline"
                        >
                          ZIP
                        </a>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!loading && !error && total > 0 && (
          <div className="mt-4 flex items-center justify-between text-sm text-gray-500">
            <p>
              Showing {(page - 1) * PAGE_SIZE + 1}–
              {Math.min(page * PAGE_SIZE, total)} of {total}
            </p>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-navy-deep/15 px-3 py-1.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40"
              >
                Previous
              </button>
              <span className="px-2 py-1.5 text-xs font-bold text-navy-deep/60">
                Page {page} of {totalPages}
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-navy-deep/15 px-3 py-1.5 text-xs font-bold uppercase tracking-wide disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
