CREATE TABLE "ps_live_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"version_id" uuid,
	"name" varchar(120) NOT NULL,
	"data" jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"set_by" uuid
);
--> statement-breakpoint
CREATE TABLE "ps_trials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"version_id" uuid NOT NULL,
	"base" jsonb NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ps_live_periods" ADD CONSTRAINT "ps_live_periods_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ps_live_periods" ADD CONSTRAINT "ps_live_periods_version_id_ps_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."ps_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ps_live_periods" ADD CONSTRAINT "ps_live_periods_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ps_trials" ADD CONSTRAINT "ps_trials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ps_trials" ADD CONSTRAINT "ps_trials_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ps_trials" ADD CONSTRAINT "ps_trials_version_id_ps_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."ps_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ps_live_periods_account_started_idx" ON "ps_live_periods" USING btree ("account_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "ps_live_periods_one_open_idx" ON "ps_live_periods" USING btree ("account_id") WHERE "ps_live_periods"."ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX "ps_live_periods_version_idx" ON "ps_live_periods" USING btree ("version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ps_trials_user_version_idx" ON "ps_trials" USING btree ("user_id","version_id");--> statement-breakpoint
CREATE INDEX "ps_trials_account_user_idx" ON "ps_trials" USING btree ("account_id","user_id");