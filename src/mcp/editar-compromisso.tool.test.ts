import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import type { UpdateCommitmentLoader } from "../commitments/tools.ts";
import { createFinancialMcpServer } from "./server.ts";

async function callEditarCompromisso(
  updateCommitment: UpdateCommitmentLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-servidor", {
    updateCommitment,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "edit-commitment-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({ name: "editar_compromisso", arguments: args });
  } finally {
    await client.close();
    await server.close();
  }
}

const commitmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("a tool edita o compromisso do dono do servidor", async () => {
  const calls: Array<{
    ownerKey: string;
    id: string;
    patch: { amountCents?: bigint };
  }> = [];
  const result = await callEditarCompromisso(async (query) => {
    calls.push(query);
    return {
      id: query.id,
      origem: "recorrente",
      descricao: "Faculdade",
      amountCents: query.patch.amountCents ?? 100000n,
      vencimento: "2027-01-10",
      status: "aberto",
    };
  }, { id: commitmentId, valor: "1100.00", ownerKey: "outro-dono" });

  assert.deepEqual(calls, [
    {
      ownerKey: "dono-do-servidor",
      id: commitmentId,
      patch: { amountCents: 110000n },
    },
  ]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: `{"id":"${commitmentId}","origem":"recorrente","descricao":"Faculdade","valor":"1100.00","vencimento":"2027-01-10","status":"aberto"}`,
    },
  ]);
});

test("id inválido não chama o loader", async () => {
  let called = false;
  const result = await callEditarCompromisso(async () => {
    called = true;
    return {
      id: commitmentId,
      origem: "avulso",
      descricao: "IPVA",
      amountCents: 15000n,
      vencimento: "2027-01-20",
      status: "aberto",
    };
  }, { id: "x", valor: "1" });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "id deve ser um uuid." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callEditarCompromisso(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, { id: commitmentId, valor: "1" });

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível editar o compromisso.");
  assert.equal(text.includes("postgresql"), false);
});
