import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
let stopping = false;
const children = [];

function launch(label, args) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true
  });
  children.push(child);
  child.on('error', (error) => {
    console.error(`[${label}] failed to start: ${error.message}`);
    stop(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`[${label}] exited (${signal || (code ?? 'unknown')}); stopping the other process.`);
      stop(typeof code === 'number' ? code : 1);
    }
  });
  return child;
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill();
  }
  setTimeout(() => process.exit(code), 350).unref();
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

launch('Vite', [viteCli, '--host', '0.0.0.0']);
launch('Auction server', ['--watch', path.join(root, 'server', 'index.js')]);
