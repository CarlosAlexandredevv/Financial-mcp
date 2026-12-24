import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { BalanceLoader } from "@/balance/balance";
import { buscarSaldo } from "@/balance/balance";
import { getBalance } from "@/balance/get-balance";
import {
  createInstallmentPlan,
  createOneOff,
  createRecurrence,
  deleteCommitment,
  endRecurrence,
  forecastMonth,
  payCommitment,
  updateCommitment,
} from "@/commitments/store";
import {
  cadastrarCompromisso,
  cadastrarParcelamento,
  cadastrarRecorrencia,
  deletarCompromisso,
  editarCompromisso,
  encerrarRecorrencia,
  pagarCompromisso,
  preverMes,
  type DeleteCommitmentLoader,
  type EndRecurrenceLoader,
  type ForecastLoader,
  type InstallmentPlanLoader,
  type OneOffLoader,
  type PayLoader,
  type RecurrenceLoader,
  type UpdateCommitmentLoader,
} from "@/commitments/tools";
import { addTransaction } from "@/transactions/add-transaction";
import { deleteTransaction } from "@/transactions/delete-transaction";
import { getTransactions } from "@/transactions/get-transactions";
import type { TransactionsLoader } from "@/transactions/list-transactions";
import { listarTransacoes } from "@/transactions/list-transactions";
import {
  deletarTransacao,
  editarTransacao,
  type DeleteTransactionLoader,
  type UpdateTransactionLoader,
} from "@/transactions/mutate-transactions";
import {
  formatAmount,
  parseTransaction,
} from "@/transactions/parse-transaction";
import { updateTransaction } from "@/transactions/update-transaction";

const GENERIC_WRITE_ERROR = "Não foi possível registrar o lançamento.";

export function createFinancialMcpServer(
  ownerKey: string,
  deps: {
    loadBalance?: BalanceLoader;
    loadTransactions?: TransactionsLoader;
    updateTransaction?: UpdateTransactionLoader;
    deleteTransaction?: DeleteTransactionLoader;
    createInstallmentPlan?: InstallmentPlanLoader;
    createOneOff?: OneOffLoader;
    createRecurrence?: RecurrenceLoader;
    endRecurrence?: EndRecurrenceLoader;
    forecastMonth?: ForecastLoader;
    payCommitment?: PayLoader;
    updateCommitment?: UpdateCommitmentLoader;
    deleteCommitment?: DeleteCommitmentLoader;
  } = {},
) {
  const loadBalance = deps.loadBalance ?? getBalance;
  const loadTransactions = deps.loadTransactions ?? getTransactions;
  const loadUpdateTransaction = deps.updateTransaction ?? updateTransaction;
  const loadDeleteTransaction = deps.deleteTransaction ?? deleteTransaction;
  const loadInstallmentPlan = deps.createInstallmentPlan ?? createInstallmentPlan;
  const loadOneOff = deps.createOneOff ?? createOneOff;
  const loadRecurrence = deps.createRecurrence ?? createRecurrence;
  const loadEndRecurrence = deps.endRecurrence ?? endRecurrence;
  const loadForecast = deps.forecastMonth ?? forecastMonth;
  const loadPay = deps.payCommitment ?? payCommitment;
  const loadUpdateCommitment = deps.updateCommitment ?? updateCommitment;
  const loadDeleteCommitment = deps.deleteCommitment ?? deleteCommitment;
  const server = new McpServer(
    {
      name: "financial-mcp",
      title: "Finanças",
      version: "0.1.0",
    },
    {
      instructions:
        "Estes registros são as finanças pessoais do dono. Fale em finanças ao consultar o saldo, listar, registrar, editar ou apagar lançamentos, cadastrar, editar ou apagar compromissos, cadastrar parcelas e recorrências, e prever o mês.",
    },
  );

  server.registerTool(
    "adicionar_transacao",
    {
      description:
        "Registra um lançamento de entrada ou de saída nas finanças do dono autenticado.",
      inputSchema: z.object({
        tipo: z.unknown().optional(),
        valor: z.unknown().optional(),
        descricao: z.unknown().optional(),
        data: z.unknown().optional(),
      }),
    },
    async (args) => {
      const parsed = parseTransaction(args);
      if (!parsed.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: parsed.message }],
        };
      }

      try {
        const { id } = await addTransaction({
          ownerKey,
          transaction: parsed.transaction,
        });
        const body = {
          id,
          tipo: parsed.transaction.tipo,
          valor: formatAmount(parsed.transaction.amountCents),
          data: parsed.transaction.data,
          descricao: parsed.transaction.descricao,
        };
        return {
          content: [{ type: "text", text: JSON.stringify(body) }],
        };
      } catch {
        return {
          isError: true,
          content: [{ type: "text", text: GENERIC_WRITE_ERROR }],
        };
      }
    },
  );

  server.registerTool(
    "buscar_saldo",
    {
      description:
        "Informa o saldo das finanças do dono autenticado. Sem ate, soma todo o histórico. Com ate em YYYY-MM-DD, soma os lançamentos ocorridos até essa data, inclusive.",
      inputSchema: z.object({
        ate: z.unknown().optional(),
      }),
    },
    async (args) => buscarSaldo({ ownerKey, args, load: loadBalance }),
  );

  server.registerTool(
    "listar_transacoes",
    {
      description:
        "Lista lançamentos do dono autenticado, no máximo 50, da data mais recente para a mais antiga. Filtros opcionais: de e ate em YYYY-MM-DD (inclusive), tipo entrada ou saida, limite de 1 a 50 (padrão 50).",
      inputSchema: z.object({
        de: z.unknown().optional(),
        ate: z.unknown().optional(),
        tipo: z.unknown().optional(),
        limite: z.unknown().optional(),
      }),
    },
    async (args) =>
      listarTransacoes({ ownerKey, args, load: loadTransactions }),
  );

  server.registerTool(
    "editar_transacao",
    {
      description:
        "Altera um lançamento do dono autenticado. Informe o id e ao menos um de tipo, valor, descricao ou data.",
      inputSchema: z.object({
        id: z.unknown().optional(),
        tipo: z.unknown().optional(),
        valor: z.unknown().optional(),
        descricao: z.unknown().optional(),
        data: z.unknown().optional(),
      }),
    },
    async (args) =>
      editarTransacao({ ownerKey, args, load: loadUpdateTransaction }),
  );

  server.registerTool(
    "deletar_transacao",
    {
      description:
        "Apaga um lançamento do dono autenticado. Se o lançamento veio do pagamento de um compromisso, o compromisso volta a ficar em aberto.",
      inputSchema: z.object({
        id: z.unknown().optional(),
      }),
    },
    async (args) =>
      deletarTransacao({ ownerKey, args, load: loadDeleteTransaction }),
  );

  server.registerTool(
    "cadastrar_parcelamento",
    {
      description:
        "Cadastra um plano de parcelamento e gera as parcelas mensais nas finanças do dono autenticado.",
      inputSchema: z.object({
        descricao: z.unknown().optional(),
        quantidade: z.unknown().optional(),
        valor: z.unknown().optional(),
        primeira_data: z.unknown().optional(),
      }),
    },
    async (args) =>
      cadastrarParcelamento({ ownerKey, args, load: loadInstallmentPlan }),
  );

  server.registerTool(
    "cadastrar_compromisso",
    {
      description:
        "Cadastra um compromisso avulso nas finanças do dono autenticado.",
      inputSchema: z.object({
        descricao: z.unknown().optional(),
        valor: z.unknown().optional(),
        vencimento: z.unknown().optional(),
      }),
    },
    async (args) =>
      cadastrarCompromisso({ ownerKey, args, load: loadOneOff }),
  );

  server.registerTool(
    "cadastrar_recorrencia",
    {
      description:
        "Cadastra uma recorrência mensal nas finanças do dono autenticado.",
      inputSchema: z.object({
        descricao: z.unknown().optional(),
        valor: z.unknown().optional(),
        dia: z.unknown().optional(),
        inicio: z.unknown().optional(),
      }),
    },
    async (args) =>
      cadastrarRecorrencia({ ownerKey, args, load: loadRecurrence }),
  );

  server.registerTool(
    "encerrar_recorrencia",
    {
      description:
        "Encerra uma recorrência do dono autenticado. Compromissos já abertos permanecem.",
      inputSchema: z.object({
        id: z.unknown().optional(),
      }),
    },
    async (args) =>
      encerrarRecorrencia({ ownerKey, args, load: loadEndRecurrence }),
  );

  server.registerTool(
    "prever_mes",
    {
      description:
        "Prevê o que o dono autenticado vai pagar num mês civil, separado em parcelas, avulsos e recorrentes. Sem mes, usa o próximo mês.",
      inputSchema: z.object({
        mes: z.unknown().optional(),
      }),
    },
    async (args) => preverMes({ ownerKey, args, load: loadForecast }),
  );

  server.registerTool(
    "pagar_compromisso",
    {
      description:
        "Marca um compromisso do dono autenticado como pago e registra a saída no livro-caixa.",
      inputSchema: z.object({
        id: z.unknown().optional(),
        data: z.unknown().optional(),
      }),
    },
    async (args) => pagarCompromisso({ ownerKey, args, load: loadPay }),
  );

  server.registerTool(
    "editar_compromisso",
    {
      description:
        "Altera um compromisso em aberto do dono autenticado. Informe o id e ao menos um de descricao, valor ou vencimento. Compromisso recorrente não troca o vencimento.",
      inputSchema: z.object({
        id: z.unknown().optional(),
        descricao: z.unknown().optional(),
        valor: z.unknown().optional(),
        vencimento: z.unknown().optional(),
      }),
    },
    async (args) =>
      editarCompromisso({ ownerKey, args, load: loadUpdateCommitment }),
  );

  server.registerTool(
    "deletar_compromisso",
    {
      description:
        "Apaga um compromisso em aberto do dono autenticado. Recorrente cancelado não volta a ser gerado naquele vencimento. Compromisso pago exige apagar o lançamento do pagamento.",
      inputSchema: z.object({
        id: z.unknown().optional(),
      }),
    },
    async (args) =>
      deletarCompromisso({ ownerKey, args, load: loadDeleteCommitment }),
  );

  return server;
}
