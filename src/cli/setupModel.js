// @ts-check
// One-time model download: the only command that needs network.
// 1. Confirms the Hub's current revision of the model equals the pinned MODEL.revision.
// 2. Downloads it into ./models.
// 3. Writes config/model-lock.json with each file's SHA-256, which every later run checks offline.
import fs from 'node:fs';
import { embed, hashModelFiles, MODEL, MODEL_CACHE_DIR, MODEL_LOCK_PATH } from '../embeddings/embedder.js';

const info = await fetch(`https://huggingface.co/api/models/${MODEL.id}`).then((r) => {
  if (!r.ok) throw new Error(`Hugging Face API returned ${r.status} for ${MODEL.id}`);
  return r.json();
});
if (info.sha !== MODEL.revision) {
  console.error(
    `The Hub's current revision of ${MODEL.id} is ${info.sha}, but this project is pinned to ${MODEL.revision}.\n` +
      'Not downloading: a different model would change every score. Review the change before updating the pin.'
  );
  process.exit(1);
}

const started = Date.now();
const [vector] = await embed(['model download check'], { allowDownload: true });
if (vector.length !== MODEL.dimensions) {
  console.error(`Expected ${MODEL.dimensions} dimensions, got ${vector.length}`);
  process.exit(1);
}

const lock = { model: MODEL.id, revision: MODEL.revision, dtype: MODEL.dtype, sha256: hashModelFiles() };
fs.writeFileSync(MODEL_LOCK_PATH, `${JSON.stringify(lock, null, 2)}\n`);
console.log(`Model ${MODEL.id} @ ${MODEL.revision.slice(0, 7)} cached in ${MODEL_CACHE_DIR} (${Date.now() - started} ms)`);
console.log(`Wrote ${MODEL_LOCK_PATH}`);
