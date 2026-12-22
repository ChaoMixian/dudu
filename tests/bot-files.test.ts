import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { botsMarkdown, ensureBotFiles, memoryMarkdown, soulMarkdown } from '../src/core/bot-files';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'dudu-bot-files-'));
  return { root, close() { rmSync(root, { recursive: true, force: true }); } };
}

test('a new Bot gets generated metadata, a soul template and a memory index', () => {
  const f = fixture();
  try {
    const bot = { name: 'Scout', description: 'Reads papers.' };
    ensureBotFiles(f.root, bot);
    expect(readFileSync(join(f.root, 'BOTS.md'), 'utf8')).toBe(botsMarkdown(bot));
    expect(readFileSync(join(f.root, 'SOUL.md'), 'utf8')).toBe(soulMarkdown(bot));
    expect(readFileSync(join(f.root, 'MEMORY.md'), 'utf8')).toBe(memoryMarkdown());
    expect(statSync(join(f.root, 'memory')).isDirectory()).toBe(true);
  } finally { f.close(); }
});

test('BOTS.md follows the Bot identity while SOUL.md and MEMORY.md stay Bot-owned', () => {
  const f = fixture();
  try {
    ensureBotFiles(f.root, { name: 'Scout', description: 'Reads papers.' });
    writeFileSync(join(f.root, 'SOUL.md'), '# Scout\n\nI speak in short sentences.\n');
    writeFileSync(join(f.root, 'MEMORY.md'), '# Memory\n\n- 2026-01-01 prefers TypeScript.\n');
    ensureBotFiles(f.root, { name: 'Scout', description: 'Reads papers and writes notes.' });
    expect(readFileSync(join(f.root, 'BOTS.md'), 'utf8')).toContain('writes notes');
    expect(readFileSync(join(f.root, 'SOUL.md'), 'utf8')).toBe('# Scout\n\nI speak in short sentences.\n');
    expect(readFileSync(join(f.root, 'MEMORY.md'), 'utf8')).toBe('# Memory\n\n- 2026-01-01 prefers TypeScript.\n');
  } finally { f.close(); }
});

test('the empty legacy memory template is upgraded once, without touching real notes', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, 'MEMORY.md'), '# Memory\n');
    ensureBotFiles(f.root, { name: 'Scout', description: '' });
    expect(readFileSync(join(f.root, 'MEMORY.md'), 'utf8')).toBe(memoryMarkdown());
    writeFileSync(join(f.root, 'MEMORY.md'), '# Memory\n\n- a fact\n');
    ensureBotFiles(f.root, { name: 'Scout', description: '' });
    expect(readFileSync(join(f.root, 'MEMORY.md'), 'utf8')).toBe('# Memory\n\n- a fact\n');
  } finally { f.close(); }
});

test('an existing workspace gains SOUL.md and memory/ without losing files', () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, 'BOTS.md'), '# Scout\n');
    writeFileSync(join(f.root, 'MEMORY.md'), '# Memory\n');
    ensureBotFiles(f.root, { name: 'Scout', description: '' });
    expect(existsSync(join(f.root, 'SOUL.md'))).toBe(true);
    expect(existsSync(join(f.root, 'memory'))).toBe(true);
  } finally { f.close(); }
});
