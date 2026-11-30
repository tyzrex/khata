CREATE TABLE "budgets" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"category" text NOT NULL,
	"month" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	CONSTRAINT "budgets_user_category_month" UNIQUE("user_id","category","month")
);
--> statement-breakpoint
CREATE TABLE "journal_postings" (
	"id" text PRIMARY KEY NOT NULL,
	"journal_id" text NOT NULL,
	"account_key" text NOT NULL,
	"amount" numeric(16, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_transactions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source_id" text NOT NULL,
	"action" text NOT NULL,
	"date" date NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurring_bills" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"account" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"next_date" date NOT NULL,
	"cadence" text NOT NULL,
	"anchor_day" integer DEFAULT 1 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "opening_balance" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "account_id" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "destination_account" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "destination_account_id" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "transfer_direction" text DEFAULT 'in' NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "reconciled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_postings" ADD CONSTRAINT "journal_postings_journal_id_journal_transactions_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journal_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_transactions" ADD CONSTRAINT "journal_transactions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_postings_journal_idx" ON "journal_postings" USING btree ("journal_id");--> statement-breakpoint
CREATE INDEX "journal_user_created_idx" ON "journal_transactions" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_destination_account_id_accounts_id_fk" FOREIGN KEY ("destination_account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Account IDs are resolved within the owner's book. Preserve old transfer rows as
-- unclassified inflows; never invent a historical source account.
INSERT INTO accounts (id, user_id, name, sort_order)
SELECT gen_random_uuid()::text, user_id, account, 200 FROM transactions
GROUP BY user_id, account ON CONFLICT (user_id, name) DO NOTHING;
--> statement-breakpoint
UPDATE transactions t SET account_id = a.id FROM accounts a WHERE a.user_id = t.user_id AND a.name = t.account;
--> statement-breakpoint
CREATE FUNCTION khata_resolve_accounts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT id INTO NEW.account_id FROM accounts WHERE user_id = NEW.user_id AND name = NEW.account;
  IF NEW.account_id IS NULL THEN RAISE EXCEPTION 'Account is not in this book'; END IF;
  IF NEW.destination_account IS NOT NULL THEN
    IF NEW.type <> 'transfer' THEN RAISE EXCEPTION 'Only transfers have a destination'; END IF;
    SELECT id INTO NEW.destination_account_id FROM accounts WHERE user_id = NEW.user_id AND name = NEW.destination_account;
    IF NEW.destination_account_id IS NULL OR NEW.destination_account_id = NEW.account_id THEN
      RAISE EXCEPTION 'A transfer needs two different accounts in the same book';
    END IF;
  ELSE NEW.destination_account_id := NULL;
  END IF;
  IF NEW.transfer_direction NOT IN ('in', 'out') OR NEW.type NOT IN ('expense', 'income', 'transfer') OR NEW.amount <= 0 THEN
    RAISE EXCEPTION 'Invalid money movement';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.amount, NEW.date, NEW.type, NEW.account, NEW.destination_account, NEW.transfer_direction)
    IS DISTINCT FROM (OLD.amount, OLD.date, OLD.type, OLD.account, OLD.destination_account, OLD.transfer_direction) THEN
    NEW.reconciled_at := NULL;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER transactions_resolve_accounts BEFORE INSERT OR UPDATE ON transactions FOR EACH ROW EXECUTE FUNCTION khata_resolve_accounts();
--> statement-breakpoint
CREATE FUNCTION khata_post_transaction(t transactions, event_action text, multiplier numeric DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE j text := gen_random_uuid()::text; cash numeric; other_key text;
BEGIN
  INSERT INTO journal_transactions (id, user_id, source_id, action, date, description)
    VALUES (j, t.user_id, t.id, event_action, t.date, t.merchant);
  IF t.destination_account_id IS NOT NULL THEN
    INSERT INTO journal_postings (id, journal_id, account_key, amount) VALUES
      (gen_random_uuid()::text, j, 'asset:' || t.account_id, -t.amount * multiplier),
      (gen_random_uuid()::text, j, 'asset:' || t.destination_account_id, t.amount * multiplier);
  ELSE
    cash := CASE WHEN t.type = 'expense' OR (t.type = 'transfer' AND t.transfer_direction = 'out') THEN -t.amount ELSE t.amount END;
    other_key := CASE WHEN t.type = 'expense' THEN 'expense:' || t.category_name WHEN t.type = 'income' THEN 'income:' || t.category_name ELSE 'unclassified-transfer' END;
    INSERT INTO journal_postings (id, journal_id, account_key, amount) VALUES
      (gen_random_uuid()::text, j, 'asset:' || t.account_id, cash * multiplier),
      (gen_random_uuid()::text, j, other_key, -cash * multiplier);
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION khata_journal_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('khata.restore', true) = 'on' THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN PERFORM khata_post_transaction(NEW, 'posted');
  ELSIF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "user" WHERE id = OLD.user_id) THEN PERFORM khata_post_transaction(OLD, 'reversed', -1); END IF;
  ELSIF (NEW.date, NEW.type, NEW.amount, NEW.account_id, NEW.destination_account_id, NEW.transfer_direction, NEW.category_name)
    IS DISTINCT FROM (OLD.date, OLD.type, OLD.amount, OLD.account_id, OLD.destination_account_id, OLD.transfer_direction, OLD.category_name) THEN
    PERFORM khata_post_transaction(OLD, 'reversed', -1);
    PERFORM khata_post_transaction(NEW, 'posted');
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER transactions_journal AFTER INSERT OR UPDATE OR DELETE ON transactions FOR EACH ROW EXECUTE FUNCTION khata_journal_transaction();
--> statement-breakpoint
DO $$ DECLARE t transactions; BEGIN FOR t IN SELECT * FROM transactions LOOP PERFORM khata_post_transaction(t, 'backfilled'); END LOOP; END $$;
--> statement-breakpoint
CREATE FUNCTION khata_journal_opening() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE delta numeric; j text := gen_random_uuid()::text;
BEGIN
  IF current_setting('khata.restore', true) = 'on' THEN RETURN NULL; END IF;
  delta := NEW.opening_balance - CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD.opening_balance END;
  IF delta <> 0 THEN
    INSERT INTO journal_transactions (id, user_id, source_id, action, date, description)
      VALUES (j, NEW.user_id, NEW.id, 'opening', '0001-01-01', 'Opening balance: ' || NEW.name);
    INSERT INTO journal_postings (id, journal_id, account_key, amount) VALUES
      (gen_random_uuid()::text, j, 'asset:' || NEW.id, delta),
      (gen_random_uuid()::text, j, 'equity:opening', -delta);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER accounts_journal_opening AFTER INSERT OR UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION khata_journal_opening();
--> statement-breakpoint
CREATE FUNCTION khata_check_journal_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target text := COALESCE(NEW.journal_id, OLD.journal_id);
BEGIN
  IF EXISTS (SELECT 1 FROM journal_transactions WHERE id = target) AND
    (SELECT COALESCE(sum(amount), 0) <> 0 OR count(*) < 2 FROM journal_postings WHERE journal_id = target) THEN
    RAISE EXCEPTION 'Journal transaction must contain at least two balanced postings';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_balanced AFTER INSERT OR UPDATE OR DELETE ON journal_postings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION khata_check_journal_balance();
--> statement-breakpoint
CREATE FUNCTION khata_freeze_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id text;
BEGIN
  IF TG_TABLE_NAME = 'journal_transactions' THEN owner_id := OLD.user_id;
  ELSE SELECT user_id INTO owner_id FROM journal_transactions WHERE id = OLD.journal_id;
  END IF;
  IF EXISTS (SELECT 1 FROM "user" WHERE id = owner_id) THEN RAISE EXCEPTION 'Posted journals are immutable; append a reversal'; END IF;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER journal_transactions_immutable BEFORE UPDATE OR DELETE ON journal_transactions FOR EACH ROW EXECUTE FUNCTION khata_freeze_journal();
--> statement-breakpoint
CREATE TRIGGER journal_postings_immutable BEFORE UPDATE OR DELETE ON journal_postings FOR EACH ROW EXECUTE FUNCTION khata_freeze_journal();
--> statement-breakpoint
-- Shared records post obligations separately from actual bank movement. Deferred
-- triggers see the final splits/links, so a multi-row edit never posts a half split.
CREATE FUNCTION khata_post_shared_delta(owner_id text, source_key text, event_date date, label text, desired jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE j text := gen_random_uuid()::text; differences jsonb; pair record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "user" WHERE id = owner_id) OR current_setting('khata.restore', true) = 'on' THEN RETURN; END IF;
  WITH target AS (SELECT key, value::numeric AS amount FROM jsonb_each_text(desired)),
  existing AS (SELECT p.account_key AS key, sum(p.amount) AS amount FROM journal_postings p JOIN journal_transactions h ON h.id = p.journal_id WHERE h.user_id = owner_id AND h.source_id = source_key GROUP BY p.account_key),
  delta AS (SELECT COALESCE(t.key,e.key) AS key, COALESCE(t.amount,0) - COALESCE(e.amount,0) AS amount FROM target t FULL JOIN existing e ON e.key = t.key)
  SELECT jsonb_object_agg(key,amount) INTO differences FROM delta WHERE amount <> 0;
  IF differences IS NULL THEN RETURN; END IF;
  INSERT INTO journal_transactions (id,user_id,source_id,action,date,description) VALUES (j,owner_id,source_key,'shared-adjustment',event_date,label);
  FOR pair IN SELECT key,value::numeric AS amount FROM jsonb_each_text(differences) LOOP
    INSERT INTO journal_postings (id,journal_id,account_key,amount) VALUES (gen_random_uuid()::text,j,pair.key,pair.amount);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION khata_sync_shared_expense(expense_id text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e shared_expenses; owner_id text; self_id text; own numeric := 0; bank_total numeric := 0; desired jsonb := '{}'::jsonb; b record; key text; label text; event_date date;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('shared-expense:' || expense_id,0));
  SELECT * INTO e FROM shared_expenses WHERE id = expense_id;
  owner_id := e.user_id; label := e.description; event_date := e.date;
  IF owner_id IS NULL THEN
    SELECT user_id, description, date INTO owner_id,label,event_date FROM journal_transactions WHERE source_id = 'shared-expense:' || expense_id ORDER BY created_at DESC LIMIT 1;
  ELSE
    SELECT id INTO self_id FROM people WHERE user_id = owner_id AND is_self = true LIMIT 1;
    SELECT COALESCE(sum(amount),0) INTO own FROM shared_splits WHERE shared_splits.expense_id = e.id AND person_id = self_id;
    key := 'expense:' || COALESCE(e.category,'Other');
    desired := jsonb_build_object(key,own);
    IF e.paid_by_id = self_id THEN
      FOR b IN SELECT person_id,amount FROM shared_splits WHERE shared_splits.expense_id = e.id AND person_id <> self_id AND amount <> 0 LOOP
        desired := desired || jsonb_build_object('receivable:' || b.person_id,b.amount);
      END LOOP;
      FOR b IN SELECT t.category_name,sum(t.amount) AS amount FROM transactions t JOIN expense_transactions l ON l.transaction_id=t.id WHERE l.expense_id=e.id AND t.user_id=owner_id AND t.type='expense' GROUP BY t.category_name LOOP
        key := 'expense:' || b.category_name;
        desired := jsonb_set(desired,ARRAY[key],to_jsonb(COALESCE((desired->>key)::numeric,0)-b.amount));
        bank_total := bank_total + b.amount;
      END LOOP;
      desired := desired || jsonb_build_object('clearing:unmatched-shared',bank_total-e.amount);
    ELSIF own <> 0 THEN desired := desired || jsonb_build_object('payable:' || e.paid_by_id,-own);
    END IF;
  END IF;
  PERFORM khata_post_shared_delta(owner_id,'shared-expense:' || expense_id,COALESCE(event_date,CURRENT_DATE),COALESCE(label,'Removed shared expense'),desired);
END $$;
--> statement-breakpoint
CREATE FUNCTION khata_sync_settlement(settlement_id text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE s settlements; owner_id text; self_id text; desired jsonb := '{}'::jsonb; b transactions; cash numeric := 0; label text; event_date date; outgoing boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('settlement:' || settlement_id,0));
  SELECT * INTO s FROM settlements WHERE id=settlement_id;
  owner_id := s.user_id; event_date := s.date; label := 'Settlement';
  IF owner_id IS NULL THEN
    SELECT user_id,date INTO owner_id,event_date FROM journal_transactions WHERE source_id='settlement:' || settlement_id ORDER BY created_at DESC LIMIT 1;
  ELSE
    SELECT id INTO self_id FROM people WHERE user_id=owner_id AND is_self=true LIMIT 1;
    outgoing := s.from_person_id=self_id;
    IF outgoing OR s.to_person_id=self_id THEN
      desired := jsonb_build_object(CASE WHEN outgoing THEN 'payable:' || s.to_person_id ELSE 'receivable:' || s.from_person_id END, CASE WHEN outgoing THEN s.amount ELSE -s.amount END);
      SELECT * INTO b FROM transactions WHERE id=s.transaction_id AND user_id=owner_id;
      IF b.id IS NOT NULL AND b.destination_account_id IS NULL THEN
        cash := CASE WHEN b.type='expense' OR (b.type='transfer' AND b.transfer_direction='out') THEN -b.amount ELSE b.amount END;
        desired := desired || jsonb_build_object(CASE WHEN b.type='expense' THEN 'expense:' || b.category_name WHEN b.type='income' THEN 'income:' || b.category_name ELSE 'unclassified-transfer' END,cash);
      END IF;
      desired := desired || jsonb_build_object('clearing:unmatched-shared',(CASE WHEN outgoing THEN -s.amount ELSE s.amount END)-cash);
    END IF;
  END IF;
  PERFORM khata_post_shared_delta(owner_id,'settlement:' || settlement_id,COALESCE(event_date,CURRENT_DATE),COALESCE(label,'Removed settlement'),desired);
END $$;
--> statement-breakpoint
CREATE FUNCTION khata_shared_journal_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_id text; r record;
BEGIN
  IF current_setting('khata.restore',true)='on' THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME='shared_expenses' THEN PERFORM khata_sync_shared_expense(COALESCE(NEW.id,OLD.id));
  ELSIF TG_TABLE_NAME IN ('shared_splits','expense_transactions') THEN
    PERFORM khata_sync_shared_expense(COALESCE(NEW.expense_id,OLD.expense_id));
    IF TG_OP='UPDATE' AND OLD.expense_id<>NEW.expense_id THEN PERFORM khata_sync_shared_expense(OLD.expense_id); END IF;
  ELSIF TG_TABLE_NAME='settlements' THEN PERFORM khata_sync_settlement(COALESCE(NEW.id,OLD.id));
  ELSE
    target_id := COALESCE(NEW.id,OLD.id);
    FOR r IN SELECT expense_id FROM expense_transactions WHERE transaction_id=target_id LOOP PERFORM khata_sync_shared_expense(r.expense_id); END LOOP;
    FOR r IN SELECT id FROM settlements WHERE transaction_id=target_id LOOP PERFORM khata_sync_settlement(r.id); END LOOP;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER shared_expenses_journal AFTER INSERT OR UPDATE OR DELETE ON shared_expenses DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION khata_shared_journal_trigger();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER shared_splits_journal AFTER INSERT OR UPDATE OR DELETE ON shared_splits DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION khata_shared_journal_trigger();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER expense_links_journal AFTER INSERT OR UPDATE OR DELETE ON expense_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION khata_shared_journal_trigger();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER settlements_journal AFTER INSERT OR UPDATE OR DELETE ON settlements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION khata_shared_journal_trigger();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER transaction_shared_journal AFTER INSERT OR UPDATE OR DELETE ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION khata_shared_journal_trigger();
--> statement-breakpoint
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT id FROM shared_expenses LOOP PERFORM khata_sync_shared_expense(r.id); END LOOP;
  FOR r IN SELECT id FROM settlements LOOP PERFORM khata_sync_settlement(r.id); END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION khata_check_journal_header() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM journal_transactions WHERE id=NEW.id) AND
    (SELECT count(*)<2 OR COALESCE(sum(amount),0)<>0 FROM journal_postings WHERE journal_id=NEW.id) THEN
    RAISE EXCEPTION 'Journal transaction must contain at least two balanced postings';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_header_balanced AFTER INSERT ON journal_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION khata_check_journal_header();
--> statement-breakpoint
CREATE FUNCTION khata_guard_posting_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM journal_transactions WHERE id=NEW.journal_id AND xmin=pg_current_xact_id()::text::xid) THEN
    RAISE EXCEPTION 'Posted journals are immutable; append a reversal';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER journal_postings_insert_guard BEFORE INSERT ON journal_postings FOR EACH ROW EXECUTE FUNCTION khata_guard_posting_insert();
--> statement-breakpoint
CREATE FUNCTION khata_guard_bank_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bank_id text := NEW.transaction_id; owner_id text; bank_owner text;
BEGIN
  IF bank_id IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('bank-link:' || bank_id,0));
  SELECT user_id INTO bank_owner FROM transactions WHERE id=bank_id;
  IF TG_TABLE_NAME='expense_transactions' THEN
    SELECT user_id INTO owner_id FROM shared_expenses WHERE id=NEW.expense_id;
    IF EXISTS(SELECT 1 FROM settlements WHERE transaction_id=bank_id) THEN RAISE EXCEPTION 'Bank line is already linked to a settlement'; END IF;
  ELSE
    owner_id := NEW.user_id;
    IF EXISTS(SELECT 1 FROM expense_transactions WHERE transaction_id=bank_id) THEN RAISE EXCEPTION 'Bank line is already linked to an expense'; END IF;
  END IF;
  IF owner_id IS DISTINCT FROM bank_owner OR owner_id IS NULL THEN RAISE EXCEPTION 'Bank link must stay inside its owner book'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER expense_bank_link_guard BEFORE INSERT OR UPDATE ON expense_transactions FOR EACH ROW EXECUTE FUNCTION khata_guard_bank_link();
--> statement-breakpoint
CREATE TRIGGER settlement_bank_link_guard BEFORE INSERT OR UPDATE ON settlements FOR EACH ROW EXECUTE FUNCTION khata_guard_bank_link();
