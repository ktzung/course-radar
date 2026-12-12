import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { config } from './lib/env.mjs';
import { openDb } from './lib/db.mjs';
import { exportAll } from './lib/export.mjs';
import { ROOT, cleanText, normalizeUrl, parseArgs, readJson, truncate } from './lib/util.mjs';
import { evaluateRecency, makeTerm, parseTerms, termLabel } from './lib/dates.mjs';

/**
 * Đường nhập cho danh mục khóa học video miễn phí "Developer-Y/cs-video-courses".
 *
 * Đọc README.md của repo đó, phân tích markdown thành các mục môn học, lọc
 * theo: (1) chỉ môn CNTT/CS trong cấu hình topics.json, (2) độ mới theo cửa sổ
 * 2 năm như pipeline thường. Môn đủ điều kiện được (a) ánh xạ tới trường trong
 * universities.json (dò theo alias/tên), hoặc (b) gán cho trường đại diện
 * "Open Video Courses"; rồi ghi thẳng vào SQLite trạng thái và xuất site tĩnh —
 * không cào trang, không gọi search API.
 */

const cfg = config();

// Map section/sub-section trong README của cs-video-courses -> id topic trong topics.json.
// Key: tên section (`###`) hoặc sub-section (`- #### **...**`), value: [topicId, ...].
const SECTION_TOPICS = {
  'Introduction to Computer Science': ['programming'],
  'Data Structures and Algorithms': ['data-structures', 'algorithms'],
  'Systems Programming': ['os', 'architecture'],
  'Operating Systems': ['os'],
  'Distributed Systems': ['distributed'],
  'Real-Time Systems': ['embedded'],
  'Database Systems': ['databases'],
  'Software Engineering': ['software-engineering'],
  'Object Oriented Design': ['software-engineering', 'programming'],
  'Software Architecture': ['software-engineering'],
  'Concurrency': ['parallel', 'os'],
  'Mobile Application Development': ['mobile'],
  'Artificial Intelligence': ['ai'],
  'Machine Learning': ['ml'],
  'Introduction to Machine Learning': ['ml'],
  'Data Mining': ['data-science', 'ml'],
  'Probabilistic Graphical Modeling': ['ml'],
  'Deep Learning': ['deep-learning'],
  'Reinforcement Learning': ['ml', 'deep-learning'],
  'Advanced Machine Learning': ['ml'],
  'Natural Language Processing': ['nlp'],
  'Generative AI and LLMs': ['nlp', 'deep-learning'],
  'Computer Vision': ['vision'],
  'Time Series Analysis': ['data-science'],
  'Optimization': ['ml'],
  'Unsupervised Learning': ['ml'],
  'Misc Machine Learning Topics': ['ml'],
  'Computer Networks': ['networks'],
  'Web Programming and Internet Technologies': ['web'],
  'Theoretical CS and Programming Languages': ['theory', 'pl'],
  'Programming Languages': ['pl'],
  'Embedded Systems': ['embedded'],
  'Computer Organization and Architecture': ['architecture'],
  'Security': ['security'],
  'Computer Graphics': ['graphics'],
  'Image Processing and Computer Vision': ['vision'],
  'Quantum Computing': ['quantum'],
  'Robotics and Control': ['robotics'],
  'Network Science': ['networks', 'data-science'],
  'Blockchain Development': ['cloud', 'security'],
  'Introduction to Programming': ['programming'],
  'Information Retrieval': ['ir'],
};

// Các section KHÔNG thuộc CNTT/CS theo chủ đề topics.json -> loại.
const SKIP_SECTIONS = new Set([
  'Math for Computer Scientist',
  'Computational Physics',
  'Computational Biology',
  'Computational Finance',
  'Misc',
  'Related',
  'Real time system evaluation',
]);

// Alias/tên trường phổ biến trong README -> khớp với "name" trong universities.json.
// Thứ tự ưu tiên: khớp đầy đủ hơn trước (CMU trước CMU-anything...).
const SCHOOL_ALIASES = [
  ['massachusetts institute of technology', 'Massachusetts Institute of Technology'],
  ['mit', 'Massachusetts Institute of Technology'],
  ['stanford', 'Stanford University'],
  ['national university of singapore', 'National University of Singapore'],
  ['nus', 'National University of Singapore'],
  ['eth zurich', 'ETH Zurich'],
  ['ethz', 'ETH Zurich'],
  ['harvard', 'Harvard University'],
  ['princeton', 'Princeton University'],
  ['yale', 'Yale University'],
  ['california institute of technology', 'California Institute of Technology'],
  ['caltech', 'California Institute of Technology'],
  ['university of california, berkeley', 'University of California, Berkeley'],
  ['uc berkeley', 'University of California, Berkeley'],
  ['ucberkeley', 'University of California, Berkeley'],
  ['berkeley', 'University of California, Berkeley'],
  ['university of california, san diego', 'University of California, San Diego'],
  ['ucsd', 'University of California, San Diego'],
  ['uc san diego', 'University of California, San Diego'],
  ['university of california, davis', 'University of California, Davis'],
  ['uc davis', 'University of California, Davis'],
  ['carnegie mellon', 'Carnegie Mellon University'],
  ['cmu', 'Carnegie Mellon University'],
  ['university of toronto', 'University of Toronto'],
  ['toronto', 'University of Toronto'],
  ['university of washington', 'University of Washington'],
  ['washington', 'University of Washington'],
  ['uw', 'University of Washington'],
  [' university of waterloo', 'University of Waterloo'],
  ['waterloo', 'University of Waterloo'],
  ['georgia tech', 'Georgia Institute of Technology'],
  ['gatech', 'Georgia Institute of Technology'],
  ['georgia institute of technology', 'Georgia Institute of Technology'],
  ['cornell', 'Cornell University'],
  ['brown', 'Brown University'],
  ['university of virginia', 'University of Virginia'],
  ['virginia', 'University of Virginia'],
  ['university of wisconsin', 'University of Wisconsin–Madison'],
  ['wisconsin', 'University of Wisconsin–Madison'],
  ['umass', 'University of Massachusetts Amherst'],
  ['university of massachusetts', 'University of Massachusetts Amherst'],
  ['university of illinois', 'University of Illinois Urbana-Champaign'],
  ['uiuc', 'University of Illinois Urbana-Champaign'],
  ['university at buffalo', 'University at Buffalo'],
  ['suny buffalo', 'University at Buffalo'],
  ['iit madras', 'IIT Madras'],
  ['iit kanpur', 'IIT Kanpur'],
  ['iit kharagpur', 'IIT Kharagpur'],
  ['iit bombay', 'IIT Bombay'],
  ['iit delhi', 'IIT Delhi'],
  ['iit roorkee', 'IIT Roorkee'],
  ['iit', 'Open Video Courses'], // các IIT khác không trong config -> trường video
  ['nptel', 'Open Video Courses'],
  ['university of british columbia', 'University of British Columbia'],
  ['ubc', 'University of British Columbia'],
  ['columbia', 'Columbia University'],
  ['university of michigan', 'University of Michigan'],
  ['umich', 'University of Michigan'],
  ['michigan', 'University of Michigan'],
  ['new york university', 'New York University'],
  ['nyu', 'New York University'],
  ['kaist', 'Korea Advanced Institute of Science and Technology'],
  ['technische universität münchen', 'Technical University of Munich'],
  ['tum', 'Technical University of Munich'],
  ['epfl', 'EPFL'],
  ['university of edinburgh', 'University of Edinburgh'],
  ['edinburgh', 'University of Edinburgh'],
  ['university of melbourne', 'The University of Melbourne'],
  ['melbourne', 'University of Melbourne'],
  ['unsw', 'UNSW Sydney'],
  ['university of new south wales', 'UNSW Sydney'],
  ['university of sydney', 'The University of Sydney'],
  ['sydney', 'University of Sydney'],
  ['duke', 'Duke University'],
  ['johns hopkins', 'Johns Hopkins University'],
  ['university of chicago', 'University of Chicago'],
  ['uchicago', 'University of Chicago'],
  ['university of pennsylvania', 'University of Pennsylvania'],
  ['upenn', 'University of Pennsylvania'],
  ['penn', 'University of Pennsylvania'],
  ['northwestern', 'Northwestern University'],
  ['university of southern california', 'University of Southern California'],
  ['usc', 'University of Southern California'],
  ['cambridge', 'University of Cambridge'],
  ['oxford', 'University of Oxford'],
  ['imperial', 'Imperial College London'],
  ['university college london', 'University College London'],
  ['ucl', 'University College London'],
  ['tsinghua', 'Tsinghua University'],
  ['peking', 'Peking University'],
  ['university of hong kong', 'University of Hong Kong'],
  ['national taiwan university', 'National Taiwan University'],
  ['eth ', 'ETH Zurich'],
  ['ntu', 'Nanyang Technological University'],
  ['kaist ', 'Korea Advanced Institute of Science and Technology'],
  ['purdue', 'Purdue University'],
  ['rutgers', 'Rutgers University'],
  ['northeastern', 'Northeastern University'],
  ['university of minnesota', 'University of Minnesota'],
  ['minnesota', 'University of Minnesota'],
  ['university of maryland', 'University of Maryland'],
  ['umd', 'University of Maryland'],
  ['university of texas at austin', 'University of Texas at Austin'],
  ['ut austin', 'University of Texas at Austin'],
  ['austin', 'University of Texas at Austin'],
  ['university of florida', 'University of Florida'],
  ['university of colorado', 'University of Colorado Boulder'],
  ['penn state', 'Pennsylvania State University'],
  ['nc state', 'North Carolina State University'],
  ['ncsu', 'North Carolina State University'],
  ['ohio state', 'Ohio State University'],
  ['texas a&m', 'Texas A&M University'],
  ['university of arizona', 'University of Arizona'],
  ['arizona state', 'Arizona State University'],
  ['university of utah', 'University of Utah'],
  ['university of calgary', 'University of Calgary'],
  ['mcgill', 'McGill University'],
  ['university of alberta', 'University of Alberta'],
  ['university of montreal', 'University of Montreal'],
  ['university of otago', 'University of Otago'],
  ['university of auckland', 'University of Auckland'],
  ['university of toronto', 'University of Toronto'],
  ['stanford university', 'Stanford University'],
];

const VIDEO_SCHOOL = 'Open Video Courses';

function log(msg) {
  console.log(`[import:video] ${msg}`);
}

export function parseMarkdown(text) {
  const lines = text.split('\n');
  const sections = [];
  let current = null;
  let currentSub = null;
  let currentGroup = null; // top-level list of a section (un-indented `- item`)
  let groupMode = false; // are we inside a top-level item list?

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const isSection = /^###\s+/.test(line);
    const isSub = /^-\s+####\s*\*\*([^*]+)\*\*/.exec(line);
    const isItem = /^\s*-\s+/.test(line) && !isSub && !isSection;

    if (isSection) {
      const name = cleanText(line.replace(/^###\s+/, '').replace(/<[^>]+>/g, '').trim());
      current = { name, items: [] };
      sections.push(current);
      currentSub = null;
      currentGroup = null;
      groupMode = false;
      continue;
    }
    if (current === null) continue;

    if (isSub) {
      currentSub = cleanText(isSub[1]);
      currentGroup = null;
      groupMode = false;
      continue;
    }

    if (isItem) {
      const indent = line.match(/^\s*/)[0].length;
      const item = parseItemLine(line);
      if (!item) continue;
      if (indent >= 2) {
        // sub-item của group/sub-section
        if (currentSub) {
          item.sub = currentSub;
          current.items.push(item);
        } else if (currentGroup) {
          item.group = currentGroup;
          current.items.push(item);
        }
      } else {
        currentGroup = item; // top-level item, mở đầu group
        currentSub = null;
        current.items.push(item);
      }
    }
  }
  return sections;
}

export function parseItemLine(line) {
  const m = line.match(/^\s*-\s+\[([^\]]*)\]\(([^)]+)\)(?:\s|\()?(.*)$/);
  if (!m) return null;
  const label = cleanText(m[1]);
  const url = normalizeUrl(m[2]);
  if (!url) return null;
  const rest = m[3] || '';
  const related = [];
  // Các link phụ trên cùng dòng: ` | [Notes](url)` và ` ([Notes-2020](url))`
  for (const rel of rest.matchAll(/(\||\()\s*\[([^\]]*)\]\(([^)]+)\)/g)) {
    related.push({ label: cleanText(rel[2]), url: normalizeUrl(rel[3]) });
  }
  return { label, url, related: related.filter((r) => r.url) };
}

export function pickYear(label, related) {
  const text = `${label} ${related.map((r) => r.label).join(' ')}`;
  const parsed = parseTerms(text);
  if (parsed.length) {
    // Ưu tiên môn có học kỳ+năm (spring/fall...) làm term; nếu không, dùng năm mới nhất.
    const withSeason = parsed.filter((p) => p.season && p.season !== 'unknown');
    const prefer = withSeason.length ? withSeason : parsed;
    const newest = [...prefer].sort((a, b) => b.year - a.year)[0];
    return { year: newest.year, season: newest.season || 'unknown', label: newest.label || termLabel(newest) };
  }
  // Fallback: chỉ có năm thuần (vd "2025", "2024") trong label/link.
  const yearMatch = label.match(/\b(20\d{2})\b/) || related.map((r) => r.label.match(/\b(20\d{2})\b/)).find(Boolean);
  if (!yearMatch) return null;
  const year = Number(yearMatch[0]);
  if (year < 2000 || year > 2100) return null;
  return { year, season: 'unknown', label: `Năm học ${year}` };
}

const VIDEO_REPO = 'https://github.com/Developer-Y/cs-video-courses.git';
const DEFAULT_SRC = () => path.join(ROOT, 'data/cs-video-courses/README.md');

function resolveSource({ fetch = false } = {}) {
  const src = process.env.VIDEO_SRC || DEFAULT_SRC();
  if (fs.existsSync(src)) return src;
  if (!fetch) {
    throw new Error(
      `Không tìm thấy ${src}. Chạy với --fetch để tự clone ${VIDEO_REPO}, hoặc đặt VIDEO_SRC trỏ tới README.md.`,
    );
  }
  const dir = path.join(ROOT, 'data/cs-video-courses');
  log(`Clone ${VIDEO_REPO} → ${dir}`);
  fs.mkdirSync(dir, { recursive: true });
  try {
    execSync(`git clone --depth 1 ${VIDEO_REPO} ${dir}`, { stdio: 'inherit' });
  } catch (error) {
    // Nếu thư mục đã tồn tại nhưng không có README, thử pull.
    execSync(`git -C ${dir} pull --ff-only`, { stdio: 'inherit' });
  }
  if (!fs.existsSync(src)) throw new Error(`Clone không tạo được ${src} — kiểm tra mạng/truy cập GitHub.`);
  return src;
}

export async function importVideoCourses({ db, universities, topics, now = new Date(), fetch = false }) {
  const src = resolveSource({ fetch });
  const markdown = fs.readFileSync(src, 'utf8');
  const sections = parseMarkdown(markdown);

  const topicById = new Map(topics.map((t) => [t.id, t]));
  const schoolByDomain = new Map(universities.map((u) => [u.domain, u]));
  const schoolByName = new Map(universities.map((u) => [u.name.toLowerCase(), u]));
  const videoSchool = schoolsByName(schoolByName, VIDEO_SCHOOL);

  const stats = { accepted: 0, rejectedNoYear: 0, rejectedNoTopic: 0, rejectedNoSchool: 0, errors: 0, skipped: 0 };
  const reasons = {};
  const bump = (key) => { reasons[key] = (reasons[key] || 0) + 1; };
  const usedDomains = new Set();

  const runId = db.startRun({ mode: 'video', startedAt: now.toISOString() });

  for (const section of sections) {
    if (SKIP_SECTIONS.has(section.name)) continue;
    const baseTopics = SECTION_TOPICS[section.name];
    if (!baseTopics) continue; // section không được cấu hình -> bỏ (không thuộc phạm vi CS)

    for (const item of section.items) {
      try {
        const mapped = SECTION_TOPICS[item.sub] || baseTopics;
        const topicIds = mapped.filter((id) => topicById.has(id));
        if (!topicIds.length) { stats.rejectedNoTopic += 1; bump('no-topic'); continue; }

        const yearInfo = pickYear(item.label, item.related);
        if (!yearInfo) { stats.rejectedNoYear += 1; bump('no-year'); continue; }

        const recency = evaluateRecency({
          term: makeTerm(yearInfo.season, yearInfo.year, yearInfo.label),
          now,
          windowDays: cfg.windowDays,
          futureDays: cfg.futureDays,
          minTermYear: cfg.minTermYear,
        });
        if (!recency.recent) { stats.rejectedNoYear += 1; bump(`year-${recency.detail}`); continue; }

        // Xác định trường
        const schoolName = matchSchoolName(item.label);
        const university = (schoolName ? schoolByName.get(schoolName.toLowerCase()) : null) || videoSchool;
        if (!university) { stats.rejectedNoSchool += 1; bump('no-school'); continue; }

        const title = deriveTitle(item.label);
        const course = buildCourse({
          item,
          title,
          term: { season: yearInfo.season, year: yearInfo.year, label: yearInfo.label },
          topicIds,
          university,
          now,
        });
        if (!course) { stats.rejectedNoSchool += 1; bump('bad-course'); continue; }

        const result = db.upsertCourse(course, { runId, source: 'video', now });
        stats.accepted += 1;
        usedDomains.add(university.domain);
        if (result.action === 'new') {
          db.recordCoverage({ universityDomain: university.domain, topicId: topicIds[0], accepted: 1, now });
        }
      } catch (error) {
        stats.errors += 1;
        if (stats.errors <= 20) log(`Lỗi: ${item?.label} — ${error.message}`);
      }
    }
  }

  const summary = {
    ...stats,
    startedAt: now.toISOString(),
    finishedAt: new Date().toISOString(),
    mode: 'video',
    universities: usedDomains.size,
    source: 'cs-video-courses',
  };
  db.finishRun(runId, summary);

  // Xuất site tĩnh
  const meta = exportAll(db, { mode: 'mixed', windowDays: cfg.windowDays, minTermYear: cfg.minTermYear, now: new Date() });
  log(
    `Hoàn tất: chấp nhận ${stats.accepted} · không có năm ${stats.rejectedNoYear} · không topic ${stats.rejectedNoTopic} · lỗi ${stats.errors}`,
  );
  if (Object.keys(reasons).length) {
    log(`Lý do loại: ${Object.entries(reasons).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  }
  log(`Đã xuất ${meta.totals.courses} môn → web/public/data`);
  return summary;
}

function schoolsByName(schoolByName, name) {
  return schoolByName.get(name.toLowerCase());
}

export function matchSchoolName(label) {
  const text = label.toLowerCase();
  for (const [alias, official] of SCHOOL_ALIASES) {
    if (text.includes(alias)) return official;
  }
  return null;
}

export function deriveTitle(label) {
  // Loại hậu tố năm/học kỳ ở cuối để có tên đẹp hơn trên UI.
  return cleanText(label)
    .replace(/[。].*$/, '')
    .replace(/\s*[,\-]?\s*(Fall|Spring|Summer|Winter|Autumn|Terms?|Semester)?\s*(19|20)\d{2}.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,\-–—(]+$/, '')
    .replace(/\s*$/, '')
    .trim();
}

function buildCourse({ item, title, term, topicIds, university, now }) {
  const canonical = item.url;
  if (!canonical) return null;
  const evidence = {
    titleText: item.label,
    termText: `${term.label}`,
    quote: item.label,
    recencyBasis: 'import',
    importedAt: now.toISOString(),
    source: 'cs-video-courses',
    demo: false,
  };

  const materials = [
    ...item.related.map((r) => ({
      type: r.label.toLowerCase().includes('notes') ? 'notes' : r.label.toLowerCase().includes('youtube') ? 'video' : 'other',
      label: r.label,
      url: r.url,
      verified: false,
    })),
  ];
  // Link chính coi như tài nguyên video (không kiểm chứng trong import tĩnh).
  materials.unshift({ type: 'video', label: 'Video', url: item.url, verified: false });

  return {
    university: university.name,
    universityDomain: university.domain,
    country: university.country || null,
    region: university.region || null,
    title: truncate(title, 220) || truncate(item.label, 220),
    courseCode: null,
    url: item.url,
    finalUrl: item.url,
    canonicalUrl: canonical,
    term,
    level: 'unknown',
    language: 'en',
    description: null,
    instructors: [],
    credits: null,
    syllabusUrl: null,
    materials,
    topics: topicIds,
    status: 'active',
    recencyBasis: 'import',
    confidence: 0.8,
    needsReview: false,
    evidence,
    source: 'video',
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const now = new Date();
  const dbPath = args.db ? path.resolve(ROOT, args.db) : undefined;
  const db = openDb(dbPath);
  const universities = readJson(path.join(ROOT, 'config/universities.json')).universities;
  const topics = readJson(path.join(ROOT, 'config/topics.json')).topics;
  db.upsertUniversities(universities);
  db.upsertTopics(topics);
  try {
    await importVideoCourses({ db, universities, topics, now, fetch: Boolean(args.fetch) });
  } catch (error) {
    console.error(`[import:video] LỖI: ${error.message}`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

// Điểm vào nếu chạy như `node pipeline/import-video-courses.mjs`
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}