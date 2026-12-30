// Runs every browser script against the built site, a few at a time, and fails if any of them fails.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

for (const name of ['MONGODB_TEST_PORT', 'CHROMIUM_PATH']) if (!process.env[name]) throw new Error(name + ' is required');
const files = readdirSync(new URL('.', import.meta.url)).filter(name => /^test-.*-browser\.mjs$/.test(name)).map(name => 'scripts/' + name);
const { status } = spawnSync(process.execPath, ['--test', '--test-concurrency=3', ...files], { stdio: 'inherit', env: { ...process.env, SITE_BUILT: '1' } });
process.exitCode = status ?? 1;
