#!/usr/bin/env node
/**
 * Scans every git-tracked file for secret-shaped strings.
 * Clean run prints `CLEAN` (exit 0); a hit prints the file names (exit 1).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PATTERN = /sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]{24,}/;

const listed = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
const files = listed.split('\0').filter((file) => file !== '');

const hits = [];
for (const file of files) {
  const absolute = path.join(ROOT, file);
  let buffer;
  try {
    buffer = fs.readFileSync(absolute);
  } catch {
    continue;
  }
  if (buffer.includes(0)) continue; // binary fixture
  const text = buffer.toString('utf8');
  if (PATTERN.test(text)) hits.push(file);
}

if (hits.length > 0) {
  for (const file of hits) console.log(file);
  console.error(`secret-scan: ${hits.length} tracked file(s) look like they contain a secret`);
  process.exit(1);
}

console.log('CLEAN');
