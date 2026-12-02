// @ts-check
import fs from 'node:fs';
import path from 'node:path';

/**
 * Converts a glob with `**`, `*` and `?` to a RegExp over forward-slash paths.
 * `**` matches any number of folders, including none.
 * @param {string} glob
 */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      // "**/" matches zero or more folders; a trailing "**" matches everything.
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') {
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

/** The folder part of a glob before its first wildcard, e.g. "a/b/" for "a/b/**\/*.js". @param {string} glob */
function staticPrefix(glob) {
  const firstWild = glob.search(/[*?]/);
  const head = firstWild === -1 ? glob : glob.slice(0, firstWild);
  return head.slice(0, head.lastIndexOf('/') + 1);
}

/** @param {string} p */
export const toPosix = (p) => p.split(path.sep).join('/');

/**
 * Files under `root` matching `pattern`, as sorted forward-slash relative paths.
 * Only walks the glob's static folder, so large unrelated folders are never read.
 * @param {string} root
 * @param {string} pattern
 * @param {string[]} [exclude]
 */
export function listFiles(root, pattern, exclude = []) {
  const prefix = staticPrefix(pattern);
  const dir = path.join(root, ...prefix.split('/').filter(Boolean));
  if (!fs.existsSync(dir)) return [];

  const match = globToRegExp(pattern);
  const excluded = exclude.map(globToRegExp);
  const candidates = pattern.includes('/') && !/[*?]/.test(pattern)
    ? [pattern]
    : fs.readdirSync(dir, { recursive: true }).map((entry) => prefix + toPosix(String(entry)));

  return candidates
    .filter((rel) => match.test(rel))
    .filter((rel) => !excluded.some((re) => re.test(rel)))
    .filter((rel) => fs.statSync(path.join(root, ...rel.split('/'))).isFile())
    .sort();
}

/**
 * True if `rel` matches any exclude glob.
 * @param {string} rel
 * @param {string[]} exclude
 */
export function isExcluded(rel, exclude) {
  return exclude.map(globToRegExp).some((re) => re.test(rel));
}

/**
 * A file's lines, without line endings, so Windows and Unix files compare equal.
 * @param {string} file
 */
export function readLines(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/);
}

/**
 * Lines startLine..endLine (1-based, inclusive) joined with "\n".
 * @param {string[]} lines
 * @param {number} startLine
 * @param {number} endLine
 */
export function sliceLines(lines, startLine, endLine) {
  return lines.slice(startLine - 1, endLine).join('\n');
}
