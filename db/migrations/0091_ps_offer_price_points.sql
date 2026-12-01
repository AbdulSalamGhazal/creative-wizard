DROP INDEX "ps_sku_offer_mappings_account_key_qty_idx";--> statement-breakpoint
ALTER TABLE "ps_sku_offer_mappings" ADD COLUMN "price_sar" integer;--> statement-breakpoint
ALTER TABLE "ps_sku_offer_mappings" ADD CONSTRAINT "ps_sku_offer_mappings_key_qty_price_uq" UNIQUE NULLS NOT DISTINCT("account_id","product_key","quantity","price_sar");