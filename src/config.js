// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path of this project's root folder. */
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @typedef {Object} SourceSpec
 * @property {string} type     Knowledge type: test, page, locator, schema, config, plan, history, requirement, bug.
 * @property {string} pattern  Glob relative to its root, always with forward slashes.
 * @property {string} chunker  Name of a chunker in src/ingest/chunkers/index.js.
 */

/**
 * @typedef {Object} SourcesConfig
 * @property {string} sourceRoot   Absolute path of the read-only source project.
 * @property {string} localRoot    Absolute path of the folder holding local knowledge notes.
 * @property {SourceSpec[]} sources       Files read from sourceRoot.
 * @property {SourceSpec[]} localSources  Files read from localRoot.
 * @property {string[]} exclude    Globs that are never read, from either root.
 */

/** Every knowledge type a chunk can have. */
export const KNOWLEDGE_TYPES = /** @type {const} */ ([
  'test', 'page', 'locator', 'schema', 'config', 'plan', 'requirement', 'bug', 'history',
]);

/**
 * Loads config/sources.json. QA_SOURCE_ROOT overrides the source project path.
 * @param {Partial<SourcesConfig>} [overrides]
 * @returns {SourcesConfig}
 */
export function loadSourcesConfig(overrides = {}) {
  const raw = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'config', 'sources.json'), 'utf8'));
  return {
    sourceRoot: process.env.QA_SOURCE_ROOT
      ? path.resolve(process.env.QA_SOURCE_ROOT)
      : path.resolve(PROJECT_ROOT, raw.sourceRoot),
    localRoot: PROJECT_ROOT,
    sources: raw.sources,
    localSources: raw.localSources,
    exclude: raw.exclude,
    ...overrides,
  };
}

/** Default location of the real index. */
export const REAL_INDEX_PATH = path.join(PROJECT_ROOT, 'data', 'index.json');

/**
 * Absolute path of a chunk's file, given where it came from.
 * @param {{ source: string, origin: 'source' | 'local' }} chunk
 * @param {{ sourceRoot: string, localRoot: string }} roots
 */
export function evidencePath(chunk, roots) {
  return path.join(chunk.origin === 'local' ? roots.localRoot : roots.sourceRoot, ...chunk.source.split('/'));
}
