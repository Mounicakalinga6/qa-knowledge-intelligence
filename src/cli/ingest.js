// @ts-check
// npm run ingest: rebuilds data/index.json (the real index) from the source project
// and knowledge/ notes. Runs offline once `npm run setup:model` has been done.
import { loadSourcesConfig, REAL_INDEX_PATH } from '../config.js';
import { buildIndex } from '../ingest/ingest.js';

const started = Date.now();
const config = loadSourcesConfig();
const store = await buildIndex(config, { label: 'real' });
store.save(REAL_INDEX_PATH);

const { meta } = store;
console.log(`Indexed ${meta.chunks} chunks from ${meta.files} files in ${Date.now() - started} ms`);
console.log(`By type: ${Object.entries(meta.counts).map(([t, n]) => `${t} ${n}`).join(', ')}`);
console.log(`Source: ${config.sourceRoot} @ ${meta.source.commit?.slice(0, 7) ?? 'no git'}`);
console.log(`Wrote ${REAL_INDEX_PATH}`);
