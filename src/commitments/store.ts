import "server-only";

import { and, eq } from "drizzle-orm";

import { addMonthsClamped } from "@/commitments/calendar";
import { getDatabase, withTransaction } from "@/db/client";
import { commitments, installmentPlans, transactions } from "@/db/schema";

const CREATE_ERROR = "Não foi possível cadastrar o compromisso.";
const PAY_ERROR = "Não foi possível pagar o compromisso.";

export type InstallmentPlanWrite = {
  descricao: string;
  quantidade: number;
  amountCents: bigint;
  primeiraData: string;
};

export type OneOffWrite = {
  descricao: string;
  amountCents: bigint;
  vencimento: string;
};

export type CreatedInstallment = {
  id: string;
  parcela: number;
  amountCents: bigint;
  vencimento: string;
};

export async function createInstallmentPlan(input: {
  ownerKey: string;
  plan: InstallmentPlanWrite;
}): Promise<{ id: string; compromissos: CreatedInstallment[] }> {
  try {
    return await withTransaction(async (tx) => {
      const planRows = await tx
        .insert(installmentPlans)
        .values({
          ownerKey: input.ownerKey,
          description: input.plan.descricao,
          installmentCount: input.plan.quantidade,
          amountCents: input.plan.amountCents,
          firstDueOn: input.plan.primeiraData,
        })
        .returning({ id: installmentPlans.id });

      const plan = planRows[0];
      if (!plan) throw new Error(CREATE_ERROR);

      const values = Array.from({ length: input.plan.quantidade }, (_, index) => {
        const parcela = index + 1;
        return {
          ownerKey: input.ownerKey,
          planId: plan.id,
          installmentNumber: parcela,
          origin: "parcela" as const,
          description: input.plan.descricao,
          amountCents: input.plan.amountCents,
          dueOn: addMonthsClamped(input.plan.primeiraData, parcela - 1),
        };
      });

      const compromissos = await tx
        .insert(commitments)
        .values(values)
        .returning({
          id: commitments.id,
          parcela: commitments.installmentNumber,
          amountCents: commitments.amountCents,
          vencimento: commitments.dueOn,
        });

      if (compromissos.length !== input.plan.quantidade) {
        throw new Error(CREATE_ERROR);
      }

      return {
        id: plan.id,
        compromissos: compromissos
          .map((row) => {
            if (row.parcela === null) throw new Error(CREATE_ERROR);
            return {
              id: row.id,
              parcela: row.parcela,
              amountCents: row.amountCents,
              vencimento: row.vencimento,
            };
          })
          .sort((a, b) => a.parcela - b.parcela),
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === CREATE_ERROR) throw error;
    throw new Error(CREATE_ERROR);
  }
}

export async function createOneOff(input: {
  ownerKey: string;
  commitment: OneOffWrite;
}): Promise<{ id: string }> {
  try {
    const rows = await getDatabase()
      .insert(commitments)
      .values({
        ownerKey: input.ownerKey,
        origin: "avulso",
        description: input.commitment.descricao,
        amountCents: input.commitment.amountCents,
        dueOn: input.commitment.vencimento,
      })
      .returning({ id: commitments.id });

    const inserted = rows[0];
    if (!inserted) throw new Error(CREATE_ERROR);
    return { id: inserted.id };
  } catch (error) {
    if (error instanceof Error && error.message === CREATE_ERROR) throw error;
    throw new Error(CREATE_ERROR);
  }
}

export async function payCommitment(input: {
  ownerKey: string;
  id: string;
  data: string;
}): Promise<{
  commitmentId: string;
  transactionId: string;
  amountCents: bigint;
  data: string;
  descricao: string;
}> {
  try {
    return await withTransaction(async (tx) => {
      const open = await tx
        .select({
          id: commitments.id,
          amountCents: commitments.amountCents,
          descricao: commitments.description,
        })
        .from(commitments)
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
            eq(commitments.status, "aberto"),
          ),
        )
        .limit(1);

      const commitment = open[0];
      if (!commitment) throw new Error(PAY_ERROR);

      const inserted = await tx
        .insert(transactions)
        .values({
          ownerKey: input.ownerKey,
          type: "saida",
          amountCents: commitment.amountCents,
          occurredOn: input.data,
          description: commitment.descricao,
        })
        .returning({ id: transactions.id });

      const transaction = inserted[0];
      if (!transaction) throw new Error(PAY_ERROR);

      const updated = await tx
        .update(commitments)
        .set({
          status: "pago",
          paidOn: input.data,
          transactionId: transaction.id,
        })
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
            eq(commitments.status, "aberto"),
          ),
        )
        .returning({ id: commitments.id });

      if (!updated[0]) throw new Error(PAY_ERROR);

      return {
        commitmentId: commitment.id,
        transactionId: transaction.id,
        amountCents: commitment.amountCents,
        data: input.data,
        descricao: commitment.descricao,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === PAY_ERROR) throw error;
    throw new Error(PAY_ERROR);
  }
}
