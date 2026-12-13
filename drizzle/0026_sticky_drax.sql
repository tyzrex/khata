ALTER TABLE "budgets" ADD COLUMN "span_months" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "budget_months" integer DEFAULT 1 NOT NULL;