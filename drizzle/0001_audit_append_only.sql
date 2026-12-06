-- The audit trail is append-only: rows can be inserted, never changed or removed.
-- The application has no update or delete path for audit_logs; this trigger makes
-- the database enforce it for every connection that is not the owner running a
-- deliberate TRUNCATE during maintenance (npm run db:reset).
CREATE OR REPLACE FUNCTION audit_logs_reject_change() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'audit_logs is append-only: % is not allowed', TG_OP
		USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_logs_append_only ON "audit_logs";
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only
	BEFORE UPDATE OR DELETE ON "audit_logs"
	FOR EACH ROW EXECUTE FUNCTION audit_logs_reject_change();
