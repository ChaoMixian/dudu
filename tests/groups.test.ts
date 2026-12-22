import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigStore } from '../src/core/config';
import { Store } from '../src/core/store';
import { createApp } from '../src/server';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'dudu-groups-'));
  const config = new ConfigStore(root);
  config.saveBot({ id: 'a', name: 'Alpha' });
  config.saveBot({ id: 'b', name: 'Bravo' });
  config.saveBot({ id: 'c', name: 'Charlie' });
  const store = new Store(join(root, '.dudu/state.sqlite'));
  return { root, config, store, close() { store.close(); rmSync(root, { recursive: true, force: true }); } };
}

test('groups persist members and messages', () => {
  const c = setup();
  try {
    const group = c.store.createGroup({ name: 'Research', memberIds: ['a', 'b'] });
    expect(group).toMatchObject({ name: 'Research', memberIds: ['a', 'b'] });
    expect(c.store.groups()[0]).toMatchObject({ id: group.id, memberIds: ['a', 'b'] });
    const updated = c.store.updateGroup(group.id, { name: 'Research Team', memberIds: ['b', 'c'] });
    expect(updated).toMatchObject({ name: 'Research Team', memberIds: ['b', 'c'] });
    c.store.addGroupMessage(group.id, 'user', 'hello');
    const page = c.store.groupMessages(group.id);
    expect(page.messages).toHaveLength(1);
    expect(page.messages[0]).toMatchObject({ groupId: group.id, sender: 'user', text: 'hello' });
    expect(c.store.groups()[0]?.lastMessage?.text).toBe('hello');
    c.store.removeGroup(group.id);
    expect(c.store.groups()).toHaveLength(0);
  } finally { c.close(); }
});

test('a user group message wakes every member and mentions use high priority', () => {
  const c = setup();
  try {
    const group = c.store.createGroup({ name: 'Team', memberIds: ['a', 'b', 'c'] });
    c.store.addGroupMessage(group.id, 'user', 'hello everyone');
    for (const botId of ['a', 'b', 'c']) {
      expect(c.store.pending(botId)).toHaveLength(1);
      expect(c.store.pending(botId)[0]).toMatchObject({ priority: 'normal', delivery: 'wake' });
      expect((c.store.pending(botId)[0]!.payload as { mentioned: boolean }).mentioned).toBe(false);
    }
    for (const botId of ['a', 'b', 'c']) c.store.mark(c.store.pending(botId).map(event => event.eventId), 'completed');

    c.store.addGroupMessage(group.id, 'user', 'for Bravo', ['b']);
    expect(c.store.pending('b')[0]).toMatchObject({ priority: 'high', delivery: 'wake' });
    expect((c.store.pending('b')[0]!.payload as { mentioned: boolean }).mentioned).toBe(true);
    expect(c.store.pending('a')[0]).toMatchObject({ priority: 'normal', delivery: 'wake' });
    expect(c.store.pending('c')[0]).toMatchObject({ priority: 'normal', delivery: 'wake' });
    expect((c.store.pending('a')[0]!.payload as { mentioned: boolean; mentions: string[] }).mentions).toEqual(['b']);
  } finally { c.close(); }
});

test('bot group messages notify peers as digest without waking them', () => {
  const c = setup();
  try {
    const group = c.store.createGroup({ name: 'Team', memberIds: ['a', 'b', 'c'] });
    const result = c.store.send('b', { kind: 'group', id: group.id }, 'status update');
    expect(result).toMatchObject({ status: 'accepted', groupId: group.id });
    expect(c.store.pending('a')).toHaveLength(0);
    expect(c.store.digest('a', 0).events.some(event => event.type === 'message.group')).toBe(true);
    expect(c.store.pending('b')).toHaveLength(0);
    expect(c.store.send('b', { kind: 'group', id: group.id }, 'hello')).toBeDefined();
    expect(() => c.store.send('z', { kind: 'group', id: group.id }, 'nope')).toThrow('not a member');
  } finally { c.close(); }
});

test('group messages paginate backwards without duplicates or gaps', () => {
  const c = setup();
  try {
    const group = c.store.createGroup({ name: 'Paging', memberIds: ['a'] });
    for (let index = 0; index < 5; index++) c.store.addGroupMessage(group.id, 'user', `m${index}`);
    const first = c.store.groupMessages(group.id, undefined, 2);
    expect(first.messages.map(message => message.text)).toEqual(['m3', 'm4']);
    expect(first.cursor).toBe(first.messages[0]!.seq);
    const second = c.store.groupMessages(group.id, first.cursor!, 2);
    expect(second.messages.map(message => message.text)).toEqual(['m1', 'm2']);
    const third = c.store.groupMessages(group.id, second.cursor!, 3);
    expect(third.messages.map(message => message.text)).toEqual(['m0']);
    expect(third.cursor).toBeNull();
  } finally { c.close(); }
});

test('deleting a group drops its pending events and messages', () => {
  const c = setup();
  try {
    const group = c.store.createGroup({ name: 'Temp', memberIds: ['a', 'b'] });
    c.store.addGroupMessage(group.id, 'user', 'anyone there');
    expect(c.store.pending('a')).toHaveLength(1);
    c.store.removeGroup(group.id);
    expect(c.store.pending('a')).toHaveLength(0);
    expect(c.store.pending('b')).toHaveLength(0);
    expect(() => c.store.groupMessages(group.id)).toThrow('Unknown group');
  } finally { c.close(); }
});

test('deleting a bot removes its group membership', () => {
  const c = setup();
  try {
    const group = c.store.createGroup({ name: 'Team', memberIds: ['a', 'b'] });
    c.store.deleteBotData('a');
    expect(c.store.group(group.id).memberIds).toEqual(['b']);
  } finally { c.close(); }
});

test('group HTTP mentions only match the exact Bot name', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dudu-groups-mention-'));
  const app = createApp(root, undefined, { autoStart: false });
  try {
    app.config.saveBot({ id: 'al', name: 'Al' });
    app.config.saveBot({ id: 'alpha', name: 'Alpha' });
    const call = (path: string, init?: RequestInit) => app.fetch(new Request(`http://localhost${path}`, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } }));
    const group = await (await call('/api/groups', { method: 'POST', body: JSON.stringify({ name: 'Team', memberIds: ['al', 'alpha'] }) })).json() as { id: string };
    await call(`/api/groups/${group.id}/messages`, { method: 'POST', body: JSON.stringify({ text: '@Alpha please check' }) });
    expect(app.store.pending('al')[0]!.priority).toBe('normal');
    expect(app.store.pending('alpha')[0]!.priority).toBe('high');
    const stored = await (await call(`/api/groups/${group.id}/messages`)).json() as { messages: { mentions: string[] }[] };
    expect(stored.messages[0]!.mentions).toEqual(['alpha']);
  } finally { await app.close(); rmSync(root, { recursive: true, force: true }); }
});

test('group HTTP routes create, message and list groups', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dudu-groups-http-'));
  const app = createApp(root, undefined, { autoStart: false });
  try {
    app.config.saveBot({ id: 'a', name: 'Alpha' });
    app.config.saveBot({ id: 'b', name: 'Bravo' });
    const call = (path: string, init?: RequestInit) => app.fetch(new Request(`http://localhost${path}`, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } }));
    const create = await call('/api/groups', { method: 'POST', body: JSON.stringify({ name: 'Lab', memberIds: ['a', 'b'] }) });
    expect(create.status).toBe(201);
    const group = await create.json() as { id: string };
    expect(group).toHaveProperty('id');
    const message = await call(`/api/groups/${group.id}/messages`, { method: 'POST', body: JSON.stringify({ text: '@Bravo please check' }) });
    expect(message.status).toBe(201);
    expect(app.store.pending('a')).toHaveLength(1);
    expect(app.store.pending('a')[0]!.priority).toBe('normal');
    expect(app.store.pending('b')).toHaveLength(1);
    expect(app.store.pending('b')[0]!.priority).toBe('high');
    expect((app.store.pending('b')[0]!.payload as { mentioned: boolean }).mentioned).toBe(true);
    const state = await call('/api/state');
    expect((await state.json() as { groups: unknown[] }).groups).toHaveLength(1);
    const list = await call(`/api/groups/${group.id}/messages`);
    expect((await list.json() as { messages: unknown[] }).messages).toHaveLength(1);
  } finally { await app.close(); rmSync(root, { recursive: true, force: true }); }
});
