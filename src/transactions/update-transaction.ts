import "server-only";

import { and, eq } from "drizzle-orm";

import { withTransaction } from "@/db/client";
import { commitments, transactions } from "@/db/schema";
import type { TransactionPatch } from "@/transactions/parse-transaction";

const GENERIC_UPDATE_ERROR = "Não foi possível editar o lançamento.";
const LINKED_TYPE_ERROR =
  "Não é possível alterar o tipo de um lançamento gerado pelo pagamento de um compromisso.";

export type StoredTransaction = {
  id: string;
  tipo: "entrada" | "saida";
  amountCents: bigint;
  data: string;
  descricao: string;
};

export async function updateTransaction(input: {
  ownerKey: string;
  id: string;
  patch: TransactionPatch;
}): Promise<StoredTransaction> {
  try {
    return await withTransaction(async (tx) => {
      const currentRows = await tx
        .select({
          id: transactions.id,
          tipo: transactions.type,
          amountCents: transactions.amountCents,
          data: transactions.occurredOn,
          descricao: transactions.description,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.id, input.id),
            eq(transactions.ownerKey, input.ownerKey),
          ),
        )
        .limit(1);

      const current = currentRows[0];
      if (!current) throw new Error(GENERIC_UPDATE_ERROR);

      const next: StoredTransaction = {
        id: current.id,
        tipo: input.patch.tipo ?? current.tipo,
        amountCents: input.patch.amountCents ?? current.amountCents,
        data: input.patch.data ?? current.data,
        descricao: input.patch.descricao ?? current.descricao,
      };

      const linkedRows = await tx
        .select({ id: commitments.id })
        .from(commitments)
        .where(
          and(
            eq(commitments.transactionId, input.id),
            eq(commitments.ownerKey, input.ownerKey),
          ),
        )
        .limit(1);

      if (linkedRows[0] && next.tipo !== "saida") {
        throw new Error(LINKED_TYPE_ERROR);
      }

      const updated = await tx
        .update(transactions)
        .set({
          type: next.tipo,
          amountCents: next.amountCents,
          occurredOn: next.data,
          description: next.descricao,
        })
        .where(
          and(
            eq(transactions.id, input.id),
            eq(transactions.ownerKey, input.ownerKey),
          ),
        )
        .returning({ id: transactions.id });

      if (!updated[0]) throw new Error(GENERIC_UPDATE_ERROR);

      if (linkedRows[0] && input.patch.data !== undefined) {
        await tx
          .update(commitments)
          .set({ paidOn: next.data })
          .where(
            and(
              eq(commitments.transactionId, input.id),
              eq(commitments.ownerKey, input.ownerKey),
            ),
          );
      }

      return next;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === GENERIC_UPDATE_ERROR ||
        error.message === LINKED_TYPE_ERROR)
    ) {
      throw error;
    }
    throw new Error(GENERIC_UPDATE_ERROR);
  }
}
