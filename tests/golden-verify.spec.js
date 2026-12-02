// @ts-check
// Catches drift: if the source project changes so a golden answer's file, line range or
// key text no longer exists, this fails instead of silently scoring against stale answers.
import { test, expect } from '@playwright/test';
import { loadGolden, splitOf, isNoAnswer } from '../src/eval/golden.js';
import { citedLines } from './helpers.js';

const questions = loadGolden();
const TOOLS = ['search_knowledge', 'analyze_requirement', 'find_coverage_gaps', 'find_duplicate_tests', 'find_related_bugs'];

test('every expected answer exists at its cited lines and contains its key text', () => {
  for (const q of questions) {
    const items = [...(q.expected ?? []), ...(q.expectedPairs ?? []).flat()];
    for (const e of items) {
      const lines = citedLines(e.file, e.startLine, e.endLine);
      expect.soft(lines, `${q.id}: ${e.file} must exist`).not.toBeNull();
      expect.soft(lines ?? '', `${q.id}: ${e.file}:${e.startLine}-${e.endLine} must contain "${e.mustContain}"`).toContain(e.mustContain);
    }
  }
});

test('ids are unique, every tool is covered, and statuses are valid', () => {
  expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
  expect(new Set(questions.map((q) => q.tool))).toEqual(new Set(TOOLS));
  for (const q of questions) {
    if (q.expectedStatus) expect(['covered', 'weak', 'uncovered', 'no_relevant_evidence']).toContain(q.expectedStatus);
    if (!isNoAnswer(q) && q.expectedStatus !== 'uncovered') {
      expect((q.expected?.length ?? 0) + (q.expectedPairs?.length ?? 0), `${q.id} needs an expected answer`).toBeGreaterThan(0);
    }
  }
});

test('at least 5 no-answer questions, and both halves of the fixed split have some', () => {
  const noAnswer = questions.filter(isNoAnswer);
  expect(noAnswer.length).toBeGreaterThanOrEqual(5);
  expect(noAnswer.filter((q) => splitOf(q.id) === 'calibration').length).toBeGreaterThanOrEqual(2);
  expect(noAnswer.filter((q) => splitOf(q.id) === 'evaluation').length).toBeGreaterThanOrEqual(2);
});
