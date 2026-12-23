import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createFinancialMcpServer } from "./server.ts";

type EndRecurrenceLoader = (query: {
  ownerKey: string;
  id: string;
}) => Promise<{ id: string; encerradaEm: string }>;

async function callEncerrarRecorrencia(
  endRecurrence: EndRecurrenceLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-server", { endRecurrence });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "end-recurrence-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({
      name: "encerrar_recorrencia",
      arguments: args,
    });
  } finally {
    await client.close();
    await server.close();
  }
}

const recurrenceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("a tool encerra a recorrência do dono do servidor", async () => {
  const calls: Array<{ ownerKey: string; id: string }> = [];
  const result = await callEncerrarRecorrencia(async (query) => {
    calls.push(query);
    return { id: query.id, encerradaEm: "2026-12-23" };
  }, { id: recurrenceId, ownerKey: "outro-dono" });

  assert.deepEqual(calls, [{ ownerKey: "dono-do-server", id: recurrenceId }]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: '{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","status":"encerrada","encerrada_em":"2026-12-23"}',
    },
  ]);
});

test("id inválido não chama o loader", async () => {
  let called = false;
  const result = await callEncerrarRecorrencia(async () => {
    called = true;
    return { id: recurrenceId, encerradaEm: "2026-12-23" };
  }, { id: "x" });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "id deve ser um uuid." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callEncerrarRecorrencia(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, { id: recurrenceId });

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível encerrar a recorrência.");
  assert.equal(text.includes("postgresql"), false);
});
