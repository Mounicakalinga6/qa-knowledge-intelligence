// @ts-check
import fs from 'node:fs';
import path from 'node:path';

/**
 * The store interface the rest of the code relies on. A pgvector store would
 * implement the same four members.
 * @typedef {Object} VectorStore
 * @property {Record<string, any>} meta
 * @property {number} size
 * @property {() => Entry[]} entries
 * @property {(vector: number[], options?: SearchOptions) => Hit[]} search
 */

/** @typedef {import('../ingest/buildChunks.js').Chunk} Chunk */
/** One chunk and one or more vectors (its views); the chunk's score is its best vector's. */
/** @typedef {{ chunk: Chunk, vectors: number[][] }} Entry */
/** @typedef {{ chunk: Chunk, score: number }} Hit */
/** @typedef {{ k?: number, types?: string[], minScore?: number, filter?: (chunk: Chunk) => boolean }} SearchOptions */

/** @param {number[]} a @param {number[]} b */
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * In-memory vectors with cosine similarity, saved as one JSON file.
 * Vectors are L2-normalized when added, so a dot product is the cosine.
 * A chunk with several vectors scores as its best-matching vector.
 * @implements {VectorStore}
 */
export class JsonVectorStore {
  /**
   * @param {Entry[]} entries
   * @param {Record<string, any>} [meta]
   */
  constructor(entries, meta = {}) {
    this._entries = entries.map((e) => ({ chunk: e.chunk, vectors: e.vectors.map(normalize) }));
    this.meta = meta;
  }

  get size() {
    return this._entries.length;
  }

  entries() {
    return this._entries;
  }

  /**
   * Top-k chunks by cosine similarity, best first. Ties keep index order, so results are stable.
   * @param {number[]} vector
   * @param {SearchOptions} [options]
   * @returns {Hit[]}
   */
  search(vector, { k = 5, types, minScore = -Infinity, filter } = {}) {
    const q = normalize(vector);
    return this._entries
      .filter((e) => (!types || types.includes(e.chunk.type)) && (!filter || filter(e.chunk)))
      .map((e, i) => ({ chunk: e.chunk, score: Math.max(...e.vectors.map((v) => dot(q, v))), i }))
      .filter((h) => h.score >= minScore)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .slice(0, k)
      .map(({ chunk, score }) => ({ chunk, score }));
  }

  /** @param {string} file */
  save(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const round = (/** @type {number[]} */ v) => v.map((x) => Math.round(x * 1e7) / 1e7);
    const entries = this._entries.map((e) => ({ chunk: e.chunk, vectors: e.vectors.map(round) }));
    fs.writeFileSync(file, JSON.stringify({ meta: this.meta, entries }));
  }

  /** @param {string} file */
  static load(file) {
    if (!fs.existsSync(file)) {
      throw new Error(`No index at ${file}. Run \`npm run ingest\` first.`);
    }
    const { meta, entries } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return new JsonVectorStore(entries, meta);
  }
}

/** @param {number[]} v */
function normalize(v) {
  const n = Math.sqrt(dot(v, v));
  return n ? v.map((x) => x / n) : v;
}
