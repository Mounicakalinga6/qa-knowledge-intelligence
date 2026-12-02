// @ts-check
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { JsonVectorStore } from '../src/store/jsonVectorStore.js';

/** Minimal chunk for store tests. @param {string} id @param {string} type */
const chunk = (id, type = 'test') => /** @type {any} */ ({ id, type, source: `${id}.js`, startLine: 1, endLine: 1, title: id });

const store = new JsonVectorStore([
  { chunk: chunk('a'), vectors: [[1, 0, 0]] },
  { chunk: chunk('b', 'page'), vectors: [[0, 1, 0]] },
  { chunk: chunk('c'), vectors: [[0.7, 0.7, 0]] },
  { chunk: chunk('d'), vectors: [[0, 0, 1], [0.9, 0.1, 0]] }, // two views: best one counts
]);

test('ranks by cosine, best first, and a multi-vector chunk scores as its best view', () => {
  const hits = store.search([1, 0, 0], { k: 4 });
  expect(hits.map((h) => h.chunk.id)).toEqual(['a', 'd', 'c', 'b']);
  expect(hits[0].score).toBeCloseTo(1, 6);
  expect(hits[1].score).toBeCloseTo(0.9 / Math.hypot(0.9, 0.1), 6);
});

test('k, type filter and minimum score are respected; nothing is padded in', () => {
  expect(store.search([1, 0, 0], { k: 2 })).toHaveLength(2);
  expect(store.search([1, 0, 0], { types: ['page'] }).map((h) => h.chunk.id)).toEqual(['b']);
  // d's second view scores 0.994, so it clears 0.95 too; c (0.707) and b (0) do not.
  expect(store.search([1, 0, 0], { minScore: 0.95, k: 10 }).map((h) => h.chunk.id)).toEqual(['a', 'd']);
  expect(store.search([0, 0, -1], { minScore: 0.5 })).toEqual([]);
});

test('save and load round-trip keeps chunks, scores and metadata', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-store-')), 'index.json');
  const withMeta = new JsonVectorStore(store.entries(), { label: 'unit' });
  withMeta.save(file);
  const loaded = JsonVectorStore.load(file);
  expect(loaded.meta).toEqual({ label: 'unit' });
  expect(loaded.size).toBe(4);
  expect(loaded.search([0, 1, 0], { k: 1 })[0].chunk.id).toBe('b');
});

test('loading a missing index explains how to build it', () => {
  expect(() => JsonVectorStore.load(path.join(os.tmpdir(), 'no-such-index.json'))).toThrow(/npm run ingest/);
});
