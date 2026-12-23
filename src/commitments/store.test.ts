import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { config } from "dotenv";

import { eq, inArray } from "drizzle-orm";

import { closeDatabase, getDatabase } from "../db/client.ts";
import {
  commitments,
  installmentPlans,
  recurrences,
  transactions,
} from "../db/schema.ts";
import { getBalance } from "../balance/get-balance.ts";
import {
  createInstallmentPlan,
  createOneOff,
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
