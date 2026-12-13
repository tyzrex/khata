CREATE TABLE "sinking_funds" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"target_amount" numeric(14, 2) NOT NULL,
	"saved_amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"due_date" date NOT NULL,
	"cadence_months" integer DEFAULT 0 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"sperrkonto_provider" text DEFAULT 'Expatrio' NOT NULL,
	"sperrkonto_balance" numeric(14, 2) DEFAULT 0 NOT NULL,
	"sperrkonto_monthly_payout" numeric(14, 2) DEFAULT 992 NOT NULL,
	"sperrkonto_payout_day" integer DEFAULT 1 NOT NULL,
	"visa_renewal_date" date,
	"job_employer" text DEFAULT '' NOT NULL,
	"job_hourly_rate" numeric(10, 2) DEFAULT 13.9 NOT NULL,
	"job_monthly_cap" numeric(14, 2) DEFAULT 556 NOT NULL,
	"job_annual_day_limit" integer DEFAULT 140 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"employer" text NOT NULL,
	"hours" numeric(6, 2) NOT NULL,
	"hourly_rate" numeric(10, 2) NOT NULL,
	"gross_amount" numeric(14, 2) NOT NULL,
	"day_type" text DEFAULT 'half' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"logged_transaction_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sinking_funds" ADD CONSTRAINT "sinking_funds_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_shifts" ADD CONSTRAINT "work_shifts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sinking_funds_user_due_idx" ON "sinking_funds" USING btree ("user_id","due_date");--> statement-breakpoint
CREATE INDEX "work_shifts_user_date_idx" ON "work_shifts" USING btree ("user_id","date");