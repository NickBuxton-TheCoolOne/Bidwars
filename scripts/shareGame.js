// scripts/shareGame.js — run the game locally and share it through a Cloudflare quick tunnel.
//
// Usage (from the repo root):   npm run share
//
// Starts, in order:
//   1. npm start                   the Fastify server (waits until /healthz answers)
//   2. npm run worker              the round-resolution worker
//   3. cloudflared tunnel --url http://localhost:<PORT>
// then prints the public https://….trycloudflare.com address participants open.
// PORT comes from .env (default 3000, same as js/server.js). Ctrl+C stops all three; if any one of them
// exits, the others are stopped too.
//
// Needs SQL Server and Redis running (see README) and cloudflared installed
// (winget install --id Cloudflare.cloudflared). The quick-tunnel address changes
// every run and works only while this script is running.
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const isWindows = process.platform === 'win32';
const healthTimeoutMs = 30000;
const tunnelTimeoutMs = 60000;

// Only PORT is read from .env; nothing else in it is touched or printed.
function readPort() {
  if (process.env.PORT) return Number(process.env.PORT);
  const envPath = path.join(repoRoot, '.env');
  if (fs.existsSync(envPath)) {
    const match = fs.readFileSync(envPath, 'utf8').match(/^\s*PORT\s*=\s*(\d+)\s*$/m);
    if (match) return Number(match[1]);
  }
  return 3000;
}

// The public address cloudflared prints for a quick tunnel, or null.
function findTunnelUrl(text) {
  const match = String(text).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
  return match ? match[0] : null;
}

// cloudflared from PATH, or its default Windows install folder (a terminal opened
// before installing it may not have the updated PATH yet).
function cloudflaredCommand() {
  const onPath = spawnSync(isWindows ? 'where' : 'which', ['cloudflared'], { encoding: 'utf8' });
  if (onPath.status === 0) return 'cloudflared';
  const fallback = 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';
  if (isWindows && fs.existsSync(fallback)) return fallback;
  return null;
}

const children = [];
let shuttingDown = false;

// Prefix each output line with the process name so the three logs stay readable.
function pipeWithPrefix(stream, label, onText) {
  let buffered = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    if (onText) onText(chunk);
    buffered += chunk;
    const lines = buffered.split(/\r?\n/);
    buffered = lines.pop();
    for (const line of lines) if (line.trim()) console.log(`[${label}] ${line}`);
  });
}

function start(label, command, args, { onText, quiet = false } = {}) {
  // npm is a .cmd file on Windows, which needs a shell; cloudflared is a plain .exe.
  // With a shell, pass one command string (Node deprecates separate args with shell: DEP0190);
  // the npm commands here are fixed strings, never user input.
  const useShell = isWindows && command === 'npm';
  const child = useShell
    ? spawn([command, ...args].join(' '), { cwd: repoRoot, shell: true, windowsHide: true })
    : spawn(command, args, { cwd: repoRoot, windowsHide: true });
  children.push(child);
  let recent = '';
  if (quiet) {
    // Tunnel logs are noisy: keep the last few KB and show them only if it fails.
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        recent = (recent + chunk).slice(-4000);
        if (onText) onText(chunk);
      });
    }
  } else {
    pipeWithPrefix(child.stdout, label, onText);
    pipeWithPrefix(child.stderr, label, onText);
  }
  child.on('error', (err) => fail(`${label} could not start: ${err.message}`));
  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    if (recent) console.error(recent);
    fail(`${label} stopped unexpectedly (${signal || 'exit code ' + code}).`);
  });
  return child;
}

function stopAll() {
  for (const child of children) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    if (isWindows) {
      // child.kill() would leave npm's node process running on Windows; end the whole tree.
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  }
}

function shutDown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\nStopping the tunnel, worker and server…');
  stopAll();
  process.exit(code);
}

function fail(message) {
  if (shuttingDown) return;
  console.error(`\n✖ ${message}`);
  shutDown(1);
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// True if something already accepts connections on the port. Checked before starting,
// so an already-running game is not mistaken for the server this script starts.
function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (inUse) => { socket.destroy(); resolve(inUse); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(1500, () => done(false));
  });
}

async function waitForServer(port) {
  const deadline = Date.now() + healthTimeoutMs;
  while (Date.now() < deadline) {
    if (shuttingDown) return;
    try {
      const res = await fetch(`http://localhost:${port}/healthz`);
      if (res.ok) return;
    } catch {
      // Not listening yet.
    }
    await sleep(500);
  }
  fail(`The server did not answer http://localhost:${port}/healthz within ${healthTimeoutMs / 1000} s. Check that SQL Server and Redis are running.`);
}

function printBanner(url) {
  const lines = [
    'Bidwars is live! Players join at:',
    '',
    `  ${url}`,
    '',
    'Host sign-in:  ' + url + '/staffLogin.html',
    'Big screen:    open the host page after starting a match.',
    '',
    'Press Ctrl+C to stop the game and close the link.',
  ];
  const width = Math.max(...lines.map((l) => l.length)) + 4;
  const bar = '═'.repeat(width);
  console.log(`\n╔${bar}╗`);
  for (const line of lines) console.log(`║  ${line.padEnd(width - 2)}║`);
  console.log(`╚${bar}╝\n`);
}

async function main() {
  const port = readPort();
  const cloudflared = cloudflaredCommand();
  if (!cloudflared) {
    console.error('✖ cloudflared is not installed. Install it with: winget install --id Cloudflare.cloudflared');
    process.exit(1);
  }

  if (await portInUse(port)) {
    console.error(`✖ Something is already running on port ${port} (the game may already be running, e.g. from npm start).`);
    console.error('  Stop it first (Ctrl+C in its terminal), then run npm run share again.');
    process.exit(1);
  }

  process.on('SIGINT', () => shutDown(0));
  process.on('SIGTERM', () => shutDown(0));

  console.log(`Starting the server on port ${port}…`);
  start('server', 'npm', ['start']);
  await waitForServer(port);
  if (shuttingDown) return;
  console.log('Server is up. Starting the round-resolution worker…');

  start('worker', 'npm', ['run', 'worker']);
  console.log('Opening a Cloudflare tunnel…');

  let found = false;
  const tunnelTimer = setTimeout(() => {
    if (!found) fail(`cloudflared did not report a public address within ${tunnelTimeoutMs / 1000} s.`);
  }, tunnelTimeoutMs);
  start('tunnel', cloudflared, ['tunnel', '--url', `http://localhost:${port}`], {
    quiet: true,
    onText: (text) => {
      if (found) return;
      const url = findTunnelUrl(text);
      if (!url) return;
      found = true;
      clearTimeout(tunnelTimer);
      printBanner(url);
    },
  });
}

if (require.main === module) {
  main().catch((err) => fail(err.message));
}

module.exports = { findTunnelUrl, readPort };
