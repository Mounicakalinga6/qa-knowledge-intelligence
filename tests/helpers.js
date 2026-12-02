// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { loadSourcesConfig } from '../src/config.js';
import { readLines, sliceLines } from '../src/util/files.js';
import { loadContext } from '../src/retrieval/context.js';

export const config = loadSourcesConfig();

/** @type {import('../src/retrieval/context.js').RetrievalContext | undefined} */
let realContext;

/** The real index with the calibrated thresholds, loaded once per worker. */
export function realCtx() {
  realContext ??= loadContext();
  return realContext;
}

/**
 * Absolute path for a source path as it appears in results and golden answers:
 * knowledge/ notes live in this project, everything else in the source project.
 * @param {string} source
 * @param {{ sourceRoot: string, localRoot: string }} [roots]
 */
export function resolveSource(source, roots = config) {
  const root = source.startsWith('knowledge/') ? roots.localRoot : roots.sourceRoot;
  return path.join(root, ...source.split('/'));
}

/**
 * The exact lines a result cites, read fresh from disk.
 * @param {string} source
 * @param {number} startLine
 * @param {number} endLine
 * @param {{ sourceRoot: string, localRoot: string }} [roots]
 */
export function citedLines(source, startLine, endLine, roots) {
  const file = resolveSource(source, roots);
  if (!fs.existsSync(file)) return null;
  return sliceLines(readLines(file), startLine, endLine);
}

/**
 * Checks one evidence item against the file on disk. Returns a problem description, or null.
 * @param {{ source: string, startLine: number, endLine: number, snippet: string }} evidence
 * @param {{ sourceRoot: string, localRoot: string }} [roots]
 */
export function evidenceProblem(evidence, roots) {
  const actual = citedLines(evidence.source, evidence.startLine, evidence.endLine, roots);
  if (actual === null) return `${evidence.source} does not exist`;
  if (actual !== evidence.snippet) return `${evidence.source}:${evidence.startLine}-${evidence.endLine} does not match its snippet`;
  return null;
}
