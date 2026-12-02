// @ts-check
import * as acorn from 'acorn';

/** @typedef {any} Node  Acorn ESTree node; kept loose so the walker stays simple. */

/**
 * Parses an ES module with line locations, collecting every comment.
 * @param {string} code
 */
export function parseModule(code) {
  /** @type {acorn.Comment[]} */
  const comments = [];
  const ast = acorn.parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    locations: true,
    onComment: comments,
  });
  return { ast, comments };
}

/**
 * Depth-first walk. `visit` receives each node and its ancestors (outermost first).
 * Returning false from `visit` skips that node's children.
 * @param {Node} node
 * @param {(node: Node, ancestors: Node[]) => boolean | void} visit
 * @param {Node[]} [ancestors]
 */
export function walk(node, visit, ancestors = []) {
  if (!node || typeof node.type !== 'string') return;
  if (visit(node, ancestors) === false) return;
  const next = [...ancestors, node];
  for (const key of Object.keys(node)) {
    if (key === 'loc') continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) walk(child, visit, next);
    } else if (value && typeof value === 'object' && typeof value.type === 'string') {
      walk(value, visit, next);
    }
  }
}

/** @param {string} text */
export const collapse = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * First line of a node, moved up over comments that sit alone on the lines
 * directly above it (JSDoc or `//` notes). A blank line stops the search.
 * @param {Node} node
 * @param {acorn.Comment[]} comments
 * @param {string[]} lines
 */
export function startWithLeadingComments(node, comments, lines) {
  let start = node.loc.start.line;
  for (;;) {
    const above = comments.find(
      (c) => c.loc && c.loc.end.line === start - 1 && /^\s*(\/\/|\/\*)/.test(lines[c.loc.start.line - 1])
    );
    if (!above || !above.loc) return start;
    start = above.loc.start.line;
  }
}

/**
 * Readable comment text: no comment markers, no JSDoc type braces.
 * @param {acorn.Comment} c
 */
function commentText(c) {
  return collapse(
    c.value
      .replace(/^\*+/gm, '')
      .replace(/^\s*\*\s?/gm, '')
      .replace(/\{[^}]*\}/g, '')
  );
}

/**
 * True if `node` is, or chains off, an `expect(...)` call (also expect.soft / expect.poll).
 * @param {Node} node
 */
function chainsOffExpect(node) {
  let n = node;
  while (n) {
    if (n.type === 'CallExpression') {
      const callee = n.callee;
      if (callee.type === 'Identifier' && callee.name === 'expect') return true;
      if (callee.type === 'MemberExpression' && callee.object.type === 'Identifier' && callee.object.name === 'expect') return true;
      n = callee.type === 'MemberExpression' ? callee.object : null;
    } else if (n.type === 'MemberExpression') {
      n = n.object;
    } else if (n.type === 'AwaitExpression') {
      n = n.argument;
    } else {
      return false;
    }
  }
  return false;
}

/**
 * A matcher call such as `.toHaveURL(...)` at the end of an expect chain.
 * @param {Node} node
 */
export function isMatcherCall(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.property.type === 'Identifier' &&
    /^to[A-Z]/.test(node.callee.property.name) &&
    chainsOffExpect(node.callee.object)
  );
}

/** Short name for the object a method is called on: `pimPage`, `this.page` → `page`. @param {Node} obj */
function objectName(obj) {
  if (obj.type === 'Identifier') return obj.name;
  if (obj.type === 'ThisExpression') return 'this';
  if (obj.type === 'MemberExpression' && obj.property.type === 'Identifier') return obj.property.name;
  if (obj.type === 'CallExpression' && obj.callee.type === 'MemberExpression' && obj.callee.property.type === 'Identifier') {
    return obj.callee.property.name;
  }
  return '';
}

/**
 * Facts about the code between two lines, used to build the text that gets embedded.
 * @param {Node} ast
 * @param {acorn.Comment[]} comments
 * @param {string} code
 * @param {number} startLine
 * @param {number} endLine
 */
export function describeRange(ast, comments, code, startLine, endLine) {
  /** @param {Node} n */
  const inside = (n) => n.loc && n.loc.start.line >= startLine && n.loc.end.line <= endLine;

  // Consecutive `//` lines are one sentence split over lines, so merge them into one note.
  /** @type {string[]} */
  const notes = [];
  let lastLine = -10;
  for (const c of comments.filter(inside)) {
    const text = commentText(c);
    if (!c.loc || text.length <= 2) continue;
    if (c.type === 'Line' && c.loc.start.line === lastLine + 1 && notes.length) {
      notes[notes.length - 1] += ` ${text}`;
    } else {
      notes.push(text);
    }
    lastLine = c.loc.end.line;
  }
  /** @type {Set<string>} */ const calls = new Set();
  /** @type {string[]} */ const checks = [];
  /** @type {Set<string>} */ const values = new Set();
  /** @type {Set<string>} */ const keys = new Set();
  /** @type {{ startLine: number, endLine: number, code: string }[]} */ const assertions = [];

  walk(ast, (node) => {
    if (!node.loc || node.loc.end.line < startLine || node.loc.start.line > endLine) return false;
    if (!inside(node)) return;

    if (isMatcherCall(node)) {
      const not = node.callee.object.type === 'MemberExpression' && node.callee.object.property.name === 'not';
      const arg = node.arguments[0] ? collapse(code.slice(node.arguments[0].start, node.arguments[0].end)).slice(0, 60) : '';
      checks.push(`${not ? 'not.' : ''}${node.callee.property.name}(${arg})`);
    } else if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier') {
      if (!chainsOffExpect(node.callee.object)) {
        const owner = objectName(node.callee.object);
        calls.add(owner ? `${owner}.${node.callee.property.name}` : node.callee.property.name);
      }
    }

    if (node.type === 'ExpressionStatement' && containsMatcher(node)) {
      assertions.push({ startLine: node.loc.start.line, endLine: node.loc.end.line, code: collapse(code.slice(node.start, node.end)) });
    }
    if (node.type === 'Literal' && typeof node.value === 'string' && node.value.length >= 3 && node.value.length <= 80) {
      values.add(node.value);
    }
    if (node.type === 'TemplateLiteral') {
      for (const q of node.quasis) {
        const text = collapse(q.value.cooked ?? '');
        if (text.length >= 3 && text.length <= 80) values.add(text);
      }
    }
    if (node.type === 'Property' && node.key.type === 'Identifier') keys.add(node.key.name);
  });

  return { notes, calls: [...calls], checks, values: [...values].slice(0, 12), keys: [...keys], assertions };
}

/**
 * True only for a statement that is itself an assertion, such as
 * `await expect(x).toBeVisible();` or `expect(a).toBe(b);`. A test() call that
 * merely contains assertions is not one.
 * @param {Node} statement
 */
function containsMatcher(statement) {
  const expr = statement.expression.type === 'AwaitExpression' ? statement.expression.argument : statement.expression;
  return isMatcherCall(expr);
}

/**
 * Code identifiers as plain words, because the embedding model reads
 * "getGeneratedEmployeeId" as one unknown token but understands
 * "get generated employee id". Text that is not an identifier is returned unchanged.
 * @param {string} text
 */
export function humanize(text) {
  if (/\s/.test(text) || !/^[\w.$]+(\([^)]*\))?$/.test(text)) return text;
  return text
    .replace(/\([^)]*\)$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[._$]+/g, ' ')
    .toLowerCase()
    .trim();
}

/** Labels whose items are code identifiers, shown to the model as words. */
const IDENTIFIER_PARTS = new Set(['Steps', 'Calls', 'Keys', 'Fields']);

/**
 * Builds the normalized description that gets embedded. Labelled parts, most important first,
 * because the embedding model only reads roughly the first 256 tokens.
 * @param {string} heading
 * @param {Record<string, string[]>} parts
 */
export function composeText(heading, parts) {
  const body = Object.entries(parts)
    .filter(([, items]) => items.length)
    .map(([label, items]) => {
      const shown = IDENTIFIER_PARTS.has(label) ? [...new Set(items.map(humanize))] : items;
      return `${label}: ${shown.join('; ')}.`;
    })
    .join(' ');
  return collapse(`${heading} ${body}`);
}
