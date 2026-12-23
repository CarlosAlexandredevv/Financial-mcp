import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createFinancialMcpServer } from "./server.ts";

type OneOffLoader = (query: {
  ownerKey: string;
  commitment: {
    descricao: string;
    amountCents: bigint;
    vencimento: string;
  };
}) => Promise<{ id: string }>;

async function callCadastrarCompromisso(
  createOneOff: OneOffLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-server", { createOneOff });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "one-off-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({
      name: "cadastrar_compromisso",
      arguments: args,
    });
  } finally {
    await client.close();
    await server.close();
  }
}

const validArgs = {
  descricao: "IPVA",
  valor: "100.00",
  vencimento: "2027-01-20",
};

test("a tool cadastra o compromisso do dono do servidor", async () => {
  const calls: Array<Parameters<OneOffLoader>[0]> = [];
  const result = await callCadastrarCompromisso(async (query) => {
    calls.push(query);
    return { id: "one-off-1" };
  }, { ...validArgs, ownerKey: "outro-dono" });

  assert.deepEqual(calls, [
    {
      ownerKey: "dono-do-server",
      commitment: {
        descricao: "IPVA",
        amountCents: 10000n,
        vencimento: "2027-01-20",
      },
    },
  ]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: '{"id":"one-off-1","descricao":"IPVA","valor":"100.00","vencimento":"2027-01-20","origem":"avulso","status":"aberto"}',
    },
  ]);
});

test("vencimento inválido não chama o loader", async () => {
  let called = false;
  const result = await callCadastrarCompromisso(async () => {
    called = true;
    return { id: "one-off-1" };
  }, { ...validArgs, vencimento: "2027-02-31" });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: "vencimento deve estar no formato YYYY-MM-DD e ser um dia válido.",
    },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callCadastrarCompromisso(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, validArgs);

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível cadastrar o compromisso.");
  assert.equal(text.includes("postgresql"), false);
});
