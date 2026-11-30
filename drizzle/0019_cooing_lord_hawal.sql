CREATE TABLE "shared_expense_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"expense_id" text NOT NULL,
	"owner_user_id" text NOT NULL,
	"author_user_id" text,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "simplify_debts" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "foreign_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "fx_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "shared_expenses" ADD COLUMN "foreign_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "shared_expenses" ADD COLUMN "fx_rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "shared_expenses" ADD COLUMN "payers" jsonb;--> statement-breakpoint
ALTER TABLE "shared_expense_comments" ADD CONSTRAINT "shared_expense_comments_expense_id_shared_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."shared_expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_expense_comments" ADD CONSTRAINT "shared_expense_comments_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_expense_comments" ADD CONSTRAINT "shared_expense_comments_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shared_expense_comments_expense_created_idx" ON "shared_expense_comments" USING btree ("expense_id","created_at");--> statement-breakpoint
CREATE INDEX "shared_expense_comments_owner_idx" ON "shared_expense_comments" USING btree ("owner_user_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION khata_sync_shared_expense(expense_id text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  e shared_expenses;
  owner_id text;
  self_id text;
  own numeric := 0;
  self_paid numeric := 0;
  bank_total numeric := 0;
  desired jsonb := '{}'::jsonb;
  b record;
  key text;
  label text;
  event_date date;
  c_ids text[];
  c_amts numeric[];
  d_ids text[];
  d_amts numeric[];
  ci int := 1;
  di int := 1;
  xfer numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('shared-expense:' || expense_id, 0));
  SELECT * INTO e FROM shared_expenses WHERE id = expense_id;
  owner_id := e.user_id; label := e.description; event_date := e.date;
  IF owner_id IS NULL THEN
    SELECT user_id, description, date INTO owner_id, label, event_date
    FROM journal_transactions WHERE source_id = 'shared-expense:' || expense_id ORDER BY created_at DESC LIMIT 1;
  ELSE
    SELECT id INTO self_id FROM people WHERE user_id = owner_id AND is_self = true LIMIT 1;
    SELECT COALESCE(sum(amount), 0) INTO own FROM shared_splits WHERE shared_splits.expense_id = e.id AND person_id = self_id;
    key := 'expense:' || COALESCE(e.category, 'Other');
    desired := jsonb_build_object(key, own);
    IF e.payers IS NULL OR jsonb_typeof(e.payers) <> 'array' THEN
      IF e.paid_by_id = self_id THEN
        FOR b IN SELECT person_id, amount FROM shared_splits WHERE shared_splits.expense_id = e.id AND person_id <> self_id AND amount <> 0 LOOP
          desired := desired || jsonb_build_object('receivable:' || b.person_id, b.amount);
        END LOOP;
        FOR b IN SELECT t.category_name, sum(t.amount) AS amount FROM transactions t JOIN expense_transactions l ON l.transaction_id = t.id WHERE l.expense_id = e.id AND t.user_id = owner_id AND t.type = 'expense' GROUP BY t.category_name LOOP
          key := 'expense:' || b.category_name;
          desired := jsonb_set(desired, ARRAY[key], to_jsonb(COALESCE((desired->>key)::numeric, 0) - b.amount));
          bank_total := bank_total + b.amount;
        END LOOP;
        desired := desired || jsonb_build_object('clearing:unmatched-shared', bank_total - e.amount);
      ELSIF own <> 0 THEN
        desired := desired || jsonb_build_object('payable:' || e.paid_by_id, -own);
      END IF;
    ELSE
      SELECT COALESCE(sum((p->>'amount')::numeric), 0) INTO self_paid
      FROM jsonb_array_elements(e.payers) p WHERE p->>'personId' = self_id;
      WITH paid AS (
        SELECT p->>'personId' AS person_id, sum((p->>'amount')::numeric) AS amt
        FROM jsonb_array_elements(e.payers) p GROUP BY 1
      ),
      split AS (
        SELECT person_id, sum(amount) AS amt FROM shared_splits WHERE shared_splits.expense_id = e.id GROUP BY 1
      ),
      nets AS (
        SELECT COALESCE(paid.person_id, split.person_id) AS person_id,
               COALESCE(paid.amt, 0) - COALESCE(split.amt, 0) AS net
        FROM paid FULL OUTER JOIN split ON split.person_id = paid.person_id
      )
      SELECT
        COALESCE(array_agg(person_id ORDER BY net DESC, person_id) FILTER (WHERE net > 0), ARRAY[]::text[]),
        COALESCE(array_agg(net ORDER BY net DESC, person_id) FILTER (WHERE net > 0), ARRAY[]::numeric[]),
        COALESCE(array_agg(person_id ORDER BY -net DESC, person_id) FILTER (WHERE net < 0), ARRAY[]::text[]),
        COALESCE(array_agg(-net ORDER BY -net DESC, person_id) FILTER (WHERE net < 0), ARRAY[]::numeric[])
      INTO c_ids, c_amts, d_ids, d_amts
      FROM nets;
      WHILE di <= COALESCE(array_length(d_ids, 1), 0) AND ci <= COALESCE(array_length(c_ids, 1), 0) LOOP
        xfer := LEAST(d_amts[di], c_amts[ci]);
        IF xfer > 0 THEN
          IF c_ids[ci] = self_id THEN
            desired := desired || jsonb_build_object('receivable:' || d_ids[di], xfer);
          ELSIF d_ids[di] = self_id THEN
            desired := desired || jsonb_build_object('payable:' || c_ids[ci], -xfer);
          END IF;
        END IF;
        d_amts[di] := d_amts[di] - xfer;
        c_amts[ci] := c_amts[ci] - xfer;
        IF d_amts[di] <= 0 THEN di := di + 1; END IF;
        IF c_amts[ci] <= 0 THEN ci := ci + 1; END IF;
      END LOOP;
      IF self_paid > 0 THEN
        FOR b IN SELECT t.category_name, sum(t.amount) AS amount FROM transactions t JOIN expense_transactions l ON l.transaction_id = t.id WHERE l.expense_id = e.id AND t.user_id = owner_id AND t.type = 'expense' GROUP BY t.category_name LOOP
          key := 'expense:' || b.category_name;
          desired := jsonb_set(desired, ARRAY[key], to_jsonb(COALESCE((desired->>key)::numeric, 0) - b.amount));
          bank_total := bank_total + b.amount;
        END LOOP;
        desired := desired || jsonb_build_object('clearing:unmatched-shared', bank_total - self_paid);
      END IF;
    END IF;
  END IF;
  PERFORM khata_post_shared_delta(owner_id, 'shared-expense:' || expense_id, COALESCE(event_date, CURRENT_DATE), COALESCE(label, 'Removed shared expense'), desired);
END $$;