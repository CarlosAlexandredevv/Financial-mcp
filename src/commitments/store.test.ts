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
  forecastMonth,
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

test("geração depois do encerramento não cria mês posterior", dbTest, async () => {
  const ownerKey = `end-write-${randomUUID()}`;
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
    await Promise.all([
      ensureRecurrenceDues({ ownerKey, throughMonth: "2027-03" }),
      endRecurrence({ ownerKey, id: created.id, now }),
    ]);
    const marcoDurante = await openCommitmentsInMonth(ownerKey, "2027-03");
    await ensureRecurrenceDues({ ownerKey, throughMonth: "2027-03" });
    const marcoDepois = await openCommitmentsInMonth(ownerKey, "2027-03");
    const status = await getDatabase()
      .select({ status: recurrences.status })
      .from(recurrences)
      .where(
        and(eq(recurrences.id, created.id), eq(recurrences.ownerKey, ownerKey)),
      );
    assert.equal(status[0]?.status, "encerrada");
    assert.equal(marcoDepois.length, marcoDurante.length);
    const janeiro = await openCommitmentsInMonth(ownerKey, "2027-01");
    assert.equal(janeiro.length, 1);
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

test("previsão soma o mês inteiro e ignora pago e outro dono", dbTest, async () => {
  const ownerA = `fc-${randomUUID()}`;
  const ownerB = `fc-${randomUUID()}`;
  try {
    await createOneOff({
      ownerKey: ownerA,
      commitment: { descricao: "IPVA", amountCents: 10000n, vencimento: "2027-01-05" },
    });
    await createInstallmentPlan({
      ownerKey: ownerA,
      plan: {
        descricao: "Notebook",
        quantidade: 2,
        amountCents: 20000n,
        primeiraData: "2027-01-15",
      },
    });
    await createRecurrence({
      ownerKey: ownerA,
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-01",
      },
      now: new Date("2026-12-23T15:00:00Z"),
    });
    await createOneOff({
      ownerKey: ownerB,
      commitment: { descricao: "Outro", amountCents: 99900n, vencimento: "2027-01-05" },
    });
    const forecast = await forecastMonth({ ownerKey: ownerA, mes: "2027-01" });
    assert.equal(forecast.avulsosCents, 10000n);
    assert.equal(forecast.parcelasCents, 20000n);
    assert.equal(forecast.recorrentesCents, 100000n);
    assert.equal(forecast.totalCents, 130000n);
  } finally {
    await deleteByOwners([ownerA, ownerB]);
  }
});

test("previsão ignora pago e inclui quantidade da parcela", dbTest, async () => {
  const ownerKey = `fc-paid-${randomUUID()}`;
  try {
    const avulso = await createOneOff({
      ownerKey,
      commitment: {
        descricao: "IPVA",
        amountCents: 10000n,
        vencimento: "2027-01-05",
      },
    });
    await payCommitment({ ownerKey, id: avulso.id, data: "2027-01-04" });
    await createInstallmentPlan({
      ownerKey,
      plan: {
        descricao: "Notebook",
        quantidade: 2,
        amountCents: 20000n,
        primeiraData: "2027-01-15",
      },
    });
    const forecast = await forecastMonth({ ownerKey, mes: "2027-01" });
    assert.equal(forecast.avulsosCents, 0n);
    assert.equal(forecast.parcelasCents, 20000n);
    assert.equal(forecast.recorrentesCents, 0n);
    assert.equal(forecast.totalCents, 20000n);
    assert.equal(forecast.compromissos.length, 1);
    assert.equal(forecast.compromissos[0]?.origin, "parcela");
    assert.equal(forecast.compromissos[0]?.description, "Notebook");
    assert.equal(forecast.compromissos[0]?.amountCents, 20000n);
    assert.equal(forecast.compromissos[0]?.dueOn, "2027-01-15");
    assert.equal(forecast.compromissos[0]?.installmentNumber, 1);
    assert.equal(forecast.compromissos[0]?.installmentCount, 2);
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("previsão gera vencimento recorrente que faltava no mês", dbTest, async () => {
  const ownerKey = `fc-gen-${randomUUID()}`;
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
    const forecast = await forecastMonth({ ownerKey, mes: "2027-03" });
    assert.equal(forecast.recorrentesCents, 100000n);
    assert.equal(forecast.totalCents, 100000n);
    assert.equal(forecast.compromissos.length, 1);
    assert.equal(forecast.compromissos[0]?.origin, "recorrente");
    assert.equal(forecast.compromissos[0]?.dueOn, "2027-03-10");
    assert.equal(forecast.compromissos[0]?.description, "Faculdade");
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("previsão vazia devolve zeros", dbTest, async () => {
  const ownerKey = `fc-empty-${randomUUID()}`;
  try {
    const forecast = await forecastMonth({ ownerKey, mes: "2027-01" });
    assert.equal(forecast.totalCents, 0n);
    assert.equal(forecast.parcelasCents, 0n);
    assert.equal(forecast.avulsosCents, 0n);
    assert.equal(forecast.recorrentesCents, 0n);
    assert.deepEqual(forecast.compromissos, []);
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("previsão total cobre o mês inteiro mesmo com lista limitada a 50", dbTest, async () => {
  const ownerKey = `fc-limit-${randomUUID()}`;
  try {
    for (let index = 0; index < 51; index++) {
      const day = String((index % 28) + 1).padStart(2, "0");
      await createOneOff({
        ownerKey,
        commitment: {
          descricao: `Item ${String(index).padStart(2, "0")}`,
          amountCents: 100n,
          vencimento: `2027-01-${day}`,
        },
      });
    }
    const forecast = await forecastMonth({ ownerKey, mes: "2027-01" });
    assert.equal(forecast.compromissos.length, 50);
    assert.equal(forecast.avulsosCents, 5100n);
    assert.equal(forecast.totalCents, 5100n);
    const dueOns = forecast.compromissos.map((row) => row.dueOn);
    const sorted = [...dueOns].sort((a, b) => a.localeCompare(b));
    assert.deepEqual(dueOns, sorted);
  } finally {
    await deleteByOwners([ownerKey]);
  }
});
