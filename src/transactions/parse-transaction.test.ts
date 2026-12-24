import assert from "node:assert/strict";
import test from "node:test";

import {
  formatAmount,
  parseTransaction,
  parseTransactionEdit,
  parseTransactionId,
} from "./parse-transaction.ts";

const nowBeforeMidnightInSaoPaulo = new Date("2026-09-26T02:30:00.000Z");

test("aceita entrada numérica e formata duas casas", () => {
  const result = parseTransaction(
    { tipo: "entrada", valor: 150.5, descricao: " salário ", data: "2026-09-26" },
    nowBeforeMidnightInSaoPaulo,
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.transaction, {
    tipo: "entrada",
    amountCents: 15050n,
    data: "2026-09-26",
    descricao: "salário",
  });
  assert.equal(formatAmount(result.transaction.amountCents), "150.50");
});

test("aceita saída em string decimal e 0.50", () => {
  const saida = parseTransaction({
    tipo: "saida",
    valor: "150.50",
    descricao: "mercado",
    data: "2026-01-02",
  });
  const meioReal = parseTransaction({
    tipo: "entrada",
    valor: "0.50",
    descricao: "ajuste",
    data: "2026-01-02",
  });
  assert.equal(saida.ok && saida.transaction.amountCents, 15050n);
  assert.equal(meioReal.ok && meioReal.transaction.amountCents, 50n);
  assert.equal(formatAmount(50n), "0.50");
});

test("data ausente ou vazia usa o dia civil de America/Sao_Paulo", () => {
  const omitted = parseTransaction(
    { tipo: "entrada", valor: "1", descricao: "hoje" },
    nowBeforeMidnightInSaoPaulo,
  );
  const empty = parseTransaction(
    { tipo: "entrada", valor: "1", descricao: "hoje", data: "" },
    nowBeforeMidnightInSaoPaulo,
  );
  assert.equal(omitted.ok && omitted.transaction.data, "2026-09-25");
  assert.equal(empty.ok && empty.transaction.data, "2026-09-25");
});

test("aceita o teto de 1_000_000_000_000 centavos", () => {
  const result = parseTransaction({
    tipo: "entrada",
    valor: "10000000000",
    descricao: "teto",
    data: "2026-09-26",
  });
  assert.equal(result.ok && result.transaction.amountCents, 1_000_000_000_000n);
});

test("rejeita tipo, valor, data e descrição inválidos", () => {
  const cases: Array<{ input: Record<string, unknown>; field: string }> = [
    { input: { valor: "1", descricao: "a", data: "2026-09-26" }, field: "tipo" },
    { input: { tipo: "Entrada", valor: "1", descricao: "a", data: "2026-09-26" }, field: "tipo" },
    { input: { tipo: "entrada", descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: "0150", descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: "00.50", descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: "0", descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: "0.00", descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: -1, descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: Number.NaN, descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: 1.005, descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: "10000000000.01", descricao: "a", data: "2026-09-26" }, field: "valor" },
    { input: { tipo: "entrada", valor: "1", descricao: "a", data: "2026-02-31" }, field: "data" },
    { input: { tipo: "entrada", valor: "1", descricao: "a", data: "2026-9-01" }, field: "data" },
    { input: { tipo: "entrada", valor: "1", descricao: "   ", data: "2026-09-26" }, field: "descricao" },
    { input: { tipo: "entrada", valor: "1", descricao: "a".repeat(281), data: "2026-09-26" }, field: "descricao" },
  ];

  for (const { input, field } of cases) {
    const result = parseTransaction(input);
    assert.equal(result.ok, false, JSON.stringify(input));
    if (result.ok) continue;
    assert.match(result.message, new RegExp(field));
  }
});

test("aceita descrição de 280 caracteres depois do trim", () => {
  const result = parseTransaction({
    tipo: "saida",
    valor: 10,
    descricao: ` ${"a".repeat(280)} `,
    data: "2026-09-26",
  });
  assert.equal(result.ok && result.transaction.descricao.length, 280);
});

const transactionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("id de lançamento exige uuid", () => {
  assert.deepEqual(parseTransactionId({ id: transactionId }), {
    ok: true,
    id: transactionId,
  });
  assert.deepEqual(parseTransactionId({ id: "x" }), {
    ok: false,
    message: "id deve ser um uuid.",
  });
  assert.deepEqual(parseTransactionId({}), {
    ok: false,
    message: "id deve ser um uuid.",
  });
});

test("edição aceita um recorte parcial e ignora campo vazio", () => {
  assert.deepEqual(
    parseTransactionEdit({
      id: transactionId,
      valor: "12.50",
      descricao: " padaria ",
      data: "",
    }),
    {
      ok: true,
      id: transactionId,
      patch: { amountCents: 1250n, descricao: "padaria" },
    },
  );
});

test("edição exige ao menos um campo e rejeita valores inválidos", () => {
  assert.deepEqual(parseTransactionEdit({ id: transactionId }), {
    ok: false,
    message: "informe ao menos um campo para editar.",
  });
  assert.deepEqual(parseTransactionEdit({ id: "x", valor: "1" }), {
    ok: false,
    message: "id deve ser um uuid.",
  });
  assert.deepEqual(parseTransactionEdit({ id: transactionId, tipo: "despesa" }), {
    ok: false,
    message: "tipo deve ser entrada ou saida.",
  });
  assert.deepEqual(parseTransactionEdit({ id: transactionId, valor: "0" }), {
    ok: false,
    message: "valor deve ser positivo, finito e ter no máximo duas casas decimais.",
  });
  assert.deepEqual(parseTransactionEdit({ id: transactionId, data: "2026-02-31" }), {
    ok: false,
    message: "data deve estar no formato YYYY-MM-DD e ser um dia válido.",
  });
  assert.deepEqual(parseTransactionEdit({ id: transactionId, descricao: "  " }), {
    ok: false,
    message: "descricao deve ter de 1 a 280 caracteres.",
  });
});
