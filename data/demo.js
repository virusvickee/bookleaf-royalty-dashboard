import { readFileSync } from 'node:fs';

const SAMPLE_URL = new URL('../bookleaf_sample_data.json', import.meta.url);

/**
 * Load the authoritative 10-author / 18-book BookLeaf dataset from bookleaf_sample_data.json.
 * Returns a fresh clone on each call so tests and servers never mutate shared fixtures.
 */
export function loadSampleAuthors() {
  const raw = JSON.parse(readFileSync(SAMPLE_URL, 'utf8'));
  return structuredClone(raw.authors);
}

export const demoAuthors = loadSampleAuthors;
