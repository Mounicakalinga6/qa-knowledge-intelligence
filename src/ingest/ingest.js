// @ts-check
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildChunks } from './buildChunks.js';
import { embed, MODEL } from '../embeddings/embedder.js';
import { JsonVectorStore } from '../store/jsonVectorStore.js';

const BATCH = 32;

/**
 * The source project's git commit, or null if it is not a git repository.
 * Reads only (`git rev-parse`), never changes the source project.
 * @param {string} root
 */
function gitCommit(root) {
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/**
 * Hash of every chunk's identity, text and snippet. If it matches, the index is up to date.
 * @param {import('./buildChunks.js').Chunk[]} chunks
 */
export function contentHash(chunks) {
  const h = crypto.createHash('sha256');
  for (const c of [...chunks].sort((a, b) => (a.origin + a.id).localeCompare(b.origin + b.id))) {
    h.update(`${c.origin}\0${c.id}\0${c.type}\0${c.text}\0${c.snippet}\0`);
  }
  return h.digest('hex');
}

/**
 * Chunks every configured file, embeds the normalized text, and returns a store.
 * Writes nothing; call store.save() to persist it.
 * @param {import('../config.js').SourcesConfig} config
 * @param {{ label?: string }} [options]
 */
export async function buildIndex(config, { label = 'real' } = {}) {
  const { chunks, files } = buildChunks(config);
  // QA_SINGLE_VIEW=1 embeds only the main description, for before/after comparisons.
  const singleView = process.env.QA_SINGLE_VIEW === '1';
  const viewsPerChunk = chunks.map((c) => (singleView ? [c.text] : c.views));
  const flat = viewsPerChunk.flat();
  /** @type {number[][]} */
  const flatVectors = [];
  for (let i = 0; i < flat.length; i += BATCH) {
    flatVectors.push(...(await embed(flat.slice(i, i + BATCH))));
  }
  let next = 0;
  const vectors = viewsPerChunk.map((views) => flatVectors.slice(next, (next += views.length)));
  const counts = /** @type {Record<string, number>} */ ({});
  for (const c of chunks) counts[c.type] = (counts[c.type] ?? 0) + 1;

  const meta = {
    label,
    model: { id: MODEL.id, revision: MODEL.revision, dimensions: MODEL.dimensions },
    source: { commit: gitCommit(config.sourceRoot), contentHash: contentHash(chunks) },
    files: files.length,
    chunks: chunks.length,
    vectors: flat.length,
    views: singleView ? 'single' : 'multi',
    counts,
    builtAt: new Date().toISOString(),
  };
  return new JsonVectorStore(chunks.map((chunk, i) => ({ chunk, vectors: vectors[i] })), meta);
}
