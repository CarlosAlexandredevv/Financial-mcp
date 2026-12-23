CREATE TYPE "public"."commitment_origin" AS ENUM('parcela', 'avulso', 'recorrente');--> statement-breakpoint
CREATE TYPE "public"."commitment_status" AS ENUM('aberto', 'pago');--> statement-breakpoint
CREATE TYPE "public"."recurrence_status" AS ENUM('ativa', 'encerrada');--> statement-breakpoint
CREATE TABLE "commitments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_key" text NOT NULL,
	"plan_id" uuid,
	"recurrence_id" uuid,
	"installment_number" integer,
	"origin" "commitment_origin" NOT NULL,
	"description" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"due_on" date NOT NULL,
	"status" "commitment_status" DEFAULT 'aberto' NOT NULL,
	"paid_on" date,
	"transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "installment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_key" text NOT NULL,
	"description" text NOT NULL,
	"installment_count" integer NOT NULL,
	"amount_cents" bigint NOT NULL,
	"first_due_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurrences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_key" text NOT NULL,
	"description" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"due_day" integer NOT NULL,
	"starts_on" date NOT NULL,
	"status" "recurrence_status" DEFAULT 'ativa' NOT NULL,
	"ended_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commitments" ADD CONSTRAINT "commitments_plan_id_installment_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."installment_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commitments" ADD CONSTRAINT "commitments_recurrence_id_recurrences_id_fk" FOREIGN KEY ("recurrence_id") REFERENCES "public"."recurrences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commitments" ADD CONSTRAINT "commitments_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commitments_owner_key_due_on_idx" ON "commitments" USING btree ("owner_key","due_on");--> statement-breakpoint
CREATE UNIQUE INDEX "commitments_recurrence_due_uidx" ON "commitments" USING btree ("recurrence_id","due_on") WHERE "commitments"."recurrence_id" is not null;--> statement-breakpoint
CREATE INDEX "installment_plans_owner_key_idx" ON "installment_plans" USING btree ("owner_key");--> statement-breakpoint
CREATE INDEX "recurrences_owner_key_idx" ON "recurrences" USING btree ("owner_key");