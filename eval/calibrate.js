// @ts-check
// node eval/calibrate.js: chooses the relevance threshold from the CALIBRATION half only.
//
// For a threshold t, a calibration question is handled correctly when:
//   answerable: its first correct answer is in the top 3 AND scores >= t (so it is returned);
//   no-answer:  the best score is < t (so the tool says "no_relevant_evidence").
// The chosen t maximizes the number handled correctly; among ties, the middle of the
// widest best interval, so the threshold is not glued to one question's score.
import fs from 'node:fs';
import { REAL_INDEX_PATH } from '../src/config.js';
import { JsonVectorStore } from '../src/store/jsonVectorStore.js';
import { loadGolden, splitOf } from '../src/eval/golden.js';
import { embed, cosine } from '../src/embeddings/embedder.js';
import { rawScores } from '../src/eval/rawScores.js';
import { THRESHOLDS_PATH } from '../src/retrieval/context.js';

const rows = (await rawScores(JsonVectorStore.load(REAL_INDEX_PATH), loadGolden())).filter((r) => r.split === 'calibration');

/** @param {number} t */
const correctAt = (t) =>
  rows.filter((r) => (r.noAnswer ? r.topScore < t : r.rank >= 1 && r.rank <= 3 && (r.hitScore ?? 0) >= t)).length;

/** @type {{ t: number, correct: number }[]} */
const grid = [];
for (let t = 0.1; t <= 0.8001; t += 0.005) grid.push({ t: Math.round(t * 1000) / 1000, correct: correctAt(t) });
const best = Math.max(...grid.map((g) => g.correct));

// Widest run of consecutive grid points that reach the best score.
let run = { from: 0, to: -1 };
for (let i = 0; i < grid.length; i++) {
  if (grid[i].correct !== best) continue;
  let j = i;
  while (j + 1 < grid.length && grid[j + 1].correct === best) j++;
  if (j - i > run.to - run.from) run = { from: i, to: j };
  i = j;
}
const relevance = Math.round(((grid[run.from].t + grid[run.to].t) / 2) * 1000) / 1000;

const thresholds = JSON.parse(fs.readFileSync(THRESHOLDS_PATH, 'utf8'));
thresholds.relevance = relevance;
thresholds.relevanceCalibration = {
  method: 'maximize calibration questions handled correctly (answerable: correct answer in top 3 and >= t; no-answer: best score < t)',
  questions: rows.length,
  handledCorrectly: best,
  bestInterval: [grid[run.from].t, grid[run.to].t],
  misses: rows
    .filter((r) => !(r.noAnswer ? r.topScore < relevance : r.rank >= 1 && r.rank <= 3 && (r.hitScore ?? 0) >= relevance))
    .map((r) => r.id),
  at: new Date().toISOString(),
};
delete thresholds.calibration;

// Duplicate threshold: the highest value that still returns every expected duplicate pair
// from the calibration half (rounded down to 0.005). Pairs are compared by each test's
// behaviour fingerprint, exactly as find_duplicate_tests does.
const store = JsonVectorStore.load(REAL_INDEX_PATH);
const tests = store.entries().filter((e) => e.chunk.type === 'test');
const behaviour = await embed(tests.map((e) => e.chunk.meta?.behaviour ?? e.chunk.text));
const findTest = (/** @type {any} */ exp) =>
  tests.findIndex((e) => e.chunk.source === exp.file && e.chunk.startLine <= exp.endLine && e.chunk.endLine >= exp.startLine);
const pairScores = loadGolden()
  .filter((q) => q.tool === 'find_duplicate_tests' && splitOf(q.id) === 'calibration')
  .flatMap((q) => (q.expectedPairs ?? []).map(([a, b]) => cosine(behaviour[findTest(a)], behaviour[findTest(b)])));
if (pairScores.length) {
  thresholds.duplicate = Math.floor(Math.min(...pairScores) * 200) / 200;
  thresholds.duplicateCalibration = {
    method: 'highest threshold (rounded down to 0.005) that still returns every expected duplicate pair in the calibration half',
    pairScores: pairScores.map((x) => Math.round(x * 1000) / 1000),
  };
}

// Coverage: below the relevance threshold a test is not evidence at all, so that is the
// uncovered boundary; "weak" comes from requirement competition, not from a second tuned band.
thresholds.coverage = { covered: relevance, weak: relevance };
thresholds.coverageNote = 'covered and weak both equal relevance: weak is decided by requirement competition (see findCoverageGaps).';
fs.writeFileSync(THRESHOLDS_PATH, `${JSON.stringify(thresholds, null, 2)}\n`);

for (const r of rows) console.log(`${r.id} ${r.noAnswer ? 'no-answer top' : `rank ${r.rank} hit`} ${(r.noAnswer ? r.topScore : r.hitScore ?? 0).toFixed(3)}`);
console.log(`duplicate = ${thresholds.duplicate}, coverage = ${JSON.stringify(thresholds.coverage)}`);
console.log(`relevance = ${relevance} (${best}/${rows.length} calibration questions handled; best interval ${grid[run.from].t}-${grid[run.to].t})`);
