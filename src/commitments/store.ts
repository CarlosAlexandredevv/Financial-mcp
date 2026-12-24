import "server-only";

import { and, asc, eq, gte, lte, sql } from "drizzle-orm";

import { readCents } from "@/balance/balance";
import {
  addMonthsClamped,
  eachMonthDue,
  firstRecurrenceDue,
  monthRange,
  nextMonth,
} from "@/commitments/calendar";
import { getDatabase, withTransaction, type Database } from "@/db/client";
import {
  commitments,
  installmentPlans,
  recurrences,
  transactions,
} from "@/db/schema";
import { todayInSaoPaulo } from "@/transactions/parse-transaction";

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

export type InstallmentPlanWrite = {
  descricao: string;
  quantidade: number;
  amountCents: bigint;
  primeiraData: string;
};

export type OneOffWrite = {
  descricao: string;
  amountCents: bigint;
  vencimento: string;
};

export type RecurrenceWrite = {
  descricao: string;
  amountCents: bigint;
  dia: number;
  inicio: string;
};

export type CreatedRecurrenceDue = {
  id: string;
  amountCents: bigint;
  vencimento: string;
};

export type CreatedInstallment = {
  id: string;
  parcela: number;
  amountCents: bigint;
  vencimento: string;
};

export type CommitmentPatch = {
  descricao?: string;
  amountCents?: bigint;
  vencimento?: string;
};

export type StoredCommitment = {
  id: string;
  origem: "parcela" | "avulso" | "recorrente";
  descricao: string;
  amountCents: bigint;
  vencimento: string;
  status: "aberto" | "pago" | "cancelado";
};

export async function createInstallmentPlan(input: {
  ownerKey: string;
  plan: InstallmentPlanWrite;
}): Promise<{ id: string; compromissos: CreatedInstallment[] }> {
  try {
    return await withTransaction(async (tx) => {
      const planRows = await tx
        .insert(installmentPlans)
        .values({
          ownerKey: input.ownerKey,
          description: input.plan.descricao,
          installmentCount: input.plan.quantidade,
          amountCents: input.plan.amountCents,
          firstDueOn: input.plan.primeiraData,
        })
        .returning({ id: installmentPlans.id });

      const plan = planRows[0];
      if (!plan) throw new Error(CREATE_ERROR);

      const values = Array.from({ length: input.plan.quantidade }, (_, index) => {
        const parcela = index + 1;
        return {
          ownerKey: input.ownerKey,
          planId: plan.id,
          installmentNumber: parcela,
          origin: "parcela" as const,
          description: input.plan.descricao,
          amountCents: input.plan.amountCents,
          dueOn: addMonthsClamped(input.plan.primeiraData, parcela - 1),
        };
      });

      const compromissos = await tx
        .insert(commitments)
        .values(values)
        .returning({
          id: commitments.id,
          parcela: commitments.installmentNumber,
          amountCents: commitments.amountCents,
          vencimento: commitments.dueOn,
        });

      if (compromissos.length !== input.plan.quantidade) {
        throw new Error(CREATE_ERROR);
      }

      return {
        id: plan.id,
        compromissos: compromissos
          .map((row) => {
            if (row.parcela === null) throw new Error(CREATE_ERROR);
            return {
              id: row.id,
              parcela: row.parcela,
              amountCents: row.amountCents,
              vencimento: row.vencimento,
            };
          })
          .sort((a, b) => a.parcela - b.parcela),
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === CREATE_ERROR) throw error;
    throw new Error(CREATE_ERROR);
  }
}

export async function createOneOff(input: {
  ownerKey: string;
  commitment: OneOffWrite;
}): Promise<{ id: string }> {
  try {
    const rows = await getDatabase()
      .insert(commitments)
      .values({
        ownerKey: input.ownerKey,
        origin: "avulso",
        description: input.commitment.descricao,
        amountCents: input.commitment.amountCents,
        dueOn: input.commitment.vencimento,
      })
      .returning({ id: commitments.id });

    const inserted = rows[0];
    if (!inserted) throw new Error(CREATE_ERROR);
    return { id: inserted.id };
  } catch (error) {
    if (error instanceof Error && error.message === CREATE_ERROR) throw error;
    throw new Error(CREATE_ERROR);
  }
}

export async function updateCommitment(input: {
  ownerKey: string;
  id: string;
  patch: CommitmentPatch;
}): Promise<StoredCommitment> {
  try {
    return await withTransaction(async (tx) => {
      const currentRows = await tx
        .select({
          id: commitments.id,
          origem: commitments.origin,
          descricao: commitments.description,
          amountCents: commitments.amountCents,
          vencimento: commitments.dueOn,
          status: commitments.status,
        })
        .from(commitments)
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
          ),
        )
        .limit(1);

      const current = currentRows[0];
      if (!current) throw new Error(EDIT_ERROR);
      if (current.status === "pago") throw new Error(PAID_EDIT_ERROR);
      if (current.status !== "aberto") throw new Error(EDIT_ERROR);
      if (current.origem === "recorrente" && input.patch.vencimento !== undefined) {
        throw new Error(RECURRING_DUE_ERROR);
      }

      const next: StoredCommitment = {
        id: current.id,
        origem: current.origem,
        descricao: input.patch.descricao ?? current.descricao,
        amountCents: input.patch.amountCents ?? current.amountCents,
        vencimento: input.patch.vencimento ?? current.vencimento,
        status: "aberto",
      };

      const updated = await tx
        .update(commitments)
        .set({
          description: next.descricao,
          amountCents: next.amountCents,
          dueOn: next.vencimento,
        })
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
            eq(commitments.status, "aberto"),
          ),
        )
        .returning({ id: commitments.id });

      if (!updated[0]) throw new Error(EDIT_ERROR);
      return next;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === EDIT_ERROR ||
        error.message === PAID_EDIT_ERROR ||
        error.message === RECURRING_DUE_ERROR)
    ) {
      throw error;
    }
    throw new Error(EDIT_ERROR);
  }
}

export async function deleteCommitment(input: {
  ownerKey: string;
  id: string;
}): Promise<StoredCommitment> {
  try {
    return await withTransaction(async (tx) => {
      const currentRows = await tx
        .select({
          id: commitments.id,
          origem: commitments.origin,
          descricao: commitments.description,
          amountCents: commitments.amountCents,
          vencimento: commitments.dueOn,
          status: commitments.status,
        })
        .from(commitments)
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
          ),
        )
        .limit(1);

      const current = currentRows[0];
      if (!current) throw new Error(DELETE_ERROR);
      if (current.status === "pago") throw new Error(PAID_DELETE_ERROR);
      if (current.status !== "aberto") throw new Error(DELETE_ERROR);

      if (current.origem === "recorrente") {
        const cancelled = await tx
          .update(commitments)
          .set({ status: "cancelado" })
          .where(
            and(
              eq(commitments.id, input.id),
              eq(commitments.ownerKey, input.ownerKey),
              eq(commitments.status, "aberto"),
            ),
          )
          .returning({ id: commitments.id });
        if (!cancelled[0]) throw new Error(DELETE_ERROR);
        return { ...current, status: "cancelado" };
      }

      const deleted = await tx
        .delete(commitments)
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
            eq(commitments.status, "aberto"),
          ),
        )
        .returning({ id: commitments.id });
      if (!deleted[0]) throw new Error(DELETE_ERROR);
      return current;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === DELETE_ERROR || error.message === PAID_DELETE_ERROR)
    ) {
      throw error;
    }
    throw new Error(DELETE_ERROR);
  }
}

export async function payCommitment(input: {
  ownerKey: string;
  id: string;
  data: string;
}): Promise<{
  commitmentId: string;
  transactionId: string;
  amountCents: bigint;
  data: string;
  descricao: string;
}> {
  try {
    return await withTransaction(async (tx) => {
      const open = await tx
        .select({
          id: commitments.id,
          amountCents: commitments.amountCents,
          descricao: commitments.description,
        })
        .from(commitments)
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
            eq(commitments.status, "aberto"),
          ),
        )
        .limit(1);

      const commitment = open[0];
      if (!commitment) throw new Error(PAY_ERROR);

      const inserted = await tx
        .insert(transactions)
        .values({
          ownerKey: input.ownerKey,
          type: "saida",
          amountCents: commitment.amountCents,
          occurredOn: input.data,
          description: commitment.descricao,
        })
        .returning({ id: transactions.id });

      const transaction = inserted[0];
      if (!transaction) throw new Error(PAY_ERROR);

      const updated = await tx
        .update(commitments)
        .set({
          status: "pago",
          paidOn: input.data,
          transactionId: transaction.id,
        })
        .where(
          and(
            eq(commitments.id, input.id),
            eq(commitments.ownerKey, input.ownerKey),
            eq(commitments.status, "aberto"),
          ),
        )
        .returning({ id: commitments.id });

      if (!updated[0]) throw new Error(PAY_ERROR);

      return {
        commitmentId: commitment.id,
        transactionId: transaction.id,
        amountCents: commitment.amountCents,
        data: input.data,
        descricao: commitment.descricao,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === PAY_ERROR) throw error;
    throw new Error(PAY_ERROR);
  }
}

function createHorizon(firstDue: string, today: string): string {
  const throughMonth = nextMonth(today);
  const firstMonth = firstDue.slice(0, 7);
  return firstMonth > throughMonth ? firstMonth : throughMonth;
}

async function insertRecurrenceDues(
  db: Database,
  input: {
    ownerKey: string;
    recurrenceId: string;
    descricao: string;
    amountCents: bigint;
    dia: number;
    inicio: string;
    throughMonth: string;
  },
): Promise<CreatedRecurrenceDue[]> {
  const firstDue = firstRecurrenceDue(input.inicio, input.dia);
  const dues = eachMonthDue(firstDue, input.throughMonth, input.dia);
  if (dues.length === 0) return [];

  const stillActive = await db
    .select({ id: recurrences.id })
    .from(recurrences)
    .where(
      and(
        eq(recurrences.id, input.recurrenceId),
        eq(recurrences.ownerKey, input.ownerKey),
        eq(recurrences.status, "ativa"),
      ),
    )
    .for("update")
    .limit(1);

  if (!stillActive[0]) return [];

  const inserted = await db
    .insert(commitments)
    .values(
      dues.map((dueOn) => ({
        ownerKey: input.ownerKey,
        recurrenceId: input.recurrenceId,
        origin: "recorrente" as const,
        description: input.descricao,
        amountCents: input.amountCents,
        dueOn,
      })),
    )
    .onConflictDoNothing()
    .returning({
      id: commitments.id,
      amountCents: commitments.amountCents,
      vencimento: commitments.dueOn,
    });

  return inserted.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
}

export async function createRecurrence(input: {
  ownerKey: string;
  recurrence: RecurrenceWrite;
  now?: Date;
}): Promise<{ id: string; compromissos: CreatedRecurrenceDue[] }> {
  try {
    return await withTransaction(async (tx) => {
      const today = todayInSaoPaulo(input.now ?? new Date());
      const rows = await tx
        .insert(recurrences)
        .values({
          ownerKey: input.ownerKey,
          description: input.recurrence.descricao,
          amountCents: input.recurrence.amountCents,
          dueDay: input.recurrence.dia,
          startsOn: input.recurrence.inicio,
        })
        .returning({ id: recurrences.id });

      const recurrence = rows[0];
      if (!recurrence) throw new Error(CREATE_ERROR);

      const firstDue = firstRecurrenceDue(
        input.recurrence.inicio,
        input.recurrence.dia,
      );
      const compromissos = await insertRecurrenceDues(tx, {
        ownerKey: input.ownerKey,
        recurrenceId: recurrence.id,
        descricao: input.recurrence.descricao,
        amountCents: input.recurrence.amountCents,
        dia: input.recurrence.dia,
        inicio: input.recurrence.inicio,
        throughMonth: createHorizon(firstDue, today),
      });

      if (compromissos.length === 0) throw new Error(CREATE_ERROR);

      return { id: recurrence.id, compromissos };
    });
  } catch (error) {
    if (error instanceof Error && error.message === CREATE_ERROR) throw error;
    throw new Error(CREATE_ERROR);
  }
}

export async function ensureRecurrenceDues(input: {
  ownerKey: string;
  throughMonth: string;
}): Promise<void> {
  const db = getDatabase();
  const ativas = await db
    .select({
      id: recurrences.id,
      descricao: recurrences.description,
      amountCents: recurrences.amountCents,
      dia: recurrences.dueDay,
      inicio: recurrences.startsOn,
    })
    .from(recurrences)
    .where(
      and(
        eq(recurrences.ownerKey, input.ownerKey),
        eq(recurrences.status, "ativa"),
      ),
    );

  for (const recurrence of ativas) {
    await withTransaction(async (tx) => {
      await insertRecurrenceDues(tx, {
        ownerKey: input.ownerKey,
        recurrenceId: recurrence.id,
        descricao: recurrence.descricao,
        amountCents: recurrence.amountCents,
        dia: recurrence.dia,
        inicio: recurrence.inicio,
        throughMonth: input.throughMonth,
      });
    });
  }
}

export async function endRecurrence(input: {
  ownerKey: string;
  id: string;
  now?: Date;
}): Promise<{ id: string; encerradaEm: string }> {
  try {
    return await withTransaction(async (tx) => {
      const today = todayInSaoPaulo(input.now ?? new Date());
      const open = await tx
        .select({
          id: recurrences.id,
          descricao: recurrences.description,
          amountCents: recurrences.amountCents,
          dia: recurrences.dueDay,
          inicio: recurrences.startsOn,
        })
        .from(recurrences)
        .where(
          and(
            eq(recurrences.id, input.id),
            eq(recurrences.ownerKey, input.ownerKey),
            eq(recurrences.status, "ativa"),
          ),
        )
        .for("update")
        .limit(1);

      const recurrence = open[0];
      if (!recurrence) throw new Error(END_ERROR);

      await insertRecurrenceDues(tx, {
        ownerKey: input.ownerKey,
        recurrenceId: recurrence.id,
        descricao: recurrence.descricao,
        amountCents: recurrence.amountCents,
        dia: recurrence.dia,
        inicio: recurrence.inicio,
        throughMonth: today.slice(0, 7),
      });

      const updated = await tx
        .update(recurrences)
        .set({
          status: "encerrada",
          endedOn: today,
        })
        .where(
          and(
            eq(recurrences.id, input.id),
            eq(recurrences.ownerKey, input.ownerKey),
            eq(recurrences.status, "ativa"),
          ),
        )
        .returning({ id: recurrences.id });

      if (!updated[0]) throw new Error(END_ERROR);

      return { id: recurrence.id, encerradaEm: today };
    });
  } catch (error) {
    if (error instanceof Error && error.message === END_ERROR) throw error;
    throw new Error(END_ERROR);
  }
}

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

export async function forecastMonth(input: {
  ownerKey: string;
  mes: string;
}): Promise<{
  totalCents: bigint;
  parcelasCents: bigint;
  avulsosCents: bigint;
  recorrentesCents: bigint;
  compromissos: ForecastCommitment[];
}> {
  try {
    await ensureRecurrenceDues({
      ownerKey: input.ownerKey,
      throughMonth: input.mes,
    });

    const { de, ate } = monthRange(input.mes);
    const where = and(
      eq(commitments.ownerKey, input.ownerKey),
      eq(commitments.status, "aberto"),
      gte(commitments.dueOn, de),
      lte(commitments.dueOn, ate),
    );
    if (where === undefined) throw new Error(FORECAST_ERROR);

    const parcelasSum = sql`coalesce(sum(case when ${commitments.origin} = 'parcela' then ${commitments.amountCents} else 0 end), 0)::bigint`;
    const avulsosSum = sql`coalesce(sum(case when ${commitments.origin} = 'avulso' then ${commitments.amountCents} else 0 end), 0)::bigint`;
    const recorrentesSum = sql`coalesce(sum(case when ${commitments.origin} = 'recorrente' then ${commitments.amountCents} else 0 end), 0)::bigint`;

    const db = getDatabase();
    const totals = await db
      .select({
        parcelasCents: parcelasSum,
        avulsosCents: avulsosSum,
        recorrentesCents: recorrentesSum,
      })
      .from(commitments)
      .where(where);

    const row = totals[0];
    if (!row) throw new Error(FORECAST_ERROR);

    const parcelasCents = readCents(row.parcelasCents);
    const avulsosCents = readCents(row.avulsosCents);
    const recorrentesCents = readCents(row.recorrentesCents);

    const listed = await db
      .select({
        id: commitments.id,
        origin: commitments.origin,
        description: commitments.description,
        amountCents: commitments.amountCents,
        dueOn: commitments.dueOn,
        installmentNumber: commitments.installmentNumber,
        planId: commitments.planId,
        installmentCount: installmentPlans.installmentCount,
      })
      .from(commitments)
      .leftJoin(
        installmentPlans,
        and(
          eq(commitments.planId, installmentPlans.id),
          eq(installmentPlans.ownerKey, input.ownerKey),
        ),
      )
      .where(where)
      .orderBy(asc(commitments.dueOn), asc(commitments.id))
      .limit(50);

    return {
      totalCents: parcelasCents + avulsosCents + recorrentesCents,
      parcelasCents,
      avulsosCents,
      recorrentesCents,
      compromissos: listed,
    };
  } catch (error) {
    if (error instanceof Error && error.message === FORECAST_ERROR) throw error;
    throw new Error(FORECAST_ERROR);
  }
}
