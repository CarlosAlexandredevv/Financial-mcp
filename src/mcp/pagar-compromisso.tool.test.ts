import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createFinancialMcpServer } from "./server.ts";

type PayLoader = (query: {
  ownerKey: string;
  id: string;
  data: string;
}) => Promise<{
  commitmentId: string;
  transactionId: string;
  amountCents: bigint;
  data: string;
  descricao: string;
}>;

async function callPagarCompromisso(
  payCommitment: PayLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-server", { payCommitment });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "pay-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({
      name: "pagar_compromisso",
      arguments: args,
    });
  } finally {
    await client.close();
    await server.close();
  }
}

const commitmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("a tool paga o compromisso do dono do servidor", async () => {
  const calls: Array<{ ownerKey: string; id: string; data: string }> = [];
  const result = await callPagarCompromisso(async (query) => {
    calls.push(query);
    return {
      commitmentId: query.id,
      transactionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      amountCents: 15000n,
      data: query.data,
      descricao: "IPVA",
    };
  }, { id: commitmentId, data: "2027-01-18", ownerKey: "outro-dono" });

  assert.deepEqual(calls, [
    { ownerKey: "dono-do-server", id: commitmentId, data: "2027-01-18" },
  ]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: '{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","transacao_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","valor":"150.00","data":"2027-01-18","descricao":"IPVA"}',
    },
  ]);
});

test("id inválido não chama o loader", async () => {
  let called = false;
  const result = await callPagarCompromisso(async () => {
    called = true;
    return {
      commitmentId,
      transactionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      amountCents: 15000n,
      data: "2027-01-18",
      descricao: "IPVA",
    };
  }, { id: "x" });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "id deve ser um uuid." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callPagarCompromisso(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, { id: commitmentId, data: "2027-01-18" });

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível pagar o compromisso.");
  assert.equal(text.includes("postgresql"), false);
});
