#!/usr/bin/env node
// Builds dist/ and publishes it to the orphan branch GitHub Pages serves (default: gh-pages).
// Dùng được mà không cần scope `workflow` của token — hữu ích khi cần cập nhật ngay giữa hai lượt quét CI.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './lib/util.mjs';

const BRANCH = process.env.PAGES_BRANCH || 'gh-pages';
const REMOTE = process.env.PAGES_REMOTE || 'origin';

function git(args, options = {}) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', ...options }).trim();
}

function gitIn(workdir, args, options = {}) {
  return execFileSync('git', ['-C', workdir, ...args], { encoding: 'utf8', ...options }).trim();
}

function run(cmd, args) {
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
}

// Thư mục tạm là repo sạch nên không thừa kế user.name/email; trong Actions cũng chưa ai cấu hình.
function commitEnv() {
  const configured = (key) => {
    try {
      return Boolean(git(['config', key]));
    } catch {
      return false;
    }
  };
  if (configured('user.name') && configured('user.email')) return process.env;
  const name = process.env.GITHUB_ACTIONS === 'true' ? 'github-actions[bot]' : 'Course Radar publish';
  const email = process.env.GITHUB_ACTIONS === 'true'
    ? '41898282+github-actions[bot]@users.noreply.github.com'
    : 'course-radar@users.noreply.github.com';
  return {
    ...process.env,
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
  };
}

run('npm', ['run', 'build']);

const url = git(['remote', 'get-url', REMOTE]);
if (!url) {
  console.error(`Không có remote "${REMOTE}" — không có nơi để đẩy.`);
  process.exit(1);
}

const dist = path.join(ROOT, 'dist');
const required = ['index.html', 'remote.html', 'remote/roles.json', 'remote/meta.json', 'data/meta.json'];
const missing = required.filter((file) => !fs.existsSync(path.join(dist, file)) || fs.statSync(path.join(dist, file)).size === 0);
if (missing.length) {
  console.error(`dist thiếu/trống: ${missing.join(', ')} — không publish.`);
  process.exit(1);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'course-radar-pages-'));
try {
  try {
    run('git', ['clone', '--quiet', '--depth', '1', '--branch', BRANCH, url, work]);
  } catch {
    run('git', ['init', '--quiet', '-b', BRANCH, work]);
  }
  for (const entry of fs.readdirSync(work)) {
    if (entry !== '.git') fs.rmSync(path.join(work, entry), { recursive: true, force: true });
  }
  fs.cpSync(dist, work, { recursive: true });
  fs.writeFileSync(path.join(work, '.nojekyll'), '');

  gitIn(work, ['add', '-A']);
  const dirty = gitIn(work, ['status', '--porcelain']);
  if (!dirty) {
    console.log(`Nhánh ${BRANCH} đã khớp bản build — không có gì để push.`);
  } else {
    const files = dirty.split('\n').length;
    gitIn(work, ['commit', '-q', '-m', `site: cập nhật Course Radar + việc remote ${new Date().toISOString()}`], { env: commitEnv() });
    run('git', ['-C', work, 'push', '-q', REMOTE, `HEAD:refs/heads/${BRANCH}`]);
    console.log(`Đã đẩy ${files} tệp lên ${BRANCH} (${url}). Pages sẽ rebuild trong ~30–60 s.`);
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
