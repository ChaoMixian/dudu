import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ShellJobs } from '../src/agent/shell';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'dudu-shell-'));
  return { root, artifacts: join(root, 'artifacts'), cwd: root, close() { rmSync(root, { recursive: true, force: true }); } };
}

async function waitFor(check: () => boolean, timeoutMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return true;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  return check();
}

test('a background job writes a log that can be polled from a byte offset', async () => {
  const f = fixture();
  const jobs = new ShellJobs();
  try {
    const job = jobs.start('a', f.artifacts, f.cwd, "printf 'first\\n'; sleep 0.4; printf 'second\\n'");
    expect(job.status).toBe('running');
    expect(job.logPath.startsWith(f.artifacts)).toBe(true);

    await waitFor(() => jobs.read('a', job.id, 0).text === 'first\n');
    const one = jobs.read('a', job.id, 0);
    expect(one.text).toBe('first\n');

    await waitFor(() => jobs.read('a', job.id, 0).text.includes('second'));
    const rest = jobs.read('a', job.id, one.offset);
    expect(rest.text).toBe('second\n');
    expect(jobs.read('a', job.id, rest.offset).text).toBe('');

    await waitFor(() => jobs.list('a')[0]?.status === 'exited');
    expect(jobs.list('a')[0]).toMatchObject({ id: job.id, exitCode: 0 });
    expect(jobs.list('other')).toEqual([]);
  } finally { jobs.dispose(); f.close(); }
});

test('a job can be killed together with its children', async () => {
  const f = fixture();
  const jobs = new ShellJobs();
  try {
    const job = jobs.start('a', f.artifacts, f.cwd, 'echo started; sleep 30; echo never');
    await waitFor(() => jobs.read('a', job.id, 0).text.includes('started'));
    jobs.kill('a', job.id);
    expect(await waitFor(() => jobs.list('a')[0]?.status === 'exited', 6000)).toBe(true);
    expect(jobs.read('a', job.id, 0).text).not.toContain('never');
  } finally { jobs.dispose(); f.close(); }
});

test('jobs are scoped to their Bot and unknown ids are reported', () => {
  const f = fixture();
  const jobs = new ShellJobs();
  try {
    const job = jobs.start('a', f.artifacts, f.cwd, 'true');
    expect(() => jobs.read('b', job.id, 0)).toThrow(/Unknown job/);
    expect(() => jobs.kill('b', job.id)).toThrow(/Unknown job/);
    expect(jobs.list('a')).toHaveLength(1);
  } finally { jobs.dispose(); f.close(); }
});
