// @ts-check
// Algorithm checks on synthetic fixtures with planted answers (fictional library app).
// The fixture index is built in a temp folder and never touches data/index.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { PROJECT_ROOT } from '../src/config.js';
import { buildIndex } from '../src/ingest/ingest.js';
import { JsonVectorStore } from '../src/store/jsonVectorStore.js';
import { loadThresholds } from '../src/retrieval/context.js';
import { findCoverageGaps, findDuplicateTests, findRelatedBugs } from '../src/retrieval/tools.js';
import { evidenceProblem } from './helpers.js';

const FIXTURE_ROOT = path.join(PROJECT_ROOT, 'test-fixtures', 'library');
const roots = { sourceRoot: FIXTURE_ROOT, localRoot: FIXTURE_ROOT };

/** @type {import('../src/retrieval/context.js').RetrievalContext} */
let ctx;

test.beforeAll(async () => {
  const store = await buildIndex(
    {
      ...roots,
      sources: [{ type: 'test', pattern: 'tests/**/*.spec.js', chunker: 'tests' }],
      localSources: [
        { type: 'requirement', pattern: 'knowledge/requirements/*.md', chunker: 'requirementBullets' },
        { type: 'bug', pattern: 'knowledge/bugs/*.md', chunker: 'noteSections' },
      ],
      exclude: ['**/README.md'],
    },
    { label: 'fixture' }
  );
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-fixture-index-')), 'index.json');
  store.save(file);
  // Thresholds are the ones calibrated on the real golden set: fixtures test the algorithms, not tune them.
  ctx = { store: JsonVectorStore.load(file), thresholds: loadThresholds() };
});

test('the fixture index holds only fixture content', () => {
  const chunks = ctx.store.entries().map((e) => e.chunk);
  expect(chunks.filter((c) => c.type === 'test')).toHaveLength(6);
  expect(chunks.filter((c) => c.type === 'requirement').map((c) => c.noteId)).toEqual([
    'FIXTURE-REQ-LEND-01', 'FIXTURE-REQ-LEND-02', 'FIXTURE-REQ-LEND-03', 'FIXTURE-REQ-LEND-04', 'FIXTURE-REQ-LEND-05',
  ]);
  for (const c of chunks) expect(c.snippet + c.title).toMatch(/FIXTURE/);
});

test('duplicates: the planted pair is found, ranked first, with both sides as evidence', async () => {
  const out = await findDuplicateTests(ctx, { k: 20 });
  expect(out.status).toBe('ok');
  const [top] = out.pairs;
  expect([top.a.title, top.b.title].sort()).toEqual([
    'FIXTURE borrowing a book decreases the available copy count',
    'FIXTURE checking out a book lowers the number of available copies',
  ]);
  for (const side of [top.a, top.b]) expect(evidenceProblem(side, roots)).toBeNull();
});

test('duplicates: a proposed scenario finds the existing planted tests first', async () => {
  const out = await findDuplicateTests(ctx, { text: 'Proposed test: when a member checks out a book, the available copies go down by one' });
  expect(out.status).toBe('ok');
  expect(out.results[0].title).toMatch(/borrowing a book decreases|checking out a book lowers/);
});

/** @returns {Promise<Record<string, string>>} */
async function lendingStatuses() {
  const out = await findCoverageGaps(ctx, { requirement: 'FIXTURE-REQ-LEND' });
  return Object.fromEntries(out.points.map((/** @type {any} */ p) => [p.id, p.status]));
}

test('coverage: requirements that have a test are never reported uncovered', async () => {
  const status = await lendingStatuses();
  for (const id of ['FIXTURE-REQ-LEND-01', 'FIXTURE-REQ-LEND-02', 'FIXTURE-REQ-LEND-04']) {
    expect.soft(status[id], `${id} has a test`).not.toBe('uncovered');
  }
});

// Known limitation (see reports/retrieval-quality.md): a requirement with no test, but whose
// topic is close to an existing test, is reported "weak" instead of "uncovered". This test is
// kept as written so the limitation stays visible; it is not weakened to pass.
test('coverage: planted gaps are reported uncovered', async () => {
  const status = await lendingStatuses();
  expect.soft(status['FIXTURE-REQ-LEND-03'], 'max-five-books rule has no test').toBe('uncovered');
  expect.soft(status['FIXTURE-REQ-LEND-05'], 'renewal has no test').toBe('uncovered');
});

test('bugs: a symptom finds the planted bug note; an unrelated symptom finds nothing', async () => {
  const hit = await findRelatedBugs(ctx, { query: 'member was charged double the late fee after returning a book on a holiday' });
  expect(hit.results[0]?.id).toBe('FIXTURE-BUG-1');
  const miss = await findRelatedBugs(ctx, { query: 'payment gateway rejects credit cards with a 3-D Secure error' });
  expect(miss.status).toBe('no_relevant_evidence');
});
