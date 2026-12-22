import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SkillStore } from '../src/core/skills';
import type { BuiltinSkill } from '../src/core/builtin-skills';

const skill = (version: number, extra = ''): BuiltinSkill => ({
  slug: 'demo',
  version,
  files: [
    { path: 'SKILL.md', content: `---\nname: demo\ndescription: A built-in demo skill\n---\n\nBody ${version}${extra}\n` },
    { path: 'reference/detail.md', content: `detail ${version}${extra}\n` },
  ],
});

const workspace = () => mkdtempSync(join(tmpdir(), 'dudu-builtin-skill-'));

describe('built-in skills', () => {
  test('syncs files into the workspace once and keeps them up to date', () => {
    const root = workspace();
    const store = new SkillStore(root, [skill(1)]);
    store.syncBuiltins();
    const readme = join(root, 'skills/demo/SKILL.md');
    expect(readFileSync(readme, 'utf8')).toContain('Body 1');
    expect(existsSync(join(root, 'skills/demo/reference/detail.md'))).toBe(true);
    expect(store.list().map(item => [item.slug, item.builtin, item.enabled])).toEqual([['demo', true, true]]);

    const metaPath = join(root, '.dudu/skills.json');
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    expect(meta.demo.builtin).toBe(1);

    store.syncBuiltins();
    expect(readFileSync(readme, 'utf8')).toContain('Body 1');

    new SkillStore(root, [skill(2)]).syncBuiltins();
    expect(readFileSync(readme, 'utf8')).toContain('Body 2');
    expect(JSON.parse(readFileSync(metaPath, 'utf8')).demo.builtin).toBe(2);
    expect(store.list()[0]!.enabled).toBe(true);
  });

  test('keeps local edits at the same version but restores a missing file', () => {
    const root = workspace();
    new SkillStore(root, [skill(1)]).syncBuiltins();
    writeFileSync(join(root, 'skills/demo/reference/detail.md'), 'edited\n');
    new SkillStore(root, [skill(1)]).syncBuiltins();
    expect(readFileSync(join(root, 'skills/demo/reference/detail.md'), 'utf8')).toBe('edited\n');

    require('node:fs').rmSync(join(root, 'skills/demo/reference/detail.md'));
    new SkillStore(root, [skill(1)]).syncBuiltins();
    expect(readFileSync(join(root, 'skills/demo/reference/detail.md'), 'utf8')).toContain('detail 1');
  });

  test('disables instead of deleting, stays off across starts, and can be enabled again', () => {
    const root = workspace();
    const store = new SkillStore(root, [skill(1)]);
    store.syncBuiltins();
    store.remove('demo');
    expect(existsSync(join(root, 'skills/demo'))).toBe(false);
    expect(store.list().map(item => [item.slug, item.builtin, item.enabled])).toEqual([['demo', true, false]]);

    const restarted = new SkillStore(root, [skill(1)]);
    restarted.syncBuiltins();
    expect(existsSync(join(root, 'skills/demo'))).toBe(false);

    restarted.setBuiltinEnabled('demo', true);
    expect(readFileSync(join(root, 'skills/demo/SKILL.md'), 'utf8')).toContain('Body 1');
    expect(restarted.list()[0]!.enabled).toBe(true);
  });

  test('refuses to enable a skill that does not ship with dudu', () => {
    const store = new SkillStore(workspace(), [skill(1)]);
    expect(() => store.setBuiltinEnabled('nope', true)).toThrow('Not a built-in skill');
  });

  test('rejects file paths that escape the skill directory', () => {
    const store = new SkillStore(workspace(), [{ slug: 'demo', version: 1, files: [{ path: '../escape.md', content: 'x' }] }]);
    expect(() => store.syncBuiltins()).toThrow('Unsafe skill path');
  });

  test('removing a skill that is not built in still deletes it', () => {
    const root = workspace();
    const store = new SkillStore(root, []);
    const dir = join(root, 'skills/installed');
    require('node:fs').mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), '---\nname: installed\ndescription: d\n---\n');
    expect(store.list().map(item => item.slug)).toEqual(['installed']);
    store.remove('installed');
    expect(existsSync(dir)).toBe(false);
    expect(store.list()).toEqual([]);
  });
});
