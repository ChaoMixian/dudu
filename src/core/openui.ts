import { createParser } from '@openuidev/lang-core';
import schema from './openui-schema.json';

export interface UiIssue { code: string; message: string }

export interface UiCheck {
  ok: boolean;
  /** Blocking problems: the program would not render as written. */
  errors: UiIssue[];
  /** Non-blocking notes, e.g. statements that will be dropped because nothing references them. */
  warnings: UiIssue[];
}

/** Hard cap on a stored program; the prompt asks for far less, this only stops runaway output. */
export const UI_MAX_CHARS = 20000;

const parser = createParser(schema as Parameters<typeof createParser>[0]);

/**
 * Validates an OpenUI program before it is stored, so a broken program never reaches
 * the chat log. The same schema is what the web renderer uses, generated from the
 * installed component library by `scripts/gen-openui.ts`.
 */
export function checkUiProgram(source: string): UiCheck {
  const program = source.trim();
  if (!program) return { ok: false, errors: [{ code: 'empty', message: 'ui program is empty' }], warnings: [] };
  if (program.length > UI_MAX_CHARS) {
    return { ok: false, errors: [{ code: 'too-long', message: `ui program is ${program.length} characters, the limit is ${UI_MAX_CHARS}` }], warnings: [] };
  }
  let result: ReturnType<typeof parser.parse>;
  try {
    result = parser.parse(program);
  } catch (error) {
    return { ok: false, errors: [{ code: 'parse-failed', message: error instanceof Error ? error.message : String(error) }], warnings: [] };
  }
  const errors: UiIssue[] = (result.meta?.errors ?? []).map(issue => ({
    code: (issue as { code?: string }).code ?? 'invalid',
    message: [issue.message, (issue as { statementId?: string }).statementId ? `(statement: ${(issue as { statementId?: string }).statementId})` : ''].filter(Boolean).join(' '),
  }));
  if (!result.root && !result.rootExpression && !result.meta?.incomplete) {
    errors.push({ code: 'no-root', message: 'the program must define root = Col(...)' });
  }
  const unresolved = result.meta?.unresolved ?? [];
  if (unresolved.length) {
    errors.push({ code: 'unresolved', message: `these references are used before being defined and would render as nothing: ${unresolved.join(', ')}` });
  }
  const warnings: UiIssue[] = (result.meta?.orphaned ?? []).map(name => ({
    code: 'orphaned',
    message: `statement "${name}" is not referenced by anything and will not render; add it to a parent children/items array`,
  }));
  return { ok: errors.length === 0, errors, warnings };
}

/** Thrown to the agent when a program does not validate; the message lists fixable problems. */
export function uiErrorMessage(check: UiCheck): string {
  const lines = check.errors.map(issue => `- [${issue.code}] ${issue.message}`);
  return `ui program rejected, fix it and call message_send again (or drop ui and send text only):\n${lines.join('\n')}`;
}
