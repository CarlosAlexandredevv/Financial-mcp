import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createFinancialMcpServer } from "./server.ts";

type RecurrenceLoader = (query: {
  ownerKey: string;
  recurrence: {
    descricao: string;
    amountCents: bigint;
    dia: number;
    inicio: string;
  };
}) => Promise<{
  id: string;
  compromissos: Array<{
    id: string;
    amountCents: bigint;
    vencimento: string;
  }>;
}>;

async function callCadastrarRecorrencia(
  createRecurrence: RecurrenceLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-server", { createRecurrence });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "recurrence-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({
      name: "cadastrar_recorrencia",
      arguments: args,
    });
  } finally {
    await client.close();
    await server.close();
  }
}

const validArgs = {
  descricao: "Faculdade",
  valor: "1000.00",
  dia: 10,
  inicio: "2026-12-01",
};

test("a tool cadastra a recorrência do dono do servidor", async () => {
  const calls: Array<Parameters<RecurrenceLoader>[0]> = [];
  const result = await callCadastrarRecorrencia(async (query) => {
    calls.push(query);
    return {
      id: "rec-1",
      compromissos: [
        { id: "d1", amountCents: 100000n, vencimento: "2026-12-10" },
        { id: "d2", amountCents: 100000n, vencimento: "2027-01-10" },
      ],
    };
  }, { ...validArgs, ownerKey: "outro-dono" });

  assert.deepEqual(calls, [
    {
      ownerKey: "dono-do-server",
      recurrence: {
        descricao: "Faculdade",
        amountCents: 100000n,
        dia: 10,
        inicio: "2026-12-01",
      },
    },
  ]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: '{"id":"rec-1","descricao":"Faculdade","valor":"1000.00","dia":10,"inicio":"2026-12-01","status":"ativa","compromissos":[{"id":"d1","valor":"1000.00","vencimento":"2026-12-10"},{"id":"d2","valor":"1000.00","vencimento":"2027-01-10"}]}',
    },
  ]);
});

test("dia inválido não chama o loader", async () => {
  let called = false;
  const result = await callCadastrarRecorrencia(async () => {
    called = true;
    return { id: "rec-1", compromissos: [] };
  }, { ...validArgs, dia: 32 });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "dia deve ser um inteiro de 1 a 31." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callCadastrarRecorrencia(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, validArgs);

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível cadastrar o compromisso.");
  assert.equal(text.includes("postgresql"), false);
});
