import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { config } from "dotenv";

import { and, eq, inArray } from "drizzle-orm";

import { getBalance } from "../balance/get-balance.ts";
import { createOneOff, payCommitment } from "../commitments/store.ts";
import { closeDatabase, getDatabase } from "../db/client.ts";
import { commitments, transactions } from "../db/schema.ts";
import { addTransaction } from "./add-transaction.ts";
import { deleteTransaction } from "./delete-transaction.ts";
import { getTransactions } from "./get-transactions.ts";
import { updateTransaction } from "./update-transaction.ts";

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
  await db.delete(transactions).where(inArray(transactions.ownerKey, ownerKeys));
}

test("edita só o lançamento do dono pedido", dbTest, async () => {
  const ownerA = `edit-test-${randomUUID()}`;
  const ownerB = `edit-test-${randomUUID()}`;
  try {
    const created = await addTransaction({
      ownerKey: ownerA,
      transaction: {
        tipo: "saida",
        amountCents: 1000n,
        data: "2026-09-01",
        descricao: "padaria",
      },
    });
    const other = await addTransaction({
      ownerKey: ownerB,
      transaction: {
        tipo: "entrada",
        amountCents: 5000n,
        data: "2026-09-01",
        descricao: "freela",
      },
    });

    const updated = await updateTransaction({
      ownerKey: ownerA,
      id: created.id,
      patch: { amountCents: 1250n, descricao: "mercado", data: "2026-09-02" },
    });
    assert.deepEqual(updated, {
      id: created.id,
      tipo: "saida",
      amountCents: 1250n,
      data: "2026-09-02",
      descricao: "mercado",
    });

    await assert.rejects(
      () =>
        updateTransaction({
          ownerKey: ownerA,
          id: other.id,
          patch: { descricao: "invasao" },
        }),
      { message: "Não foi possível editar o lançamento." },
    );

    const listed = await getTransactions({ ownerKey: ownerB, limite: 50 });
    assert.equal(listed.transacoes[0]?.descricao, "freela");
    assert.deepEqual(await getBalance({ ownerKey: ownerA }), { saldoCents: -1250n });
  } finally {
    await deleteByOwners([ownerA, ownerB]);
  }
});

test("apaga o lançamento do dono e reabre o compromisso pago", dbTest, async () => {
  const ownerKey = `delete-test-${randomUUID()}`;
  try {
    const created = await addTransaction({
      ownerKey,
      transaction: {
        tipo: "entrada",
        amountCents: 2000n,
        data: "2026-09-01",
        descricao: "salário",
      },
    });
    const deleted = await deleteTransaction({ ownerKey, id: created.id });
    assert.equal(deleted.id, created.id);
    assert.deepEqual(await getBalance({ ownerKey }), { saldoCents: 0n });

    const commitment = await createOneOff({
      ownerKey,
      commitment: {
        descricao: "IPVA",
        amountCents: 15000n,
        vencimento: "2027-01-20",
      },
    });
    const paid = await payCommitment({
      ownerKey,
      id: commitment.id,
      data: "2027-01-18",
    });

    await deleteTransaction({ ownerKey, id: paid.transactionId });
    const rows = await getDatabase()
      .select({
        status: commitments.status,
        paidOn: commitments.paidOn,
        transactionId: commitments.transactionId,
      })
      .from(commitments)
      .where(and(eq(commitments.id, commitment.id), eq(commitments.ownerKey, ownerKey)));
    assert.deepEqual(rows[0], {
      status: "aberto",
      paidOn: null,
      transactionId: null,
    });
    assert.deepEqual(await getBalance({ ownerKey }), { saldoCents: 0n });
  } finally {
    await deleteByOwners([ownerKey]);
  }
});

test("não altera o tipo de lançamento ligado a compromisso", dbTest, async () => {
  const ownerKey = `linked-edit-${randomUUID()}`;
  try {
    const commitment = await createOneOff({
      ownerKey,
      commitment: {
        descricao: "IPVA",
        amountCents: 15000n,
        vencimento: "2027-01-20",
      },
    });
    const paid = await payCommitment({
      ownerKey,
      id: commitment.id,
      data: "2027-01-18",
    });

    await assert.rejects(
      () =>
        updateTransaction({
          ownerKey,
          id: paid.transactionId,
          patch: { tipo: "entrada" },
        }),
      {
        message:
          "Não é possível alterar o tipo de um lançamento gerado pelo pagamento de um compromisso.",
      },
    );

    const updated = await updateTransaction({
      ownerKey,
      id: paid.transactionId,
      patch: { data: "2027-01-19" },
    });
    assert.equal(updated.data, "2027-01-19");
    const rows = await getDatabase()
      .select({ paidOn: commitments.paidOn })
      .from(commitments)
      .where(eq(commitments.id, commitment.id));
    assert.equal(rows[0]?.paidOn, "2027-01-19");
  } finally {
    await deleteByOwners([ownerKey]);
  }
});
