// Runs once before the browser tests: seeds the demo boards into a temporary database, which each test copies.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PICTURES = 'http://ema-demo.invalid'; // the demo's pictures: fixtures.js serves them from public/

export default function seed() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ema-e2e-'));
  const r = spawnSync(process.execPath, ['scripts/demo-seed.js', dir], { cwd: root, env: { ...process.env, EMA_DEMO_URL: PICTURES }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`the demo seed failed: ${r.stderr}`);
  process.env.EMA_E2E_SEED = dir; // handed to the test workers
  return () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
