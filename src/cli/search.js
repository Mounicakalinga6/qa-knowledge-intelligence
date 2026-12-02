// @ts-check
// npm run search -- "<query>" [--type test] [--k 5]
import { parseArgs } from 'node:util';
import { loadContext } from '../retrieval/context.js';
import { searchKnowledge } from '../retrieval/searchKnowledge.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { type: { type: 'string' }, k: { type: 'string' } },
});
const query = positionals.join(' ').trim();
if (!query) {
  console.error('Usage: npm run search -- "<query>" [--type test|page|locator|schema|config|plan|requirement|bug|history] [--k 5]');
  process.exit(2);
}

const result = await searchKnowledge(loadContext(), { query, type: values.type, k: values.k ? Number(values.k) : 5 });
if (result.status !== 'ok') {
  console.log(`No relevant evidence for "${query}".`);
} else {
  for (const r of result.results) {
    console.log(`\n${r.score.toFixed(3)}  [${r.type}] ${r.source}:${r.startLine}-${r.endLine}  ${r.title}`);
    console.log(r.snippet.split('\n').slice(0, 6).map((l) => `    ${l}`).join('\n'));
  }
}
console.log(`\n${result.caveat}`);
