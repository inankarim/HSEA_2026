import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

export const SUBMISSIONS_CLOSED = true;
export const SUBMISSION_CLOSED_MESSAGE =
  "Submission is over. Please try again next time.";

export function SubmissionClosedModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-navy-deep/65 px-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submission-closed-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-navy-deep/10 bg-white p-7 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold uppercase tracking-[2px] text-amber-800">
          HSEA 2026
        </span>
        <h2
          id="submission-closed-title"
          className="mt-4 text-2xl font-bold text-navy-deep"
        >
          Submissions Closed
        </h2>
        <p className="mt-3 text-base leading-relaxed text-gray-600">
          {SUBMISSION_CLOSED_MESSAGE}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-lg bg-navy-deep px-6 py-3 text-sm font-bold uppercase tracking-wide text-white transition-colors hover:bg-navy-deep/90"
        >
          Close
        </button>
      </div>
    </div>
  );
}

export function SubmissionClosedNotice() {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-lg px-6 py-24 text-center">
      <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-bold uppercase tracking-[2px] text-amber-800">
        HSEA 2026
      </span>
      <h1 className="mt-4 text-3xl font-bold text-navy-deep">
        Submissions Closed
      </h1>
      <p className="mt-4 text-base leading-relaxed text-gray-600">
        {SUBMISSION_CLOSED_MESSAGE}
      </p>
      <button
        type="button"
        onClick={() => navigate("/dashboard")}
        className="mt-8 rounded-lg bg-navy-deep px-6 py-3 text-sm font-bold uppercase tracking-wide text-white transition-colors hover:bg-navy-deep/90"
      >
        Back to Home
      </button>
    </div>
  );
}
