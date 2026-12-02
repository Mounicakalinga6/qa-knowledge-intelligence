// @ts-check
import { chunkTests } from './tests.js';
import { chunkPageObjects, chunkWholeFile, chunkTopLevel } from './javascript.js';
import { chunkMarkdownSections, chunkNoteSections, chunkRequirementBullets } from './markdown.js';
import { chunkHistoryJsonl } from './history.js';

/**
 * What a chunker returns, before ingest adds the shared fields.
 * @typedef {Object} RawChunk
 * @property {number} startLine  1-based, inclusive.
 * @property {number} endLine    1-based, inclusive.
 * @property {string} title
 * @property {string} text       Normalized description that gets embedded.
 * @property {string} [noteId]   REQ-/BUG-/OBS- id for knowledge notes.
 * @property {string[]} [views]  Extra sentences embedded separately (code comments).
 * @property {Record<string, any>} [meta]
 */

/** @type {Record<string, (code: string, ctx: { module: string, type: string, source: string }) => RawChunk[]>} */
export const CHUNKERS = {
  tests: chunkTests,
  pageObjects: chunkPageObjects,
  wholeFile: chunkWholeFile,
  topLevel: chunkTopLevel,
  markdownSections: chunkMarkdownSections,
  noteSections: chunkNoteSections,
  requirementBullets: chunkRequirementBullets,
  historyJsonl: chunkHistoryJsonl,
};
