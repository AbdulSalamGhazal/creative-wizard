ALTER TABLE "upload_batches" ALTER COLUMN "rows_updated" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "upload_batches" ALTER COLUMN "rows_updated" DROP NOT NULL;