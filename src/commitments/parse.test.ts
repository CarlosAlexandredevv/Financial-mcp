import assert from "node:assert/strict";
import test from "node:test";

import {
  parseCommitmentEdit,
  parseCommitmentId,
  parseEndRecurrence,
  parseForecast,
  parseInstallmentPlan,
  parseOneOff,
  parsePay,
  parseRecurrence,
} from "./parse.ts";

test("aceita parcelamento válido", () => {
  const result = parseInstallmentPlan({
    descricao: "Notebook",
    quantidade: 12,
    valor: "200.00",
    primeira_data: "2026-10-10",
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.plan.quantidade, 12);
    assert.equal(result.plan.amountCents, 20000n);
  }
});

test("quantidade inválida não passa", () => {
  assert.deepEqual(
    parseInstallmentPlan({
      descricao: "Notebook",
      quantidade: 1,
      valor: "200.00",
      primeira_data: "2026-10-10",
    }),
    { ok: false, message: "quantidade deve ser um inteiro de 2 a 48." },
  );
});

test("prever_mes sem mes usa o próximo mês", () => {
  assert.deepEqual(parseForecast({}, new Date("2026-12-23T15:00:00Z")), {
    ok: true,
    mes: "2027-01",
  });
});

test("prever_mes com mes vazio usa o próximo mês", () => {
  assert.deepEqual(
    parseForecast({ mes: "" }, new Date("2026-12-23T15:00:00Z")),
    {
      ok: true,
      mes: "2027-01",
    },
  );
});

test("pagar sem data usa hoje em Sao Paulo", () => {
  const result = parsePay(
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
    new Date("2026-12-23T15:00:00Z"),
  );
  assert.deepEqual(result, {
    ok: true,
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    data: "2026-12-23",
  });
});

test("pagar com data vazia usa hoje em Sao Paulo", () => {
  const result = parsePay(
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", data: "" },
    new Date("2026-12-23T15:00:00Z"),
  );
  assert.deepEqual(result, {
    ok: true,
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    data: "2026-12-23",
  });
});

test("recorrência rejeita dia 32", () => {
  assert.deepEqual(
    parseRecurrence({
      descricao: "Faculdade",
      valor: "1000.00",
      dia: 32,
      inicio: "2026-12-01",
    }),
    { ok: false, message: "dia deve ser um inteiro de 1 a 31." },
  );
});

test("encerrar exige uuid", () => {
  assert.deepEqual(parseEndRecurrence({ id: "x" }), {
    ok: false,
    message: "id deve ser um uuid.",
  });
});

test("avulso exige vencimento", () => {
  assert.equal(parseOneOff({ descricao: "IPVA", valor: "100.00" }).ok, false);
});

test("avulso válido devolve centavos", () => {
  const result = parseOneOff({
    descricao: "IPVA",
    valor: "100.00",
    vencimento: "2027-01-20",
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.commitment.amountCents, 10000n);
});

test("recorrência válida aceita dia em string", () => {
  const result = parseRecurrence({
    descricao: "Faculdade",
    valor: "1000.00",
    dia: "10",
    inicio: "2026-12-01",
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.recurrence.dia, 10);
});

test("mes inválido é recusado", () => {
  assert.deepEqual(parseForecast({ mes: "2027-13" }), {
    ok: false,
    message: "mes deve estar no formato YYYY-MM.",
  });
});

test("data de pagamento inválida é recusada", () => {
  assert.deepEqual(
    parsePay(
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        data: "2026-13-40",
      },
      new Date("2026-12-23T15:00:00Z"),
    ),
    {
      ok: false,
      message: "data deve estar no formato YYYY-MM-DD e ser um dia válido.",
    },
  );
});

test("quantidade em string de dígitos é aceita", () => {
  const result = parseInstallmentPlan({
    descricao: "Notebook",
    quantidade: "12",
    valor: "200.00",
    primeira_data: "2026-10-10",
  });
  assert.equal(result.ok && result.plan.quantidade, 12);
});

const commitmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("id de compromisso exige uuid", () => {
  assert.deepEqual(parseCommitmentId({ id: commitmentId }), {
    ok: true,
    id: commitmentId,
  });
  assert.deepEqual(parseCommitmentId({ id: "x" }), {
    ok: false,
    message: "id deve ser um uuid.",
  });
});

test("edição de compromisso aceita recorte parcial", () => {
  assert.deepEqual(
    parseCommitmentEdit({
      id: commitmentId,
      valor: "1100.00",
      descricao: " Faculdade ",
      vencimento: "",
    }),
    {
      ok: true,
      id: commitmentId,
      patch: { amountCents: 110000n, descricao: "Faculdade" },
    },
  );
});

test("edição de compromisso exige campo e rejeita valor inválido", () => {
  assert.deepEqual(parseCommitmentEdit({ id: commitmentId }), {
    ok: false,
    message: "informe ao menos um campo para editar.",
  });
  assert.deepEqual(parseCommitmentEdit({ id: commitmentId, valor: "0" }), {
    ok: false,
    message: "valor deve ser positivo, finito e ter no máximo duas casas decimais.",
  });
  assert.deepEqual(
    parseCommitmentEdit({ id: commitmentId, vencimento: "2026-02-31" }),
    {
      ok: false,
      message: "vencimento deve estar no formato YYYY-MM-DD e ser um dia válido.",
    },
  );
});
