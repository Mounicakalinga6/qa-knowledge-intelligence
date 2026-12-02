// @ts-check
import { embed } from '../embeddings/embedder.js';
import { CAVEAT, toEvidence } from './context.js';
import { MAX_K } from './searchKnowledge.js';

/** @typedef {import('./context.js').RetrievalContext} Ctx */
/** @typedef {import('../store/jsonVectorStore.js').Entry} Entry */

/** @param {number[]} a @param {number[]} b */
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Best score of a query vector against any of an entry's vectors. @param {number[]} q @param {Entry} e */
const bestScore = (q, e) => Math.max(...e.vectors.map((v) => dot(q, v)));

/** @param {number | undefined} k @param {number} fallback */
const clampK = (k, fallback) => Math.min(Math.max(1, k ?? fallback), MAX_K);

/** @param {number[]} v */
function normalize(v) {
  const n = Math.sqrt(dot(v, v));
  return n ? v.map((x) => x / n) : v;
}

// ---------------------------------------------------------------- analyze_requirement

/** Types reported for a new requirement, in the order a reader needs them. */
const ANALYZE_TYPES = ['test', 'requirement', 'page', 'schema', 'locator', 'plan', 'bug', 'history', 'config'];

/**
 * Existing knowledge related to a new requirement, grouped by type: up to `perType`
 * results per type, each above the relevance threshold. `results` lists the same
 * evidence across all types, best first.
 * @param {Ctx} ctx
 * @param {{ text: string, perType?: number }} input
 */
export async function analyzeRequirement(ctx, { text, perType = 3 }) {
  const [q] = await embed([text]);
  /** @type {Record<string, ReturnType<typeof toEvidence>[]>} */
  const groups = {};
  const all = [];
  for (const type of ANALYZE_TYPES) {
    const hits = ctx.store.search(q, { k: clampK(perType, 3), types: [type], minScore: ctx.thresholds.relevance });
    if (hits.length) groups[type] = hits.map(toEvidence);
    all.push(...hits);
  }
  all.sort((a, b) => b.score - a.score);
  return {
    status: all.length ? 'ok' : 'no_relevant_evidence',
    requirement: text,
    groups,
    results: all.map(toEvidence),
    caveat: CAVEAT,
  };
}

// ---------------------------------------------------------------- find_coverage_gaps

const REQ_ID = /^(FIXTURE-)?REQ-[A-Z0-9-]+$/i;

/**
 * The requirement points to check: an indexed requirement by exact id, every requirement
 * whose id starts with a given prefix, or the bullet lines of free text.
 * @param {Ctx} ctx
 * @param {string} input
 * @returns {{ id: string, text: string, entry?: Entry }[] | null}  null for an unknown id
 */
function requirementPoints(ctx, input) {
  const trimmed = input.trim();
  if (REQ_ID.test(trimmed)) {
    const reqs = ctx.store.entries().filter((e) => e.chunk.type === 'requirement');
    const id = trimmed.toUpperCase();
    const exact = reqs.filter((e) => e.chunk.noteId?.toUpperCase() === id);
    const byPrefix = reqs.filter((e) => e.chunk.noteId?.toUpperCase().startsWith(`${id}-`));
    const found = exact.length ? exact : byPrefix;
    return found.length ? found.map((e) => ({ id: /** @type {string} */ (e.chunk.noteId), text: e.chunk.text, entry: e })) : null;
  }
  const bullets = trimmed
    .split(/\r?\n/)
    .map((l) => /^\s*(?:[-*]|\d+[.)])\s+(.*\S)/.exec(l)?.[1])
    .filter(Boolean);
  const points = bullets.length ? /** @type {string[]} */ (bullets) : [trimmed];
  return points.map((text, i) => ({ id: `P${i + 1}`, text }));
}

/**
 * For each requirement point: the tests that best match it, and a status.
 *   uncovered: no test is similar enough (below coverage.weak).
 *   weak:      the best test is similar, but another indexed requirement matches that
 *              same test more strongly, so the test most likely verifies that one instead
 *              (or the score is between coverage.weak and coverage.covered).
 *   covered:   otherwise.
 * This is topical similarity, not proof that an assertion checks the point: the status
 * comes with the matching tests so a person can check the assertions.
 * @param {Ctx} ctx
 * @param {{ requirement: string, k?: number }} input
 */
export async function findCoverageGaps(ctx, { requirement, k = 3 }) {
  const points = requirementPoints(ctx, requirement);
  if (!points) {
    return { status: 'unknown_requirement', requirement, points: [], caveat: `No requirement with id ${requirement} is indexed.` };
  }
  const toEmbed = points.filter((p) => !p.entry);
  const embedded = await embed(toEmbed.map((p) => p.text));
  const vectorOf = new Map(toEmbed.map((p, i) => [p, embedded[i]]));

  const tests = ctx.store.entries().filter((e) => e.chunk.type === 'test');
  const reqs = ctx.store.entries().filter((e) => e.chunk.type === 'requirement');
  const { covered, weak } = ctx.thresholds.coverage;

  const results = points.map((p) => {
    // An indexed requirement's first vector is its full text.
    const q = p.entry ? p.entry.vectors[0] : normalize(/** @type {number[]} */ (vectorOf.get(p)));
    const ranked = tests
      .map((e) => ({ chunk: e.chunk, entry: e, score: bestScore(q, e) }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const matches = ranked.slice(0, clampK(k, 3)).filter((h) => h.score >= weak).map(toEvidence);

    if (!best || best.score < weak) {
      return { id: p.id, text: p.text, status: 'uncovered', bestScore: best ? round(best.score) : null, tests: [] };
    }
    const competitor = reqs
      .filter((r) => r.chunk.noteId !== p.id)
      .map((r) => ({ id: r.chunk.noteId, score: bestScore(r.vectors[0], best.entry) }))
      .sort((a, b) => b.score - a.score)[0];
    const outcompeted = competitor && competitor.score > best.score;
    const status = outcompeted || best.score < covered ? 'weak' : 'covered';
    return {
      id: p.id,
      text: p.text,
      status,
      bestScore: round(best.score),
      ...(outcompeted ? { reason: `The best matching test matches ${competitor.id} more closely (${round(competitor.score)}).` } : {}),
      tests: matches,
    };
  });

  const summary = { covered: 0, weak: 0, uncovered: 0 };
  for (const r of results) summary[/** @type {'covered'|'weak'|'uncovered'} */ (r.status)]++;
  return {
    status: 'ok',
    requirement,
    summary,
    points: results,
    caveat: `${CAVEAT} Coverage status is based on similarity between the requirement and whole tests, not on reading assertions.`,
  };
}

/** @param {number} x */
const round = (x) => Math.round(x * 1000) / 1000;

// ---------------------------------------------------------------- find_duplicate_tests

/** @type {WeakMap<object, { entry: Entry, vector: number[] }[]>} */
const behaviourCache = new WeakMap();

/**
 * Each test's behaviour fingerprint (title, steps, checks, values, no file or describe
 * names), embedded once per store.
 * @param {Ctx} ctx
 */
async function behaviourVectors(ctx) {
  const cached = behaviourCache.get(ctx.store);
  if (cached) return cached;
  const tests = ctx.store.entries().filter((e) => e.chunk.type === 'test');
  const vectors = await embed(tests.map((e) => e.chunk.meta?.behaviour ?? e.chunk.text));
  const result = tests.map((entry, i) => ({ entry, vector: normalize(vectors[i]) }));
  behaviourCache.set(ctx.store, result);
  return result;
}

/**
 * With `text`: existing tests that look like the proposed scenario (relevance threshold).
 * Without: near-duplicate pairs across the whole suite, most similar first, compared by
 * behaviour fingerprint and kept only at or above the duplicate threshold.
 * @param {Ctx} ctx
 * @param {{ text?: string, k?: number }} input
 */
export async function findDuplicateTests(ctx, { text, k = 10 } = {}) {
  const limit = clampK(k, 10);

  if (text && text.trim()) {
    // A proposed scenario is plain English, so it is matched like a search over tests
    // (multi-view, relevance threshold). The duplicate threshold applies only to
    // test-vs-test fingerprints, whose scores sit on a different scale.
    const [q] = await embed([text]);
    const hits = ctx.store.search(q, { k: limit, types: ['test'], minScore: ctx.thresholds.relevance });
    return {
      status: hits.length ? 'ok' : 'no_relevant_evidence',
      mode: 'proposed',
      scenario: text,
      results: hits.map(toEvidence),
      caveat: CAVEAT,
    };
  }

  const tests = await behaviourVectors(ctx);
  const threshold = ctx.thresholds.duplicate;
  const pairs = [];
  for (let i = 0; i < tests.length; i++) {
    for (let j = i + 1; j < tests.length; j++) {
      const score = dot(tests[i].vector, tests[j].vector);
      if (score >= threshold) pairs.push({ score, a: tests[i].entry.chunk, b: tests[j].entry.chunk });
    }
  }
  pairs.sort((x, y) => y.score - x.score);
  return {
    status: pairs.length ? 'ok' : 'no_relevant_evidence',
    mode: 'scan',
    pairs: pairs.slice(0, limit).map((p) => ({
      score: round(p.score),
      a: toEvidence({ chunk: p.a, score: p.score }),
      b: toEvidence({ chunk: p.b, score: p.score }),
    })),
    totalPairsAboveThreshold: pairs.length,
    caveat: `${CAVEAT} Similar tests may check different details; compare their assertions before deleting either.`,
  };
}

// ---------------------------------------------------------------- find_related_bugs

/**
 * Bug and observation notes plus recorded CI failures related to a symptom.
 * @param {Ctx} ctx
 * @param {{ query: string, k?: number }} input
 */
export async function findRelatedBugs(ctx, { query, k = 5 }) {
  const [q] = await embed([query]);
  const hits = ctx.store.search(q, { k: clampK(k, 5), types: ['bug', 'history'], minScore: ctx.thresholds.relevance });
  return {
    status: hits.length ? 'ok' : 'no_relevant_evidence',
    query,
    results: hits.map(toEvidence),
    caveat: CAVEAT,
  };
}
