// @ts-check
import { parseModule, walk, startWithLeadingComments, describeRange, composeText } from '../jsAst.js';

/** @typedef {import('../jsAst.js').Node} Node */
/** @typedef {import('./index.js').RawChunk} RawChunk */

const TEST_MODIFIERS = new Set(['only', 'fixme', 'fail', 'slow']);

/**
 * 'describe' for test.describe(...) and its variants, 'test' for a test definition,
 * otherwise null. test.skip(condition, reason) inside a body is not a definition,
 * so a definition must have a function as its second argument.
 * @param {Node} call
 * @returns {'describe' | 'test' | null}
 */
function testCallKind(call) {
  const callee = call.callee;
  const fn = call.arguments[1];
  const hasBody = fn && (fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression');

  /** @type {string[]} */
  const chain = [];
  let n = callee;
  while (n && n.type === 'MemberExpression' && n.property.type === 'Identifier') {
    chain.unshift(n.property.name);
    n = n.object;
  }
  if (!n || n.type !== 'Identifier' || n.name !== 'test') return null;

  if (chain[0] === 'describe') return hasBody ? 'describe' : null;
  if (chain.length === 0 || (chain.length === 1 && TEST_MODIFIERS.has(chain[0]))) return hasBody ? 'test' : null;
  return null;
}

/**
 * Title text of a test or describe: the string itself, or a template literal's raw source.
 * @param {Node} arg
 * @param {string} code
 */
function titleOf(arg, code) {
  if (!arg) return '(untitled)';
  if (arg.type === 'Literal') return String(arg.value);
  if (arg.type === 'TemplateLiteral') return code.slice(arg.start + 1, arg.end - 1);
  return code.slice(arg.start, arg.end);
}

const LOOP_TYPES = new Set(['ForOfStatement', 'ForInStatement', 'ForStatement']);

/**
 * One chunk per test() block. A test defined inside a loop covers the whole loop,
 * so the evidence shows the data it runs over.
 * @param {string} code
 * @param {{ module: string }} ctx
 * @returns {RawChunk[]}
 */
export function chunkTests(code, ctx) {
  const { ast, comments } = parseModule(code);
  const lines = code.split(/\r?\n/);
  /** @type {RawChunk[]} */
  const chunks = [];

  walk(ast, (node, ancestors) => {
    if (node.type !== 'CallExpression' || testCallKind(node) !== 'test') return;

    const describes = ancestors.filter((a) => a.type === 'CallExpression' && testCallKind(a) === 'describe');
    const describePath = describes.map((d) => titleOf(d.arguments[0], code));
    const lastDescribe = describes.at(-1);
    const below = lastDescribe ? ancestors.slice(ancestors.indexOf(lastDescribe) + 1) : ancestors;
    const loop = below.find((a) => LOOP_TYPES.has(a.type));
    const statement = ancestors.at(-1)?.type === 'ExpressionStatement' ? ancestors.at(-1) : node;
    const rangeNode = loop ?? statement;

    const startLine = startWithLeadingComments(rangeNode, comments, lines);
    const endLine = rangeNode.loc.end.line;
    const title = titleOf(node.arguments[0], code);
    const facts = describeRange(ast, comments, code, startLine, endLine);

    chunks.push({
      startLine,
      endLine,
      title,
      text: composeText(`Test "${[...describePath, title].join(' > ')}" in ${ctx.module}.`, {
        Notes: facts.notes,
        Checks: facts.checks,
        Steps: facts.calls,
        Values: facts.values,
      }),
      views: facts.notes,
      meta: {
        describePath,
        generatedInLoop: Boolean(loop),
        assertions: facts.assertions,
        // What the test does and checks, without file or describe names: used to find
        // duplicates, where shared context would make neighbouring tests look alike.
        behaviour: composeText(`Test "${title}".`, { Steps: facts.calls, Checks: facts.checks, Values: facts.values }),
      },
    });
    return false; // a test body never defines another test
  });

  return chunks;
}
