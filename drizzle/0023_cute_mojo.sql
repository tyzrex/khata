ALTER TABLE "receipt_reader_configs" DROP CONSTRAINT "receipt_reader_configs_pkey";--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ADD COLUMN "id" text;--> statement-breakpoint
UPDATE "receipt_reader_configs" SET "id" = md5("user_id" || '-receipt-reader');--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ALTER COLUMN "id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ADD CONSTRAINT "receipt_reader_configs_pkey" PRIMARY KEY ("id");--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ADD COLUMN "name" text;--> statement-breakpoint
UPDATE "receipt_reader_configs" SET "name" = initcap("provider") || ' account';--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ADD COLUMN "enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "receipt_reader_configs" ADD COLUMN "last_used_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "receipt_reader_configs_user_idx" ON "receipt_reader_configs" USING btree ("user_id","sort_order","created_at");
