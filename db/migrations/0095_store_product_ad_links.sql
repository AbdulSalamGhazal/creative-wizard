CREATE TABLE "store_product_ad_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL,
	"store_product_id" uuid NOT NULL,
	"library_product_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_product_ad_links" ADD CONSTRAINT "store_product_ad_links_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_product_ad_links" ADD CONSTRAINT "store_product_ad_links_store_product_id_store_products_id_fk" FOREIGN KEY ("store_product_id") REFERENCES "public"."store_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_product_ad_links" ADD CONSTRAINT "store_product_ad_links_library_product_id_products_id_fk" FOREIGN KEY ("library_product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_product_ad_links_link_idx" ON "store_product_ad_links" USING btree ("account_id","store_product_id","library_product_id");--> statement-breakpoint
CREATE INDEX "store_product_ad_links_library_idx" ON "store_product_ad_links" USING btree ("library_product_id");