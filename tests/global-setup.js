// @ts-check
import fs from 'node:fs';
import { loadSourcesConfig, REAL_INDEX_PATH } from '../src/config.js';
import { buildChunks } from '../src/ingest/buildChunks.js';
import { buildIndex, contentHash } from '../src/ingest/ingest.js';

/**
 * Rebuilds data/index.json when it is missing or no longer matches the source files,
 * so tests never run against a stale index. Runs offline (the model must be cached).
 */
export default async function globalSetup() {
  const config = loadSourcesConfig();
  const expected = contentHash(buildChunks(config).chunks);
  let current = null;
  if (fs.existsSync(REAL_INDEX_PATH)) {
    current = JSON.parse(fs.readFileSync(REAL_INDEX_PATH, 'utf8')).meta?.source?.contentHash ?? null;
  }
  if (current === expected) return;
  console.log(`[global-setup] ${current ? 'Sources changed' : 'No index yet'}: rebuilding ${REAL_INDEX_PATH}`);
  (await buildIndex(config, { label: 'real' })).save(REAL_INDEX_PATH);
}
