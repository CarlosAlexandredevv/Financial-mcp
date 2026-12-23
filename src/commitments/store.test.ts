import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { config } from "dotenv";

import { and, eq, gte, inArray, lte } from "drizzle-orm";

import { closeDatabase, getDatabase } from "../db/client.ts";
import {
  commitments,
  installmentPlans,
  recurrences,
  transactions,
} from "../db/schema.ts";
import { getBalance } from "../balance/get-balance.ts";
import { monthRange } from "./calendar.ts";
import {
  createInstallmentPlan,
  createOneOff,
  createRecurrence,
  endRecurrence,
  ensureRecurrenceDues,
  payCommitment,
} from "./store.ts";

config({ path: ".env.local" });
config({ path: ".env" });

const dbTest = process.env.DATABASE_URL ? {} : { skip: "DATABASE_URL ausente" };

test.after(async () => {
  if (process.env.DATABASE_URL) await closeDatabase();
});

async function deleteByOwners(ownerKeys: string[]) {
  if (ownerKeys.length === 0) return;
  const db = getDatabase();
  await db.delete(commitments).where(inArray(commitments.ownerKey, ownerKeys));
  await db
    .delete(installmentPlans)
    .where(inArray(installmentPlans.ownerKey, ownerKeys));
  await db.delete(recurrences).where(inArray(recurrences.ownerKey, ownerKeys));
  await db.delete(transactions).where(inArray(transactions.ownerKey, ownerKeys));
}

async function openCommitmentsInMonth(ownerKey: string, mes: string) {
  const { de, ate } = monthRange(mes);
  return getDatabase()
    .select({
      amountCents: commitments.amountCents,
      vencimento: commitments.dueOn,
    })
    .from(commitments)
    .where(
      and(
        eq(commitments.ownerKey, ownerKey),
        eq(commitments.status, "aberto"),
        gte(commitments.dueOn, de),
        lte(commitments.dueOn, ate),
      ),
    );
}

test("parcelamento gera uma linha por mês só do dono", dbTest, async () => {
  const ownerA = `plan-${randomUUID()}`;
  const ownerB = `plan-${randomUUID()}`;
  try {
    const created = await createInstallmentPlan({
      ownerKey: ownerA,
      plan: {
        descricao: "Notebook",
        quantidade: 3,
        amountCents: 20000n,
        primeiraData: "2026-01-31",
      },
    });
    assert.equal(created.compromissos.length, 3);
    assert.deepEqual(
      created.compromissos.map((row) => row.vencimento),
      ["2026-01-31", "2026-02-28", "2026-03-31"],
    );
    const listedB = await getDatabase()
      .select({ id: commitments.id })
      .from(commitments)
      .where(eq(commitments.ownerKey, ownerB));
    assert.equal(listedB.length, 0);
  } finally {
    await deleteByOwners([ownerA, ownerB]);
  }
});

test("pagamento grava saída e o segundo pagamento falha", dbTest, async () => {
  const ownerKey = `pay-${randomUUID()}`;
  try {
    const created = await createOneOff({
      ownerKey,
      commitment: {
        descricao: "IPVA",
        amountCents: 15000n,
        vencimento: "2027-01-20",
      },
    });
    const paid = await payCommitment({
      ownerKey,
      id: created.id,
      data: "2027-01-18",
    });
    const saldo = await getBalance({ ownerKey });
    assert.equal(saldo.saldoCents, -15000n);
    await assert.rejects(
      () => payCommitment({ ownerKey, id: created.id, data: "2027-01-19" }),
      { message: "Não foi possível pagar o compromisso." },
    );
    assert.equal(paid.transactionId.length > 0, true);
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("cadastro gera até o próximo mês e não duplica", dbTest, async () => {
  const ownerKey = `rec-${randomUUID()}`;
  const now = new Date("2026-12-23T15:00:00Z");
  try {
    const created = await createRecurrence({
      ownerKey,
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-23",
      },
      now,
    });
    assert.deepEqual(
      created.compromissos.map((row) => row.vencimento),
      ["2027-01-10"],
    );
    await ensureRecurrenceDues({ ownerKey, throughMonth: "2027-01" });
    const janeiro = await openCommitmentsInMonth(ownerKey, "2027-01");
    assert.equal(janeiro.length, 1);
    assert.equal(janeiro[0]?.amountCents, 100000n);
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("ensureRecurrenceDues cria mês que o cadastro não gerou", dbTest, async () => {
  const ownerKey = `ensure-${randomUUID()}`;
  const now = new Date("2026-12-23T15:00:00Z");
  try {
    const created = await createRecurrence({
      ownerKey,
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-23",
      },
      now,
    });
    assert.deepEqual(
      created.compromissos.map((row) => row.vencimento),
      ["2027-01-10"],
    );
    await ensureRecurrenceDues({ ownerKey, throughMonth: "2027-03" });
    const janeiro = await openCommitmentsInMonth(ownerKey, "2027-01");
    const fevereiro = await openCommitmentsInMonth(ownerKey, "2027-02");
    const marco = await openCommitmentsInMonth(ownerKey, "2027-03");
    assert.equal(janeiro.length, 1);
    assert.equal(janeiro[0]?.vencimento, "2027-01-10");
    assert.equal(janeiro[0]?.amountCents, 100000n);
    assert.equal(fevereiro.length, 1);
    assert.equal(fevereiro[0]?.vencimento, "2027-02-10");
    assert.equal(fevereiro[0]?.amountCents, 100000n);
    assert.equal(marco.length, 1);
    assert.equal(marco[0]?.vencimento, "2027-03-10");
    assert.equal(marco[0]?.amountCents, 100000n);
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("encerrar não gera mês posterior e mantém o aberto", dbTest, async () => {
  const ownerKey = `end-${randomUUID()}`;
  const now = new Date("2026-12-23T15:00:00Z");
  try {
    const created = await createRecurrence({
      ownerKey,
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-01",
      },
      now,
    });
    assert.deepEqual(
      created.compromissos.map((row) => row.vencimento),
      ["2026-12-10", "2027-01-10"],
    );
    const ended = await endRecurrence({ ownerKey, id: created.id, now });
    assert.equal(ended.encerradaEm, "2026-12-23");
    await ensureRecurrenceDues({ ownerKey, throughMonth: "2027-02" });
    const dezembro = await openCommitmentsInMonth(ownerKey, "2026-12");
    const janeiro = await openCommitmentsInMonth(ownerKey, "2027-01");
    const fevereiro = await openCommitmentsInMonth(ownerKey, "2027-02");
    assert.equal(dezembro.length, 1);
    assert.equal(dezembro[0]?.amountCents, 100000n);
    assert.equal(janeiro.length, 1);
    assert.equal(janeiro[0]?.amountCents, 100000n);
    assert.equal(fevereiro.length, 0);
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("encerrar id inexistente, de outro dono ou já encerrada falha", dbTest, async () => {
  const ownerA = `end-a-${randomUUID()}`;
  const ownerB = `end-b-${randomUUID()}`;
  const now = new Date("2026-12-23T15:00:00Z");
  const message = "Não foi possível encerrar a recorrência.";
  try {
    const created = await createRecurrence({
      ownerKey: ownerA,
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-01",
      },
      now,
    });
    await assert.rejects(
      () => endRecurrence({ ownerKey: ownerA, id: randomUUID(), now }),
      { message },
    );
    await assert.rejects(
      () => endRecurrence({ ownerKey: ownerB, id: created.id, now }),
      { message },
    );
    await endRecurrence({ ownerKey: ownerA, id: created.id, now });
    await assert.rejects(
      () => endRecurrence({ ownerKey: ownerA, id: created.id, now }),
      { message },
    );
  } finally {
    await deleteByOwners([ownerA, ownerB]);
  }
});
