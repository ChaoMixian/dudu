import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createBashToolDefinition, type ToolDefinition } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

/** Foreground commands get a deadline so a hung command cannot stall the turn forever. */
export const DEFAULT_TIMEOUT_SECONDS = 120;
const MAX_READ_BYTES = 32 * 1024;
const JOB_TTL_MS = 6 * 60 * 60 * 1000;
const KILL_GRACE_MS = 2000;

interface Job {
  id: string;
  botId: string;
  command: string;
  pid: number;
  logPath: string;
  startedAt: number;
  exitCode?: number | null;
  endedAt?: number;
  killedAt?: number;
}

export interface ShellJobView {
  id: string;
  command: string;
  status: 'running' | 'exited';
  pid: number;
  exitCode?: number | null;
  startedAt: string;
  runningSeconds: number;
  logPath: string;
}

/**
 * Background shell jobs. A job is a detached process group writing straight to a
 * log file, so output never blocks and the Bot can poll it across turns.
 */
export class ShellJobs {
  private jobs = new Map<string, Job>();

  /** Start a detached command; `dir` is the Bot's artifacts directory, `cwd` its work directory. */
  start(botId: string, dir: string, cwd: string, command: string): ShellJobView {
    this.prune();
    const id = `sh-${randomUUID().slice(0, 6)}`;
    const logDir = join(dir, 'shell');
    mkdirSync(logDir, { recursive: true });
    const logPath = join(logDir, `${id}.log`);
    const fd = openSync(logPath, 'a');
    let child;
    try {
      child = spawn('bash', ['-lc', command], { cwd, detached: true, stdio: ['ignore', fd, fd], env: process.env });
    } finally {
      closeSync(fd);
    }
    const pid = child.pid ?? 0;
    if (!pid) throw new Error('Could not start the command');
    const job: Job = { id, botId, command, pid, logPath, startedAt: Date.now() };
    child.once('exit', (code, signal) => {
      job.exitCode = code ?? (signal ? 128 : null);
      job.endedAt = Date.now();
    });
    child.once('error', () => {
      job.exitCode = null;
      job.endedAt = Date.now();
    });
    child.unref();
    this.jobs.set(id, job);
    return this.view(job);
  }

  list(botId: string): ShellJobView[] {
    this.prune();
    return [...this.jobs.values()].filter(job => job.botId === botId).map(job => this.view(job));
  }

  /** Read the log from a byte offset. Returns the next offset so callers can poll incrementally. */
  read(botId: string, id: string, offset = 0): { job: ShellJobView; text: string; offset: number; more: boolean } {
    const job = this.find(botId, id);
    const size = statSync(job.logPath, { throwIfNoEntry: false })?.size ?? 0;
    const from = Math.max(0, Math.min(Math.trunc(offset) || 0, size));
    const take = Math.min(size - from, MAX_READ_BYTES);
    if (take <= 0) return { job: this.view(job), text: '', offset: from, more: false };
    const buffer = Buffer.alloc(take);
    const fd = openSync(job.logPath, 'r');
    try { readSync(fd, buffer, 0, take, from); } finally { closeSync(fd); }
    // Never split a multi-byte character: back off to the last complete one.
    let end = take;
    if (from + take < size) {
      while (end > 0 && (buffer[end - 1]! & 0xc0) === 0x80) end--;
      if (end > 0 && buffer[end - 1]! >= 0xc0) end--;
    }
    return { job: this.view(job), text: buffer.subarray(0, end).toString('utf8'), offset: from + end, more: from + take < size };
  }

  kill(botId: string, id: string): ShellJobView {
    const job = this.find(botId, id);
    if (job.exitCode === undefined && job.pid) {
      job.killedAt = Date.now();
      try { process.kill(-job.pid, 'SIGTERM'); } catch { try { process.kill(job.pid, 'SIGTERM'); } catch { /* already gone */ } }
      setTimeout(() => {
        if (job.exitCode !== undefined) return;
        try { process.kill(-job.pid, 'SIGKILL'); } catch { try { process.kill(job.pid, 'SIGKILL'); } catch { /* already gone */ } }
      }, KILL_GRACE_MS).unref?.();
    }
    return this.view(job);
  }

  /** Stop every job; used when the server shuts down so nothing is left orphaned. */
  dispose(): void {
    for (const job of this.jobs.values()) if (job.exitCode === undefined) this.kill(job.botId, job.id);
    this.jobs.clear();
  }

  private find(botId: string, id: string): Job {
    const job = this.jobs.get(id);
    if (!job || job.botId !== botId) throw new Error(`Unknown job "${id}". Use bash_jobs action="list" to see running jobs.`);
    return job;
  }

  private prune(): void {
    const cutoff = Date.now() - JOB_TTL_MS;
    for (const [id, job] of this.jobs) if (job.endedAt !== undefined && job.endedAt < cutoff) this.jobs.delete(id);
  }

  private view(job: Job): ShellJobView {
    const running = job.exitCode === undefined;
    return {
      id: job.id,
      command: job.command,
      status: running ? 'running' : 'exited',
      pid: job.pid,
      ...(running ? {} : { exitCode: job.exitCode }),
      startedAt: new Date(job.startedAt).toISOString(),
      runningSeconds: Math.round(((job.endedAt ?? Date.now()) - job.startedAt) / 1000),
      logPath: job.logPath,
    };
  }
}

export const shellJobs = new ShellJobs();

/**
 * The `bash` tool, with a default deadline and a background mode. Foreground runs
 * reuse pi's own implementation, so output truncation and rendering stay identical.
 */
export function shellTool(cwd: string, botId: string, jobs: ShellJobs = shellJobs, artifacts?: string): ToolDefinition {
  const base = createBashToolDefinition(cwd);
  const run = base.execute as (callId: string, args: any, signal?: AbortSignal, onUpdate?: any, ctx?: any) => Promise<any>;
  return {
    ...base,
    description: `${base.description} Pass background=true to start a long command (server, watcher, build) and get a job id back; poll it with bash_jobs instead of blocking the turn.`,
    promptGuidelines: [
      ...(base.promptGuidelines ?? []),
      'Long or possibly never-ending commands (dev servers, watchers, full builds) must use bash {background:true} and bash_jobs; never block a turn on them.',
    ],
    parameters: Type.Object({
      command: Type.String({ description: 'Shell command to execute' }),
      timeout: Type.Optional(Type.Number({ description: `Timeout in seconds for a foreground command (default ${DEFAULT_TIMEOUT_SECONDS}, maximum 3600)` })),
      background: Type.Optional(Type.Boolean({ description: 'Start in the background and return a job id instead of waiting for output' })),
    }),
    async execute(callId: string, args: any, signal?: AbortSignal, onUpdate?: any, ctx?: any) {
      if (args?.background) {
        signal?.throwIfAborted();
        if (!artifacts) throw new Error('Background jobs are not available for this Bot');
        const job = jobs.start(botId, artifacts, cwd, String(args.command ?? ''));
        return {
          content: [{ type: 'text', text: `Started ${job.id} (pid ${job.pid})\nLog: ${job.logPath}\nRead it with bash_jobs {action:"output", id:"${job.id}"}; stop it with {action:"kill"}.` }],
          details: {},
        };
      }
      try {
        return await run.call(base, callId, { ...args, timeout: args?.timeout ?? DEFAULT_TIMEOUT_SECONDS }, signal, onUpdate, ctx);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('Command timed out after')) throw new Error(`${message}\nRerun it with background=true and poll with bash_jobs, or pass a larger timeout.`);
        throw error;
      }
    },
  } as ToolDefinition;
}

/** Poll, list or stop the background jobs started by `bash {background:true}`. */
export function shellJobsTool(botId: string, jobs: ShellJobs = shellJobs): ToolDefinition {
  return {
    name: 'bash_jobs',
    label: 'bash_jobs',
    description: 'Inspect background shell jobs started with bash {background:true}. action="list" shows them, "output" returns new log text after a byte offset (pass the returned offset back to poll), "kill" stops the job and its children.',
    parameters: Type.Object({
      action: Type.Union(['list', 'output', 'kill'].map(value => Type.Literal(value))),
      id: Type.Optional(Type.String({ description: 'Job id, for example sh-1a2b3c' })),
      offset: Type.Optional(Type.Number({ description: 'Byte offset from the previous output call' })),
    }),
    async execute(_callId: string, args: any) {
      let value: unknown;
      if (args.action === 'list') value = jobs.list(botId);
      else if (args.action === 'kill') value = { killed: jobs.kill(botId, String(args.id ?? '')), note: 'SIGTERM sent; SIGKILL follows after 2s if the group is still alive.' };
      else {
        const result = jobs.read(botId, String(args.id ?? ''), Number(args.offset ?? 0));
        value = { job: result.job, text: result.text, offset: result.offset, more: result.more, nextOffset: result.offset };
      }
      return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) ?? 'null' }], details: {} };
    },
  } as ToolDefinition;
}
