CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "request_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "student_profiles" ALTER COLUMN "job_monthly_cap" SET DEFAULT 603;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "refund_of_id" text;--> statement-breakpoint
CREATE INDEX "request_limits_expiry_idx" ON "request_limits" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_refund_of_id_transactions_id_fk" FOREIGN KEY ("refund_of_id") REFERENCES "public"."transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_refund_idx" ON "transactions" USING btree ("refund_of_id");
--> statement-breakpoint
-- Existing Khata refunds encode the purchase ID and a random eight-character suffix.
UPDATE transactions AS credit
SET refund_of_id = purchase.id
FROM transactions AS purchase
WHERE credit.source = 'refund' AND credit.type = 'income'
  AND purchase.user_id = credit.user_id AND purchase.type = 'expense'
  AND credit.external_id = 'refund-' || purchase.id || '-' || right(credit.external_id, 8);
