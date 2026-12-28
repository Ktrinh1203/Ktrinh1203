#!/usr/bin/env node
/**
 * Isolated Node-RED v5.0.12 runtime launcher, health probe, and installer.
 *
 * - Installs ONLY node-red@5.0.12 (zero contrib nodes) into an external directory
 *   strictly outside the repository root.
 * - Verifies all 4 canonical tabs in node_red/flows.json and syncs flows.json &
 *   settings.js to <userDir> via SHA-256 comparison (never mutating canonical files).
 * - Bootstraps/validates secrets via bootstrap-nodered-env.mjs (unless --no-bootstrap).
 * - Redacts active secret values from all child stdout/stderr lines.
 * - Enforces port-conflict fail-closed check (exit 2) and clean process-tree shutdown.
 */

import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { loadBootstrappedSecrets } from './bootstrap-nodered-env.mjs';

const NODE_RED_VERSION = '5.0.12';
const REQUIRED_FLOW_TABS = [
  'ESP32 Hardware Gateway',
  'Edge AI & Alert Router',
  'qEEG Epoch Forwarder',
  'ESP32 Test Simulator',
];

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NODE_RED_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(NODE_RED_DIR, '..');

function getDefaultInstallDir() {
  const envDir = (process.env.NODERED_ISOLATED_DIR || '').trim();
  if (envDir) {
    return path.resolve(envDir);
  }
  if (process.platform === 'win32') {
    const localAppData = (process.env.LOCALAPPDATA || '').trim();
    if (localAppData) {
      return path.join(localAppData, 'NeuroLink', `nodered-${NODE_RED_VERSION}`);
    }
  } else {
    const xdgDataHome = (process.env.XDG_DATA_HOME || '').trim();
    const homeDir = os.homedir();
    const baseDataDir = xdgDataHome || (homeDir ? path.join(homeDir, '.local', 'share') : '');
    if (baseDataDir) {
      return path.join(baseDataDir, 'neurolink', `nodered-${NODE_RED_VERSION}`);
    }
  }
  return path.join(os.tmpdir(), `nl-nodered-${NODE_RED_VERSION}`);
}

function parseArgs(argv) {
  const opts = {
    mode: 'start',
    installDir: getDefaultInstallDir(),
    host: undefined,
    port: undefined,
    noBootstrap: false,
    requireExpress: false,
    rootDir: REPO_ROOT,
    serverEnvPath: undefined,
    nodeRedEnvPath: undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--mode' && i + 1 < argv.length) {
      opts.mode = String(argv[++i]).trim();
    } else if (arg.startsWith('--mode=')) {
      opts.mode = arg.slice('--mode='.length).trim();
    } else if (arg === '--dir' && i + 1 < argv.length) {
      opts.installDir = path.resolve(String(argv[++i]).trim());
    } else if (arg.startsWith('--dir=')) {
      opts.installDir = path.resolve(arg.slice('--dir='.length).trim());
    } else if (arg === '--host' && i + 1 < argv.length) {
      opts.host = String(argv[++i]).trim();
    } else if (arg.startsWith('--host=')) {
      opts.host = arg.slice('--host='.length).trim();
    } else if (arg === '--port' && i + 1 < argv.length) {
      opts.port = String(argv[++i]).trim();
    } else if (arg.startsWith('--port=')) {
      opts.port = arg.slice('--port='.length).trim();
    } else if (arg === '--root' && i + 1 < argv.length) {
      opts.rootDir = path.resolve(String(argv[++i]).trim());
    } else if (arg.startsWith('--root=')) {
      opts.rootDir = path.resolve(arg.slice('--root='.length).trim());
    } else if (arg === '--server-env' && i + 1 < argv.length) {
      opts.serverEnvPath = path.resolve(String(argv[++i]).trim());
    } else if (arg.startsWith('--server-env=')) {
      opts.serverEnvPath = path.resolve(arg.slice('--server-env='.length).trim());
    } else if (arg === '--nodered-env' && i + 1 < argv.length) {
      opts.nodeRedEnvPath = path.resolve(String(argv[++i]).trim());
    } else if (arg.startsWith('--nodered-env=')) {
      opts.nodeRedEnvPath = path.resolve(arg.slice('--nodered-env='.length).trim());
    } else if (arg === '--no-bootstrap') {
      opts.noBootstrap = true;
    } else if (arg === '--require-express') {
      opts.requireExpress = true;
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }
  return opts;
}

function assertOutsideRepo(targetDir) {
  const resolved = path.resolve(targetDir);
  const rel = path.relative(REPO_ROOT, resolved);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error(`Isolated Node-RED directory must be outside repository root (${REPO_ROOT}): ${resolved}`);
  }
  return resolved;
}

function requireEnvSecret(name) {
  const val = (process.env[name] || '').trim();
  if (!val) {
    throw new Error(`Missing required environment variable ${name} (fail closed; no default secret).`);
  }
  return val;
}

function resolveRuntimeSecretsAndConfig(opts, { checkOnly = false, requireCredential = true } = {}) {
  let ingestSecret = '';
  let credentialSecret = '';
  let fileVars = {};

  if (opts.noBootstrap) {
    ingestSecret = requireEnvSecret('NODERED_INGEST_SECRET');
    credentialSecret = requireCredential
      ? requireEnvSecret('NODERED_CREDENTIAL_SECRET')
      : (process.env.NODERED_CREDENTIAL_SECRET || '').trim();
  } else {
    const bootstrapped = loadBootstrappedSecrets({
      checkOnly,
      rootDir: opts.rootDir,
      serverEnvPath: opts.serverEnvPath,
      nodeRedEnvPath: opts.nodeRedEnvPath,
    });
    ingestSecret = bootstrapped.ingestSecret;
    credentialSecret = bootstrapped.credentialSecret;
    fileVars = bootstrapped.noderedVars || {};
  }

  const host =
    (opts.host || '').trim() ||
    (process.env.NODERED_HOST || '').trim() ||
    (fileVars.NODERED_HOST || '').trim() ||
    '127.0.0.1';

  const rawPortInput =
    (opts.port || '').trim() ||
    (process.env.NODERED_PORT || '').trim() ||
    (fileVars.NODERED_PORT || '').trim() ||
    '1880';
  const parsedPort = Number.parseInt(rawPortInput, 10);
  if (!Number.isFinite(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error(`Invalid NODERED_PORT: "${rawPortInput}".`);
  }

  const apiBaseUrl = (
    (process.env.NEUROLINK_API_URL || '').trim() ||
    (fileVars.NEUROLINK_API_URL || '').trim() ||
    'http://127.0.0.1:4000'
  ).replace(/\/+$/, '');

  const qeegBaseUrl = (
    (process.env.NEUROLINK_QEEG_URL || '').trim() ||
    (fileVars.NEUROLINK_QEEG_URL || '').trim() ||
    apiBaseUrl
  ).replace(/\/+$/, '');

  const enableAdminRaw =
    (process.env.NODERED_ENABLE_ADMIN || '').trim() ||
    (fileVars.NODERED_ENABLE_ADMIN || '').trim() ||
    'false';
  const enableAdmin = enableAdminRaw === 'true' ? 'true' : 'false';

  return {
    ingestSecret,
    credentialSecret,
    host,
    port: parsedPort,
    apiBaseUrl,
    qeegBaseUrl,
    enableAdmin,
  };
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function verifyCanonicalFlows(flowsPath = path.join(NODE_RED_DIR, 'flows.json')) {
  if (!fs.existsSync(flowsPath)) {
    throw new Error(`Canonical flows.json not found at ${flowsPath}.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(flowsPath, 'utf8'));
  } catch (err) {
    throw new Error(`Canonical flows.json is invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error('Canonical flows.json must be a JSON array.');
  }
  const tabLabels = new Set(
    parsed.filter((node) => node && node.type === 'tab' && typeof node.label === 'string').map((node) => node.label),
  );
  const missingTabs = REQUIRED_FLOW_TABS.filter((label) => !tabLabels.has(label));
  if (missingTabs.length > 0) {
    throw new Error(`Canonical flows.json is missing required tab(s): ${missingTabs.join(', ')}.`);
  }
  return [...tabLabels];
}

export function ensureIsolatedInstall(installDir) {
  const safeInstallDir = assertOutsideRepo(installDir);
  fs.mkdirSync(safeInstallDir, { recursive: true });

  const nodeRedPkgPath = path.join(safeInstallDir, 'node_modules', 'node-red', 'package.json');
  const nodeRedEntry = path.join(safeInstallDir, 'node_modules', 'node-red', 'red.js');

  if (fs.existsSync(nodeRedPkgPath)) {
    let installedVersion = '';
    try {
      const nrPkg = JSON.parse(fs.readFileSync(nodeRedPkgPath, 'utf8'));
      installedVersion = String(nrPkg.version || '').trim();
    } catch (err) {
      throw new Error(
        `Corrupt isolated node-red package.json at ${nodeRedPkgPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (installedVersion !== NODE_RED_VERSION) {
      throw new Error(
        `Isolated runtime version mismatch at ${safeInstallDir}: found node-red@${installedVersion || 'unknown'}, expected pinned node-red@${NODE_RED_VERSION}. Remove or specify a clean --dir.`,
      );
    }
    if (!fs.existsSync(nodeRedEntry)) {
      throw new Error(`Isolated node-red@${NODE_RED_VERSION} entrypoint missing at ${nodeRedEntry}.`);
    }
    return { nodeRedEntry, reused: true, version: installedVersion, installDir: safeInstallDir };
  }

  const pkgPath = path.join(safeInstallDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        {
          name: 'neurolink-isolated-nodered',
          version: '1.0.0',
          private: true,
          dependencies: {
            'node-red': NODE_RED_VERSION,
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
  }

  console.log(`[isolated-nodered] Installing node-red@${NODE_RED_VERSION} into ${safeInstallDir} (zero contrib nodes)...`);
  const installArgs = ['install', '--no-audit', '--no-fund', '--omit=dev', '--save-exact', `node-red@${NODE_RED_VERSION}`];
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', `npm ${installArgs.join(' ')}`], {
          cwd: safeInstallDir,
          stdio: 'inherit',
          shell: false,
        })
      : spawnSync('npm', installArgs, {
          cwd: safeInstallDir,
          stdio: 'inherit',
          shell: false,
        });

  if (res.error) {
    throw new Error(`Failed to invoke npm for node-red@${NODE_RED_VERSION}: ${res.error.message}`);
  }
  if (res.status !== 0 || !fs.existsSync(nodeRedEntry) || !fs.existsSync(nodeRedPkgPath)) {
    throw new Error(`Failed to install node-red@${NODE_RED_VERSION} into ${safeInstallDir} (exit=${res.status ?? 'unknown'}).`);
  }

  const installedPkg = JSON.parse(fs.readFileSync(nodeRedPkgPath, 'utf8'));
  if (installedPkg.version !== NODE_RED_VERSION) {
    throw new Error(
      `Installed node-red version mismatch after install: got ${installedPkg.version}, expected ${NODE_RED_VERSION}.`,
    );
  }

  return { nodeRedEntry, reused: false, version: installedPkg.version, installDir: safeInstallDir };
}

function syncFileBySha256(srcPath, destPath) {
  const srcHash = sha256File(srcPath);
  if (fs.existsSync(destPath)) {
    const destHash = sha256File(destPath);
    if (srcHash === destHash) {
      return { copied: false, sha256: srcHash };
    }
  }
  fs.copyFileSync(srcPath, destPath);
  return { copied: true, sha256: srcHash };
}

export function syncUserDir(installDir) {
  const safeInstallDir = assertOutsideRepo(installDir);
  verifyCanonicalFlows(path.join(NODE_RED_DIR, 'flows.json'));

  const userDir = path.join(safeInstallDir, 'userDir');
  fs.mkdirSync(userDir, { recursive: true });

  const settingsSync = syncFileBySha256(path.join(NODE_RED_DIR, 'settings.js'), path.join(userDir, 'settings.js'));
  const flowsSync = syncFileBySha256(path.join(NODE_RED_DIR, 'flows.json'), path.join(userDir, 'flows.json'));

  return {
    userDir,
    settingsCopied: settingsSync.copied,
    flowsCopied: flowsSync.copied,
    flowsSha256: flowsSync.sha256,
    settingsSha256: settingsSync.sha256,
  };
}

function isTcpPortOpen(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function createLineRedactor(secrets, targetStream) {
  const activeSecrets = [...new Set(secrets.filter((s) => typeof s === 'string' && s.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  let buffer = '';

  const redactLine = (line) => {
    let out = line;
    for (const secret of activeSecrets) {
      if (out.includes(secret)) {
        out = out.split(secret).join('[REDACTED]');
      }
    }
    return out;
  };

  return {
    push(chunk) {
      buffer += chunk.toString('utf8');
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        targetStream.write(`${redactLine(line)}\n`);
      }
    },
    flush() {
      if (buffer.length > 0) {
        targetStream.write(`${redactLine(buffer)}\n`);
        buffer = '';
      }
    },
  };
}

function forceKillProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      shell: false,
    });
  } else {
    try {
      child.kill('SIGKILL');
    } catch {
      // Ignore if already exited.
    }
  }
}

async function fetchJsonSafe(url, headers = {}, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: true, status: res.status, json };
  } catch (err) {
    return {
      ok: false,
      status: null,
      json: null,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function waitForGatewayReady(probeHost, port, ingestSecret, child, timeoutMs = 20000) {
  const url = `http://${probeHost}:${port}/gateway/status`;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      return {
        ready: false,
        reason: `Node-RED exited early during startup (code=${child.exitCode}, signal=${child.signalCode || 'none'}).`,
      };
    }

    const probe = await fetchJsonSafe(url, { 'x-nodered-secret': ingestSecret }, 1500);
    if (probe.ok && probe.status === 200 && probe.json && probe.json.status === 'online') {
      return { ready: true, payload: probe.json };
    }

    await new Promise((r) => setTimeout(r, 250));
  }

  return {
    ready: false,
    reason: `Timed out waiting ${timeoutMs}ms for Node-RED ${url} to report status="online".`,
  };
}

async function runStart(opts) {
  const cfg = resolveRuntimeSecretsAndConfig(opts, { checkOnly: false, requireCredential: true });
  const installInfo = ensureIsolatedInstall(opts.installDir);
  const syncInfo = syncUserDir(installInfo.installDir);

  const probeHost = cfg.host === '0.0.0.0' || cfg.host === '::' ? '127.0.0.1' : cfg.host;
  if (await isTcpPortOpen(probeHost, cfg.port)) {
    console.error(
      `[isolated-nodered] ERROR: Port ${cfg.host}:${cfg.port} is already in use by another process (fail closed).`,
    );
    process.exit(2);
  }

  const childEnv = {
    ...process.env,
    NODERED_HOST: cfg.host,
    NODERED_PORT: String(cfg.port),
    NODERED_ENABLE_ADMIN: cfg.enableAdmin,
    NODERED_INGEST_SECRET: cfg.ingestSecret,
    NODERED_CREDENTIAL_SECRET: cfg.credentialSecret,
    NEUROLINK_API_URL: cfg.apiBaseUrl,
    NEUROLINK_QEEG_URL: cfg.qeegBaseUrl,
  };

  console.log(
    `[isolated-nodered] Starting Node-RED ${NODE_RED_VERSION} on http://${cfg.host}:${cfg.port} (userDir=${syncInfo.userDir})`,
  );

  const child = spawn(
    process.execPath,
    [installInfo.nodeRedEntry, '-u', syncInfo.userDir, '-s', path.join(syncInfo.userDir, 'settings.js'), '--no-telemetry'],
    {
      cwd: installInfo.installDir,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    },
  );

  const redactorSecrets = [cfg.ingestSecret, cfg.credentialSecret];
  const outRedactor = createLineRedactor(redactorSecrets, process.stdout);
  const errRedactor = createLineRedactor(redactorSecrets, process.stderr);

  if (child.stdout) {
    child.stdout.on('data', (chunk) => outRedactor.push(chunk));
    child.stdout.on('end', () => outRedactor.flush());
  }
  if (child.stderr) {
    child.stderr.on('data', (chunk) => errRedactor.push(chunk));
    child.stderr.on('end', () => errRedactor.flush());
  }

  let shuttingDown = false;
  let forceKillTimer = null;

  function initiateShutdown(reason) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[isolated-nodered] Received ${reason}; stopping child Node-RED process...`);

    if (child.exitCode !== null || child.signalCode !== null) {
      return;
    }

    try {
      child.kill('SIGTERM');
    } catch {
      forceKillProcessTree(child);
    }

    forceKillTimer = setTimeout(() => {
      forceKillProcessTree(child);
    }, 3000);
    if (forceKillTimer.unref) {
      forceKillTimer.unref();
    }
  }

  process.on('SIGINT', () => initiateShutdown('SIGINT'));
  process.on('SIGTERM', () => initiateShutdown('SIGTERM'));
  process.on('SIGHUP', () => initiateShutdown('SIGHUP'));
  if (process.platform === 'win32') {
    process.on('SIGBREAK', () => initiateShutdown('SIGBREAK'));
  }
  process.on('disconnect', () => initiateShutdown('IPC disconnect'));
  process.on('exit', () => {
    forceKillProcessTree(child);
  });

  // Watchdog: if parent process dies unexpectedly without delivering a signal, clean up Node-RED.
  const initialPpid = process.ppid;
  let parentMonitor = null;
  if (Number.isInteger(initialPpid) && initialPpid > 1) {
    try {
      process.kill(initialPpid, 0);
      parentMonitor = setInterval(() => {
        try {
          process.kill(initialPpid, 0);
        } catch (err) {
          if (err && err.code === 'ESRCH') {
            clearInterval(parentMonitor);
            initiateShutdown('parent-exit');
          }
        }
      }, 1000);
      if (parentMonitor.unref) {
        parentMonitor.unref();
      }
    } catch {
      // Parent PID not observable; rely on signals & IPC disconnect.
    }
  }

  const childExitPromise = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      if (forceKillTimer) {
        clearTimeout(forceKillTimer);
      }
      if (parentMonitor) {
        clearInterval(parentMonitor);
      }
      outRedactor.flush();
      errRedactor.flush();
      resolve({ code, signal });
    });
  });

  const readiness = await waitForGatewayReady(probeHost, cfg.port, cfg.ingestSecret, child, 20000);
  if (!readiness.ready) {
    console.error(`[isolated-nodered] Startup failure: ${readiness.reason}`);
    if (child.exitCode === null && child.signalCode === null) {
      initiateShutdown('startup-timeout');
      await childExitPromise;
    }
    process.exit(1);
  }

  console.log(
    `[isolated-nodered] Ready on http://${cfg.host}:${cfg.port} (gatewayBootId=${readiness.payload.gatewayBootId || 'n/a'}, wsPath=${readiness.payload.wsPath || '/ws/hardware'})`,
  );

  const { code, signal } = await childExitPromise;
  if (shuttingDown) {
    process.exit(0);
  }
  if (signal) {
    process.exit(0);
  }
  process.exit(typeof code === 'number' ? code : 1);
}

async function runHealth(opts) {
  const cfg = resolveRuntimeSecretsAndConfig(opts, { checkOnly: true, requireCredential: false });
  const probeHost = cfg.host === '0.0.0.0' || cfg.host === '::' ? '127.0.0.1' : cfg.host;
  const baseUrl = `http://${probeHost}:${cfg.port}`;

  const portOpen = await isTcpPortOpen(probeHost, cfg.port, 1500);
  if (!portOpen) {
    const summary = {
      ok: false,
      error: `TCP port ${probeHost}:${cfg.port} is not reachable`,
      portOpen: false,
      expressReachable: false,
    };
    console.error(JSON.stringify(summary));
    process.exit(1);
  }

  const [authStatusProbe, unauthStatusProbe, adminRedProbe, expressProbe] = await Promise.all([
    fetchJsonSafe(`${baseUrl}/gateway/status`, { 'x-nodered-secret': cfg.ingestSecret }, 4000),
    fetchJsonSafe(`${baseUrl}/gateway/status`, {}, 4000),
    fetchJsonSafe(`${baseUrl}/red`, {}, 4000),
    fetchJsonSafe(`${cfg.apiBaseUrl}/api/health/live`, {}, 2000),
  ]);

  const gatewayPayload = authStatusProbe.json;
  const authOk =
    authStatusProbe.ok &&
    authStatusProbe.status === 200 &&
    Boolean(gatewayPayload) &&
    gatewayPayload.status === 'online' &&
    gatewayPayload.wsPath === '/ws/hardware';

  const unauthBlocked = unauthStatusProbe.ok && unauthStatusProbe.status === 401;
  const adminDisabledOk =
    cfg.enableAdmin === 'true' ||
    (adminRedProbe.ok && (adminRedProbe.status === 404 || adminRedProbe.status === 401 || adminRedProbe.status === 403));

  const expressReachable = Boolean(expressProbe.ok && expressProbe.status === 200);
  const overallOk =
    authOk && unauthBlocked && adminDisabledOk && (!opts.requireExpress || expressReachable);

  const summary = {
    ok: overallOk,
    status: gatewayPayload?.status || 'unreachable',
    runtime: gatewayPayload?.runtime || 'Node-RED',
    wsPath: gatewayPayload?.wsPath || null,
    gatewayBootId: gatewayPayload?.gatewayBootId || null,
    uptimeSec: gatewayPayload?.uptimeSec ?? null,
    authStatus: authStatusProbe.status,
    unauthStatus: unauthStatusProbe.status,
    adminStatus: adminRedProbe.status,
    adminDisabled: cfg.enableAdmin !== 'true',
    expressReachable,
    expressStatus: expressProbe.status,
    expressUrl: `${cfg.apiBaseUrl}/api/health/live`,
  };

  if (!overallOk) {
    console.error(JSON.stringify(summary));
    process.exit(1);
  }

  console.log(JSON.stringify(summary));
  process.exit(0);
}

function runInstall(opts) {
  const installInfo = ensureIsolatedInstall(opts.installDir);
  const syncInfo = syncUserDir(installInfo.installDir);
  console.log(
    JSON.stringify({
      ok: true,
      version: installInfo.version,
      reused: installInfo.reused,
      installDir: installInfo.installDir,
      userDir: syncInfo.userDir,
      flowsCopied: syncInfo.flowsCopied,
      settingsCopied: syncInfo.settingsCopied,
    }),
  );
}

function runStopNote(opts) {
  const safeInstallDir = assertOutsideRepo(opts.installDir);
  console.log(
    [
      `[isolated-nodered] Stop & Cleanup Instructions:`,
      `  1. Send SIGINT (Ctrl+C) or SIGTERM to the running Node-RED process for graceful shutdown.`,
      `  2. Verify port is released and remove the external runtime directory if resetting:`,
      `     - Windows PowerShell: Remove-Item -Recurse -Force "${safeInstallDir}"`,
      `     - POSIX shell:        rm -rf "${safeInstallDir}"`,
    ].join('\n'),
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      'Usage: node node_red/scripts/run-isolated-nodered.mjs --mode <start|health|install|stop-note> [--dir <external-dir>] [--host <host>] [--port <port>] [--no-bootstrap] [--require-express]',
    );
    process.exit(0);
  }

  if (opts.mode === 'start') {
    await runStart(opts);
  } else if (opts.mode === 'health') {
    await runHealth(opts);
  } else if (opts.mode === 'install') {
    runInstall(opts);
  } else if (opts.mode === 'stop-note') {
    runStopNote(opts);
  } else {
    throw new Error(`Unsupported --mode "${opts.mode}". Expected start | health | install | stop-note.`);
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  main().catch((err) => {
    console.error(`[isolated-nodered] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
