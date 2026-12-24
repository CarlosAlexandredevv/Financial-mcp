import assert from "node:assert/strict";
import test from "node:test";

import {
  deletarTransacao,
  editarTransacao,
  type DeleteTransactionLoader,
  type UpdateTransactionLoader,
} from "./mutate-transactions.ts";

const transactionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("edição inválida não chama o loader", async () => {
  let called = false;
  const result = await editarTransacao({
    ownerKey: "dono",
    args: { id: transactionId },
    load: async () => {
      called = true;
      return {
        id: transactionId,
        tipo: "saida",
        amountCents: 100n,
        data: "2026-09-28",
        descricao: "padaria",
      };
    },
  });

  assert.equal(called, false);
  assert.deepEqual(result, {
    isError: true,
    content: [{ type: "text", text: "informe ao menos um campo para editar." }],
  });
});

test("edição usa o ownerKey da função e devolve o lançamento", async () => {
  const calls: Array<{
    ownerKey: string;
    id: string;
    patch: { amountCents?: bigint; descricao?: string };
  }> = [];
  const load: UpdateTransactionLoader = async (query) => {
    calls.push(query);
    return {
      id: query.id,
      tipo: "saida",
      amountCents: query.patch.amountCents ?? 100n,
      data: "2026-09-28",
      descricao: query.patch.descricao ?? "padaria",
    };
  };

  const result = await editarTransacao({
    ownerKey: "dono-autenticado",
    args: {
      id: transactionId,
      valor: "12.50",
      descricao: "mercado",
      ownerKey: "outro-dono",
    } as TransactionEditInputWithSpoof,
    load,
  });

  assert.deepEqual(calls, [
    {
      ownerKey: "dono-autenticado",
      id: transactionId,
      patch: { amountCents: 1250n, descricao: "mercado" },
    },
  ]);
  assert.deepEqual(result, {
    content: [
      {
        type: "text",
        text: `{"id":"${transactionId}","tipo":"saida","valor":"12.50","data":"2026-09-28","descricao":"mercado"}`,
      },
    ],
  });
});

test("falha de edição vira mensagem genérica", async () => {
  const result = await editarTransacao({
    ownerKey: "dono",
    args: { id: transactionId, valor: "1" },
    load: async () => {
      throw new Error("postgresql://financial:financial@localhost:5432/financial");
    },
  });

  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, "Não foi possível editar o lançamento.");
  assert.equal(result.content[0].text.includes("postgresql"), false);
});

test("edição de tipo ligado a compromisso devolve a regra", async () => {
  const result = await editarTransacao({
    ownerKey: "dono",
    args: { id: transactionId, tipo: "entrada" },
    load: async () => {
      throw new Error(
        "Não é possível alterar o tipo de um lançamento gerado pelo pagamento de um compromisso.",
      );
    },
  });

  assert.equal(result.isError, true);
  assert.equal(
    result.content[0].text,
    "Não é possível alterar o tipo de um lançamento gerado pelo pagamento de um compromisso.",
  );
});

test("exclusão inválida não chama o loader", async () => {
  let called = false;
  const result = await deletarTransacao({
    ownerKey: "dono",
    args: { id: "x" },
    load: async () => {
      called = true;
      return {
        id: transactionId,
        tipo: "saida",
        amountCents: 100n,
        data: "2026-09-28",
        descricao: "padaria",
      };
    },
  });

  assert.equal(called, false);
  assert.deepEqual(result, {
    isError: true,
    content: [{ type: "text", text: "id deve ser um uuid." }],
  });
});

test("exclusão usa o ownerKey da função e devolve o lançamento apagado", async () => {
  const calls: Array<{ ownerKey: string; id: string }> = [];
  const load: DeleteTransactionLoader = async (query) => {
    calls.push(query);
    return {
      id: query.id,
      tipo: "entrada",
      amountCents: 15050n,
      data: "2026-09-26",
      descricao: "salário",
    };
  };

  const result = await deletarTransacao({
    ownerKey: "dono-autenticado",
    args: { id: transactionId, ownerKey: "outro-dono" } as TransactionIdInputWithSpoof,
    load,
  });

  assert.deepEqual(calls, [{ ownerKey: "dono-autenticado", id: transactionId }]);
  assert.deepEqual(result, {
    content: [
      {
        type: "text",
        text: `{"id":"${transactionId}","tipo":"entrada","valor":"150.50","data":"2026-09-26","descricao":"salário"}`,
      },
    ],
  });
});

test("falha de exclusão vira mensagem genérica", async () => {
  const result = await deletarTransacao({
    ownerKey: "dono",
    args: { id: transactionId },
    load: async () => {
      throw new Error("postgresql://financial:financial@localhost:5432/financial");
    },
  });

  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, "Não foi possível apagar o lançamento.");
  assert.equal(result.content[0].text.includes("postgresql"), false);
});

type TransactionEditInputWithSpoof = {
  id?: unknown;
  valor?: unknown;
  descricao?: unknown;
  ownerKey?: unknown;
};

type TransactionIdInputWithSpoof = {
  id?: unknown;
  ownerKey?: unknown;
};
