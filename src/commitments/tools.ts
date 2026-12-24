import {
  parseCommitmentEdit,
  parseCommitmentId,
  parseEndRecurrence,
  parseForecast,
  parseInstallmentPlan,
  parseOneOff,
  parsePay,
  parseRecurrence,
  type CommitmentEditInput,
  type CommitmentIdInput,
  type CommitmentPatch,
  type EndRecurrenceInput,
  type ForecastInput,
  type InstallmentPlanInput,
  type OneOffInput,
  type PayInput,
  type RecurrenceInput,
} from "@/commitments/parse";
import { formatAmount } from "@/transactions/parse-transaction";

const CREATE_ERROR = "Não foi possível cadastrar o compromisso.";
const PAY_ERROR = "Não foi possível pagar o compromisso.";
const END_ERROR = "Não foi possível encerrar a recorrência.";
const FORECAST_ERROR = "Não foi possível prever o mês.";
const EDIT_ERROR = "Não foi possível editar o compromisso.";
const DELETE_ERROR = "Não foi possível apagar o compromisso.";
const PAID_EDIT_ERROR =
  "Não é possível alterar um compromisso pago. Edite ou apague o lançamento do pagamento.";
const PAID_DELETE_ERROR =
  "Não é possível apagar um compromisso pago. Apague o lançamento do pagamento.";
const RECURRING_DUE_ERROR =
  "Não é possível alterar o vencimento de um compromisso recorrente.";

export type ToolResult = {
  isError?: true;
  content: [{ type: "text"; text: string }];
};

export type InstallmentPlanLoader = (query: {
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

export type OneOffLoader = (query: {
  ownerKey: string;
  commitment: {
    descricao: string;
    amountCents: bigint;
    vencimento: string;
  };
}) => Promise<{ id: string }>;

export type RecurrenceLoader = (query: {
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

export type EndRecurrenceLoader = (query: {
  ownerKey: string;
  id: string;
}) => Promise<{ id: string; encerradaEm: string }>;

export type ForecastCommitment = {
  id: string;
  origin: "parcela" | "avulso" | "recorrente";
  description: string;
  amountCents: bigint;
  dueOn: string;
  installmentNumber: number | null;
  planId: string | null;
  installmentCount: number | null;
};

export type ForecastLoader = (query: {
  ownerKey: string;
  mes: string;
}) => Promise<{
  totalCents: bigint;
  parcelasCents: bigint;
  avulsosCents: bigint;
  recorrentesCents: bigint;
  compromissos: ForecastCommitment[];
}>;

export type PayLoader = (query: {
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

export type StoredCommitment = {
  id: string;
  origem: "parcela" | "avulso" | "recorrente";
  descricao: string;
  amountCents: bigint;
  vencimento: string;
  status: "aberto" | "pago" | "cancelado";
};

export type UpdateCommitmentLoader = (query: {
  ownerKey: string;
  id: string;
  patch: CommitmentPatch;
}) => Promise<StoredCommitment>;

export type DeleteCommitmentLoader = (query: {
  ownerKey: string;
  id: string;
}) => Promise<StoredCommitment>;

export async function cadastrarParcelamento(input: {
  ownerKey: string;
  args: InstallmentPlanInput;
  load: InstallmentPlanLoader;
}): Promise<ToolResult> {
  const parsed = parseInstallmentPlan(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const created = await input.load({
      ownerKey: input.ownerKey,
      plan: {
        descricao: parsed.plan.descricao,
        quantidade: parsed.plan.quantidade,
        amountCents: parsed.plan.amountCents,
        primeiraData: parsed.plan.primeira_data,
      },
    });
    return ok({
      id: created.id,
      descricao: parsed.plan.descricao,
      quantidade: parsed.plan.quantidade,
      valor: formatAmount(parsed.plan.amountCents),
      primeira_data: parsed.plan.primeira_data,
      compromissos: created.compromissos.map((row) => ({
        id: row.id,
        parcela: row.parcela,
        valor: formatAmount(row.amountCents),
        vencimento: row.vencimento,
      })),
    });
  } catch {
    return fail(CREATE_ERROR);
  }
}

export async function cadastrarCompromisso(input: {
  ownerKey: string;
  args: OneOffInput;
  load: OneOffLoader;
}): Promise<ToolResult> {
  const parsed = parseOneOff(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const created = await input.load({
      ownerKey: input.ownerKey,
      commitment: {
        descricao: parsed.commitment.descricao,
        amountCents: parsed.commitment.amountCents,
        vencimento: parsed.commitment.vencimento,
      },
    });
    return ok({
      id: created.id,
      descricao: parsed.commitment.descricao,
      valor: formatAmount(parsed.commitment.amountCents),
      vencimento: parsed.commitment.vencimento,
      origem: "avulso",
      status: "aberto",
    });
  } catch {
    return fail(CREATE_ERROR);
  }
}

export async function cadastrarRecorrencia(input: {
  ownerKey: string;
  args: RecurrenceInput;
  load: RecurrenceLoader;
}): Promise<ToolResult> {
  const parsed = parseRecurrence(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const created = await input.load({
      ownerKey: input.ownerKey,
      recurrence: {
        descricao: parsed.recurrence.descricao,
        amountCents: parsed.recurrence.amountCents,
        dia: parsed.recurrence.dia,
        inicio: parsed.recurrence.inicio,
      },
    });
    return ok({
      id: created.id,
      descricao: parsed.recurrence.descricao,
      valor: formatAmount(parsed.recurrence.amountCents),
      dia: parsed.recurrence.dia,
      inicio: parsed.recurrence.inicio,
      status: "ativa",
      compromissos: created.compromissos.map((row) => ({
        id: row.id,
        valor: formatAmount(row.amountCents),
        vencimento: row.vencimento,
      })),
    });
  } catch {
    return fail(CREATE_ERROR);
  }
}

export async function encerrarRecorrencia(input: {
  ownerKey: string;
  args: EndRecurrenceInput;
  load: EndRecurrenceLoader;
}): Promise<ToolResult> {
  const parsed = parseEndRecurrence(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const ended = await input.load({
      ownerKey: input.ownerKey,
      id: parsed.id,
    });
    return ok({
      id: ended.id,
      status: "encerrada",
      encerrada_em: ended.encerradaEm,
    });
  } catch {
    return fail(END_ERROR);
  }
}

export async function preverMes(input: {
  ownerKey: string;
  args: ForecastInput;
  load: ForecastLoader;
}): Promise<ToolResult> {
  const parsed = parseForecast(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const forecast = await input.load({
      ownerKey: input.ownerKey,
      mes: parsed.mes,
    });
    return ok({
      mes: parsed.mes,
      total: formatAmount(forecast.totalCents),
      parcelas: formatAmount(forecast.parcelasCents),
      avulsos: formatAmount(forecast.avulsosCents),
      recorrentes: formatAmount(forecast.recorrentesCents),
      compromissos: forecast.compromissos.map(formatForecastItem),
    });
  } catch {
    return fail(FORECAST_ERROR);
  }
}

export async function editarCompromisso(input: {
  ownerKey: string;
  args: CommitmentEditInput;
  load: UpdateCommitmentLoader;
}): Promise<ToolResult> {
  const parsed = parseCommitmentEdit(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const updated = await input.load({
      ownerKey: input.ownerKey,
      id: parsed.id,
      patch: parsed.patch,
    });
    return ok(formatCommitment(updated));
  } catch (error) {
    return fail(commitmentMutationError(error, EDIT_ERROR, [
      PAID_EDIT_ERROR,
      RECURRING_DUE_ERROR,
    ]));
  }
}

export async function deletarCompromisso(input: {
  ownerKey: string;
  args: CommitmentIdInput;
  load: DeleteCommitmentLoader;
}): Promise<ToolResult> {
  const parsed = parseCommitmentId(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const deleted = await input.load({
      ownerKey: input.ownerKey,
      id: parsed.id,
    });
    return ok(formatCommitment(deleted));
  } catch (error) {
    return fail(commitmentMutationError(error, DELETE_ERROR, [PAID_DELETE_ERROR]));
  }
}

export async function pagarCompromisso(input: {
  ownerKey: string;
  args: PayInput;
  load: PayLoader;
}): Promise<ToolResult> {
  const parsed = parsePay(input.args);
  if (!parsed.ok) return fail(parsed.message);

  try {
    const paid = await input.load({
      ownerKey: input.ownerKey,
      id: parsed.id,
      data: parsed.data,
    });
    return ok({
      id: paid.commitmentId,
      transacao_id: paid.transactionId,
      valor: formatAmount(paid.amountCents),
      data: paid.data,
      descricao: paid.descricao,
    });
  } catch {
    return fail(PAY_ERROR);
  }
}

function formatForecastItem(row: ForecastCommitment) {
  const item = {
    id: row.id,
    origem: row.origin,
    descricao: row.description,
    valor: formatAmount(row.amountCents),
    vencimento: row.dueOn,
  };
  if (row.origin !== "parcela") return item;
  return {
    ...item,
    parcela: row.installmentNumber,
    quantidade: row.installmentCount,
  };
}

function formatCommitment(row: StoredCommitment) {
  return {
    id: row.id,
    origem: row.origem,
    descricao: row.descricao,
    valor: formatAmount(row.amountCents),
    vencimento: row.vencimento,
    status: row.status,
  };
}

function commitmentMutationError(
  error: unknown,
  fallback: string,
  allowed: string[],
): string {
  if (error instanceof Error && allowed.includes(error.message)) {
    return error.message;
  }
  return fallback;
}

function ok(body: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(body) }] };
}

function fail(text: string): ToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}
