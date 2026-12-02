// @ts-check
import { parseModule, walk, startWithLeadingComments, describeRange, composeText, humanize } from '../jsAst.js';

/** @typedef {import('./index.js').RawChunk} RawChunk */

/**
 * One chunk per page-object method (constructors skipped), including its JSDoc.
 * @param {string} code
 * @param {{ module: string }} ctx
 * @returns {RawChunk[]}
 */
export function chunkPageObjects(code, ctx) {
  const { ast, comments } = parseModule(code);
  const lines = code.split(/\r?\n/);
  /** @type {RawChunk[]} */
  const chunks = [];

  walk(ast, (node) => {
    if (node.type !== 'ClassDeclaration') return;
    const className = node.id?.name ?? ctx.module;
    for (const member of node.body.body) {
      if (member.type !== 'MethodDefinition' || member.kind !== 'method' || member.key.type !== 'Identifier') continue;
      const startLine = startWithLeadingComments(member, comments, lines);
      const endLine = member.loc.end.line;
      const params = member.value.params.map((/** @type {any} */ p) => code.slice(p.start, p.end)).join(', ');
      const facts = describeRange(ast, comments, code, startLine, endLine);
      chunks.push({
        startLine,
        endLine,
        title: `${className}.${member.key.name}(${params})`,
        text: composeText(`Page object method ${className}.${member.key.name}(${params}): ${humanize(className)}, ${humanize(member.key.name)}.`, {
          Notes: facts.notes,
          Steps: facts.calls,
          Checks: facts.checks,
          Values: facts.values,
        }),
        views: facts.notes,
        meta: { className, method: member.key.name },
      });
    }
    return false;
  });
  return chunks;
}

/**
 * The whole file as one chunk (used for small locator files).
 * @param {string} code
 * @param {{ module: string }} ctx
 * @returns {RawChunk[]}
 */
export function chunkWholeFile(code, ctx) {
  const { ast, comments } = parseModule(code);
  const lines = code.split(/\r?\n/);
  let endLine = lines.length;
  while (endLine > 1 && lines[endLine - 1].trim() === '') endLine--;
  const facts = describeRange(ast, comments, code, 1, endLine);
  return [{
    startLine: 1,
    endLine,
    title: ctx.module,
    text: composeText(`Locator definitions in ${ctx.module} (${humanize(ctx.module)}).`, {
      Notes: facts.notes,
      Keys: facts.keys,
      Selectors: facts.values,
    }),
    views: facts.notes,
  }];
}

const TOP_LEVEL_TYPES = new Set([
  'VariableDeclaration', 'FunctionDeclaration', 'ClassDeclaration', 'ExportNamedDeclaration', 'ExportDefaultDeclaration',
]);

/** Declared name(s) of a top-level statement. @param {any} stmt */
function declaredName(stmt) {
  const decl = stmt.type === 'ExportNamedDeclaration' || stmt.type === 'ExportDefaultDeclaration' ? stmt.declaration : stmt;
  if (!decl) return 'export';
  if (decl.id?.name) return decl.id.name;
  if (decl.type === 'VariableDeclaration') return decl.declarations.map((/** @type {any} */ d) => d.id.name ?? '').join(', ');
  return stmt.type === 'ExportDefaultDeclaration' ? 'default export' : decl.type;
}

/**
 * One chunk per top-level declaration or export, with the comments directly above it.
 * Imports and bare expressions are skipped.
 * @param {string} code
 * @param {{ module: string, type: string }} ctx
 * @returns {RawChunk[]}
 */
export function chunkTopLevel(code, ctx) {
  const { ast, comments } = parseModule(code);
  const lines = code.split(/\r?\n/);
  return ast.body
    .filter((/** @type {any} */ stmt) => TOP_LEVEL_TYPES.has(stmt.type))
    .map((/** @type {any} */ stmt) => {
      const startLine = startWithLeadingComments(stmt, comments, lines);
      const endLine = stmt.loc.end.line;
      const name = declaredName(stmt);
      const facts = describeRange(ast, comments, code, startLine, endLine);
      return {
        startLine,
        endLine,
        title: name,
        text: composeText(`${ctx.type === 'schema' ? 'API schema' : 'Configuration'} ${name} (${humanize(name)}) in ${ctx.module}.`, {
          Notes: facts.notes,
          Fields: facts.keys,
          Values: facts.values,
          Calls: facts.calls,
        }),
        views: facts.notes,
      };
    });
}
