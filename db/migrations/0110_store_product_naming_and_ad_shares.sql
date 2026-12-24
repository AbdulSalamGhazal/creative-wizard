ALTER TABLE "products" ADD COLUMN "store_product_id" uuid;--> statement-breakpoint
ALTER TABLE "store_product_ad_links" ADD COLUMN "share_pct" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_store_product_id_store_products_id_fk" FOREIGN KEY ("store_product_id") REFERENCES "public"."store_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "products_store_product_idx" ON "products" USING btree ("store_product_id");