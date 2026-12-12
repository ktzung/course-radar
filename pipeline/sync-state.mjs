#!/usr/bin/env node
// Đồng bộ database SQLite giữa các lượt chạy qua nhánh `state` (một commit duy nhất, force-push).
// Lý do: DB là cache làm việc (search_cache, page_seen, resource_checks) — thiếu nó mỗi lượt phải quét lại từ đầu;
// nhưng commit vào `main` thì nhị phân 16 MB nhân lên theo tuần trong lịch sử site.
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './lib/util.mjs';

const BRANCH = process.env.STATE_BRANCH || 'state';
const REMOTE = process.env.STATE_REMOTE || 'origin';
const PREFIX = 'db';
const FILES = ['course-radar.db', 'remote-radar.db'];

function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...options }).trim();
}

function runVisible(cmd, args) {
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
}

function remoteUrl() {
  const url = run('git', ['remote', 'get-url', REMOTE]);
  if (!url) throw new Error(`Không có remote "${REMOTE}".`);
  return url;
}

// WAL: copy file khi còn journal là nhận bản thiếu giao dịch cuối.
function checkpoint(file) {
  if (!fs.existsSync(file)) return false;
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } finally {
    db.close();
  }
  return true;
}

function branchExists() {
  try {
    return Boolean(run('git', ['ls-remote', '--heads', REMOTE, BRANCH]));
  } catch {
    return false;
  }
}

function cloneState(work) {
  if (!branchExists()) {
    // Lần đầu tiên: repo tạm phải có remote thì bước push mới đẩy được lên nhánh `state`.
    runVisible('git', ['init', '--quiet', '-b', BRANCH, work]);
    runVisible('git', ['-C', work, 'remote', 'add', REMOTE, remoteUrl()]);
    return false;
  }
  // Nhánh đã tồn tại mà clone vẫn lỗi (mạng chập chờn) thì để exception bắn ra ngoài:
  // init repo mới rồi force-push sẽ đè mất cache của lượt trước.
  runVisible('git', ['clone', '--quiet', '--depth', '1', '--branch', BRANCH, remoteUrl(), work]);
  return true;
}

function gitIn(work, args) {
  return execFileSync('git', ['-C', work, ...args], { cwd: ROOT, encoding: 'utf8' }).trim();
}

function dataDir() {
  const dir = path.join(ROOT, 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function pull() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'course-radar-state-'));
  try {
    const existed = cloneState(work);
    const dir = dataDir();
    let restored = 0;
    if (existed) {
      for (const name of FILES) {
        const from = path.join(work, PREFIX, name);
        if (fs.existsSync(from)) {
          fs.copyFileSync(from, path.join(dir, name));
          restored += 1;
        }
      }
    }
    console.log(restored
      ? `Đã khôi phục ${restored}/${FILES.length} database từ nhánh ${BRANCH}.`
      : `Nhánh ${BRANCH} chưa có database — chạy từ đầu (lượt này sẽ dựng cache mới).`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function push() {
  const dir = dataDir();
  const ready = FILES.filter((name) => checkpoint(path.join(dir, name)));
  if (!ready.length) {
    console.log('Không có database nào để lưu — bỏ qua bước state.');
    return;
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'course-radar-state-'));
  try {
    cloneState(work);
    const target = path.join(work, PREFIX);
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    for (const name of ready) {
      fs.copyFileSync(path.join(dir, name), path.join(target, name));
    }
    fs.writeFileSync(path.join(work, 'README.md'), '# Trạng thái scanner\n\nNhánh này chỉ chứa database SQLite làm việc của `pipeline/scan.mjs` và `pipeline/scan-companies.mjs` (không phục vụ web). Ghi đè mỗi lượt chạy — không xem trực tiếp trên GitHub.\n');

    gitIn(work, ['config', 'user.name', process.env.GITHUB_ACTIONS === 'true' ? 'github-actions[bot]' : 'Course Radar state']);
    gitIn(work, ['config', 'user.email', process.env.GITHUB_ACTIONS === 'true' ? '41898282+github-actions[bot]@users.noreply.github.com' : 'course-radar@users.noreply.github.com']);
    gitIn(work, ['add', '-A']);
    if (!gitIn(work, ['status', '--porcelain'])) {
      console.log('Database không đổi kể từ lượt trước — không push state.');
      return;
    }
    // Một commit duy nhất: giữ lịch sử nhánh state phẳng để repo không phình theo ngày.
    gitIn(work, ['commit', '-q', '--allow-empty', '-m', `state: cache quét ${new Date().toISOString().slice(0, 10)}`]);
    const mb = ready
      .map((name) => (fs.statSync(path.join(dir, name)).size / 1024 / 1024).toFixed(1))
      .join(' + ') + ' MB';
    runVisible('git', ['-C', work, 'push', '-q', '--force', REMOTE, `HEAD:refs/heads/${BRANCH}`]);
    console.log(`Đã lưu state lên ${BRANCH} (${mb}).`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const command = process.argv[2];
if (command === 'pull') pull();
else if (command === 'push') push();
else {
  console.error('Cách dùng: node pipeline/sync-state.mjs pull|push');
  process.exit(2);
}
