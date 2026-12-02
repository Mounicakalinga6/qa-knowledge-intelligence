// @ts-check
// Threshold-free view of retrieval, used for calibration and for before/after comparisons:
// for each question, the top score and the rank and score of its first correct answer
// across the whole index (no k limit, no threshold).
import { embed } from '../embeddings/embedder.js';
import { firstHitRank, isNoAnswer, splitOf } from './golden.js';

/** Knowledge types each ranking tool searches. undefined = all types. */
export const TOOL_TYPES = /** @type {Record<string, string[] | undefined>} */ ({
  search_knowledge: undefined,
  analyze_requirement: undefined,
  find_related_bugs: ['bug', 'history'],
});

/**
 * @param {import('../store/jsonVectorStore.js').VectorStore} store
 * @param {import('./golden.js').GoldenQuestion[]} questions
 */
export async function rawScores(store, questions) {
  const ranked = questions.filter((q) => q.tool in TOOL_TYPES);
  const vectors = await embed(ranked.map((q) => q.question));
  return ranked.map((q, i) => {
    const hits = store.search(vectors[i], { k: store.size, types: TOOL_TYPES[q.tool] });
    const results = hits.map((h) => ({ source: h.chunk.source, startLine: h.chunk.startLine, endLine: h.chunk.endLine }));
    const rank = isNoAnswer(q) ? 0 : firstHitRank(results, q.expected ?? []);
    return {
      id: q.id,
      split: splitOf(q.id),
      tool: q.tool,
      noAnswer: isNoAnswer(q),
      topScore: hits[0]?.score ?? 0,
      rank,
      hitScore: rank ? hits[rank - 1].score : null,
    };
  });
}
