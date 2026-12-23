// Reads src/data/words.ts and writes server/GameCore/Data/words.json.
// Run from anywhere: node scripts/export-words.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const sourcePath = resolve(root, 'src/data/words.ts');
const outputPath = resolve(root, 'server/GameCore/Data/words.json');

let pairs = null;

// Node 26 can import TypeScript directly by stripping type annotations.
// If that fails (older Node or unsupported syntax), fall back to reading the object literals.
try {
  const sourceUrl = new URL('../src/data/words.ts', import.meta.url).href;
  const module = await import(sourceUrl);
  if (Array.isArray(module.WORDS)) {
    pairs = module.WORDS.map((pair) => ({
      category: pair.category,
      a: pair.a,
      b: pair.b,
      hint: pair.hint,
    }));
  }
} catch (error) {
  // Fall through to the regex parser below.
}

if (pairs === null) {
  const text = readFileSync(sourcePath, 'utf8');
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const pattern = /\{\s*category:\s*"([^"]+)"\s*,\s*a:\s*"([^"]+)"\s*,\s*b:\s*"([^"]+)"\s*,\s*hint:\s*"([^"]+)"\s*\}/g;
  pairs = [];
  let match;
  while ((match = pattern.exec(stripped)) !== null) {
    pairs.push({ category: match[1], a: match[2], b: match[3], hint: match[4] });
  }
}

if (pairs.length === 0) {
  throw new Error('No word pairs were found in src/data/words.ts');
}

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(pairs, null, 2) + '\n');
console.log(`Exported ${pairs.length} word pairs to ${outputPath}`);
