import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createFinancialMcpServer } from "./server.ts";

type InstallmentPlanLoader = (query: {
  ownerKey: string;
  plan: {
    descricao: string;
    quantidade: number;
    amountCents: bigint;
    primeiraData: string;
  };
}) => Promise<{
  id: string;
  compromissos: Array<{
    id: string;
    parcela: number;
    amountCents: bigint;
    vencimento: string;
  }>;
}>;

async function callCadastrarParcelamento(
  createInstallmentPlan: InstallmentPlanLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-server", {
    createInstallmentPlan,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "installment-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({
      name: "cadastrar_parcelamento",
      arguments: args,
    });
  } finally {
    await client.close();
    await server.close();
  }
}

const validArgs = {
  descricao: "Notebook",
  quantidade: 2,
  valor: "200.00",
  primeira_data: "2026-10-10",
};

test("a tool cadastra o parcelamento do dono do servidor", async () => {
  const calls: Array<Parameters<InstallmentPlanLoader>[0]> = [];
  const result = await callCadastrarParcelamento(async (query) => {
    calls.push(query);
    return {
      id: "plan-1",
      compromissos: [
        {
          id: "c1",
          parcela: 1,
          amountCents: 20000n,
          vencimento: "2026-10-10",
        },
        {
          id: "c2",
          parcela: 2,
          amountCents: 20000n,
          vencimento: "2026-11-10",
        },
      ],
    };
  }, { ...validArgs, ownerKey: "outro-dono" });

  assert.deepEqual(calls, [
    {
      ownerKey: "dono-do-server",
      plan: {
        descricao: "Notebook",
        quantidade: 2,
        amountCents: 20000n,
        primeiraData: "2026-10-10",
      },
    },
  ]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: '{"id":"plan-1","descricao":"Notebook","quantidade":2,"valor":"200.00","primeira_data":"2026-10-10","compromissos":[{"id":"c1","parcela":1,"valor":"200.00","vencimento":"2026-10-10"},{"id":"c2","parcela":2,"valor":"200.00","vencimento":"2026-11-10"}]}',
    },
  ]);
});

test("quantidade inválida não chama o loader", async () => {
  let called = false;
  const result = await callCadastrarParcelamento(async () => {
    called = true;
    return { id: "plan-1", compromissos: [] };
  }, { ...validArgs, quantidade: 1 });

  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "quantidade deve ser um inteiro de 2 a 48." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callCadastrarParcelamento(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, validArgs);

  assert.equal(result.isError, true);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível cadastrar o compromisso.");
  assert.equal(text.includes("postgresql"), false);
});
