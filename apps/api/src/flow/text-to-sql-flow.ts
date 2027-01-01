import { Flow, Node } from "./pocketflow";
import type { ChatMessage, LLMProvider } from "../llm/provider";
import type { SemanticDictionary } from "../semantic/dictionary";
import type { MdlRegistry } from "../semantic/mdl";
import { validateSQL, type SQLValidationResult } from "../sql/validator";
import { detectChart } from "../chart/detector";
import { buildDrillDownSynthesisPrompt, executeAutoDrillDown } from "../drilldown/drilldown";
import type { QueryResult } from "../app";

export const MAX_SQL_RETRIES = 2;

export type TextToSqlOutcome =
  | {
      status: "ok";
      sql: string;
      rows: Record<string, unknown>[];
      columns: string[];
      answer: string;
      chart: ReturnType<typeof detectChart>;
      attempts: number;
    }
  | {
      status: "out_of_domain";
      error: string;
      rawSql: string;
      validation: SQLValidationResult;
      attempts: number;
    }
  | {
      status: "validation_error";
      error: string;
      rawSql: string;
      attempts: number;
    }
  | {
      status: "execution_error";
      error: string;
      sql: string;
      attempts: number;
    };

export interface TextToSqlDeps {
  llm: LLMProvider;
  executeQuery: (sql: string) => Promise<QueryResult>;
  registry: MdlRegistry;
  semanticDictionary: SemanticDictionary;
  systemPrompt: string;
  history: ChatMessage[];
  message: string;
  maxRetries?: number;
}

interface TextToSqlShared extends Record<string, unknown> {
  deps: TextToSqlDeps;
  maxRetries: number;
  retryCount: number;
  lastError?: string;
  rawSql?: string;
  validatedSql?: string;
  validation?: SQLValidationResult;
  rows?: Record<string, unknown>[];
  columns?: string[];
  answer?: string;
  chart?: ReturnType<typeof detectChart>;
  outcome?: TextToSqlOutcome;
}

function buildRetryMessage(baseMessage: string, lastError?: string, failedSql?: string): string {
  if (!lastError) return baseMessage;
  const sqlLine = failedSql ? `\nSQL sebelumnya:\n${failedSql}` : "";
  return `${baseMessage}\n\n[KOREKSI SQL SEBELUMNYA]${sqlLine}\nError: ${lastError}\nPerbaiki SQL agar valid dan sesuai schema.`;
}

function isOutOfDomainValidationFailure(
  rawSql: string,
  validation: SQLValidationResult,
): boolean {
  const isSemanticExposureRejection =
    validation.reason === "unexposed_table" || validation.reason === "hidden_column";
  const hasForbiddenWriteKeyword =
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE)\b/i.test(rawSql);
  const isOutOfDomainNonSql =
    !hasForbiddenWriteKeyword &&
    (validation.reason === "non_select" || validation.reason === "empty");
  return isSemanticExposureRejection || isOutOfDomainNonSql;
}

class GenerateSqlNode extends Node<TextToSqlShared> {
  override async prep(shared: TextToSqlShared) {
    return {
      llm: shared.deps.llm,
      systemPrompt: shared.deps.systemPrompt,
      history: shared.deps.history,
      promptMessage: buildRetryMessage(
        shared.deps.message,
        shared.lastError,
        shared.validatedSql ?? shared.rawSql,
      ),
    };
  }

  override async exec(input: {
    llm: LLMProvider;
    systemPrompt: string;
    history: ChatMessage[];
    promptMessage: string;
  }) {
    return input.llm.generateSQL(input.promptMessage, input.systemPrompt, input.history);
  }

  override async post(shared: TextToSqlShared, _prep: unknown, rawSql: string) {
    shared.rawSql = rawSql;
    return "default";
  }
}

class ValidateSqlNode extends Node<TextToSqlShared> {
  override async prep(shared: TextToSqlShared) {
    return {
      rawSql: shared.rawSql ?? "",
      registry: shared.deps.registry,
    };
  }

  override async exec(input: { rawSql: string; registry: MdlRegistry }) {
    return validateSQL(input.rawSql, input.registry);
  }

  override async post(
    shared: TextToSqlShared,
    prep: { rawSql: string },
    validation: SQLValidationResult,
  ) {
    shared.validation = validation;
    if (validation.valid && validation.sql) {
      shared.validatedSql = validation.sql;
      return "valid";
    }

    const errMsg = validation.error ?? "Generated SQL is not allowed";
    if (isOutOfDomainValidationFailure(prep.rawSql, validation)) {
      shared.outcome = {
        status: "out_of_domain",
        error: errMsg,
        rawSql: prep.rawSql,
        validation,
        attempts: shared.retryCount + 1,
      };
      return "stop";
    }

    if (shared.retryCount < shared.maxRetries) {
      shared.retryCount += 1;
      shared.lastError = errMsg;
      return "retry";
    }

    shared.outcome = {
      status: "validation_error",
      error: errMsg,
      rawSql: prep.rawSql,
      attempts: shared.retryCount + 1,
    };
    return "stop";
  }
}

class ExecuteSqlNode extends Node<TextToSqlShared> {
  override async prep(shared: TextToSqlShared) {
    return {
      sql: shared.validatedSql ?? "",
      executeQuery: shared.deps.executeQuery,
    };
  }

  override async exec(input: {
    sql: string;
    executeQuery: (sql: string) => Promise<QueryResult>;
  }): Promise<{ ok: true; result: QueryResult } | { ok: false; error: string }> {
    try {
      const result = await input.executeQuery(input.sql);
      return { ok: true, result };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Unknown database error",
      };
    }
  }

  override async post(
    shared: TextToSqlShared,
    prep: { sql: string },
    execRes: { ok: true; result: QueryResult } | { ok: false; error: string },
  ) {
    if (execRes.ok) {
      shared.rows = execRes.result.rows;
      shared.columns = execRes.result.columns;
      return "ok";
    }

    if (shared.retryCount < shared.maxRetries) {
      shared.retryCount += 1;
      shared.lastError = execRes.error;
      return "retry";
    }

    shared.outcome = {
      status: "execution_error",
      error: execRes.error,
      sql: prep.sql,
      attempts: shared.retryCount + 1,
    };
    return "stop";
  }
}

class SummarizeResultNode extends Node<TextToSqlShared> {
  override async prep(shared: TextToSqlShared) {
    return {
      deps: shared.deps,
      sql: shared.validatedSql ?? "",
      rows: shared.rows ?? [],
      columns: shared.columns ?? [],
      attempts: shared.retryCount + 1,
    };
  }

  override async exec(input: {
    deps: TextToSqlDeps;
    sql: string;
    rows: Record<string, unknown>[];
    columns: string[];
    attempts: number;
  }) {
    const drillDown = await executeAutoDrillDown({
      message: input.deps.message,
      primarySql: input.sql,
      systemPrompt: input.deps.systemPrompt,
      history: input.deps.history,
      llm: input.deps.llm,
      semanticDictionary: input.deps.semanticDictionary,
      executeQuery: input.deps.executeQuery,
    });
    const synthesisPrompt = buildDrillDownSynthesisPrompt(
      input.deps.message,
      drillDown.breakdowns,
    );
    const answer = await input.deps.llm.summarizeResult(
      synthesisPrompt,
      input.sql,
      input.rows,
    );
    const chart = detectChart(input.columns, input.rows, input.deps.message);
    return { answer, chart };
  }

  override async post(
    shared: TextToSqlShared,
    prep: { sql: string; rows: Record<string, unknown>[]; columns: string[]; attempts: number },
    execRes: { answer: string; chart: ReturnType<typeof detectChart> },
  ) {
    shared.answer = execRes.answer;
    shared.chart = execRes.chart;
    shared.outcome = {
      status: "ok",
      sql: prep.sql,
      rows: prep.rows,
      columns: prep.columns,
      answer: execRes.answer,
      chart: execRes.chart,
      attempts: prep.attempts,
    };
    return "default";
  }
}

export async function runTextToSqlFlow(deps: TextToSqlDeps): Promise<TextToSqlOutcome> {
  const generateNode = new GenerateSqlNode();
  const validateNode = new ValidateSqlNode();
  const executeNode = new ExecuteSqlNode();
  const summarizeNode = new SummarizeResultNode();

  generateNode.next(validateNode);
  validateNode.next(executeNode, "valid");
  validateNode.next(generateNode, "retry");
  executeNode.next(summarizeNode, "ok");
  executeNode.next(generateNode, "retry");

  const shared: TextToSqlShared = {
    deps,
    maxRetries: deps.maxRetries ?? MAX_SQL_RETRIES,
    retryCount: 0,
  };

  await new Flow<TextToSqlShared>(generateNode).run(shared);

  if (!shared.outcome) {
    return {
      status: "execution_error",
      error: "Text-to-SQL flow completed without outcome",
      sql: shared.validatedSql ?? "",
      attempts: shared.retryCount + 1,
    };
  }
  return shared.outcome;
}
