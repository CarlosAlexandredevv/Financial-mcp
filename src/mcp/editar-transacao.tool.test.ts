import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import type { UpdateTransactionLoader } from "../transactions/mutate-transactions.ts";
import { createFinancialMcpServer } from "./server.ts";

async function callEditarTransacao(
  updateTransaction: UpdateTransactionLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-servidor", {
    updateTransaction,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "edit-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({ name: "editar_transacao", arguments: args });
  } finally {
    await client.close();
    await server.close();
  }
}

const transactionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("a tool edita o lançamento do dono do servidor", async () => {
  const calls: Array<{
    ownerKey: string;
    id: string;
    patch: { descricao?: string };
  }> = [];
  const result = await callEditarTransacao(async (query) => {
    calls.push(query);
    return {
      id: query.id,
      tipo: "saida",
      amountCents: 1250n,
      data: "2026-09-28",
      descricao: query.patch.descricao ?? "padaria",
    };
  }, { id: transactionId, descricao: "mercado", ownerKey: "outro-dono" });

  assert.deepEqual(calls, [
    {
      ownerKey: "dono-do-servidor",
      id: transactionId,
      patch: { descricao: "mercado" },
    },
  ]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: `{"id":"${transactionId}","tipo":"saida","valor":"12.50","data":"2026-09-28","descricao":"mercado"}`,
    },
  ]);
});

test("id inválido não chama o loader", async () => {
  let called = false;
  const result = await callEditarTransacao(async () => {
    called = true;
    return {
      id: transactionId,
      tipo: "saida",
      amountCents: 1250n,
      data: "2026-09-28",
      descricao: "padaria",
    };
  }, { id: "x", descricao: "mercado" });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "id deve ser um uuid." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callEditarTransacao(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, { id: transactionId, valor: "1" });

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível editar o lançamento.");
  assert.equal(text.includes("postgresql"), false);
});
