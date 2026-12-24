import {
  formatAmount,
  parseTransactionEdit,
  parseTransactionId,
  type TransactionEditInput,
  type TransactionIdInput,
  type TransactionPatch,
} from "@/transactions/parse-transaction";

const GENERIC_UPDATE_ERROR = "Não foi possível editar o lançamento.";
const GENERIC_DELETE_ERROR = "Não foi possível apagar o lançamento.";
const LINKED_TYPE_ERROR =
  "Não é possível alterar o tipo de um lançamento gerado pelo pagamento de um compromisso.";

export type StoredTransaction = {
  id: string;
  tipo: "entrada" | "saida";
  amountCents: bigint;
  data: string;
  descricao: string;
};

export type UpdateTransactionLoader = (query: {
  ownerKey: string;
  id: string;
  patch: TransactionPatch;
}) => Promise<StoredTransaction>;

export type DeleteTransactionLoader = (query: {
  ownerKey: string;
  id: string;
}) => Promise<StoredTransaction>;

export type MutateTransactionToolResult = {
  isError?: true;
  content: [{ type: "text"; text: string }];
};

export async function editarTransacao(input: {
  ownerKey: string;
  args: TransactionEditInput;
  load: UpdateTransactionLoader;
}): Promise<MutateTransactionToolResult> {
  const parsed = parseTransactionEdit(input.args);
  if (!parsed.ok) {
    return { isError: true, content: [{ type: "text", text: parsed.message }] };
  }

  try {
    const updated = await input.load({
      ownerKey: input.ownerKey,
      id: parsed.id,
      patch: parsed.patch,
    });
    return {
      content: [{ type: "text", text: JSON.stringify(formatTransaction(updated)) }],
    };
  } catch (error) {
    const text =
      error instanceof Error && error.message === LINKED_TYPE_ERROR
        ? LINKED_TYPE_ERROR
        : GENERIC_UPDATE_ERROR;
    return { isError: true, content: [{ type: "text", text }] };
  }
}

export async function deletarTransacao(input: {
  ownerKey: string;
  args: TransactionIdInput;
  load: DeleteTransactionLoader;
}): Promise<MutateTransactionToolResult> {
  const parsed = parseTransactionId(input.args);
  if (!parsed.ok) {
    return { isError: true, content: [{ type: "text", text: parsed.message }] };
  }

  try {
    const deleted = await input.load({
      ownerKey: input.ownerKey,
      id: parsed.id,
    });
    return {
      content: [{ type: "text", text: JSON.stringify(formatTransaction(deleted)) }],
    };
  } catch {
    return {
      isError: true,
      content: [{ type: "text", text: GENERIC_DELETE_ERROR }],
    };
  }
}

function formatTransaction(row: StoredTransaction) {
  return {
    id: row.id,
    tipo: row.tipo,
    valor: formatAmount(row.amountCents),
    data: row.data,
    descricao: row.descricao,
  };
}
