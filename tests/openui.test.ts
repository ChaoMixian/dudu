import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkUiProgram, UI_MAX_CHARS } from '../src/core/openui';

const root = join(import.meta.dir, '..');

describe('openui program validation', () => {
  test('accepts a small program and reports no problems', () => {
    const check = checkUiProgram('root = Col([title, card])\ntitle = Title("Hi", "lg")\ncard = Card([Text("hello")], "soft")');
    expect(check.errors).toEqual([]);
    expect(check.ok).toBe(true);
    expect(check.warnings).toEqual([]);
  });

  test('rejects an unknown component and names the offender', () => {
    const check = checkUiProgram('root = Col([nope])\nnope = Nope("x")');
    expect(check.ok).toBe(false);
    expect(check.errors.some(issue => issue.code === 'unknown-component' && issue.message.includes('Nope'))).toBe(true);
  });

  test('rejects a value outside an enum', () => {
    const check = checkUiProgram('root = Col([t])\nt = Title("x", "huge")');
    expect(check.ok).toBe(false);
    expect(check.errors.some(issue => issue.code === 'type-mismatch' && issue.message.includes('/size'))).toBe(true);
  });

  test('requires a root statement', () => {
    const check = checkUiProgram('t = Title("x")');
    expect(check.ok).toBe(false);
    expect(check.errors.some(issue => issue.code === 'no-root')).toBe(true);
  });

  test('treats unreferenced statements as warnings, not blockers', () => {
    const check = checkUiProgram('root = Col([t])\nt = Title("x")\nz = Title("unused")');
    expect(check.ok).toBe(true);
    expect(check.warnings.some(issue => issue.code === 'orphaned' && issue.message.includes('z'))).toBe(true);
  });

  test('rejects an empty or oversized program', () => {
    expect(checkUiProgram('   ').errors[0]?.code).toBe('empty');
    const big = `root = Col([t])\nt = Text("${'x'.repeat(UI_MAX_CHARS)}")`;
    expect(checkUiProgram(big).errors[0]?.code).toBe('too-long');
  });
});

describe('openui skill files', () => {
  test('the committed schema and reference docs match the installed library', async () => {
    const { generate } = await import('../scripts/gen-openui');
    const generated = generate();
    for (const [path, content] of generated) expect({ path: path.replace(root + '/', ''), content: readFileSync(path, 'utf8') }).toEqual({ path: path.replace(root + '/', ''), content });
    // Every reference file the skill advertises exists in the generated set.
    const skill = readFileSync(join(root, 'src/skills/openui/SKILL.md'), 'utf8');
    const advertised = [...skill.matchAll(/reference\/([a-z-]+\.md)/g)].map(match => match[1]!);
    expect(advertised.length).toBeGreaterThan(5);
    for (const file of advertised) expect(existsIn(generated, `src/skills/openui/reference/${file}`)).toBe(true);
  });
});

function existsIn(generated: Map<string, string>, relative: string): boolean {
  return [...generated.keys()].some(path => path.endsWith(relative));
}
