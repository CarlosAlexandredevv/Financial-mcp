import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import type { DeleteTransactionLoader } from "../transactions/mutate-transactions.ts";
import { createFinancialMcpServer } from "./server.ts";

async function callDeletarTransacao(
  deleteTransaction: DeleteTransactionLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-servidor", {
    deleteTransaction,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "delete-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({ name: "deletar_transacao", arguments: args });
  } finally {
    await client.close();
    await server.close();
  }
}

const transactionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("a tool apaga o lançamento do dono do servidor", async () => {
  const calls: Array<{ ownerKey: string; id: string }> = [];
  const result = await callDeletarTransacao(async (query) => {
    calls.push(query);
    return {
      id: query.id,
      tipo: "entrada",
      amountCents: 15050n,
      data: "2026-09-26",
      descricao: "salário",
    };
  }, { id: transactionId, ownerKey: "outro-dono" });

  assert.deepEqual(calls, [{ ownerKey: "dono-do-servidor", id: transactionId }]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: `{"id":"${transactionId}","tipo":"entrada","valor":"150.50","data":"2026-09-26","descricao":"salário"}`,
    },
  ]);
});

test("id inválido não chama o loader", async () => {
  let called = false;
  const result = await callDeletarTransacao(async () => {
    called = true;
    return {
      id: transactionId,
      tipo: "entrada",
      amountCents: 15050n,
      data: "2026-09-26",
      descricao: "salário",
    };
  }, { id: "x" });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "id deve ser um uuid." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callDeletarTransacao(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, { id: transactionId });

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível apagar o lançamento.");
  assert.equal(text.includes("postgresql"), false);
});
