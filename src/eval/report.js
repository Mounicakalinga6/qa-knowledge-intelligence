// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config.js';

/** The agreed quality targets, measured on the evaluation half only. Change only with approval. */
export const TARGETS = Object.freeze({ evidenceIntegrity: 1, hitAt3: 0.8, noAnswerCorrect: 0.8 });

/** @param {number | null} x */
const pct = (x) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
/** @param {number} x */
const num = (x) => x.toFixed(3);

/**
 * Writes reports/retrieval-quality.md.
 * @param {{
 *   rows: import('./evaluate.js').Row[],
 *   summaries: Record<'calibration' | 'evaluation', ReturnType<typeof import('./evaluate.js').summarize>>,
 *   integrity: { checked: number, failed: string[] },
 *   thresholds: Record<string, any>,
 *   indexMeta: Record<string, any>,
 * }} data
 */
export function writeQualityReport({ rows, summaries, integrity, thresholds, indexMeta }) {
  const ev = summaries.evaluation;
  const cal = summaries.calibration;
  const integrityRate = integrity.checked ? (integrity.checked - integrity.failed.length) / integrity.checked : 1;
  const target = (/** @type {boolean} */ ok) => (ok ? 'met' : '**NOT met**');

  const historyFile = path.join(PROJECT_ROOT, 'reports', 'metrics-history.jsonl');
  const history = fs.existsSync(historyFile)
    ? fs.readFileSync(historyFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];

  const lines = [
    '# Retrieval quality report',
    '',
    `Generated ${new Date().toISOString()} by tests/quality.spec.js. Index: ${indexMeta.chunks} chunks, ${indexMeta.vectors} vectors,`,
    `source commit ${indexMeta.source?.commit?.slice(0, 7) ?? 'n/a'}, model ${indexMeta.model?.id} @ ${indexMeta.model?.revision?.slice(0, 7)}.`,
    '',
    'Every golden question is run through its real tool, with thresholds and k applied, so these are the results a client sees.',
    'Thresholds were calibrated on the calibration half (odd ids) only. The targets are measured on the evaluation half (even ids).',
    '',
    '## Targets (evaluation half)',
    '',
    '| Target | Required | Result | Status |',
    '|---|---|---|---|',
    `| Evidence integrity (all evidence, both halves) | 100% | ${pct(integrityRate)} of ${integrity.checked} items | ${target(integrityRate >= TARGETS.evidenceIntegrity)} |`,
    `| hit@3, ranked questions | >= ${TARGETS.hitAt3} | ${num(ev.ranked.hitAt3)} (n=${ev.ranked.n}) | ${target(ev.ranked.hitAt3 >= TARGETS.hitAt3)} |`,
    `| No-answer correctness | >= ${pct(TARGETS.noAnswerCorrect)} | ${pct(ev.noAnswerCorrect)} (n=${ev.noAnswerN}) | ${target((ev.noAnswerCorrect ?? 0) >= TARGETS.noAnswerCorrect)} |`,
    '',
    '## All metrics',
    '',
    '| Metric | Calibration half | Evaluation half |',
    '|---|---|---|',
    `| Ranked questions (search, analyze, bugs, proposed duplicates) | ${cal.ranked.n} | ${ev.ranked.n} |`,
    `| hit@1 | ${num(cal.ranked.hitAt1)} | ${num(ev.ranked.hitAt1)} |`,
    `| hit@3 | ${num(cal.ranked.hitAt3)} | ${num(ev.ranked.hitAt3)} |`,
    `| hit@5 | ${num(cal.ranked.hitAt5)} | ${num(ev.ranked.hitAt5)} |`,
    `| MRR | ${num(cal.ranked.mrr)} | ${num(ev.ranked.mrr)} |`,
    `| No-answer correctness | ${pct(cal.noAnswerCorrect)} (n=${cal.noAnswerN}) | ${pct(ev.noAnswerCorrect)} (n=${ev.noAnswerN}) |`,
    `| Coverage status correct | ${pct(cal.coverageCorrect)} (n=${cal.coverageN}) | ${pct(ev.coverageCorrect)} (n=${ev.coverageN}) |`,
    `| Duplicate scan finds the expected pair | ${pct(cal.scanCorrect)} (n=${cal.scanN}) | ${pct(ev.scanCorrect)} (n=${ev.scanN}) |`,
    '',
    'hit@k counts the first correct result within the top k of the tool output (at most 5, all above the relevance threshold).',
    'A result is correct when it comes from an expected file and its line range overlaps an expected range.',
    '',
    '## Per question',
    '',
    '| Id | Half | Tool | Result | Detail |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.split} | ${r.tool} | ${r.correct ? 'correct' : '**miss**'} | ${r.detail.replace(/\|/g, '\\|')} |`),
    '',
    '## Thresholds (config/thresholds.json)',
    '',
    `- relevance: ${thresholds.relevance} (best calibration interval ${thresholds.relevanceCalibration?.bestInterval?.join('-')}; ` +
      `${thresholds.relevanceCalibration?.handledCorrectly}/${thresholds.relevanceCalibration?.questions} calibration questions handled)`,
    `- duplicate: ${thresholds.duplicate} (${thresholds.duplicateCalibration?.method ?? ''})`,
    `- coverage: covered ${thresholds.coverage?.covered}, weak ${thresholds.coverage?.weak}. ${thresholds.coverageNote ?? ''}`,
    '',
    '## Change history (threshold-free ranking, from reports/metrics-history.jsonl)',
    '',
    '| Change | Calibration hit@3 | Calibration MRR | Evaluation hit@3 | Evaluation MRR |',
    '|---|---|---|---|---|',
    ...history.map((h) => `| ${h.label} | ${num(h.calibration.hitAt3)} | ${num(h.calibration.mrr)} | ${num(h.evaluation.hitAt3)} | ${num(h.evaluation.mrr)} |`),
    '',
    'These rows rank the whole index without a threshold, so they differ from the tool results above.',
    '',
    '## Known misses and limitations',
    '',
    '- **Coverage is similarity, not assertion checking.** A requirement with no test, but close in topic to an existing test, is',
    '  reported "weak" instead of "uncovered" (golden Q14, fixture FIXTURE-REQ-LEND-03). The tool returns the matching tests so a',
    '  person can read their assertions; the status alone is not proof.',
    '- **Some answers score just under the relevance threshold** (for example Q05 and Q06): the correct chunk is found but',
    '  scores below 0.5, so the tool returns nothing rather than risk padding no-answer questions with noise.',
    '- **Grouped analysis can miss a test** when requirement notes and plans outscore it (Q09).',
    '- **Small golden set.** 30 questions; one question moves a half-set metric by 12-20 points. Treat the numbers as a check, not a benchmark.',
    '- **Evaluation half seen during development.** One fix (bug note titles losing their sentence view) was a regression revealed by',
    '  an evaluation question (Q20); the fix restores the rule\'s intended behaviour and is recorded in the change history.',
    '',
  ];
  if (integrity.failed.length) {
    lines.push('## Evidence integrity failures', '', ...integrity.failed.map((f) => `- ${f}`), '');
  }
  fs.mkdirSync(path.join(PROJECT_ROOT, 'reports'), { recursive: true });
  const file = path.join(PROJECT_ROOT, 'reports', 'retrieval-quality.md');
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}
