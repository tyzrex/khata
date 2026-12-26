ALTER TABLE "transactions" ADD COLUMN "bank_line_key" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "bank_legacy_key" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "bank_booked_date" date;--> statement-breakpoint
CREATE INDEX "transactions_bank_legacy_idx" ON "transactions" USING btree ("user_id","account_id","bank_legacy_key");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_bank_line_unique" UNIQUE("user_id","account_id","bank_line_key");