// @ts-check

/** @typedef {import('./index.js').RawChunk} RawChunk */

/**
 * One chunk per failed or flaky test inside each run of ci/history/test-history.jsonl.
 * A run with no failures produces no chunks: passing runs carry no bug evidence.
 * Corrupt lines are skipped rather than failing the whole ingest.
 * @param {string} code
 * @returns {RawChunk[]}
 */
export function chunkHistoryJsonl(code) {
  /** @type {RawChunk[]} */
  const chunks = [];
  code.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    let run;
    try {
      run = JSON.parse(line);
    } catch {
      return;
    }
    for (const [testId, failure] of Object.entries(run.failures ?? {})) {
      const outcome = run.tests?.[testId] ?? 'unknown';
      chunks.push({
        startLine: i + 1,
        endLine: i + 1,
        title: `Build #${run.build ?? '?'}: ${testId}`,
        text: `Jenkins build #${run.build ?? '?'} on ${run.startTime}: test "${testId}" ended ${outcome}` +
          ` after ${failure.attempts ?? '?'} attempt(s); failure kind ${failure.kind ?? 'unknown'}; error: ${failure.error ?? 'not recorded'}`,
        meta: { build: run.build ?? null, testId, outcome, kind: failure.kind ?? null },
      });
    }
  });
  return chunks;
}
