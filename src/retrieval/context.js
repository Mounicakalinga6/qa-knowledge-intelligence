// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT, REAL_INDEX_PATH } from '../config.js';
import { JsonVectorStore } from '../store/jsonVectorStore.js';

export const THRESHOLDS_PATH = path.join(PROJECT_ROOT, 'config', 'thresholds.json');

/**
 * @typedef {Object} Thresholds
 * @property {number} relevance  Minimum cosine for a result to count as evidence.
 * @property {number} duplicate  Minimum cosine for two tests to count as near-duplicates.
 * @property {{ covered: number, weak: number }} coverage  Requirement-to-assertion similarity bands.
 */

/** @returns {Thresholds} */
export function loadThresholds(file = THRESHOLDS_PATH) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { relevance: raw.relevance, duplicate: raw.duplicate, coverage: raw.coverage };
}

/**
 * What every retrieval function needs: a store and its thresholds.
 * @typedef {{ store: import('../store/jsonVectorStore.js').VectorStore, thresholds: Thresholds }} RetrievalContext
 */

/**
 * @param {{ indexPath?: string, thresholds?: Thresholds }} [options]
 * @returns {RetrievalContext}
 */
export function loadContext({ indexPath = REAL_INDEX_PATH, thresholds } = {}) {
  return { store: JsonVectorStore.load(indexPath), thresholds: thresholds ?? loadThresholds() };
}

/** Shown with every result: a high score means "similar", not "proven". */
export const CAVEAT =
  'Similarity is evidence, not proof: check the cited lines before relying on a result.';

/**
 * The evidence shape every tool returns.
 * @param {import('../store/jsonVectorStore.js').Hit} hit
 */
export function toEvidence({ chunk, score }) {
  return {
    type: chunk.type,
    source: chunk.source,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    snippet: chunk.snippet,
    score: Math.round(score * 1000) / 1000,
    title: chunk.title,
    ...(chunk.noteId ? { id: chunk.noteId } : {}),
  };
}
