import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { config } from "dotenv";

import { and, eq, inArray } from "drizzle-orm";

import { closeDatabase, getDatabase } from "../db/client.ts";
import {
  commitments,
  installmentPlans,
  recurrences,
  transactions,
} from "../db/schema.ts";
import {
  createOneOff,
  createRecurrence,
  deleteCommitment,
  forecastMonth,
  payCommitment,
  updateCommitment,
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

test("edita só o compromisso aberto do dono pedido", dbTest, async () => {
  const ownerA = `edit-commitment-${randomUUID()}`;
  const ownerB = `edit-commitment-${randomUUID()}`;
  try {
    const created = await createOneOff({
      ownerKey: ownerA,
      commitment: {
        descricao: "IPVA",
        amountCents: 15000n,
        vencimento: "2027-01-20",
      },
    });
    const other = await createOneOff({
      ownerKey: ownerB,
      commitment: {
        descricao: "IPTU",
        amountCents: 8000n,
        vencimento: "2027-01-15",
      },
    });

    const updated = await updateCommitment({
      ownerKey: ownerA,
      id: created.id,
      patch: { amountCents: 16000n, descricao: "IPVA 2027", vencimento: "2027-01-22" },
    });
    assert.deepEqual(updated, {
      id: created.id,
      origem: "avulso",
      descricao: "IPVA 2027",
      amountCents: 16000n,
      vencimento: "2027-01-22",
      status: "aberto",
    });

    await assert.rejects(
      () =>
        updateCommitment({
          ownerKey: ownerA,
          id: other.id,
          patch: { descricao: "invasao" },
        }),
      { message: "Não foi possível editar o compromisso." },
    );
  } finally {
    await deleteByOwners([ownerA, ownerB]);
  }
});

test("apaga avulso aberto e cancela recorrente sem recriar", dbTest, async () => {
  const ownerKey = `delete-commitment-${randomUUID()}`;
  const now = new Date("2026-12-23T15:00:00Z");
  try {
    const oneOff = await createOneOff({
      ownerKey,
      commitment: {
        descricao: "IPVA",
        amountCents: 15000n,
        vencimento: "2027-01-20",
      },
    });
    const deleted = await deleteCommitment({ ownerKey, id: oneOff.id });
    assert.equal(deleted.id, oneOff.id);
    const leftover = await getDatabase()
      .select({ id: commitments.id })
      .from(commitments)
      .where(eq(commitments.id, oneOff.id));
    assert.equal(leftover.length, 0);

    const recurrence = await createRecurrence({
      ownerKey,
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-23",
      },
      now,
    });
    const due = recurrence.compromissos[0];
    assert.equal(due?.vencimento, "2027-01-10");
    if (!due) return;

    const cancelled = await deleteCommitment({ ownerKey, id: due.id });
    assert.equal(cancelled.status, "cancelado");

    const forecast = await forecastMonth({ ownerKey, mes: "2027-01" });
    assert.equal(
      forecast.compromissos.some((row) => row.description === "Faculdade"),
      false,
    );
    assert.equal(forecast.recorrentesCents, 0n);

    const rows = await getDatabase()
      .select({ status: commitments.status })
      .from(commitments)
      .where(and(eq(commitments.id, due.id), eq(commitments.ownerKey, ownerKey)));
    assert.equal(rows[0]?.status, "cancelado");
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("não edita nem apaga compromisso pago e não muda vencimento recorrente", dbTest, async () => {
  const ownerKey = `paid-commitment-${randomUUID()}`;
  const now = new Date("2026-12-23T15:00:00Z");
  try {
    const oneOff = await createOneOff({
      ownerKey,
      commitment: {
        descricao: "IPVA",
        amountCents: 15000n,
        vencimento: "2027-01-20",
      },
    });
    await payCommitment({ ownerKey, id: oneOff.id, data: "2027-01-18" });

    await assert.rejects(
      () =>
        updateCommitment({
          ownerKey,
          id: oneOff.id,
          patch: { descricao: "IPVA pago" },
        }),
      {
        message:
          "Não é possível alterar um compromisso pago. Edite ou apague o lançamento do pagamento.",
      },
    );
    await assert.rejects(
      () => deleteCommitment({ ownerKey, id: oneOff.id }),
      {
        message:
          "Não é possível apagar um compromisso pago. Apague o lançamento do pagamento.",
      },
    );

    const recurrence = await createRecurrence({
      ownerKey,
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-23",
      },
      now,
    });
    const due = recurrence.compromissos[0];
    if (!due) return;
    await assert.rejects(
      () =>
        updateCommitment({
          ownerKey,
          id: due.id,
          patch: { vencimento: "2027-01-15" },
        }),
      {
        message: "Não é possível alterar o vencimento de um compromisso recorrente.",
      },
    );

    const updated = await updateCommitment({
      ownerKey,
      id: due.id,
      patch: { amountCents: 110000n },
    });
    assert.equal(updated.amountCents, 110000n);
    assert.equal(updated.vencimento, "2027-01-10");
  } finally {
    await deleteByOwners([ownerKey]);
  }
});
