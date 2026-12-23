#!/usr/bin/env node
// Run the API (port 4000) and the Vite dev server (port 5173) together.
// The front end proxies /api -> localhost:4000, so login needs both running.
const { spawn } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const children = [
  { name: 'api', child: spawn(process.execPath, ['server/index.cjs'], { cwd: root, stdio: 'inherit' }) },
  // Launch Vite through Node so Windows paths containing spaces work too.
  { name: 'web', child: spawn(process.execPath, [viteCli], { cwd: root, stdio: 'inherit' }) },
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 300);
}

for (const { name, child } of children) {
  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    // If the API dies (port in use, bad env, missing native module) take the
    // whole command down too instead of leaving a front end that can't log in.
    console.error(`${name} exited (${signal || code}). Stopping both processes.`);
    shutdown(code ?? 1);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
