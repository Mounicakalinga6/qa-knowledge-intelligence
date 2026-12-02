// @ts-check
import { collapse } from '../jsAst.js';

/** @typedef {import('./index.js').RawChunk} RawChunk */

/** Markdown formatting removed, so the embedding sees words, not symbols. @param {string} text */
const plain = (text) => collapse(text.replace(/\*\*|__|`/g, '').replace(/^\s*[-*]\s+/gm, ''));

/** Knowledge-note ids such as BUG-001, OBS-001 or FIXTURE-BUG-1 at the start of a heading. */
const NOTE_ID = /^((?:FIXTURE-)?(?:BUG|OBS)-[A-Z0-9-]*\d)\b/;

/**
 * One chunk per heading section that has body text. The text includes the
 * parent headings, so "1.1 Search by username" keeps its "System Users search" context.
 * Headings inside ``` code fences are ignored.
 * @param {string} code
 * @returns {RawChunk[]}
 */
export function chunkMarkdownSections(code) {
  const lines = code.split(/\r?\n/);
  /** @type {{ line: number, level: number, text: string }[]} */
  const headings = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = !inFence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) headings.push({ line: i + 1, level: m[1].length, text: m[2] });
  });

  /** @type {RawChunk[]} */
  const chunks = [];
  /** @type {{ level: number, text: string }[]} */
  const stack = []; // open headings, outermost first
  headings.forEach((h, idx) => {
    while (stack.length && stack.at(-1).level >= h.level) stack.pop();
    stack.push(h);

    let endLine = (headings[idx + 1]?.line ?? lines.length + 1) - 1;
    while (endLine > h.line && lines[endLine - 1].trim() === '') endLine--;
    const body = lines.slice(h.line, endLine).join('\n');
    if (!body.trim()) return;

    const path = stack.map((s) => s.text);
    const id = NOTE_ID.exec(h.text)?.[1];
    chunks.push({
      startLine: h.line,
      endLine,
      title: h.text,
      text: plain(`${path.join(' > ')}: ${body}`),
      ...(id ? { noteId: id } : {}),
    });
  });
  return chunks;
}

/**
 * Bug and observation notes: only sections whose heading starts with a note id
 * (BUG-001, OBS-001). A file's intro paragraph is not a bug report, so it is not indexed.
 * @param {string} code
 * @returns {RawChunk[]}
 */
export function chunkNoteSections(code) {
  return chunkMarkdownSections(code).filter((c) => c.noteId);
}

/** `file:line` or `file:start-end` references inside a note. */
const SOURCE_REF = /([\w./-]+\.[a-z]+):(\d+)(?:-(\d+))?/g;

/**
 * One chunk per requirement bullet: `- **REQ-ID**: text`, plus any indented
 * continuation lines. The "Source:" part is kept in the evidence but left out
 * of the embedded text, because file paths are noise for similarity.
 * @param {string} code
 * @returns {RawChunk[]}
 */
export function chunkRequirementBullets(code) {
  const lines = code.split(/\r?\n/);
  const group = /^#\s+(.+)$/m.exec(code)?.[1] ?? '';
  /** @type {RawChunk[]} */
  const chunks = [];

  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*[-*]\s+\*\*((?:FIXTURE-)?REQ-[A-Z0-9-]+)\*\*:?\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    let end = i;
    while (end + 1 < lines.length && /^\s+\S/.test(lines[end + 1]) && !/^\s*[-*]\s+\*\*/.test(lines[end + 1])) end++;

    const full = [m[2], ...lines.slice(i + 1, end + 1).map((l) => l.trim())].join(' ');
    const [statement] = full.split(/\bSources?:/);
    const sources = [...full.matchAll(SOURCE_REF)].map((r) => ({
      file: r[1],
      startLine: Number(r[2]),
      endLine: Number(r[3] ?? r[2]),
    }));
    chunks.push({
      startLine: i + 1,
      endLine: end + 1,
      title: m[1],
      noteId: m[1],
      text: plain(`Requirement ${m[1]} (${group}): ${statement}`),
      meta: { group, sources },
    });
    i = end;
  }
  return chunks;
}
