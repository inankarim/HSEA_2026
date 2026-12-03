import { env } from "../config/env.js";
import { fail } from "../utils/apiResponse.js";

export const SUBMISSION_CLOSED_MESSAGE =
  "Submission is over. Please try again next time.";

/**
 * Blocks applicant submission creation, draft edits, document uploads,
 * and final submissions when the submission window is closed.
 */
export function requireSubmissionsOpen(req, res, next) {
  if (!env.SUBMISSIONS_OPEN) {
    return fail(res, SUBMISSION_CLOSED_MESSAGE, 403);
  }
  return next();
}
