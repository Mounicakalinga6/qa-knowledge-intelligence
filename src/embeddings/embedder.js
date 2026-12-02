// @ts-check
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env, pipeline } from '@huggingface/transformers';
import { PROJECT_ROOT } from '../config.js';

/**
 * The embedding model. `revision` is the exact Hugging Face commit this project was built
 * and calibrated against. Transformers.js 4.3.2 ignores `revision` when loading the
 * tokenizer from the local cache, so the pin is enforced differently: setup refuses to
 * download unless the Hub's current revision equals this one, and every load checks the
 * cached files against the SHA-256 hashes in config/model-lock.json.
 */
export const MODEL = Object.freeze({
  id: 'Xenova/all-MiniLM-L6-v2',
  revision: '751bff37182d3f1213fa05d7196b954e230abad9',
  dtype: /** @type {const} */ ('fp32'),
  dimensions: 384,
});

/** Downloaded model files live here (gitignored). */
export const MODEL_CACHE_DIR = path.join(PROJECT_ROOT, 'models');
export const MODEL_LOCK_PATH = path.join(PROJECT_ROOT, 'config', 'model-lock.json');

/** Files the pipeline needs, relative to the model's cache folder. */
export const MODEL_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx'];

env.cacheDir = MODEL_CACHE_DIR;
// Local-only by default. Only `npm run setup:model` turns downloads on, once.
env.allowRemoteModels = false;

/** @param {string} rel */
export const modelFilePath = (rel) => path.join(MODEL_CACHE_DIR, ...MODEL.id.split('/'), ...rel.split('/'));

/** SHA-256 of each model file. Throws if a file is missing. */
export function hashModelFiles() {
  return Object.fromEntries(
    MODEL_FILES.map((rel) => [rel, crypto.createHash('sha256').update(fs.readFileSync(modelFilePath(rel))).digest('hex')])
  );
}

/** Throws unless the cached files exist and match config/model-lock.json. */
export function verifyModelLock() {
  if (!fs.existsSync(MODEL_LOCK_PATH)) {
    throw new Error('config/model-lock.json is missing. Run `npm run setup:model` once (needs network).');
  }
  const lock = JSON.parse(fs.readFileSync(MODEL_LOCK_PATH, 'utf8'));
  if (lock.model !== MODEL.id || lock.revision !== MODEL.revision) {
    throw new Error(`config/model-lock.json is for ${lock.model}@${lock.revision}, expected ${MODEL.id}@${MODEL.revision}.`);
  }
  for (const rel of MODEL_FILES) {
    if (!fs.existsSync(modelFilePath(rel))) {
      throw new Error(`Model file ${rel} is not cached. Run \`npm run setup:model\` once (needs network).`);
    }
  }
  const actual = hashModelFiles();
  const changed = MODEL_FILES.filter((rel) => actual[rel] !== lock.sha256[rel]);
  if (changed.length) {
    throw new Error(`Cached model files differ from config/model-lock.json: ${changed.join(', ')}. Re-run \`npm run setup:model\`.`);
  }
}

/** @type {Promise<any> | undefined} */
let extractorPromise;

/**
 * The feature-extraction pipeline, loaded once per process.
 * @param {{ allowDownload?: boolean }} [options]
 */
export function getExtractor({ allowDownload = false } = {}) {
  env.allowRemoteModels = allowDownload;
  if (!extractorPromise && !allowDownload) verifyModelLock();
  extractorPromise ??= pipeline('feature-extraction', MODEL.id, { dtype: MODEL.dtype }).catch(
    (/** @type {unknown} */ error) => {
      extractorPromise = undefined;
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Could not load the embedding model ${MODEL.id}` +
          (allowDownload ? '' : ' from the local cache. Run `npm run setup:model` once (needs network)') +
          `: ${reason}`
      );
    }
  );
  return extractorPromise;
}

/**
 * Mean-pooled, L2-normalized sentence embeddings, so a dot product is the cosine similarity.
 * @param {string[]} texts
 * @param {{ allowDownload?: boolean }} [options]
 * @returns {Promise<number[][]>}
 */
export async function embed(texts, options) {
  if (texts.length === 0) return [];
  const extractor = await getExtractor(options);
  const output = await extractor(texts, { pooling: 'mean', normalize: true });
  return output.tolist();
}

/**
 * Cosine similarity of two vectors (works whether or not they are normalized).
 * @param {number[]} a
 * @param {number[]} b
 */
export function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
