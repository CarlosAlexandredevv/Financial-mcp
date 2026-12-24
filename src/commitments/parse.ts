import { isYearMonth, nextMonth } from "@/commitments/calendar";
import {
  isCivilDate,
  parseAmount,
  todayInSaoPaulo,
} from "@/transactions/parse-transaction";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIGITS_PATTERN = /^\d+$/;

const MESSAGES = {
  quantidade: "quantidade deve ser um inteiro de 2 a 48.",
  dia: "dia deve ser um inteiro de 1 a 31.",
  mes: "mes deve estar no formato YYYY-MM.",
  id: "id deve ser um uuid.",
  valor: "valor deve ser positivo, finito e ter no máximo duas casas decimais.",
  descricao: "descricao deve ter de 1 a 280 caracteres.",
  primeira_data:
    "primeira_data deve estar no formato YYYY-MM-DD e ser um dia válido.",
  vencimento: "vencimento deve estar no formato YYYY-MM-DD e ser um dia válido.",
  inicio: "inicio deve estar no formato YYYY-MM-DD e ser um dia válido.",
  data: "data deve estar no formato YYYY-MM-DD e ser um dia válido.",
  campos: "informe ao menos um campo para editar.",
} as const;

export type InstallmentPlanInput = {
  descricao?: unknown;
  quantidade?: unknown;
  valor?: unknown;
  primeira_data?: unknown;
};

export type OneOffInput = {
  descricao?: unknown;
  valor?: unknown;
  vencimento?: unknown;
};

export type RecurrenceInput = {
  descricao?: unknown;
  valor?: unknown;
  dia?: unknown;
  inicio?: unknown;
};

export type ForecastInput = {
  mes?: unknown;
};

export type PayInput = {
  id?: unknown;
  data?: unknown;
};

export type EndRecurrenceInput = {
  id?: unknown;
};

export type CommitmentIdInput = {
  id?: unknown;
};

export type CommitmentEditInput = CommitmentIdInput & {
  descricao?: unknown;
  valor?: unknown;
  vencimento?: unknown;
};

export type CommitmentPatch = {
  descricao?: string;
  amountCents?: bigint;
  vencimento?: string;
};

export type ParsedInstallmentPlan = {
  descricao: string;
  quantidade: number;
  amountCents: bigint;
  primeira_data: string;
};

export type ParsedOneOff = {
  descricao: string;
  amountCents: bigint;
  vencimento: string;
};

export type ParsedRecurrence = {
  descricao: string;
  amountCents: bigint;
  dia: number;
  inicio: string;
};

type Fail = { ok: false; message: string };

export function parseInstallmentPlan(
  input: InstallmentPlanInput,
): { ok: true; plan: ParsedInstallmentPlan } | Fail {
  const descricao = parseDescricao(input.descricao);
  if (descricao === null) return fail(MESSAGES.descricao);

  const quantidade = parseDigitInt(input.quantidade, 2, 48);
  if (quantidade === null) return fail(MESSAGES.quantidade);

  const amountCents = parseAmount(input.valor);
  if (amountCents === null) return fail(MESSAGES.valor);

  const primeira_data = parseRequiredCivilDate(input.primeira_data);
  if (primeira_data === null) return fail(MESSAGES.primeira_data);

  return { ok: true, plan: { descricao, quantidade, amountCents, primeira_data } };
}

export function parseOneOff(
  input: OneOffInput,
): { ok: true; commitment: ParsedOneOff } | Fail {
  const descricao = parseDescricao(input.descricao);
  if (descricao === null) return fail(MESSAGES.descricao);

  const amountCents = parseAmount(input.valor);
  if (amountCents === null) return fail(MESSAGES.valor);

  const vencimento = parseRequiredCivilDate(input.vencimento);
  if (vencimento === null) return fail(MESSAGES.vencimento);

  return { ok: true, commitment: { descricao, amountCents, vencimento } };
}

export function parseRecurrence(
  input: RecurrenceInput,
): { ok: true; recurrence: ParsedRecurrence } | Fail {
  const descricao = parseDescricao(input.descricao);
  if (descricao === null) return fail(MESSAGES.descricao);

  const amountCents = parseAmount(input.valor);
  if (amountCents === null) return fail(MESSAGES.valor);

  const dia = parseDigitInt(input.dia, 1, 31);
  if (dia === null) return fail(MESSAGES.dia);

  const inicio = parseRequiredCivilDate(input.inicio);
  if (inicio === null) return fail(MESSAGES.inicio);

  return { ok: true, recurrence: { descricao, amountCents, dia, inicio } };
}

export function parseForecast(
  input: ForecastInput,
  now: Date = new Date(),
): { ok: true; mes: string } | Fail {
  if (input.mes === undefined || input.mes === "") {
    return { ok: true, mes: nextMonth(todayInSaoPaulo(now)) };
  }
  if (typeof input.mes !== "string" || !isYearMonth(input.mes)) {
    return fail(MESSAGES.mes);
  }
  return { ok: true, mes: input.mes };
}

export function parsePay(
  input: PayInput,
  now: Date = new Date(),
): { ok: true; id: string; data: string } | Fail {
  const id = parseUuid(input.id);
  if (id === null) return fail(MESSAGES.id);

  const data = parseOptionalCivilDate(input.data, now);
  if (data === null) return fail(MESSAGES.data);

  return { ok: true, id, data };
}

export function parseEndRecurrence(
  input: EndRecurrenceInput,
): { ok: true; id: string } | Fail {
  const id = parseUuid(input.id);
  if (id === null) return fail(MESSAGES.id);
  return { ok: true, id };
}

export function parseCommitmentId(
  input: CommitmentIdInput,
): { ok: true; id: string } | Fail {
  return parseEndRecurrence(input);
}

export function parseCommitmentEdit(
  input: CommitmentEditInput,
): { ok: true; id: string; patch: CommitmentPatch } | Fail {
  const parsedId = parseCommitmentId(input);
  if (!parsedId.ok) return parsedId;

  const patch: CommitmentPatch = {};

  if (isPresent(input.descricao)) {
    const descricao = parseDescricao(input.descricao);
    if (descricao === null) return fail(MESSAGES.descricao);
    patch.descricao = descricao;
  }

  if (isPresent(input.valor)) {
    const amountCents = parseAmount(input.valor);
    if (amountCents === null) return fail(MESSAGES.valor);
    patch.amountCents = amountCents;
  }

  if (isPresent(input.vencimento)) {
    const vencimento = parseRequiredCivilDate(input.vencimento);
    if (vencimento === null) return fail(MESSAGES.vencimento);
    patch.vencimento = vencimento;
  }

  if (
    patch.descricao === undefined &&
    patch.amountCents === undefined &&
    patch.vencimento === undefined
  ) {
    return fail(MESSAGES.campos);
  }

  return { ok: true, id: parsedId.id, patch };
}

function fail(message: string): Fail {
  return { ok: false, message };
}

function parseDescricao(descricao: unknown): string | null {
  if (typeof descricao !== "string") return null;
  const trimmed = descricao.trim();
  if (trimmed.length < 1 || trimmed.length > 280) return null;
  return trimmed;
}

function parseDigitInt(value: unknown, min: number, max: number): number | null {
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < min || value > max) return null;
    return value;
  }
  if (typeof value === "string" && DIGITS_PATTERN.test(value)) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
    return parsed;
  }
  return null;
}

function parseRequiredCivilDate(value: unknown): string | null {
  if (typeof value !== "string" || value === "" || !isCivilDate(value)) return null;
  return value;
}

function parseOptionalCivilDate(value: unknown, now: Date): string | null {
  if (value === undefined || value === "") return todayInSaoPaulo(now);
  if (typeof value !== "string" || !isCivilDate(value)) return null;
  return value;
}

function parseUuid(id: unknown): string | null {
  if (typeof id !== "string" || !UUID_PATTERN.test(id)) return null;
  return id;
}

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== "";
}
