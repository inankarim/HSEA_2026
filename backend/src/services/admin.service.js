import bcrypt from "bcrypt";
import { pool } from "../config/database.js";
import { ApiError } from "../middleware/error.middleware.js";
import { logger } from "../utils/logger.js";
import { storage } from "../storage/index.js";
import archiver from "archiver";
import { getAnalyticsSummary } from "./analytics.service.js";
import crypto from "node:crypto";
import path from "node:path";
import { env } from "../config/env.js";
import { deleteImageUpload } from "./pictureUpload.service.js";
import { DOCUMENT_TYPES } from "../config/documentType.js";
import {
  assertSubmissionCanBeMarked,
  buildDefaultMarkingEntries,
  validateAndComputeMarking,
} from "../config/markingCriteria.js";
import { generateXlsxBuffer } from "../utils/xlsxExport.js";
const BCRYPT_ROUNDS = 12;

function toPublicAdmin(row) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    mustChangePassword: row.must_change_password,
    sessionVersion: row.session_version,
  };
}

const VALID_STATUS_TRANSITIONS = [
  "SUBMITTED",
  "UNDER_REVIEW",
  "SHORTLISTED",
  "FINALIST",
  "WINNER",
  "REJECTED",
];

export async function loginAdmin({ email, password }) {
  const result = await pool.query(
    "SELECT * FROM admin_users WHERE LOWER(email) = $1",
    [email.toLowerCase()],
  );

  // Same timing-safe pattern as auth.service.js's loginUser — always run
  // bcrypt.compare even when no row matched, so response time doesn't
  // reveal whether the email exists.
  const row = result.rows[0];
  const hashToCompare =
    row?.password_hash ||
    "$2b$12$CwTycUXWue0Thq9StjUM0uJ8i8Jm3q3q3q3q3q3q3q3q3q3q3q3q3";

  const passwordMatches = await bcrypt.compare(password, hashToCompare);

  if (!row || !passwordMatches) {
    throw new ApiError("Invalid credentials.", 401);
  }

  // Bump session_version so any token from a previous admin session
  // (e.g. a still-open browser elsewhere) stops working immediately.
  const bumped = await pool.query(
    "UPDATE admin_users SET session_version = session_version + 1, last_active_at = now() WHERE id = $1 RETURNING *",
    [row.id],
  );
  const admin = bumped.rows[0];

  await logAdminAction(admin.id, "LOGIN");
  logger.info("Admin logged in", { adminId: admin.id, email: admin.email });

  return toPublicAdmin(admin);
}

export async function changeAdminPassword(
  adminId,
  { currentPassword, newPassword },
) {
  const result = await pool.query("SELECT * FROM admin_users WHERE id = $1", [
    adminId,
  ]);
  if (result.rowCount === 0) {
    throw new ApiError("Admin account not found.", 404);
  }
  const row = result.rows[0];

  const matches = await bcrypt.compare(currentPassword, row.password_hash);
  if (!matches) {
    throw new ApiError("Current password is incorrect.", 401);
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  // Bump session_version too — a password change should invalidate any
  // other active session for this account, not just the one making the
  // change (that one gets a freshly re-signed token, see
  // admin.controller.js's changePassword handler).
  const updated = await pool.query(
    `UPDATE admin_users
        SET password_hash = $1, must_change_password = FALSE,
            session_version = session_version + 1, last_active_at = now(),
            updated_at = now()
      WHERE id = $2
      RETURNING *`,
    [newHash, adminId],
  );

  logger.info("Admin changed password", { adminId });
  return toPublicAdmin(updated.rows[0]);
}

/**
 * Bumps session_version so the admin cookie just cleared client-side
 * also stops being independently usable server-side.
 */
export async function logoutAdmin(adminId) {
  await pool.query(
    "UPDATE admin_users SET session_version = session_version + 1 WHERE id = $1",
    [adminId],
  );
}
// EXISTS subqueries (not the list query's LEFT JOIN) so the same WHERE
// clause also works in the plain COUNT(*) query, which has no joins.
const MARKED_SQL = `EXISTS (SELECT 1 FROM submission_markings smf
  WHERE smf.application_id = s.application_id AND smf.is_marked)`;
const COMMENTED_SQL = `EXISTS (SELECT 1 FROM submission_comments scf
  WHERE scf.application_id = s.application_id)`;

export function buildSubmissionFilterClause({
  status,
  category,
  search,
  applicantType,
  marking,
  comments,
}) {
  const conditions = [];
  const values = [];
  let i = 1;

  if (status === "ALL_SUBMITTED") {
    conditions.push(`s.status != 'DRAFT'`);
  } else if (status) {
    conditions.push(`s.status = $${i++}`);
    values.push(status);
  }
  if (category) {
    conditions.push(`s.project_category = $${i++}`);
    values.push(category);
  }
  if (applicantType) {
    conditions.push(`s.applicant_type = $${i++}`);
    values.push(applicantType);
  }
  if (marking === "MARKED") conditions.push(MARKED_SQL);
  else if (marking === "NOT_MARKED") conditions.push(`NOT ${MARKED_SQL}`);
  if (comments === "COMMENTED") conditions.push(COMMENTED_SQL);
  else if (comments === "NOT_COMMENTED") conditions.push(`NOT ${COMMENTED_SQL}`);
  if (search) {
    conditions.push(
      `(s.application_id ILIKE $${i} OR s.full_name ILIKE $${i} OR s.email ILIKE $${i} OR s.project_name ILIKE $${i})`,
    );
    values.push(`%${search}%`);
    i += 1;
  }

  return {
    where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
    values,
    nextParamIndex: i,
  };
}

export async function listSubmissions({
  status,
  category,
  search,
  applicantType,
  marking,
  comments,
  page = 1,
  pageSize = 25,
}) {
  const { where, values, nextParamIndex } = buildSubmissionFilterClause({
    status,
    category,
    search,
    applicantType,
    marking,
    comments,
  });
  let i = nextParamIndex;
  const limitParam = i++;
  const offsetParam = i++;
  const offset = (page - 1) * pageSize;

  // document_count / member_count via correlated subqueries, so the list
  // view can show completeness at a glance without a second round trip.
  const rows = await pool.query(
    `SELECT
        s.application_id, s.status, s.applicant_type, s.full_name, s.email, s.phone,
        s.project_name, s.project_category, s.created_at, s.updated_at, s.submitted_at,
        COALESCE(sm.is_marked, FALSE) AS is_marked,
        CASE WHEN COALESCE(sm.is_marked, FALSE) THEN sm.total_marks::float8 ELSE NULL END AS total_marks,
        (SELECT COUNT(*)::int FROM submission_comments sc
          WHERE sc.application_id = s.application_id) AS comment_count,
        (SELECT sc.comment_text FROM submission_comments sc
          WHERE sc.application_id = s.application_id
          ORDER BY sc.created_at DESC LIMIT 1) AS latest_comment,
        (SELECT COUNT(*)::int FROM submission_documents d
          WHERE d.application_id = s.application_id AND d.upload_status = 'UPLOADED') AS document_count,
        (SELECT COUNT(*)::int FROM submission_members m
          WHERE m.application_id = s.application_id) AS member_count
      FROM submissions s
      LEFT JOIN submission_markings sm ON sm.application_id = s.application_id
      ${where}
      ORDER BY s.updated_at DESC
      LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...values, pageSize, offset],
  );

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS count FROM submissions s ${where}`,
    values,
  );

  return { rows: rows.rows, total: countResult.rows[0].count, page, pageSize };
}

// --- detail -----------------------------------------------------------

function toAdminDocumentView(row) {
  return {
    id: row.id,
    documentType: row.document_type,
    memberId: row.submission_member_id || undefined,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    uploadStatus: row.upload_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    // storage_path intentionally omitted — admin only ever gets the
    // whole-folder zip, never a path to an individual file.
  };
}

function toAdminMarkingView(row, projectCategory, applicationId) {
  if (!row) {
    return {
      applicationId,
      projectCategory: projectCategory || null,
      criteriaScores: buildDefaultMarkingEntries(projectCategory),
      totalMarks: 0,
      isMarked: false,
      markedByName: null,
      updatedAt: null,
    };
  }

  return {
    applicationId: row.application_id,
    projectCategory: row.project_category,
    criteriaScores: Array.isArray(row.criteria_scores)
      ? row.criteria_scores
      : buildDefaultMarkingEntries(row.project_category),
    totalMarks: Number(row.total_marks ?? 0),
    isMarked: Boolean(row.is_marked),
    markedByName: row.marked_by_name || null,
    updatedAt: row.updated_at || null,
  };
}

function toAdminCommentView(row) {
  return {
    id: row.id,
    applicationId: row.application_id,
    adminId: row.admin_id || null,
    authorName: row.author_name || "Admin",
    commentText: row.comment_text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getSubmissionFull(applicationId) {
  const subResult = await pool.query(
    "SELECT * FROM submissions WHERE application_id = $1",
    [applicationId],
  );
  if (subResult.rowCount === 0) {
    throw new ApiError("Submission not found.", 404);
  }
  const submission = subResult.rows[0];

  const [members, documents, memberDocs, markingResult, commentsResult] =
    await Promise.all([
      pool.query(
        "SELECT * FROM submission_members WHERE application_id = $1 ORDER BY is_team_leader DESC, display_order ASC",
        [applicationId],
      ),
      pool.query(
        "SELECT * FROM submission_documents WHERE application_id = $1 AND submission_member_id IS NULL",
        [applicationId],
      ),
      pool.query(
        "SELECT * FROM submission_documents WHERE application_id = $1 AND submission_member_id IS NOT NULL",
        [applicationId],
      ),
      pool.query(
        `SELECT sm.*, au.full_name AS marked_by_name
           FROM submission_markings sm
           LEFT JOIN admin_users au ON au.id = sm.marked_by
          WHERE sm.application_id = $1`,
        [applicationId],
      ),
      pool.query(
        `SELECT sc.*, au.full_name AS author_name
           FROM submission_comments sc
           LEFT JOIN admin_users au ON au.id = sc.admin_id
          WHERE sc.application_id = $1
          ORDER BY sc.created_at DESC`,
        [applicationId],
      ),
    ]);

  return {
    submission,
    members: members.rows,
    documents: documents.rows.map(toAdminDocumentView),
    memberDocuments: memberDocs.rows.map(toAdminDocumentView),
    marking: toAdminMarkingView(
      markingResult.rows[0],
      submission.project_category,
      applicationId,
    ),
    comments: commentsResult.rows.map(toAdminCommentView),
  };
}

export async function addSubmissionComment(applicationId, commentText, adminId) {
  const trimmed = typeof commentText === "string" ? commentText.trim() : "";
  if (!trimmed) {
    throw new ApiError("Comment text is required.", 422);
  }
  if (trimmed.length > 50) {
    throw new ApiError("Comment cannot exceed 50 characters.", 422);
  }

  const subCheck = await pool.query(
    "SELECT application_id FROM submissions WHERE application_id = $1",
    [applicationId],
  );
  if (subCheck.rowCount === 0) {
    throw new ApiError("Submission not found.", 404);
  }

  const inserted = await pool.query(
    `INSERT INTO submission_comments (application_id, admin_id, comment_text)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [applicationId, adminId, trimmed],
  );

  const adminRes = await pool.query(
    "SELECT full_name FROM admin_users WHERE id = $1",
    [adminId],
  );

  await logAdminAction(adminId, "ADD_COMMENT", applicationId);
  logger.info("Admin added submission comment", {
    adminId,
    applicationId,
    commentId: inserted.rows[0].id,
  });

  return toAdminCommentView({
    ...inserted.rows[0],
    author_name: adminRes.rows[0]?.full_name || "Admin",
  });
}

export async function deleteSubmissionComment(applicationId, commentId, adminId) {
  const result = await pool.query(
    `DELETE FROM submission_comments
      WHERE id = $1 AND application_id = $2
      RETURNING id`,
    [commentId, applicationId],
  );
  if (result.rowCount === 0) {
    throw new ApiError("Comment not found.", 404);
  }

  await logAdminAction(adminId, "DELETE_COMMENT", {
    applicationId,
    targetType: "COMMENT",
    targetId: commentId,
  });
  logger.info("Admin deleted submission comment", {
    adminId,
    applicationId,
    commentId,
  });

  return { deletedId: commentId };
}

export async function saveSubmissionMarking(applicationId, entries, adminId) {
  const subResult = await pool.query(
    "SELECT application_id, project_category, status FROM submissions WHERE application_id = $1",
    [applicationId],
  );
  if (subResult.rowCount === 0) {
    throw new ApiError("Submission not found.", 404);
  }
  const submission = subResult.rows[0];
  assertSubmissionCanBeMarked(submission);
  const { criteriaScores, totalMarks, isMarked } = validateAndComputeMarking(
    submission.project_category,
    entries,
  );

  const saved = await pool.query(
    `INSERT INTO submission_markings (
        application_id, project_category, criteria_scores, total_marks, is_marked, marked_by
      ) VALUES ($1, $2, $3::jsonb, $4, $5, $6)
      ON CONFLICT (application_id) DO UPDATE SET
        project_category = EXCLUDED.project_category,
        criteria_scores = EXCLUDED.criteria_scores,
        total_marks = EXCLUDED.total_marks,
        is_marked = EXCLUDED.is_marked,
        marked_by = EXCLUDED.marked_by,
        updated_at = now()
      RETURNING *`,
    [
      applicationId,
      submission.project_category,
      JSON.stringify(criteriaScores),
      totalMarks,
      isMarked,
      adminId,
    ],
  );

  const adminRes = await pool.query(
    "SELECT full_name FROM admin_users WHERE id = $1",
    [adminId],
  );

  await logAdminAction(adminId, "SAVE_MARKING", applicationId);
  logger.info("Admin saved submission marking", {
    adminId,
    applicationId,
    totalMarks,
    isMarked,
  });

  return toAdminMarkingView(
    {
      ...saved.rows[0],
      marked_by_name: adminRes.rows[0]?.full_name || null,
    },
    submission.project_category,
    applicationId,
  );
}

export function formatSubmittedDocsSummary(row) {
  const types = Array.isArray(row.uploaded_doc_types)
    ? row.uploaded_doc_types
    : [];
  const totalUploaded = Number(row.total_uploaded_docs || 0);
  const labels = types.map((t) => DOCUMENT_TYPES[t]?.label || t);

  const parts = [];
  if (totalUploaded > 0) {
    parts.push(
      `${totalUploaded} file${totalUploaded === 1 ? "" : "s"}${
        labels.length ? `: ${labels.join(", ")}` : ""
      }`,
    );
  }
  if (row.google_drive_url) {
    parts.push("Google Drive");
  }
  return parts.length > 0 ? parts.join(" | ") : "None";
}

export async function exportSubmissionsXlsx({
  category,
  status,
  search,
  marking,
  comments,
  adminId,
}) {
  const { where, values } = buildSubmissionFilterClause({
    status,
    category,
    search,
    marking,
    comments,
  });

  const result = await pool.query(
    `SELECT
        s.application_id,
        s.full_name,
        s.project_name,
        s.project_category,
        s.status,
        s.phone,
        s.email,
        s.google_drive_url,
        COALESCE(sm.is_marked, FALSE) AS is_marked,
        CASE WHEN COALESCE(sm.is_marked, FALSE) THEN sm.total_marks::float8 ELSE NULL END AS total_marks,
        COALESCE(
          (
            SELECT ARRAY_AGG(d.document_type ORDER BY d.document_type)
            FROM submission_documents d
            WHERE d.application_id = s.application_id
              AND d.submission_member_id IS NULL
              AND d.upload_status = 'UPLOADED'
          ),
          ARRAY[]::varchar[]
        ) AS uploaded_doc_types,
        (
          SELECT COUNT(*)::int
          FROM submission_documents d
          WHERE d.application_id = s.application_id
            AND d.upload_status = 'UPLOADED'
        ) AS total_uploaded_docs,
        COALESCE(
          (
            SELECT STRING_AGG(
              COALESCE(au.full_name, 'Admin') || ': ' || sc.comment_text,
              ' | ' ORDER BY sc.created_at DESC
            )
            FROM submission_comments sc
            LEFT JOIN admin_users au ON au.id = sc.admin_id
            WHERE sc.application_id = s.application_id
          ),
          ''
        ) AS comments_summary
      FROM submissions s
      LEFT JOIN submission_markings sm ON sm.application_id = s.application_id
      ${where}
      ORDER BY s.project_category ASC NULLS LAST, sm.total_marks DESC NULLS LAST, s.updated_at DESC`,
    values,
  );

  const columns = [
    "Applicant ID",
    "Name",
    "Project Name",
    "Category",
    "Status",
    "Already Marked",
    "Marks",
    "Submitted Doc",
    "Google Drive URL",
    "Phone No",
    "Email",
    "Comments",
  ];

  const rows = result.rows.map((r) => [
    r.application_id,
    r.full_name || "",
    r.project_name || "",
    r.project_category || "",
    r.status,
    r.is_marked ? "Yes" : "No",
    r.is_marked && r.total_marks !== null ? Number(r.total_marks) : "",
    formatSubmittedDocsSummary(r),
    r.google_drive_url || "",
    r.phone || "",
    r.email || "",
    r.comments_summary || "",
  ]);

  const slug = category
    ? category.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "")
    : "All_Categories";
  const filterTags = [
    marking === "MARKED" && "Marked",
    marking === "NOT_MARKED" && "Not_Marked",
    comments === "COMMENTED" && "Commented",
    comments === "NOT_COMMENTED" && "Not_Commented",
  ].filter(Boolean);
  const filename = `HSEA2026_${slug}${filterTags.map((t) => `_${t}`).join("")}_Submissions.xlsx`;

  const buffer = await generateXlsxBuffer({
    sheetName: category || "All Submissions",
    columns,
    rows,
  });

  await logAdminAction(adminId, "EXPORT_SUBMISSIONS", {
    targetType: "EXPORT",
    targetId: category || "ALL",
  });
  logger.info("Admin exported submissions Excel", {
    adminId,
    category: category || "ALL",
    status: status || "ALL",
    marking: marking || "ALL",
    comments: comments || "ALL",
    count: rows.length,
  });

  return { buffer, filename };
}

// --- zip download -------------------------------------------------------

function buildTextSummary(s, members) {
  const lines = [
    `Application ID: ${s.application_id}`,
    `Status: ${s.status}`,
    `Applicant: ${s.full_name} <${s.email}> (${s.phone || "no phone"})`,
    `Applicant Type: ${s.applicant_type === "IAB_MEMBER" ? "IEB Member" : "Student"}`,
    s.applicant_type === "IAB_MEMBER"
      ? `IEB Membership: ${s.iab_membership_number || "—"} (${s.iab_verification_status})`
      : `University: ${s.university_name || "—"} <${s.university_email || "—"}> (${s.university_verification_status})`,
    `Applicant is Team Leader: ${s.applicant_is_team_leader ? "Yes" : "No"}`,
    "",
    `Project: ${s.project_name} (${s.project_category})`,
    `Location: ${s.project_location || "—"}   Status: ${s.project_status || "—"}`,
    `Lead Engineer: ${s.lead_engineer || "—"}   Completion Year: ${s.completion_year || "—"}`,
    "",
    "--- Client Information ---",
    `Name: ${s.client_name || "—"}`,
    `Address: ${s.client_address || "—"}`,
    `Contact: ${s.client_contact_number || "—"}   Email: ${s.client_email || "—"}`,
    `(Legacy Client/Owner field: ${s.client_owner || "—"})`,
    "",
    "--- Executive Summary ---",
    s.executive_summary || "(none — see uploaded PDF/image if provided)",
    "",
    "--- Project Description ---",
    s.project_description || "(none — see uploaded PDF if provided)",
    "",
    "--- Design Demonstration ---",
    s.design_demonstration || "(none — see uploaded PDF if provided)",
    "",
    "--- Material Specifications ---",
    s.material_specifications || "(none)",
    "",
    "--- Construction Technology ---",
    s.construction_technology || "(none)",
    "",
    "--- Costing ---",
    s.costing || "(none — see uploaded PDF if provided)",
    "",
    "--- Covering Letter ---",
    s.covering_letter || "(none — see uploaded PDF if provided)",
    "",
    `Google Drive Folder: ${s.google_drive_url || "—"}`,
    "",
    "--- Declarations ---",
    `Information Confirmed: ${s.information_confirmed}`,
    `Files Uploaded Confirmed: ${s.files_uploaded_confirmed}`,
    `Naming Convention Confirmed: ${s.naming_convention_confirmed}`,
    `Authenticity Confirmed: ${s.authenticity_confirmed}`,
    `Terms Accepted: ${s.terms_accepted}`,
    "",
    `Created: ${s.created_at}   Submitted: ${s.submitted_at || "not yet submitted (DRAFT)"}`,
    "",
    "--- Team Members ---",
    ...(members.length
      ? members.map(
          (m) =>
            `- ${m.full_name}${m.is_team_leader ? " (Team Leader)" : ""} — ${m.email || "no email"} — ${
              m.applicant_type === "IAB_MEMBER"
                ? `IEB: ${m.iab_membership_number || "—"} (${m.iab_verification_status})`
                : `Univ: ${m.university_name || "—"} (${m.university_verification_status})`
            }`,
        )
      : ["(no additional team members)"]),
  ];
  return lines.join("\n");
}

export async function streamApplicantZip(applicationId, res) {
  // Reuse the same query as detail — but we need the RAW rows here
  // (with storage_path) since this function, unlike the detail endpoint,
  // is the one place allowed to touch actual file bytes.
  const subResult = await pool.query(
    "SELECT * FROM submissions WHERE application_id = $1",
    [applicationId],
  );
  if (subResult.rowCount === 0) {
    throw new ApiError("Submission not found.", 404);
  }
  const submission = subResult.rows[0];

  const [membersResult, documentsResult, memberDocsResult] = await Promise.all([
    pool.query(
      "SELECT * FROM submission_members WHERE application_id = $1 ORDER BY is_team_leader DESC, display_order ASC",
      [applicationId],
    ),
    pool.query(
      "SELECT * FROM submission_documents WHERE application_id = $1 AND submission_member_id IS NULL",
      [applicationId],
    ),
    pool.query(
      "SELECT * FROM submission_documents WHERE application_id = $1 AND submission_member_id IS NOT NULL",
      [applicationId],
    ),
  ]);

  const members = membersResult.rows;
  const documents = documentsResult.rows;
  const memberDocuments = memberDocsResult.rows;

  res.setHeader("Content-Type", "application/zip");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${applicationId}.zip"`,
  );

  const archive = archiver("zip", { zlib: { level: 9 } });
  archive.on("error", (err) => {
    logger.error("Archiver error while building applicant zip", {
      applicationId,
      error: err.message,
    });
    if (!res.headersSent) {
      res.status(500).end();
    } else {
      res.destroy(err);
    }
  });
  archive.pipe(res);

  for (const doc of documents) {
    if (doc.upload_status !== "UPLOADED") continue;
    if (!(await storage.exists(doc.storage_path))) continue;
    const ext = doc.original_filename.match(/\.[^.]+$/)?.[0] || "";
    archive.append(storage.createReadStream(doc.storage_path), {
      name: `${doc.document_type}${ext}`,
    });
  }

  const memberById = new Map(members.map((m) => [m.id, m]));
  for (const doc of memberDocuments) {
    if (doc.upload_status !== "UPLOADED") continue;
    if (!(await storage.exists(doc.storage_path))) continue;
    const member = memberById.get(doc.submission_member_id);
    const label = member
      ? `${member.display_order ?? ""}_${member.full_name}`
          .replace(/[^\w\- ]/g, "")
          .trim()
      : doc.submission_member_id;
    const ext = doc.original_filename.match(/\.[^.]+$/)?.[0] || "";
    archive.append(storage.createReadStream(doc.storage_path), {
      name: `members/${label}/${doc.document_type}${ext}`,
    });
  }

  const summary = buildTextSummary(submission, members);
  archive.append(Buffer.from(summary, "utf8"), { name: "SUBMISSION_INFO.txt" });

  await archive.finalize();

  logger.info("Admin downloaded applicant zip", { applicationId });
}

// Admins can only move a submission between post-submission states — DRAFT
// is applicant-owned and never admin-settable; going back TO draft would
// also reopen editing/upload routes for the applicant, which is not
// something a status change from the admin panel should ever trigger.

export async function updateSubmissionStatus(
  applicationId,
  newStatus,
  adminId,
) {
  if (!VALID_STATUS_TRANSITIONS.includes(newStatus)) {
    throw new ApiError("Invalid status value.", 422);
  }

  const result = await pool.query(
    `UPDATE submissions
        SET status = $1, updated_at = now()
      WHERE application_id = $2 AND status != 'DRAFT'
      RETURNING application_id, status`,
    [newStatus, applicationId],
  );

  if (result.rowCount === 0) {
    // Either the applicationId doesn't exist, or it's still a DRAFT —
    // distinguish the two for a clearer error message.
    const check = await pool.query(
      "SELECT status FROM submissions WHERE application_id = $1",
      [applicationId],
    );
    if (check.rowCount === 0) {
      throw new ApiError("Submission not found.", 404);
    }
    throw new ApiError(
      "Cannot change status of a submission still in DRAFT.",
      409,
    );
  }

  await logAdminAction(adminId, "UPDATE_STATUS", applicationId);
  logger.info("Admin updated submission status", {
    adminId,
    applicationId,
    newStatus,
  });

  return result.rows[0];
}

const TRACKED_CATEGORIES = [
  "High Performance Concrete Structure",
  "Advanced Construction Technology & Circularity",
  "Visionary Design",
];

export async function getKpis() {
  const categoryQueries = TRACKED_CATEGORIES.map((cat) =>
    Promise.all([
      pool.query(
        "SELECT COUNT(*)::int AS count FROM submissions WHERE project_category = $1",
        [cat],
      ),
      pool.query(
        "SELECT COUNT(*)::int AS count FROM submissions WHERE project_category = $1 AND status = 'DRAFT'",
        [cat],
      ),
      pool.query(
        "SELECT COUNT(*)::int AS count FROM submissions WHERE project_category = $1 AND status != 'DRAFT'",
        [cat],
      ),
    ]),
  );

  const [applicantsResult, submittedResult, usersResult, analytics, ...catResults] =
    await Promise.all([
      pool.query("SELECT COUNT(*)::int AS count FROM submissions"),
      pool.query(
        "SELECT COUNT(*)::int AS count FROM submissions WHERE status != 'DRAFT'",
      ),
      pool.query("SELECT COUNT(*)::int AS count FROM users"),
      getAnalyticsSummary(),
      ...categoryQueries,
    ]);

  const categoryStats = TRACKED_CATEGORIES.map((cat, i) => {
    const [total, inProgress, submitted] = catResults[i];
    return {
      category: cat,
      total: total.rows[0].count,
      inProgress: inProgress.rows[0].count,
      submitted: submitted.rows[0].count,
    };
  });

  return {
    totalApplicants: applicantsResult.rows[0].count,
    totalSubmitted: submittedResult.rows[0].count,
    totalUsers: usersResult.rows[0].count,
    totalViews: analytics.totalViews,
    totalVisitors: analytics.totalVisitors,
    categoryStats,
  };
}

export async function logAdminAction(adminId, action, context = null) {
  const {
    applicationId = null,
    targetType = null,
    targetId = null,
  } = typeof context === "string" ? { applicationId: context } : context || {};
  try {
    await pool.query(
      `INSERT INTO admin_audit_log (admin_id, action, application_id, target_type, target_id)
       VALUES ($1,$2,$3,$4,$5)`,
      [adminId, action, applicationId, targetType, targetId],
    );
  } catch (err) {
    logger.error("Failed to write admin audit log", {
      adminId,
      action,
      applicationId,
      targetType,
      targetId,
      error: err.message,
    });
  }
}

function assertValidDeleteCode(code) {
  if (!env.ADMIN_DELETE_CODE) {
    throw new ApiError(
      "Destructive actions are not configured on this server. Set ADMIN_DELETE_CODE.",
      500,
    );
  }
  if (!code || typeof code !== "string") {
    throw new ApiError("A confirmation code is required for this action.", 422);
  }
  const expected = Buffer.from(env.ADMIN_DELETE_CODE);
  const actual = Buffer.from(code);
  const matches =
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);
  if (!matches) {
    throw new ApiError("Incorrect confirmation code.", 403);
  }
}

function toAdminUserView(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    organization: row.organization,
    designation: row.designation,
    applicantType: row.applicant_type,
    iabMembershipNumber: row.iab_membership_number,
    universityName: row.university_name,
    universityEmail: row.university_email,
    profilePhotoUrl: row.profile_photo_url || null,
    createdAt: row.created_at,
    // password_hash intentionally never included, same rule as documents'
    // storage_path never appearing in admin API responses.
  };
}

export async function listUsers({ search, page = 1, pageSize = 25 }) {
  const conditions = [];
  const values = [];
  let i = 1;

  if (search) {
    conditions.push(
      `(full_name ILIKE $${i} OR email ILIKE $${i} OR iab_membership_number ILIKE $${i} OR university_name ILIKE $${i})`,
    );
    values.push(`%${search}%`);
    i += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const limitParam = i++;
  const offsetParam = i++;
  const offset = (page - 1) * pageSize;

  const rows = await pool.query(
    `SELECT * FROM users ${where} ORDER BY created_at DESC LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...values, pageSize, offset],
  );
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS count FROM users ${where}`,
    values,
  );

  return {
    rows: rows.rows.map(toAdminUserView),
    total: countResult.rows[0].count,
    page,
    pageSize,
  };
}

export async function getUserDetail(userId) {
  const result = await pool.query("SELECT * FROM users WHERE id = $1", [
    userId,
  ]);
  if (result.rowCount === 0) throw new ApiError("User not found.", 404);
  return toAdminUserView(result.rows[0]);
}

function generateTemporaryPassword() {
  const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(14);
  let out = "";
  for (let i = 0; i < 14; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export async function resetUserPassword(userId, adminId, code) {
  assertValidDeleteCode(code);

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);

  const result = await pool.query(
    "UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2 RETURNING id",
    [passwordHash, userId],
  );
  if (result.rowCount === 0) throw new ApiError("User not found.", 404);

  await logAdminAction(adminId, "RESET_USER_PASSWORD", {
    targetType: "USER",
    targetId: userId,
  });
  logger.info("Admin reset a user's password", { adminId, userId });

  // Returned once, in-memory only — never logged or stored anywhere.
  return { temporaryPassword };
}

export async function deleteUser(userId, adminId, code) {
  assertValidDeleteCode(code);

  const existing = await pool.query(
    "SELECT profile_photo_path FROM users WHERE id = $1",
    [userId],
  );
  if (existing.rowCount === 0) throw new ApiError("User not found.", 404);

  await pool.query("DELETE FROM users WHERE id = $1", [userId]);

  const photoPath = existing.rows[0].profile_photo_path;
  if (photoPath) {
    deleteImageUpload(path.basename(photoPath), {
      purpose: "profile-photos",
    }).catch(() => {});
  }

  await logAdminAction(adminId, "DELETE_USER", {
    targetType: "USER",
    targetId: userId,
  });
  logger.info("Admin deleted a user account", { adminId, userId });
}

export async function listAdmins() {
  const result = await pool.query(
    "SELECT id, email, full_name, must_change_password, created_at FROM admin_users ORDER BY created_at ASC",
  );
  return result.rows.map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    mustChangePassword: r.must_change_password,
    createdAt: r.created_at,
  }));
}

export async function deleteAdminAccount(targetAdminId, currentAdminId, code) {
  assertValidDeleteCode(code);

  if (targetAdminId === currentAdminId) {
    throw new ApiError(
      "You cannot delete your own admin account while logged in.",
      422,
    );
  }

  const result = await pool.query("DELETE FROM admin_users WHERE id = $1", [
    targetAdminId,
  ]);
  if (result.rowCount === 0)
    throw new ApiError("Admin account not found.", 404);

  await logAdminAction(currentAdminId, "DELETE_ADMIN", {
    targetType: "ADMIN",
    targetId: targetAdminId,
  });
  logger.info("Admin deleted another admin account", {
    currentAdminId,
    targetAdminId,
  });
}
