import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BotConfig } from '../contracts';

/** Content of BOTS.md, the Bot's persistent identity generated from bot.json. */
export function botsMarkdown(bot: Pick<BotConfig, 'name' | 'description'>): string {
  const description = bot.description.trim();
  return `# ${bot.name}\n${description ? `\n${description}\n` : ''}`;
}

/** Content of SOUL.md, the Bot's own voice. Created once, then owned by the Bot. */
export function soulMarkdown(bot: Pick<BotConfig, 'name'>): string {
  return `# ${bot.name}\n\nDescribe ${bot.name} here: what it is for, how it talks, and what it must never do.\n`;
}

/** Content of MEMORY.md, the index of the Bot's long-term memory. */
export function memoryMarkdown(): string {
  return '# Memory\n\nOne line per fact, newest first. Longer notes go in memory/<topic>.md.\n';
}

/** The empty template shipped before memory notes had their own directory. */
const LEGACY_MEMORY = '# Memory\n';

/**
 * Keep BOTS.md in sync with the Bot identity. SOUL.md and MEMORY.md belong to
 * the Bot: they are only created when missing, never rewritten.
 */
export function ensureBotFiles(path: string, bot: Pick<BotConfig, 'name' | 'description'>): void {
  const bots = join(path, 'BOTS.md');
  const content = botsMarkdown(bot);
  if (!existsSync(bots) || readFileSync(bots, 'utf8') !== content) writeFileSync(bots, content);
  const soul = join(path, 'SOUL.md');
  if (!existsSync(soul)) writeFileSync(soul, soulMarkdown(bot));
  const memory = join(path, 'MEMORY.md');
  if (!existsSync(memory)) writeFileSync(memory, memoryMarkdown());
  else if (readFileSync(memory, 'utf8') === LEGACY_MEMORY) writeFileSync(memory, memoryMarkdown());
  mkdirSync(join(path, 'memory'), { recursive: true });
}
