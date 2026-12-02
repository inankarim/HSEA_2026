import { useState } from "react";
import {
  adminSubmissions,
  AdminApiError,
  type AdminSubmissionComment,
} from "../../lib/adminApi";

interface Props {
  applicationId: string;
  comments: AdminSubmissionComment[];
  onAdded: (comment: AdminSubmissionComment) => void;
  onDeleted: (commentId: string) => void;
}

export default function SubmissionCommentsPanel({
  applicationId,
  comments,
  onAdded,
  onDeleted,
}: Props) {
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Please enter a comment before submitting.");
      return;
    }
    if (trimmed.length > 50) {
      setError("Comment cannot exceed 50 characters.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const { comment } = await adminSubmissions.addComment(
        applicationId,
        trimmed,
      );
      onAdded(comment);
      setText("");
    } catch (err) {
      setError(
        err instanceof AdminApiError ? err.message : "Failed to post comment.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(commentId: string) {
    setDeletingId(commentId);
    setError(null);
    try {
      await adminSubmissions.deleteComment(applicationId, commentId);
      onDeleted(commentId);
    } catch (err) {
      setError(
        err instanceof AdminApiError
          ? err.message
          : "Failed to delete comment.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-navy-deep">
            Admin Comments
          </h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Internal review notes for this submission ({comments.length}{" "}
            {comments.length === 1 ? "comment" : "comments"}).
          </p>
        </div>
      </div>

      {/* Add comment form */}
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <input
          type="text"
          maxLength={50}
          placeholder="Write a brief comment (max 50 characters)…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          className="w-full rounded-lg border border-navy-deep/15 px-3.5 py-2.5 text-sm text-navy-deep focus:border-accent-cyan focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            {error ? (
              <span className="font-semibold text-red-600">{error}</span>
            ) : (
              <span className="text-gray-400">
                {text.length}/50 characters
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={submitting || !text.trim() || text.trim().length > 50}
            className="rounded-lg bg-navy-deep px-5 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-navy-deep/90 disabled:opacity-50"
          >
            {submitting ? "Posting…" : "Post Comment"}
          </button>
        </div>
      </form>

      {/* Comment list */}
      <div className="mt-6 space-y-3">
        {comments.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-200 px-4 py-6 text-center text-sm text-gray-400">
            No comments yet.
          </p>
        ) : (
          comments.map((c) => (
            <div
              key={c.id}
              className="rounded-lg border border-gray-200 bg-gray-50/70 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-navy-deep">
                    {c.authorName}
                  </span>
                  <span className="text-gray-400">·</span>
                  <span className="text-gray-500">
                    {new Date(c.createdAt).toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={deletingId === c.id}
                  onClick={() => handleDelete(c.id)}
                  className="text-xs font-bold uppercase tracking-wide text-red-600 hover:underline disabled:opacity-40"
                >
                  {deletingId === c.id ? "Deleting…" : "Delete"}
                </button>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-navy-deep">
                {c.commentText}
              </p>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
