// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { CHUNKERS } from './chunkers/index.js';
import { listFiles, readLines, sliceLines } from '../util/files.js';
import { humanize } from './jsAst.js';

/** Comment sentences shorter than this are too vague to embed on their own. */
const MIN_VIEW_LENGTH = 30;

/**
 * A searchable unit of knowledge. `text` is what gets embedded; `snippet` is the
 * raw source lines returned as evidence.
 * @typedef {Object} Chunk
 * @property {string} id         `${source}#L${startLine}-L${endLine}`
 * @property {string} type
 * @property {string} source     Path relative to its root, forward slashes.
 * @property {'source' | 'local'} origin  Which root `source` is relative to.
 * @property {string} module     File name without folder or extensions.
 * @property {number} startLine
 * @property {number} endLine
 * @property {string} title
 * @property {string} text
 * @property {string} snippet
 * @property {string} [noteId]
 * @property {string[]} views  Texts embedded for this chunk; its score is the best of them.
 * @property {Record<string, any>} [meta]
 */

/**
 * Texts embedded for a chunk: its full description, its title when the title reads like a
 * sentence (4+ words), and each code comment long enough to say something on its own.
 * Short titles such as "employee schema" are left out: as a separate vector they match
 * almost any question that mentions those two words.
 * @param {import('./chunkers/index.js').RawChunk} c
 */
function buildViews(c) {
  // Note ids (REQ-ADMIN-SEARCH-01, BUG-001) are labels, not sentences: strip the id and
  // keep the rest only if it reads like a sentence ("BUG-002: Login error alert ... timed out").
  const withoutId = c.noteId ? c.title.replace(c.noteId, '').replace(/^\s*[:\-–]\s*/, '') : c.title;
  const title = humanize(withoutId);
  const titleIsSentence = title.split(/\s+/).filter(Boolean).length >= 4;
  const comments = (c.views ?? []).filter((v) => v.length >= MIN_VIEW_LENGTH);
  return [...new Set([c.text, ...(titleIsSentence ? [title] : []), ...comments])];
}

/** "mcp-project/tests/login.spec.js" → "login". @param {string} rel */
export function moduleName(rel) {
  return path.posix.basename(rel).replace(/\.[^.]+$/, '').replace(/\.(spec|plan)$/, '');
}

/**
 * Reads every configured file and splits it into chunks. Pure apart from reading
 * files: nothing is written.
 * @param {import('../config.js').SourcesConfig} config
 * @returns {{ chunks: Chunk[], files: { origin: string, source: string, chunks: number }[] }}
 */
export function buildChunks(config) {
  /** @type {Chunk[]} */
  const chunks = [];
  /** @type {{ origin: string, source: string, chunks: number }[]} */
  const files = [];

  /** @type {[ 'source' | 'local', string, import('../config.js').SourceSpec[] ][]} */
  const groups = [
    ['source', config.sourceRoot, config.sources],
    ['local', config.localRoot, config.localSources],
  ];

  for (const [origin, root, specs] of groups) {
    for (const spec of specs) {
      const chunker = CHUNKERS[spec.chunker];
      if (!chunker) throw new Error(`Unknown chunker "${spec.chunker}" in config/sources.json`);

      for (const rel of listFiles(root, spec.pattern, config.exclude)) {
        const file = path.join(root, ...rel.split('/'));
        const code = fs.readFileSync(file, 'utf8');
        const lines = readLines(file);
        const module = moduleName(rel);
        let raw;
        try {
          raw = chunker(code, { module, type: spec.type, source: rel });
        } catch (error) {
          throw new Error(`Could not chunk ${rel}: ${error instanceof Error ? error.message : error}`);
        }
        for (const c of raw) {
          chunks.push({
            id: `${rel}#L${c.startLine}-L${c.endLine}`,
            type: spec.type,
            source: rel,
            origin,
            module,
            startLine: c.startLine,
            endLine: c.endLine,
            title: c.title,
            text: c.text,
            snippet: sliceLines(lines, c.startLine, c.endLine),
            views: buildViews(c),
            ...(c.noteId ? { noteId: c.noteId } : {}),
            ...(c.meta ? { meta: c.meta } : {}),
          });
        }
        files.push({ origin, source: rel, chunks: raw.length });
      }
    }
  }
  return { chunks, files };
}
