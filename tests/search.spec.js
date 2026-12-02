// @ts-check
import { test, expect } from '@playwright/test';
import { searchKnowledge, MAX_K } from '../src/retrieval/searchKnowledge.js';
import { loadGolden } from '../src/eval/golden.js';
import { realCtx, evidenceProblem } from './helpers.js';

test('evidence integrity: every returned snippet is exactly the cited lines on disk', async () => {
  const ctx = realCtx();
  for (const q of loadGolden().filter((g) => g.tool === 'search_knowledge')) {
    const result = await searchKnowledge(ctx, { query: q.question, k: 10 });
    for (const r of result.results) {
      expect.soft(evidenceProblem(r), `${q.id} → ${r.source}:${r.startLine}`).toBeNull();
    }
  }
});

test('results are above the relevance threshold, best first, and carry a caveat', async () => {
  const ctx = realCtx();
  const result = await searchKnowledge(ctx, { query: 'unknown employee id returns which status code', k: 10 });
  expect(result.status).toBe('ok');
  expect(result.caveat).toMatch(/evidence, not proof/);
  const scores = result.results.map((r) => r.score);
  expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  for (const r of result.results) {
    expect(r.score).toBeGreaterThanOrEqual(Math.floor(ctx.thresholds.relevance * 1000) / 1000);
    expect(r).toEqual(expect.objectContaining({ type: expect.any(String), source: expect.any(String), snippet: expect.any(String) }));
  }
});

test('the type filter is respected and k is capped', async () => {
  const ctx = realCtx();
  const pages = await searchKnowledge(ctx, { query: 'navigate to the employee list', type: 'page', k: 50 });
  expect(pages.results.length).toBeLessThanOrEqual(MAX_K);
  expect(pages.results.every((r) => r.type === 'page')).toBe(true);
});

test('nothing relevant gives an explicit status, never padded results', async () => {
  const result = await searchKnowledge(realCtx(), { query: 'quarterly revenue forecast for the marketing department', k: 5 });
  expect(result.status).toBe('no_relevant_evidence');
  expect(result.results).toEqual([]);
});
