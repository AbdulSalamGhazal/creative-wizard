ALTER TABLE "accounts" ADD COLUMN "ad_share_mode" varchar(16) DEFAULT 'revenue' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_targets" ADD COLUMN "unplanned_days" jsonb;--> statement-breakpoint
ALTER TABLE "ps_versions" ADD COLUMN "committed_at" timestamp with time zone;