-- 023_create_submission_comments.sql
-- Stores internal admin comments per submission, attributed to the
-- authoring admin account.

CREATE TABLE IF NOT EXISTS submission_comments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id  VARCHAR(20) NOT NULL
        REFERENCES submissions(application_id) ON DELETE CASCADE,
    admin_id        UUID REFERENCES admin_users(id) ON DELETE SET NULL,
    comment_text    TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_submission_comments_application_id
    ON submission_comments (application_id, created_at DESC);

ALTER TABLE admin_audit_log
    DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;

ALTER TABLE admin_audit_log
    ADD CONSTRAINT admin_audit_log_action_check
    CHECK (action IN (
        'LOGIN', 'VIEW_SUBMISSION', 'DOWNLOAD_ZIP', 'UPDATE_STATUS',
        'RESET_USER_PASSWORD', 'DELETE_USER', 'DELETE_ADMIN',
        'SAVE_MARKING', 'EXPORT_SUBMISSIONS',
        'ADD_COMMENT', 'DELETE_COMMENT'
    ));
