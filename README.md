# QA RAG MCP

**RAG for a Playwright test suite.** The retrieval half of Retrieval-Augmented Generation (embeddings,
vector search, calibrated relevance) runs locally over a Playwright test project and is served to AI agents
as five read-only MCP tools. Ask "which test covers X?", "is this new scenario already tested?",
"what's untested in this requirement?" or "have we seen this failure before?", and get answers that cite
the exact source file and lines.

| RAG step | Here |
|---|---|
| **Retrieve** | This project: AST chunking, local embeddings, cosine top-k, relevance threshold |
| **Augment** | MCP tools hand the evidence (file, lines, snippet) to the AI client |
| **Generate** | The AI client (e.g. Claude Code) writes the answer from that evidence |

No LLM API calls, no API keys, and after a one-time model download, no network.
Used by the agents in [mcp-playwright-project](https://github.com/Mounicakalinga6/mcp-playwright-project).

## Why

A test suite holds knowledge that is hard to search by keyword: why a locator is scoped, which test proves
a 401, what was observed when pages overlapped. Text search misses paraphrases; an LLM alone invents
answers. This system finds the real code and notes by meaning, returns them with line numbers, and says
"no relevant evidence" instead of guessing.

## Architecture

```
 source project (read-only)          knowledge/ notes (local)
 tests, pages, locators,             requirements (REQ-…), bugs (BUG-/OBS-…)
 schemas, config, plan, CI history   each citing source file:line
            │                                   │
            └──────────────┬────────────────────┘
                           ▼
   src/ingest  ── acorn AST + markdown chunkers ──►  chunks (type, source, lines, raw snippet)
                           │   normalized description + title + code comments  ("views")
                           ▼
   src/embeddings ── all-MiniLM-L6-v2, local, pinned + hash-locked ──►  384-dim vectors
                           ▼
   src/store ── JsonVectorStore (VectorStore interface) ──►  data/index.json  (gitignored)
                           ▼
   src/retrieval ── search · analyze · coverage · duplicates · bugs   (thresholds: config/thresholds.json)
                           ▼
   mcp-server/qaRagServer.js ── stdio MCP, Zod-validated, read-only ──►  AI client
```

- **Chunking by structure**: one chunk per `test()` block with its describe path (tests generated in a loop
  cover the loop), per page-object method, per top-level schema or config declaration, per locator file,
  per plan section, per requirement bullet, per bug note, per CI failure.
- **Embedded text vs evidence**: each chunk is embedded as a normalized description (title, steps, checks,
  values, comments; code identifiers split into words) plus its sentence-like title and each code comment.
  A chunk scores as its best view. Results always return the **raw source lines**.
- **Store**: one JSON file and cosine similarity, behind a 4-member `VectorStore` interface so pgvector could
  replace it later.

## Features, tools and tests

| Feature | MCP tool | Verified by |
|---|---|---|
| Search existing knowledge by meaning | `search_knowledge(query, type?, k?)` | tests/search.spec.js, tests/quality.spec.js |
| Related knowledge for a new requirement, grouped by type | `analyze_requirement(text)` | tests/quality.spec.js, tests/mcp.spec.js |
| Covered / weak / uncovered per requirement point | `find_coverage_gaps(requirementIdOrText)` | tests/quality.spec.js, tests/fixtures.spec.js |
| Proposed-scenario check and whole-suite duplicate scan | `find_duplicate_tests(text?)` | tests/quality.spec.js, tests/fixtures.spec.js |
| Related bug notes and CI failures | `find_related_bugs(query)` | tests/quality.spec.js, tests/fixtures.spec.js |
| File and line evidence on every result | all tools | evidence integrity in the search, mcp and quality specs |
| Read-only, validated inputs (k ≤ 20, length caps) | MCP server | tests/mcp.spec.js (schema rejections, runtime write/exec/network trap) |
| Offline, pinned model | embeddings | tests/embeddings.spec.js (network-blocked process, hash lock) |
| Real index contains no fixtures or secrets | ingest | tests/purity.spec.js |
| Golden answers still exist in the source | eval | tests/golden-verify.spec.js |

Every result carries `{ type, source, startLine, endLine, snippet, score, title }` and a caveat:
similarity is evidence, not proof.

## How to run

Requires Node 22 or newer. All scripts are Node, so they are written to work on Windows, macOS and Linux.

```bash
npm install
npm run setup:model                 # one time, needs network: downloads + hash-locks the model
npm run ingest                      # builds data/index.json from ../MCP_Project and knowledge/
npm run search -- "how do we avoid logging in before every test"
npm test                            # 50 tests, no browser; HTML report: npm run report
```

The source project is [mcp-playwright-project](https://github.com/Mounicakalinga6/mcp-playwright-project), cloned
next to this one as `../MCP_Project` (the default); set `QA_SOURCE_ROOT` to point elsewhere.
Tests rebuild the index automatically when the sources change. There is no CI job for this project yet:
ingest and tests are run locally.

To use the tools from an MCP client (Phase 5 registers it in the source project, after approval). Use an
absolute path, because the client starts the server from its own project folder:

```json
{ "mcpServers": { "qa-rag": { "command": "node", "args": ["/absolute/path/to/qa-rag-mcp/mcp-server/qaRagServer.js"] } } }
```

Maintenance: `npm run calibrate` recalibrates thresholds on the calibration half;
`npm run eval:baseline -- "label"` records threshold-free metrics in reports/metrics-history.jsonl.

## Quality

Measured on the evaluation half of 30 golden questions; thresholds were calibrated on the other half only.
Full report: [reports/retrieval-quality.md](reports/retrieval-quality.md).

| Target | Required | Result |
|---|---|---|
| Evidence integrity | 100% | 100% (98 items) |
| hit@3 | ≥ 0.80 | 0.875 |
| No-answer correctness | ≥ 80% | 100% |

`npm test` currently has **one known, explained failure**: the fixture check that planted coverage gaps are
reported "uncovered". See limitations.

## Honest limitations

- **Coverage is topical similarity, not assertion checking.** An untested requirement that is close in topic
  to an existing test is reported "weak", not "uncovered" (golden Q14, FIXTURE-REQ-LEND-03). The failing
  fixture test is kept as written so this stays visible.
- **Near-threshold answers are dropped.** A few correct answers score just below the 0.502 relevance
  threshold (Q05, Q06), so the tool returns nothing rather than pad no-answer questions with noise.
- **Small golden set** (30 questions): one question moves a half-set metric by 12-20 points.
- **Thin bug corpus.** CI history has one recorded run with no failures; bug evidence is three notes derived
  from test comments and commit messages.
- **Model pin workaround.** Transformers.js 4.3.2 ignores `revision` when loading the tokenizer from cache,
  so the pin is enforced by refusing to download any other Hub revision and by SHA-256 checks of the
  cached files.
- **Knowledge notes are derived, not official.** Requirements come from the planner's plan and observed test
  behaviour; OBS-001 is recorded as an observed behaviour difference, not a defect.

## What was and was not verified

Verified by running: chunk ranges against the real files; model load and offline embedding on Node 26 with
fetch and sockets blocked; MCP tools through the SDK client over the in-memory transport; schema rejections;
no file writes, child processes or network during tool calls; no fixture or `.env` secret values in the real
index; the metrics above.

Also checked once by hand: the server started as a child process answers the SDK's stdio client
(tool list and a cited search result).

Not verified: Windows (scripts are written to be portable but were run on macOS only); an AI client such
as Claude Code actually choosing and calling these tools (that is Phase 5); pgvector (out of scope).

## Layout

```
config/          sources.json, thresholds.json, model-lock.json
src/ingest/      chunkers (acorn AST, markdown, history) and index build
src/embeddings/  model loading, lock verification
src/store/       JsonVectorStore
src/retrieval/   the five tools
src/eval/        golden set, evaluation, report
mcp-server/      qaRagServer.js
knowledge/       requirement and bug notes (each cites file:line)
eval/            golden-questions.json, calibrate.js, baseline.js
test-fixtures/   synthetic library app (FIXTURE- ids), never in the real index
tests/           Playwright specs (no browser)
reports/         retrieval-quality.md, metrics-history.jsonl
```
