// @ts-check
// The real index must contain only real, non-secret knowledge.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { REAL_INDEX_PATH } from '../src/config.js';
import { JsonVectorStore } from '../src/store/jsonVectorStore.js';
import { config } from './helpers.js';

const store = JsonVectorStore.load(REAL_INDEX_PATH);
const chunks = store.entries().map((e) => e.chunk);

test('no synthetic fixture content in the real index', () => {
  expect(chunks.filter((c) => c.source.includes('test-fixtures'))).toEqual([]);
  expect(chunks.filter((c) => /FIXTURE-/.test(`${c.title}\n${c.text}\n${c.snippet}`)).map((c) => c.id)).toEqual([]);
});

test('no excluded or secret-bearing files were indexed', () => {
  const forbidden = /(^|\/)\.env(\.|$)|\.auth\/|test-data\/|README\.md$|utils\/env\.js$|node_modules\/|test-results\//;
  expect(chunks.filter((c) => forbidden.test(c.source)).map((c) => c.source)).toEqual([]);
});

test('secret values from the source project .env never appear in the index', () => {
  const envFile = path.join(config.sourceRoot, 'mcp-project', '.env');
  test.skip(!fs.existsSync(envFile), 'source project has no .env on this machine');
  const secrets = fs
    .readFileSync(envFile, 'utf8')
    .split(/\r?\n/)
    .map((line) => /^\s*([A-Z0-9_]*(PASSWORD|TOKEN|SECRET|KEY)[A-Z0-9_]*)\s*=\s*"?([^"\r\n]*)"?\s*$/.exec(line))
    .filter((m) => m && m[3].length >= 6)
    .map((m) => /** @type {RegExpExecArray} */ (m)[3]);
  const indexText = fs.readFileSync(REAL_INDEX_PATH, 'utf8');
  // Values are compared but never printed.
  const leaked = secrets.filter((value) => indexText.includes(value)).length;
  expect(leaked, 'number of .env secret values found in data/index.json').toBe(0);
});

test('index metadata records the model and the source project commit', () => {
  expect(store.meta.model.id).toBe('Xenova/all-MiniLM-L6-v2');
  expect(store.meta.source.contentHash).toMatch(/^[0-9a-f]{64}$/);
  const head = execFileSync('git', ['-C', config.sourceRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  expect(store.meta.source.commit).toBe(head);
});
