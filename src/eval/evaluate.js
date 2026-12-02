// @ts-check
// Runs every golden question through its real tool (thresholds and k applied, exactly what a
// client sees) and scores the output.
import { searchKnowledge } from '../retrieval/searchKnowledge.js';
import { analyzeRequirement, findCoverageGaps, findDuplicateTests, findRelatedBugs } from '../retrieval/tools.js';
import { firstHitRank, isNoAnswer, matches, rankMetrics, splitOf } from './golden.js';

/** Tools whose answer is a ranked list judged by hit@k / MRR. */
export const RANKED = new Set(['search_knowledge', 'analyze_requirement', 'find_related_bugs', 'find_duplicate_tests']);

/** Every evidence item anywhere in a tool's output. @param {any} out */
export function evidenceIn(out) {
  return [
    ...(out.results ?? []),
    ...Object.values(out.groups ?? {}).flat(),
    ...(out.points ?? []).flatMap((/** @type {any} */ p) => p.tests ?? []),
    ...(out.pairs ?? []).flatMap((/** @type {any} */ p) => [p.a, p.b]),
  ];
}

/**
 * @param {import('../retrieval/context.js').RetrievalContext} ctx
 * @param {import('./golden.js').GoldenQuestion} q
 */
async function run(ctx, q) {
  switch (q.tool) {
    case 'search_knowledge': return searchKnowledge(ctx, { query: q.question, k: 5 });
    case 'analyze_requirement': return analyzeRequirement(ctx, { text: q.question });
    case 'find_related_bugs': return findRelatedBugs(ctx, { query: q.question, k: 5 });
    case 'find_coverage_gaps': return findCoverageGaps(ctx, { requirement: q.question });
    case 'find_duplicate_tests': return findDuplicateTests(ctx, q.question ? { text: q.question, k: 5 } : { k: 20 });
    default: throw new Error(`Unknown tool ${q.tool}`);
  }
}

/**
 * @typedef {Object} Row
 * @property {string} id
 * @property {'calibration' | 'evaluation'} split
 * @property {string} tool
 * @property {'ranked' | 'no-answer' | 'coverage' | 'scan'} kind
 * @property {number} [rank]          ranked: 1-based rank of the first correct result in the output, 0 = miss
 * @property {boolean} correct
 * @property {string} detail
 * @property {any[]} evidence
 */

/**
 * @param {import('../retrieval/context.js').RetrievalContext} ctx
 * @param {import('./golden.js').GoldenQuestion[]} questions
 * @returns {Promise<Row[]>}
 */
export async function evaluate(ctx, questions) {
  /** @type {Row[]} */
  const rows = [];
  for (const q of questions) {
    const out = await run(ctx, q);
    const base = { id: q.id, split: splitOf(q.id), tool: q.tool, evidence: evidenceIn(out) };

    if (isNoAnswer(q)) {
      const correct = out.status === 'no_relevant_evidence';
      rows.push({ ...base, kind: 'no-answer', correct, detail: correct ? 'no_relevant_evidence' : `returned ${out.results?.length ?? 0} result(s), top ${out.results?.[0]?.score}` });
    } else if (q.tool === 'find_coverage_gaps') {
      const point = out.points?.[0];
      const statusOk = point?.status === q.expectedStatus;
      const needsTest = q.expectedStatus !== 'uncovered';
      const testOk = !needsTest || (point?.tests ?? []).some((/** @type {any} */ t) => (q.expected ?? []).some((e) => matches(t, e)));
      rows.push({
        ...base,
        kind: 'coverage',
        correct: Boolean(statusOk && testOk),
        detail: `expected ${q.expectedStatus}, got ${point?.status ?? out.status}${needsTest && !testOk ? ', expected test not listed' : ''}${point?.reason ? ` (${point.reason})` : ''}`,
      });
    } else if (q.tool === 'find_duplicate_tests' && q.expectedPairs) {
      const pairs = out.pairs ?? [];
      const ranks = q.expectedPairs.map(([a, b]) => {
        const i = pairs.findIndex((/** @type {any} */ p) => (matches(p.a, a) && matches(p.b, b)) || (matches(p.a, b) && matches(p.b, a)));
        return i + 1;
      });
      const rank = Math.min(...ranks.map((r) => (r === 0 ? Infinity : r)));
      rows.push({
        ...base,
        kind: 'scan',
        rank: Number.isFinite(rank) ? rank : 0,
        correct: ranks.every((r) => r > 0),
        detail: ranks.every((r) => r > 0) ? `expected pair returned at rank ${rank} of ${pairs.length}` : 'expected pair not returned',
      });
    } else {
      const results = q.tool === 'analyze_requirement' ? out.results : out.results ?? [];
      const rank = firstHitRank(results.slice(0, 5), q.expected ?? []);
      rows.push({ ...base, kind: 'ranked', rank, correct: rank > 0 && rank <= 3, detail: rank ? `first correct answer at rank ${rank}` : 'no correct answer in the top 5' });
    }
  }
  return rows;
}

/**
 * Metrics for one half of the golden set.
 * @param {Row[]} rows
 */
export function summarize(rows) {
  const ranked = rows.filter((r) => r.kind === 'ranked');
  const noAnswer = rows.filter((r) => r.kind === 'no-answer');
  const coverage = rows.filter((r) => r.kind === 'coverage');
  const scan = rows.filter((r) => r.kind === 'scan');
  /** @param {Row[]} list */
  const rate = (list) => (list.length ? list.filter((r) => r.correct).length / list.length : null);
  return {
    ranked: rankMetrics(ranked.map((r) => r.rank ?? 0)),
    noAnswerCorrect: rate(noAnswer),
    noAnswerN: noAnswer.length,
    coverageCorrect: rate(coverage),
    coverageN: coverage.length,
    scanCorrect: rate(scan),
    scanN: scan.length,
  };
}
