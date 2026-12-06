import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { validate } from "../middleware/validation.middleware.js";
import { requireAdmin } from "../middleware/adminAuth.middleware.js";
import { globalApiLimiter } from "../middleware/rateLimit.middleware.js";
import { fail } from "../utils/apiResponse.js";
import { strongPasswordSchema } from "../validators/auth.validators.js";
import {
  login,
  logout,
  me,
  changePassword,
  updateStatus,
  list,
  exportExcel,
  detail,
  saveMarking,
  addComment,
  deleteComment,
  downloadZip,
  kpis,
  listUsersHandler,
  userDetailHandler,
  resetUserPasswordHandler,
  deleteUserHandler,
  listAdminsHandler,
  deleteAdminHandler,
} from "../controllers/admin.controller.js";
import { MARKING_CATEGORIES } from "../config/markingCriteria.js";

import { isValidApplicationIdFormat } from "../utils/applicationId.js";

const router = Router();

// Every admin route previously bypassed the global API rate limiter because
// this router is mounted before it in app.js. Applying it here directly
// guarantees admin routes are throttled regardless of mount order —
// endpoints like /kpis, /submissions/:id/download, and /users have their
// own stricter limiters only where noted below; everything else still
// needs at least this baseline.
router.use(globalApiLimiter);

const applicationIdParamSchema = z
  .object({
    applicationId: z
      .string()
      .refine(isValidApplicationIdFormat, "Invalid Application ID format."),
  })
  .passthrough();
// Deliberately tight and separate from the applicant loginLimiter —
// this endpoint guards access to every applicant's PII and documents.
const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) =>
    fail(res, "Too many login attempts. Please wait and try again.", 429),
});

const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(1),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: strongPasswordSchema,
  })
  .strict();

// Query params for /submissions and /users were previously read straight
// off req.query with no schema at all (page/pageSize parsed ad hoc in the
// controller with no upper bound) — pageSize could be set arbitrarily high
// to dump an entire table in one response. Coercing + clamping here fixes
// both the missing validation and the unbounded page size in one place.
const STATUS_VALUES = [
  "ALL_SUBMITTED",
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "SHORTLISTED",
  "FINALIST",
  "WINNER",
  "REJECTED",
];

const MARKING_FILTER_VALUES = ["MARKED", "NOT_MARKED"];
const COMMENT_FILTER_VALUES = ["COMMENTED", "NOT_COMMENTED"];

const listSubmissionsQuerySchema = z
  .object({
    status: z.enum(STATUS_VALUES).optional(),
    category: z.enum(MARKING_CATEGORIES).optional(),
    marking: z.enum(MARKING_FILTER_VALUES).optional(),
    comments: z.enum(COMMENT_FILTER_VALUES).optional(),
    applicantType: z.enum(["IAB_MEMBER", "STUDENT"]).optional(),
    search: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

const exportSubmissionsQuerySchema = z
  .object({
    status: z.enum(STATUS_VALUES).optional(),
    category: z.enum(MARKING_CATEGORIES).optional(),
    marking: z.enum(MARKING_FILTER_VALUES).optional(),
    comments: z.enum(COMMENT_FILTER_VALUES).optional(),
    search: z.string().trim().max(200).optional(),
  })
  .strict();

const saveMarkingBodySchema = z
  .object({
    entries: z
      .array(
        z
          .object({
            key: z.string().min(1).max(100),
            marks: z.union([z.number(), z.string(), z.null()]).optional(),
            remarks1: z.string().max(2000).optional(),
            remarks2: z.string().max(2000).optional(),
            juryRemarks: z.string().max(2000).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

const commentParamSchema = z
  .object({
    applicationId: z
      .string()
      .refine(isValidApplicationIdFormat, "Invalid Application ID format."),
    commentId: z.string().uuid("Invalid comment ID."),
  })
  .passthrough();

const addCommentBodySchema = z
  .object({
    commentText: z
      .string()
      .trim()
      .min(1, "Comment cannot be empty.")
      .max(50, "Comment cannot exceed 50 characters."),
  })
  .strict();

const listUsersQuerySchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

// ... after the existing login/logout/me/password routes:

router.get(
  "/submissions",
  requireAdmin,
  validate(listSubmissionsQuerySchema, "query"),
  list,
);

router.get(
  "/submissions/export",
  requireAdmin,
  validate(exportSubmissionsQuerySchema, "query"),
  exportExcel,
);

router.get(
  "/submissions/:applicationId",
  requireAdmin,
  validate(applicationIdParamSchema, "params"),
  detail,
);

router.put(
  "/submissions/:applicationId/marking",
  requireAdmin,
  validate(applicationIdParamSchema, "params"),
  validate(saveMarkingBodySchema, "body"),
  saveMarking,
);

router.post(
  "/submissions/:applicationId/comments",
  requireAdmin,
  validate(applicationIdParamSchema, "params"),
  validate(addCommentBodySchema, "body"),
  addComment,
);

router.delete(
  "/submissions/:applicationId/comments/:commentId",
  requireAdmin,
  validate(commentParamSchema, "params"),
  deleteComment,
);

router.get(
  "/submissions/:applicationId/download",
  requireAdmin,
  validate(applicationIdParamSchema, "params"),
  downloadZip,
);

router.post("/login", adminLoginLimiter, validate(loginSchema), login);
router.post("/logout", requireAdmin, logout);
router.get("/me", requireAdmin, me);
router.put(
  "/password",
  requireAdmin,
  validate(changePasswordSchema),
  changePassword,
);

router.put(
  "/submissions/:applicationId/status",
  requireAdmin,
  validate(applicationIdParamSchema, "params"),
  updateStatus,
);

router.get("/kpis", requireAdmin, kpis);

const userIdParamSchema = z
  .object({ userId: z.string().uuid("Invalid user ID.") })
  .passthrough();
const adminIdParamSchema = z
  .object({ adminId: z.string().uuid("Invalid admin ID.") })
  .passthrough();
const deleteCodeSchema = z.object({ code: z.string().min(1) }).strict();

const destructiveActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) =>
    fail(res, "Too many attempts. Please wait and try again.", 429),
});

router.get(
  "/users",
  requireAdmin,
  validate(listUsersQuerySchema, "query"),
  listUsersHandler,
);
router.get(
  "/users/:userId",
  requireAdmin,
  validate(userIdParamSchema, "params"),
  userDetailHandler,
);
router.post(
  "/users/:userId/reset-password",
  requireAdmin,
  destructiveActionLimiter,
  validate(userIdParamSchema, "params"),
  validate(deleteCodeSchema, "body"),
  resetUserPasswordHandler,
);
router.delete(
  "/users/:userId",
  requireAdmin,
  destructiveActionLimiter,
  validate(userIdParamSchema, "params"),
  validate(deleteCodeSchema, "body"),
  deleteUserHandler,
);

router.get("/admins", requireAdmin, listAdminsHandler);
router.delete(
  "/admins/:adminId",
  requireAdmin,
  destructiveActionLimiter,
  validate(adminIdParamSchema, "params"),
  validate(deleteCodeSchema, "body"),
  deleteAdminHandler,
);

export default router;
