import { sql } from "drizzle-orm";
import {
  bigint,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const transactionType = pgEnum("transaction_type", ["entrada", "saida"]);

export const commitmentOrigin = pgEnum("commitment_origin", [
  "parcela",
  "avulso",
  "recorrente",
]);
export const commitmentStatus = pgEnum("commitment_status", [
  "aberto",
  "pago",
  "cancelado",
]);
export const recurrenceStatus = pgEnum("recurrence_status", [
  "ativa",
  "encerrada",
]);

export const oauthClients = pgTable("oauth_clients", {
  clientId: text("client_id").primaryKey(),
  redirectUris: text("redirect_uris").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow(),
});

export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.clientId),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  resource: text("resource").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" })
    .notNull(),
});

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerKey: text("owner_key").notNull(),
    type: transactionType("type").notNull(),
    amountCents: bigint("amount_cents", { mode: "bigint" }).notNull(),
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    description: text("description").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("transactions_owner_key_occurred_on_idx").on(
      table.ownerKey,
      table.occurredOn,
    ),
  ],
);

export const installmentPlans = pgTable(
  "installment_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerKey: text("owner_key").notNull(),
    description: text("description").notNull(),
    installmentCount: integer("installment_count").notNull(),
    amountCents: bigint("amount_cents", { mode: "bigint" }).notNull(),
    firstDueOn: date("first_due_on", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("installment_plans_owner_key_idx").on(table.ownerKey)],
);

export const recurrences = pgTable(
  "recurrences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerKey: text("owner_key").notNull(),
    description: text("description").notNull(),
    amountCents: bigint("amount_cents", { mode: "bigint" }).notNull(),
    dueDay: integer("due_day").notNull(),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    status: recurrenceStatus("status").notNull().default("ativa"),
    endedOn: date("ended_on", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("recurrences_owner_key_idx").on(table.ownerKey)],
);

export const commitments = pgTable(
  "commitments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerKey: text("owner_key").notNull(),
    planId: uuid("plan_id").references(() => installmentPlans.id),
    recurrenceId: uuid("recurrence_id").references(() => recurrences.id),
    installmentNumber: integer("installment_number"),
    origin: commitmentOrigin("origin").notNull(),
    description: text("description").notNull(),
    amountCents: bigint("amount_cents", { mode: "bigint" }).notNull(),
    dueOn: date("due_on", { mode: "string" }).notNull(),
    status: commitmentStatus("status").notNull().default("aberto"),
    paidOn: date("paid_on", { mode: "string" }),
    transactionId: uuid("transaction_id").references(() => transactions.id),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("commitments_owner_key_due_on_idx").on(table.ownerKey, table.dueOn),
    uniqueIndex("commitments_recurrence_due_uidx")
      .on(table.recurrenceId, table.dueOn)
      .where(sql`${table.recurrenceId} is not null`),
  ],
);
