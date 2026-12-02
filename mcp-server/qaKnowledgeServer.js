// @ts-check
// Read-only MCP server over the QA knowledge index. Tools only read data/index.json and
// the cached embedding model: no file writes, no shell commands, no network.
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { KNOWLEDGE_TYPES } from '../src/config.js';
import { loadContext } from '../src/retrieval/context.js';
import { searchKnowledge, MAX_K } from '../src/retrieval/searchKnowledge.js';
import { analyzeRequirement, findCoverageGaps, findDuplicateTests, findRelatedBugs } from '../src/retrieval/tools.js';

export const LIMITS = Object.freeze({ query: 500, text: 2000, k: MAX_K });

const query = z.string().trim().min(3).max(LIMITS.query);
const longText = z.string().trim().min(3).max(LIMITS.text);
const k = z.number().int().min(1).max(LIMITS.k).optional();

/** @param {unknown} value */
function asJson(value) {
  return { content: [{ type: /** @type {const} */ ('text'), text: JSON.stringify(value, null, 2) }] };
}

/**
 * Builds the server and registers its tools. The retrieval context is injectable so tests
 * can run the same tools against a fixture index.
 * @param {{ getContext?: () => import('../src/retrieval/context.js').RetrievalContext }} [options]
 */
export function createServer({ getContext } = {}) {
  /** @type {import('../src/retrieval/context.js').RetrievalContext | undefined} */
  let ctx;
  const context = () => (ctx ??= (getContext ?? loadContext)());

  const server = new McpServer({ name: 'qa-knowledge', version: '0.1.0' });

  server.registerTool(
    'search_knowledge',
    {
      title: 'Search QA knowledge',
      description:
        'Finds existing tests, page objects, locators, API schemas, config, test plans, requirements, bug notes ' +
        'and CI failure history related to a question. Every result cites source file and line numbers with the ' +
        'raw snippet. Returns status "no_relevant_evidence" when nothing is similar enough; never padded.',
      inputSchema: { query, type: z.enum(KNOWLEDGE_TYPES).optional(), k },
    },
    async ({ query: q, type, k: n }) => asJson(await searchKnowledge(context(), { query: q, type, k: n }))
  );

  server.registerTool(
    'analyze_requirement',
    {
      title: 'Analyze a new requirement',
      description:
        'Given a new requirement, returns related existing knowledge grouped by type (tests, requirements, page ' +
        'objects, API schemas, locators, plans, bugs, history, config), up to 3 per type, with file and line evidence.',
      inputSchema: { text: longText },
    },
    async ({ text }) => asJson(await analyzeRequirement(context(), { text }))
  );

  server.registerTool(
    'find_coverage_gaps',
    {
      title: 'Find coverage gaps',
      description:
        'Checks requirement points against existing tests. Pass an indexed requirement id (e.g. REQ-ADMIN-SEARCH-01), ' +
        'an id prefix (REQ-ADMIN-SEARCH), or free text with one bullet per point. Each point gets covered, weak or ' +
        'uncovered plus the best matching tests. Based on similarity, not on reading assertions: check the tests.',
      inputSchema: { requirementIdOrText: longText, k },
    },
    async ({ requirementIdOrText, k: n }) => asJson(await findCoverageGaps(context(), { requirement: requirementIdOrText, k: n }))
  );

  server.registerTool(
    'find_duplicate_tests',
    {
      title: 'Find duplicate tests',
      description:
        'With "text": existing tests similar to a proposed scenario. Without it: near-duplicate pairs across the ' +
        'whole suite, most similar first, both sides with file and line evidence.',
      inputSchema: { text: longText.optional(), k },
    },
    async ({ text, k: n }) => asJson(await findDuplicateTests(context(), { text, k: n }))
  );

  server.registerTool(
    'find_related_bugs',
    {
      title: 'Find related bugs',
      description:
        'Finds bug notes, observed API behaviour notes and recorded Jenkins failures related to a symptom or error message.',
      inputSchema: { query, k },
    },
    async ({ query: q, k: n }) => asJson(await findRelatedBugs(context(), { query: q, k: n }))
  );

  return server;
}

// Listen on stdio only when started directly by an MCP client, not when imported by tests.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await createServer().connect(new StdioServerTransport());
}
