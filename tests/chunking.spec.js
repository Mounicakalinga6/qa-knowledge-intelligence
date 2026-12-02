// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { chunkTests } from '../src/ingest/chunkers/tests.js';
import { chunkPageObjects, chunkTopLevel, chunkWholeFile } from '../src/ingest/chunkers/javascript.js';
import { chunkMarkdownSections, chunkRequirementBullets } from '../src/ingest/chunkers/markdown.js';
import { chunkHistoryJsonl } from '../src/ingest/chunkers/history.js';
import { buildChunks } from '../src/ingest/buildChunks.js';
import { loadSourcesConfig, evidencePath } from '../src/config.js';
import { globToRegExp, readLines, sliceLines } from '../src/util/files.js';

const ctx = { module: 'sample', type: 'test', source: 'sample.spec.js' };

test.describe('test chunker', () => {
  const code = [
    "import { test, expect } from '@playwright/test';", // 1
    '',                                                  // 2
    "test.describe('Outer', () => {",                    // 3
    "  test.describe('Inner', () => {",                  // 4
    '    // explains the first test',                    // 5
    "    test('first', async ({ page }) => {",           // 6
    "      test.skip(!page, 'not a test definition');",  // 7
    "      await expect(page).toHaveURL(/home/);",       // 8
    '    });',                                           // 9
    '  });',                                             // 10
    "  for (const v of ['a', 'b']) {",                   // 11
    '    test(`loop ${v}`, async () => {',               // 12
    '      expect(v).toBeTruthy();',                     // 13
    '    });',                                           // 14
    '  }',                                               // 15
    '});',                                               // 16
  ].join('\n');

  test('finds each test() block with its describe path and leading comment', () => {
    const chunks = chunkTests(code, ctx);
    expect(chunks.map((c) => c.title)).toEqual(['first', 'loop ${v}']);
    expect(chunks[0]).toMatchObject({ startLine: 5, endLine: 9 });
    expect(chunks[0].meta?.describePath).toEqual(['Outer', 'Inner']);
    expect(chunks[0].text).toContain('Outer > Inner > first');
    expect(chunks[0].text).toContain('explains the first test');
  });

  test('test.skip(condition, reason) inside a body is not treated as a test', () => {
    expect(chunkTests(code, ctx).filter((c) => c.title.includes('not a test'))).toHaveLength(0);
  });

  test('a test generated in a loop covers the whole loop', () => {
    const loop = chunkTests(code, ctx)[1];
    expect(loop).toMatchObject({ startLine: 11, endLine: 15 });
    expect(loop.meta?.generatedInLoop).toBe(true);
  });

  test('records assertion statements, not the test() call around them', () => {
    const [first] = chunkTests(code, ctx);
    expect(first.meta?.assertions).toEqual([{ startLine: 8, endLine: 8, code: 'await expect(page).toHaveURL(/home/);' }]);
  });
});

test.describe('JavaScript chunkers', () => {
  test('page objects: one chunk per method, constructor skipped, JSDoc included', () => {
    const code = [
      'export class HomePage {',                 // 1
      '  constructor(page) { this.page = page; }', // 2
      '',                                         // 3
      '  /** @param {string} name */',            // 4
      '  async open(name) {',                     // 5
      "    await this.page.goto('/home');",       // 6
      '  }',                                      // 7
      '}',                                        // 8
    ].join('\n');
    const chunks = chunkPageObjects(code, { ...ctx, module: 'HomePage' });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ startLine: 4, endLine: 7, title: 'HomePage.open(name)' });
    expect(chunks[0].text).toContain('page goto'); // identifiers are embedded as words
  });

  test('top level: one chunk per declaration with its comment; imports skipped', () => {
    const code = [
      "import { z } from 'zod';",           // 1
      '',                                    // 2
      '/** Observed for 404s. */',           // 3
      'export const notFound = z.object({',  // 4
      "  status: z.literal('404'),",         // 5
      '});',                                 // 6
    ].join('\n');
    const [chunk, ...rest] = chunkTopLevel(code, { ...ctx, type: 'schema' });
    expect(rest).toHaveLength(0);
    expect(chunk).toMatchObject({ startLine: 3, endLine: 6, title: 'notFound' });
    expect(chunk.text).toContain('Observed for 404s');
    expect(chunk.text).toContain('status');
  });

  test('whole file: trailing blank lines are not part of the range', () => {
    const [chunk] = chunkWholeFile("export const L = {\n  a: '.a', // note\n};\n\n", ctx);
    expect(chunk).toMatchObject({ startLine: 1, endLine: 3 });
    expect(chunk.text).toContain('note');
  });
});

test.describe('markdown chunkers', () => {
  test('sections: empty headings skipped, parent headings kept, code fences ignored', () => {
    const md = ['# Plan', '', '## Empty', '## Real', 'body text', '```', '# not a heading', '```', '', '### Child', 'child body', ''].join('\n');
    const chunks = chunkMarkdownSections(md);
    expect(chunks.map((c) => [c.title, c.startLine, c.endLine])).toEqual([
      ['Real', 4, 8],
      ['Child', 10, 11],
    ]);
    expect(chunks[1].text).toContain('Plan > Real > Child');
  });

  test('note ids are read from headings', () => {
    const [chunk] = chunkMarkdownSections('## BUG-007: something broke\n- detail\n');
    expect(chunk.noteId).toBe('BUG-007');
  });

  test('requirement bullets: continuation lines joined, sources parsed but not embedded', () => {
    const md = [
      '# Group',
      '- **REQ-X-01**: First requirement.',
      '  Source: dir/file.spec.js:10-12',
      '- **REQ-X-02**: Second.',
    ].join('\n');
    const chunks = chunkRequirementBullets(md);
    expect(chunks.map((c) => [c.noteId, c.startLine, c.endLine])).toEqual([
      ['REQ-X-01', 2, 3],
      ['REQ-X-02', 4, 4],
    ]);
    expect(chunks[0].meta?.sources).toEqual([{ file: 'dir/file.spec.js', startLine: 10, endLine: 12 }]);
    expect(chunks[0].text).not.toContain('file.spec.js');
  });
});

test.describe('history chunker', () => {
  test('a run with no failures gives no chunks; failures give one each; bad lines are skipped', () => {
    const passing = JSON.stringify({ build: 1, startTime: 't1', tests: { a: 'expected' }, failures: {} });
    const failing = JSON.stringify({
      build: 2, startTime: 't2', tests: { a: 'unexpected', b: 'flaky' },
      failures: { a: { kind: 'timeout', attempts: 3, error: 'Timeout 15000ms' }, b: { kind: 'assertion', attempts: 2, error: 'x' } },
    });
    const chunks = chunkHistoryJsonl([passing, '{not json', failing].join('\n'));
    expect(chunks.map((c) => [c.startLine, c.meta?.testId])).toEqual([[3, 'a'], [3, 'b']]);
    expect(chunks[0].text).toContain('timeout');
  });
});

test('globs: ** matches zero or more folders, * stays inside one folder', () => {
  expect(globToRegExp('a/**/*.js').test('a/x.js')).toBe(true);
  expect(globToRegExp('a/**/*.js').test('a/b/c/x.js')).toBe(true);
  expect(globToRegExp('a/*.js').test('a/b/x.js')).toBe(false);
  expect(globToRegExp('**/.env.*').test('mcp-project/.env.local')).toBe(true);
});

test.describe('real source project', () => {
  const config = loadSourcesConfig();
  const { chunks } = buildChunks(config);
  /** @param {string} type */
  const ofType = (type) => chunks.filter((c) => c.type === type);
  /** @param {string} idPart */
  const byId = (idPart) => chunks.find((c) => c.id.includes(idPart));

  test('every test() block in the source becomes one chunk', () => {
    // 32 test() blocks in source; two run in loops, which is why Playwright reports 38 tests.
    expect(ofType('test')).toHaveLength(32);
    expect(ofType('page')).toHaveLength(18);
    expect(ofType('schema')).toHaveLength(8);
    expect(ofType('history')).toHaveLength(0); // the only recorded run has no failures
  });

  test('known chunks have the exact line ranges of the source', () => {
    expect(byId('tests/api-employees-advanced.spec.js#L23-L39')?.title).toBe('pagination: limit is respected and pages do not overlap');
    expect(byId('tests/api-employees-advanced.spec.js#L99-L113')?.meta?.generatedInLoop).toBe(true);
    expect(byId('tests/login.spec.js#L25-L38')).toBeTruthy();
    expect(byId('pages/PimPage.js#L57-L62')?.title).toBe('PimPage.getGeneratedEmployeeId()');
    expect(byId('utils/apiSchemas.js#L68-L74')?.title).toBe('notFoundErrorSchema');
    expect(byId('specs/admin-user-search.plan.md#L13-L24')?.title).toContain('Search by username');
  });

  test('every chunk snippet is exactly the cited lines of its file', () => {
    for (const c of chunks) {
      const lines = readLines(evidencePath(c, config));
      expect.soft(c.snippet, c.id).toBe(sliceLines(lines, c.startLine, c.endLine));
      expect.soft(c.startLine, c.id).toBeGreaterThanOrEqual(1);
      expect.soft(c.endLine, c.id).toBeLessThanOrEqual(lines.length);
    }
  });

  test('nothing excluded is read: no README, env, auth or test-data files', () => {
    const sources = new Set(chunks.map((c) => c.source));
    for (const s of sources) {
      expect(s).not.toMatch(/README\.md$|\.env|\.auth\/|test-data\/|utils\/env\.js$/);
    }
  });

  test('knowledge notes: unique ids, and every cited source line exists', () => {
    const notes = chunks.filter((c) => c.origin === 'local');
    const ids = notes.map((c) => c.noteId);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);

    for (const file of fs.readdirSync(path.join(config.localRoot, 'knowledge'), { recursive: true })) {
      if (!String(file).endsWith('.md')) continue;
      const text = fs.readFileSync(path.join(config.localRoot, 'knowledge', String(file)), 'utf8');
      for (const m of text.matchAll(/([\w./-]+\.[a-z]+):(\d+)(?:-(\d+))?/g)) {
        const target = path.join(config.sourceRoot, ...m[1].split('/'));
        expect.soft(fs.existsSync(target), `${file} cites ${m[0]}`).toBe(true);
        if (fs.existsSync(target)) {
          expect.soft(Number(m[3] ?? m[2]), `${file} cites ${m[0]}`).toBeLessThanOrEqual(readLines(target).length);
        }
      }
    }
  });
});
