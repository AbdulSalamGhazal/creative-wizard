CREATE TABLE "user_canvas_prefs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"adset_positions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"campaign_positions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"box_fields" text[],
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_canvas_prefs" ADD CONSTRAINT "user_canvas_prefs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_canvas_prefs" ADD CONSTRAINT "user_canvas_prefs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_canvas_prefs_user_account_idx" ON "user_canvas_prefs" USING btree ("user_id","account_id");