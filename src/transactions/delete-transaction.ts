import "server-only";

import { and, eq } from "drizzle-orm";

import { withTransaction } from "@/db/client";
import { commitments, transactions } from "@/db/schema";
import type { StoredTransaction } from "@/transactions/update-transaction";

const GENERIC_DELETE_ERROR = "Não foi possível apagar o lançamento.";

export async function deleteTransaction(input: {
  ownerKey: string;
  id: string;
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
      if (!current) throw new Error(GENERIC_DELETE_ERROR);

      await tx
        .update(commitments)
        .set({
          status: "aberto",
          paidOn: null,
          transactionId: null,
        })
        .where(
          and(
            eq(commitments.transactionId, input.id),
            eq(commitments.ownerKey, input.ownerKey),
          ),
        );

      const deleted = await tx
        .delete(transactions)
        .where(
          and(
            eq(transactions.id, input.id),
            eq(transactions.ownerKey, input.ownerKey),
          ),
        )
        .returning({ id: transactions.id });

      if (!deleted[0]) throw new Error(GENERIC_DELETE_ERROR);
      return current;
    });
  } catch (error) {
    if (error instanceof Error && error.message === GENERIC_DELETE_ERROR) {
      throw error;
    }
    throw new Error(GENERIC_DELETE_ERROR);
  }
}
