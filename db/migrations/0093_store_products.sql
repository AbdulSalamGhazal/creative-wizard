CREATE TABLE "store_product_skus" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"sku" text NOT NULL,
	"store_product_id" uuid NOT NULL,
	"salla_name" text,
	"is_new" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_product_costs" ALTER COLUMN "product_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "store_product_costs" ADD COLUMN "store_product_id" uuid;--> statement-breakpoint
ALTER TABLE "store_product_skus" ADD CONSTRAINT "store_product_skus_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_product_skus" ADD CONSTRAINT "store_product_skus_store_product_id_store_products_id_fk" FOREIGN KEY ("store_product_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_product_skus_account_sku_idx" ON "store_product_skus" USING btree ("account_id","sku");--> statement-breakpoint
CREATE INDEX "store_product_skus_product_idx" ON "store_product_skus" USING btree ("store_product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "store_products_account_name_idx" ON "store_products" USING btree ("account_id","name");--> statement-breakpoint
ALTER TABLE "store_product_costs" ADD CONSTRAINT "store_product_costs_store_product_id_store_products_id_fk" FOREIGN KEY ("store_product_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_product_costs_account_product_from_idx" ON "store_product_costs" USING btree ("account_id","store_product_id","effective_from");--> statement-breakpoint
ALTER TABLE "store_product_costs" ADD CONSTRAINT "store_product_costs_one_target" CHECK (("store_product_costs"."product_key" IS NULL) <> ("store_product_costs"."store_product_id" IS NULL));