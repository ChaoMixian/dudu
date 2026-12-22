import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server';

const put = (app: ReturnType<typeof createApp>, path: string, body: unknown, token?: string) => app.fetch(new Request(`http://localhost${path}`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
}));

test('the access password can be changed and rotates the token', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dudu-password-'));
  const app = createApp(root, undefined, { autoStart: false });
  try {
    const setup = await put(app, '/api/setup/password', { password: 'first-pass' });
    expect(setup.status).toBe(200);
    const first = (await setup.json() as { token: string }).token;
    expect(first.length).toBeGreaterThan(0);
    expect((await app.fetch(new Request('http://localhost/api/state', { headers: { authorization: `Bearer ${first}` } }))).status).toBe(200);

    expect((await put(app, '/api/password', { currentPassword: 'wrong', newPassword: 'second-pass' }, first)).status).toBe(401);
    expect((await put(app, '/api/password', { currentPassword: 'first-pass', newPassword: 'short' }, first)).status).toBe(400);
    expect((await put(app, '/api/password', { currentPassword: 'first-pass' })).status).toBe(401);

    const changed = await put(app, '/api/password', { currentPassword: 'first-pass', newPassword: 'second-pass' }, first);
    expect(changed.status).toBe(200);
    const second = (await changed.json() as { token: string }).token;
    expect(second).not.toBe(first);

    // The old token stops working, the new one works, and only the new password logs in.
    expect((await app.fetch(new Request('http://localhost/api/state', { headers: { authorization: `Bearer ${first}` } }))).status).toBe(401);
    expect((await app.fetch(new Request('http://localhost/api/state', { headers: { authorization: `Bearer ${second}` } }))).status).toBe(200);
    const login = (password: string) => app.fetch(new Request('http://localhost/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) }));
    expect((await login('first-pass')).status).toBe(401);
    const relogin = await login('second-pass');
    expect(relogin.status).toBe(200);
    expect((await relogin.json() as { token: string }).token).toBe(second);
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});
