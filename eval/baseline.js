// @ts-check
// node eval/baseline.js [label]: threshold-free ranking metrics for the current index,
// printed and appended to reports/metrics-history.jsonl so changes are compared on the record.
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../src/config.js';
import { JsonVectorStore } from '../src/store/jsonVectorStore.js';
import { REAL_INDEX_PATH } from '../src/config.js';
import { loadGolden, rankMetrics } from '../src/eval/golden.js';
import { rawScores } from '../src/eval/rawScores.js';

const label = process.argv[2] ?? 'unlabelled';
const store = JsonVectorStore.load(REAL_INDEX_PATH);
const rows = await rawScores(store, loadGolden());

/** @type {Record<string, any>} */
const summary = { label, at: new Date().toISOString(), index: store.meta.source?.contentHash?.slice(0, 12) };
for (const split of ['calibration', 'evaluation']) {
  const answerable = rows.filter((r) => r.split === split && !r.noAnswer);
  const noAnswer = rows.filter((r) => r.split === split && r.noAnswer);
  summary[split] = {
    ...rankMetrics(answerable.map((r) => r.rank)),
    minHitScore: Math.min(...answerable.map((r) => r.hitScore ?? 0)),
    maxNoAnswerTop: Math.max(...noAnswer.map((r) => r.topScore)),
  };
}
for (const r of rows) {
  console.log(`${r.id} ${r.split.slice(0, 4)} ${r.tool.padEnd(19)} top ${r.topScore.toFixed(3)} ${r.noAnswer ? 'no-answer' : `rank ${r.rank} score ${r.hitScore?.toFixed(3)}`}`);
}
console.log(JSON.stringify(summary, null, 2));
fs.mkdirSync(path.join(PROJECT_ROOT, 'reports'), { recursive: true });
fs.appendFileSync(path.join(PROJECT_ROOT, 'reports', 'metrics-history.jsonl'), `${JSON.stringify(summary)}\n`);
