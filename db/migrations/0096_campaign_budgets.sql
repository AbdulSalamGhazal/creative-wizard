CREATE TABLE "campaign_budget_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"parent_id" uuid NOT NULL,
	"adset_name" text,
	"level" varchar(16) NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(14, 4) NOT NULL,
	"upload_batch_id" uuid,
	"recorded_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "parent_campaigns" ADD COLUMN "budget_level" varchar(16);--> statement-breakpoint
ALTER TABLE "parent_campaigns" ADD COLUMN "budget_type" varchar(16);--> statement-breakpoint
ALTER TABLE "parent_campaigns" ADD COLUMN "budget_end_date" date;--> statement-breakpoint
ALTER TABLE "campaign_budget_observations" ADD CONSTRAINT "campaign_budget_observations_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_budget_observations" ADD CONSTRAINT "campaign_budget_observations_parent_id_parent_campaigns_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."parent_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_budget_observations" ADD CONSTRAINT "campaign_budget_observations_upload_batch_id_upload_batches_id_fk" FOREIGN KEY ("upload_batch_id") REFERENCES "public"."upload_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_budget_observations" ADD CONSTRAINT "campaign_budget_observations_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cbo_account_parent_date_idx" ON "campaign_budget_observations" USING btree ("account_id","parent_id","date");--> statement-breakpoint
CREATE INDEX "cbo_batch_idx" ON "campaign_budget_observations" USING btree ("upload_batch_id");--> statement-breakpoint
CREATE INDEX "parent_campaigns_account_budget_level_idx" ON "parent_campaigns" USING btree ("account_id","budget_level");