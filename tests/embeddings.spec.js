// @ts-check
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { embed, cosine, MODEL, MODEL_LOCK_PATH, verifyModelLock } from '../src/embeddings/embedder.js';
import { PROJECT_ROOT } from '../src/config.js';

test('smoke: 384-dimension normalized vectors, similar sentences score higher than unrelated ones', async () => {
  const [login, signIn, sorting] = await embed([
    'The login page rejects a wrong password',
    'Signing in with an invalid password shows an error',
    'Employees are sorted by first name',
  ]);
  expect(login).toHaveLength(MODEL.dimensions);
  expect(Math.hypot(...login)).toBeCloseTo(1, 3);
  const similar = cosine(login, signIn);
  const unrelated = cosine(login, sorting);
  expect(similar).toBeGreaterThan(unrelated);
  expect(similar).toBeGreaterThan(0.5);
  expect(unrelated).toBeLessThan(0.3);
});

test('the cached model matches config/model-lock.json and the pinned revision', () => {
  const lock = JSON.parse(fs.readFileSync(MODEL_LOCK_PATH, 'utf8'));
  expect(lock).toMatchObject({ model: MODEL.id, revision: MODEL.revision });
  expect(() => verifyModelLock()).not.toThrow();
});

test('offline: embeddings work in a fresh process where every network call throws', () => {
  // Blocks fetch and raw sockets before the library is imported, then embeds.
  const script = `
    import net from 'node:net';
    globalThis.fetch = () => { throw new Error('NETWORK BLOCKED (fetch)'); };
    net.Socket.prototype.connect = function () { throw new Error('NETWORK BLOCKED (socket)'); };
    const { embed } = await import('./src/embeddings/embedder.js');
    const [v] = await embed(['offline check']);
    console.log(JSON.stringify({ dims: v.length }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  expect(JSON.parse(out.trim().split('\n').at(-1) ?? '{}')).toEqual({ dims: MODEL.dimensions });
});
