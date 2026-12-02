-- 022_create_submission_markings.sql
-- Stores jury/admin evaluation scores and remarks per submission.
-- One row per evaluated submission (upserted by application_id), with
-- per-criterion marks and remarks in JSONB plus denormalized total_marks
-- and is_marked for fast admin list/export queries.

CREATE TABLE IF NOT EXISTS submission_markings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id      VARCHAR(20) NOT NULL UNIQUE
        REFERENCES submissions(application_id) ON DELETE CASCADE,
    project_category    VARCHAR(100) NOT NULL,
    criteria_scores     JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_marks         NUMERIC(6, 2) NOT NULL DEFAULT 0,
    is_marked           BOOLEAN NOT NULL DEFAULT FALSE,
    marked_by           UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_submission_markings_application_id
    ON submission_markings (application_id);

-- Allow marking and export audit log actions.
ALTER TABLE admin_audit_log
    DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;

ALTER TABLE admin_audit_log
    ADD CONSTRAINT admin_audit_log_action_check
    CHECK (action IN (
        'LOGIN', 'VIEW_SUBMISSION', 'DOWNLOAD_ZIP', 'UPDATE_STATUS',
        'RESET_USER_PASSWORD', 'DELETE_USER', 'DELETE_ADMIN',
        'SAVE_MARKING', 'EXPORT_SUBMISSIONS'
    ));
