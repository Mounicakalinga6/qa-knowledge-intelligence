// @ts-check
import fs from 'node:fs';
import childProcess from 'node:child_process';
import { test, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer, LIMITS } from '../mcp-server/qaKnowledgeServer.js';
import { evidenceProblem, realCtx } from './helpers.js';

const TOOLS = ['analyze_requirement', 'find_coverage_gaps', 'find_duplicate_tests', 'find_related_bugs', 'search_knowledge'];

/** Connects a real MCP client to the server over the SDK's in-memory transport. */
async function connect() {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer({ getContext: realCtx }).connect(serverTransport);
  const client = new Client({ name: 'qa-knowledge-tests', version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

/**
 * Calls a tool and returns its parsed JSON, or { rejected: true } when the schema refused it.
 * @param {Client} client @param {string} name @param {Record<string, unknown>} args
 */
async function call(client, name, args) {
  try {
    const res = /** @type {any} */ (await client.callTool({ name, arguments: args }));
    if (res.isError) return { rejected: true, message: res.content?.[0]?.text };
    return JSON.parse(res.content[0].text);
  } catch (error) {
    return { rejected: true, message: String(error) };
  }
}

/** Every evidence item anywhere in a tool's output. @param {any} out */
function allEvidence(out) {
  return [
    ...(out.results ?? []),
    ...Object.values(out.groups ?? {}).flat(),
    ...(out.points ?? []).flatMap((/** @type {any} */ p) => p.tests),
    ...(out.pairs ?? []).flatMap((/** @type {any} */ p) => [p.a, p.b]),
  ];
}

const SAMPLE_CALLS = /** @type {const} */ ([
  ['search_knowledge', { query: 'How does the suite avoid logging in before every test?' }],
  ['analyze_requirement', { text: 'New requirement: the API must reject requests that use an expired session.' }],
  ['find_coverage_gaps', { requirementIdOrText: 'REQ-ADMIN-SEARCH' }],
  ['find_coverage_gaps', { requirementIdOrText: '- Searching by username shows the user\n- Exporting users to CSV is possible' }],
  ['find_duplicate_tests', {}],
  ['find_duplicate_tests', { text: 'Add an employee and verify an employee ID is generated' }],
  ['find_related_bugs', { query: 'timed out waiting for the login error alert' }],
]);

test('lists exactly the five read-only tools, each with an input schema', async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
  const search = /** @type {any} */ (tools.find((t) => t.name === 'search_knowledge'));
  expect(search.inputSchema.properties.k.maximum).toBe(LIMITS.k);
  expect(search.inputSchema.properties.query.maxLength).toBe(LIMITS.query);
});

test('invalid input is rejected by the schema before any tool code runs', async () => {
  const client = await connect();
  const cases = [
    ['search_knowledge', { query: 'pagination', k: LIMITS.k + 1 }],
    ['search_knowledge', { query: 'pagination', k: 0 }],
    ['search_knowledge', { query: 'pagination', k: 2.5 }],
    ['search_knowledge', { query: 'x'.repeat(LIMITS.query + 1) }],
    ['search_knowledge', { query: '' }],
    ['search_knowledge', { query: 'pagination', type: 'secrets' }],
    ['analyze_requirement', { text: 'y'.repeat(LIMITS.text + 1) }],
    ['find_coverage_gaps', {}],
    ['find_related_bugs', { query: 42 }],
  ];
  for (const [name, args] of cases) {
    expect(await call(client, /** @type {string} */ (name), /** @type {any} */ (args)), `${name} ${JSON.stringify(args).slice(0, 60)}`)
      .toMatchObject({ rejected: true });
  }
});

test('every tool returns JSON with a status and caveat, and all evidence matches the files on disk', async () => {
  const client = await connect();
  for (const [name, args] of SAMPLE_CALLS) {
    const out = await call(client, name, args);
    expect(out.rejected, `${name} should not be rejected: ${out.message ?? ''}`).toBeUndefined();
    expect(['ok', 'no_relevant_evidence']).toContain(out.status);
    expect(out.caveat).toMatch(/evidence, not proof/);
    for (const e of allEvidence(out)) {
      expect.soft(evidenceProblem(e), `${name} → ${e.source}:${e.startLine}`).toBeNull();
      expect.soft(e).toEqual(expect.objectContaining({ type: expect.any(String), startLine: expect.any(Number), endLine: expect.any(Number), score: expect.any(Number) }));
    }
  }
});

test('coverage: unknown ids are reported, free-text bullets become separate points', async () => {
  const client = await connect();
  expect(await call(client, 'find_coverage_gaps', { requirementIdOrText: 'REQ-DOES-NOT-EXIST' })).toMatchObject({ status: 'unknown_requirement' });
  const free = await call(client, 'find_coverage_gaps', { requirementIdOrText: '- Searching by username shows the user\n- Exporting users to CSV is possible' });
  expect(free.points.map((/** @type {any} */ p) => p.id)).toEqual(['P1', 'P2']);
  for (const p of free.points) expect(['covered', 'weak', 'uncovered']).toContain(p.status);
});

test('read-only at runtime: no file writes, child processes or network calls during any tool call', async () => {
  const client = await connect();
  /** @type {string[]} */
  const attempts = [];
  /** @type {[any, string][]} */
  const targets = [
    [fs, 'writeFileSync'], [fs, 'appendFileSync'], [fs, 'mkdirSync'], [fs, 'rmSync'], [fs, 'unlinkSync'], [fs, 'renameSync'],
    [fs.promises, 'writeFile'], [fs.promises, 'appendFile'], [fs.promises, 'rm'],
    [childProcess, 'exec'], [childProcess, 'execFile'], [childProcess, 'execFileSync'], [childProcess, 'spawn'], [childProcess, 'spawnSync'],
    [globalThis, 'fetch'],
  ];
  const originals = targets.map(([obj, key]) => obj[key]);
  targets.forEach(([obj, key]) => {
    obj[key] = (/** @type {any[]} */ ...args) => {
      attempts.push(`${key}(${String(args[0]).slice(0, 80)})`);
      throw new Error(`blocked: ${key}`);
    };
  });
  try {
    // The traps must actually fire, or an empty attempts list would prove nothing.
    expect(() => fs.writeFileSync('should-not-exist.txt', 'x')).toThrow(/blocked/);
    attempts.length = 0;
    for (const [name, args] of SAMPLE_CALLS) {
      const out = await call(client, name, args);
      expect(out.rejected, `${name}: ${out.message ?? ''}`).toBeUndefined();
    }
  } finally {
    targets.forEach(([obj, key], i) => { obj[key] = originals[i]; });
  }
  expect(attempts).toEqual([]);
});
