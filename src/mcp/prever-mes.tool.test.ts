import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createFinancialMcpServer } from "./server.ts";

type ForecastLoader = (query: { ownerKey: string; mes: string }) => Promise<{
  totalCents: bigint;
  parcelasCents: bigint;
  avulsosCents: bigint;
  recorrentesCents: bigint;
  compromissos: Array<{
    id: string;
    origin: "parcela" | "avulso" | "recorrente";
    description: string;
    amountCents: bigint;
    dueOn: string;
    installmentNumber: number | null;
    planId: string | null;
    installmentCount: number | null;
  }>;
}>;

async function callPreverMes(
  forecastMonth: ForecastLoader,
  args: Record<string, unknown>,
) {
  const server = createFinancialMcpServer("dono-do-server", { forecastMonth });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "forecast-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await client.callTool({ name: "prever_mes", arguments: args });
  } finally {
    await client.close();
    await server.close();
  }
}

test("a tool prevê o mês do dono do servidor", async () => {
  const calls: Array<{ ownerKey: string; mes: string }> = [];
  const result = await callPreverMes(async (query) => {
    calls.push(query);
    return {
      totalCents: 130000n,
      parcelasCents: 20000n,
      avulsosCents: 10000n,
      recorrentesCents: 100000n,
      compromissos: [],
    };
  }, { mes: "2027-01", ownerKey: "outro-dono" });

  assert.deepEqual(calls, [{ ownerKey: "dono-do-server", mes: "2027-01" }]);
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.content, [
    {
      type: "text",
      text: '{"mes":"2027-01","total":"1300.00","parcelas":"200.00","avulsos":"100.00","recorrentes":"1000.00","compromissos":[]}',
    },
  ]);
});

test("parcela inclui parcela e quantidade; outras origens não", async () => {
  const result = await callPreverMes(async () => {
    return {
      totalCents: 120000n,
      parcelasCents: 20000n,
      avulsosCents: 0n,
      recorrentesCents: 100000n,
      compromissos: [
        {
          id: "rec-1",
          origin: "recorrente",
          description: "Faculdade",
          amountCents: 100000n,
          dueOn: "2027-01-10",
          installmentNumber: null,
          planId: null,
          installmentCount: null,
        },
        {
          id: "par-1",
          origin: "parcela",
          description: "Notebook",
          amountCents: 20000n,
          dueOn: "2027-01-15",
          installmentNumber: 3,
          planId: "plan-1",
          installmentCount: 12,
        },
      ],
    };
  }, { mes: "2027-01" });

  assert.equal(result.isError, undefined);
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.deepEqual(JSON.parse(text), {
    mes: "2027-01",
    total: "1200.00",
    parcelas: "200.00",
    avulsos: "0.00",
    recorrentes: "1000.00",
    compromissos: [
      {
        id: "rec-1",
        origem: "recorrente",
        descricao: "Faculdade",
        valor: "1000.00",
        vencimento: "2027-01-10",
      },
      {
        id: "par-1",
        origem: "parcela",
        descricao: "Notebook",
        valor: "200.00",
        vencimento: "2027-01-15",
        parcela: 3,
        quantidade: 12,
      },
    ],
  });
});

test("mes inválido não chama o loader", async () => {
  let called = false;
  const result = await callPreverMes(async () => {
    called = true;
    return {
      totalCents: 0n,
      parcelasCents: 0n,
      avulsosCents: 0n,
      recorrentesCents: 0n,
      compromissos: [],
    };
  }, { mes: "2027-13" });
  assert.equal(called, false);
  assert.equal(result.isError, true);
  assert.deepEqual(result.content, [
    { type: "text", text: "mes deve estar no formato YYYY-MM." },
  ]);
});

test("erro do loader não vaza a conexão", async () => {
  const result = await callPreverMes(async () => {
    throw new Error("postgresql://financial:financial@localhost:5432/financial");
  }, {});
  const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
  assert.equal(text, "Não foi possível prever o mês.");
  assert.equal(text.includes("postgresql"), false);
});
