// @ts-check
import { embed } from '../embeddings/embedder.js';
import { CAVEAT, toEvidence } from './context.js';

export const MAX_K = 20;

/**
 * Finds the knowledge chunks most similar to a question. Results below the
 * relevance threshold are dropped, never padded in to reach k.
 * @param {import('./context.js').RetrievalContext} ctx
 * @param {{ query: string, type?: string, k?: number }} input
 */
export async function searchKnowledge(ctx, { query, type, k = 5 }) {
  const [vector] = await embed([query]);
  const hits = ctx.store.search(vector, {
    k: Math.min(Math.max(1, k), MAX_K),
    types: type ? [type] : undefined,
    minScore: ctx.thresholds.relevance,
  });
  return {
    status: hits.length ? 'ok' : 'no_relevant_evidence',
    query,
    ...(type ? { type } : {}),
    results: hits.map(toEvidence),
    caveat: CAVEAT,
  };
}
