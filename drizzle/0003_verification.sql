ALTER TABLE "workflow_steps" DROP CONSTRAINT "workflow_steps_status_check";--> statement-breakpoint
ALTER TABLE "workflows" DROP CONSTRAINT "workflows_status_check";--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "simulate_verification_failure" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_steps" ADD CONSTRAINT "workflow_steps_status_check" CHECK (status IN ('pending', 'validating', 'running', 'verifying', 'completed', 'failed', 'retrying', 'skipped', 'awaiting_approval', 'cancelled', 'rolled_back'));--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_status_check" CHECK (status IN ('needs_clarification', 'denied', 'planned', 'running', 'verifying', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'rolled_back'));