// @ts-check
// Full retrieval quality check: every golden question through its real tool, evidence
// integrity on everything returned, targets asserted on the evaluation half only.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { loadGolden } from '../src/eval/golden.js';
import { evaluate, summarize } from '../src/eval/evaluate.js';
import { TARGETS, writeQualityReport } from '../src/eval/report.js';
import { THRESHOLDS_PATH } from '../src/retrieval/context.js';
import { evidenceProblem, realCtx } from './helpers.js';

/** @type {Awaited<ReturnType<typeof evaluate>>} */
let rows;
/** @type {Record<'calibration' | 'evaluation', ReturnType<typeof summarize>>} */
let summaries;
/** @type {{ checked: number, failed: string[] }} */
let integrity;

test.beforeAll(async () => {
  rows = await evaluate(realCtx(), loadGolden());
  summaries = {
    calibration: summarize(rows.filter((r) => r.split === 'calibration')),
    evaluation: summarize(rows.filter((r) => r.split === 'evaluation')),
  };
  const evidence = rows.flatMap((r) => r.evidence.map((e) => ({ id: r.id, e })));
  integrity = {
    checked: evidence.length,
    failed: evidence.map(({ id, e }) => (evidenceProblem(e) ? `${id}: ${evidenceProblem(e)}` : null)).filter((x) => x !== null),
  };
  const file = writeQualityReport({
    rows,
    summaries,
    integrity,
    thresholds: JSON.parse(fs.readFileSync(THRESHOLDS_PATH, 'utf8')),
    indexMeta: realCtx().store.meta,
  });
  test.info().annotations.push({ type: 'report', description: file });
});

test('evidence integrity: 100% of returned evidence matches the cited lines on disk', () => {
  expect(integrity.checked).toBeGreaterThan(0);
  expect(integrity.failed).toEqual([]);
});

test(`hit@3 on the evaluation half is at least ${TARGETS.hitAt3}`, () => {
  const misses = rows.filter((r) => r.split === 'evaluation' && r.kind === 'ranked' && !r.correct).map((r) => `${r.id}: ${r.detail}`);
  expect(summaries.evaluation.ranked.hitAt3, `misses: ${misses.join('; ')}`).toBeGreaterThanOrEqual(TARGETS.hitAt3);
});

test(`no-answer correctness on the evaluation half is at least ${TARGETS.noAnswerCorrect * 100}%`, () => {
  expect(summaries.evaluation.noAnswerCorrect ?? 0).toBeGreaterThanOrEqual(TARGETS.noAnswerCorrect);
});

test('the duplicate scan returns the expected pair from the golden set', () => {
  for (const r of rows.filter((x) => x.kind === 'scan')) expect.soft(r.correct, `${r.id}: ${r.detail}`).toBe(true);
});
