// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config.js';

export const GOLDEN_PATH = path.join(PROJECT_ROOT, 'eval', 'golden-questions.json');

/**
 * @typedef {{ file: string, startLine: number, endLine: number, mustContain: string }} ExpectedEvidence
 * @typedef {Object} GoldenQuestion
 * @property {string} id
 * @property {'search_knowledge'|'analyze_requirement'|'find_coverage_gaps'|'find_duplicate_tests'|'find_related_bugs'} tool
 * @property {string} question
 * @property {ExpectedEvidence[]} [expected]
 * @property {ExpectedEvidence[][]} [expectedPairs]
 * @property {string} [expectedStatus]
 */

/** @returns {GoldenQuestion[]} */
export function loadGolden(file = GOLDEN_PATH) {
  return JSON.parse(fs.readFileSync(file, 'utf8')).questions;
}

/** Fixed split: odd ids calibrate thresholds, even ids measure quality. @param {string} id */
export function splitOf(id) {
  return Number(id.replace(/\D/g, '')) % 2 === 1 ? 'calibration' : 'evaluation';
}

/** True for a question whose correct answer is "nothing relevant". @param {GoldenQuestion} q */
export const isNoAnswer = (q) => q.expectedStatus === 'no_relevant_evidence';

/**
 * A result matches an expected answer when it is from the same file and the line ranges overlap.
 * @param {{ source: string, startLine: number, endLine: number }} result
 * @param {ExpectedEvidence} expected
 */
export function matches(result, expected) {
  return result.source === expected.file && result.startLine <= expected.endLine && result.endLine >= expected.startLine;
}

/**
 * 1-based rank of the first result matching any expected answer, or 0 if none does.
 * @param {{ source: string, startLine: number, endLine: number }[]} results
 * @param {ExpectedEvidence[]} expected
 */
export function firstHitRank(results, expected) {
  const i = results.findIndex((r) => expected.some((e) => matches(r, e)));
  return i + 1;
}

/**
 * hit@1/3/5 and MRR over ranks (0 = miss).
 * @param {number[]} ranks
 */
export function rankMetrics(ranks) {
  const n = ranks.length || 1;
  const at = (/** @type {number} */ k) => ranks.filter((r) => r > 0 && r <= k).length / n;
  return {
    n: ranks.length,
    hitAt1: at(1),
    hitAt3: at(3),
    hitAt5: at(5),
    mrr: ranks.reduce((s, r) => s + (r > 0 ? 1 / r : 0), 0) / n,
  };
}
