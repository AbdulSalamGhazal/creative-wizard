CREATE TABLE "budget_extra_costs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"name" text NOT NULL,
	"note" text,
	"currency" varchar(3) NOT NULL,
	"funding" varchar(16) NOT NULL,
	"days" jsonb NOT NULL,
	"first_day" date NOT NULL,
	"last_day" date NOT NULL,
	"platforms" jsonb NOT NULL,
	"sources" jsonb NOT NULL,
	"take_from" date,
	"revenue_sar" numeric(14, 2) DEFAULT '0' NOT NULL,
	"paid_amount" numeric(14, 2),
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "budget_targets" ADD COLUMN "day_revenue_sar" jsonb;--> statement-breakpoint
ALTER TABLE "budget_extra_costs" ADD CONSTRAINT "budget_extra_costs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_extra_costs" ADD CONSTRAINT "budget_extra_costs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "budget_extra_costs_account_last_first_idx" ON "budget_extra_costs" USING btree ("account_id","last_day","first_day");