import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { ROOT_DIR } from './env.mjs';

const REPO = 'chelham/goose-procurement-board';
const BRANCH = 'main';
const ZIP_URL = `https://github.com/${REPO}/archive/refs/heads/${BRANCH}.zip`;
const PRESERVE = new Set(['.env', '.env.local', 'data', 'node_modules', '.git', 'bin']);

function hasGitRepo() {
  if (!fs.existsSync(path.join(ROOT_DIR, '.git'))) return false;
  const res = spawnSync('git', ['--version'], { stdio: 'ignore' });
  return res.status === 0;
}

function copyTreeSafe(srcDir, dstDir, isRoot = false) {
  let count = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (isRoot && PRESERVE.has(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      if (!fs.existsSync(dstPath)) fs.mkdirSync(dstPath, { recursive: true });
      count += copyTreeSafe(srcPath, dstPath, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
      count++;
    }
  }
  return count;
}

async function run() {
  console.log('============================================');
  console.log('  Procurement Board Safe Updater');
  console.log('============================================');
  console.log('[INFO] Protected files (never touched): .env, data/');

  if (hasGitRepo()) {
    console.log('[INFO] Git repo detected -> running git pull...');
    const res = spawnSync('git', ['pull', '--ff-only', 'origin', BRANCH], { cwd: ROOT_DIR, stdio: 'inherit' });
    if (res.status === 0) {
      console.log('\n[OK] Updated via git pull! Local .env & data/ preserved.');
      return;
    }
  }

  const isWin = process.platform === 'win32';
  const archiveUrl = isWin
    ? ZIP_URL
    : `https://github.com/${REPO}/archive/refs/heads/${BRANCH}.tar.gz`;
  console.log(`[INFO] Downloading latest ${REPO} (${BRANCH})...`);
  const resp = await fetch(archiveUrl, { redirect: 'follow' });
  if (!resp.ok) throw new Error(`Download failed: HTTP ${resp.status}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-upd-'));
  const archivePath = path.join(tmpDir, isWin ? 'latest.zip' : 'latest.tar.gz');
  const extractDir = path.join(tmpDir, 'extracted');
  fs.writeFileSync(archivePath, buf);
  fs.mkdirSync(extractDir, { recursive: true });

  if (isWin) {
    execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`], { stdio: 'inherit' });
  } else {
    execFileSync('tar', ['-xzf', archivePath, '-C', extractDir], { stdio: 'inherit' });
  }

  const topEntries = fs.readdirSync(extractDir).filter((n) => fs.statSync(path.join(extractDir, n)).isDirectory());
  if (!topEntries.length) throw new Error('Unexpected archive structure');
  const updated = copyTreeSafe(path.join(extractDir, topEntries[0]), ROOT_DIR, true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\n[OK] Updated ${updated} files! Your .env, data/ and bin/ were NOT modified.`);
}

run().catch((err) => {
  console.error('\n[ERROR] Update failed:', err.message || err);
  process.exit(1);
});
