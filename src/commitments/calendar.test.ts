import assert from "node:assert/strict";
import test from "node:test";

import {
  addMonthsClamped,
  eachMonthDue,
  firstRecurrenceDue,
  monthRange,
  nextMonth,
} from "./calendar.ts";

test("parcela no dia 31 cai no último dia de fevereiro", () => {
  assert.equal(addMonthsClamped("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonthsClamped("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonthsClamped("2026-01-31", 2), "2026-03-31");
});

test("próximo mês civil a partir de dezembro", () => {
  assert.equal(nextMonth("2026-12-23"), "2027-01");
  assert.deepEqual(monthRange("2027-01"), { de: "2027-01-01", ate: "2027-01-31" });
});

test("primeiro vencimento da recorrência respeita o início", () => {
  assert.equal(firstRecurrenceDue("2026-12-23", 10), "2027-01-10");
  assert.equal(firstRecurrenceDue("2026-12-05", 10), "2026-12-10");
  assert.equal(firstRecurrenceDue("2026-12-10", 10), "2026-12-10");
});

test("lista vencimentos mensais até o mês pedido", () => {
  assert.deepEqual(eachMonthDue("2026-12-10", "2027-02", 10), [
    "2026-12-10",
    "2027-01-10",
    "2027-02-10",
  ]);
});