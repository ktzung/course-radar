import fs from 'node:fs';
import path from 'node:path';
import { config } from './lib/env.mjs';
import { openDb } from './lib/db.mjs';
import { exportAll } from './lib/export.mjs';
import { ROOT, slugify, writeJson } from './lib/util.mjs';

const cfg = config();
const now = new Date();

const demoDbPath = path.join(ROOT, 'data/demo.db');
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(`${demoDbPath}${suffix}`, { force: true });
}

const universities = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/universities.json'), 'utf8')).universities;
const topics = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/topics.json'), 'utf8')).topics;

const demoCourses = [
  { domain: 'mit.edu', code: '6.1810', title: 'Operating System Engineering', term: 'fall', year: 2026, topics: ['os', 'architecture'], level: 'advanced', daysAgo: 2, credits: 12, desc: 'Design and implementation of operating systems: virtual memory, processes, scheduling, file systems and inter-process communication. Includes a substantial kernel programming project.' },
  { domain: 'mit.edu', code: '6.031', title: 'Software Construction', term: 'spring', year: 2026, topics: ['software-engineering', 'programming', 'testing'], level: 'core', daysAgo: 9, credits: 12, desc: 'Principles and practice of software construction: abstraction, specification, testing, design patterns, concurrency and code review, taught through hands-on projects.' },
  { domain: 'mit.edu', code: '6.830', title: 'Database Systems', term: 'fall', year: 2026, topics: ['databases'], level: 'graduate', daysAgo: 1, credits: 12, desc: 'Design and implementation of database management systems, covering query processing, transactions, recovery, storage engines and distributed data management.' },
  { domain: 'mit.edu', code: '6.824', title: 'Distributed Systems', term: 'spring', year: 2026, topics: ['distributed'], level: 'graduate', daysAgo: 34, credits: 12, desc: 'Abstractions and implementation techniques for distributed systems: replication, consistency, fault tolerance and distributed transactions, with programming labs.' },
  { domain: 'cmu.edu', code: '15-213', title: 'Introduction to Computer Systems', term: 'fall', year: 2026, topics: ['os', 'architecture', 'programming'], level: 'core', daysAgo: 3, credits: 12, desc: 'Programmer-level view of computer systems: machine code, memory hierarchy, linking, exceptional control flow, virtual memory and concurrency.' },
  { domain: 'cmu.edu', code: '15-440', title: 'Distributed Systems', term: 'spring', year: 2026, topics: ['distributed'], level: 'advanced', daysAgo: 27, credits: 12, desc: 'Fundamentals of distributed systems, including communication, naming, replication, consistency, fault tolerance and security, with implementation projects.' },
  { domain: 'cmu.edu', code: '17-214', title: 'Principles of Software Construction', term: 'fall', year: 2026, topics: ['software-engineering'], level: 'core', daysAgo: 6, credits: 12, desc: 'Methods and tools for constructing reliable software at scale, emphasizing design, testing, static analysis and agile engineering practice.' },
  { domain: 'cmu.edu', code: '15-451', title: 'Algorithm Design and Analysis', term: 'fall', year: 2026, topics: ['algorithms', 'theory'], level: 'advanced', daysAgo: 19, credits: 12, desc: 'Techniques for designing and analyzing algorithms, including divide and conquer, dynamic programming, randomization, network flow and approximation.' },
  { domain: 'berkeley.edu', code: 'CS 61A', title: 'Structure and Interpretation of Computer Programs', term: 'fall', year: 2026, topics: ['programming', 'algorithms'], level: 'intro', daysAgo: 4, credits: 4, desc: 'Introduction to programming and computer science with an emphasis on abstraction, recursion, higher-order functions and program design.' },
  { domain: 'berkeley.edu', code: 'CS 186', title: 'Introduction to Database Systems', term: 'spring', year: 2026, topics: ['databases'], level: 'advanced', daysAgo: 45, credits: 4, desc: 'Architecture and implementation of database systems: relational model, SQL, indexing, query optimization, transactions and recovery.' },
  { domain: 'berkeley.edu', code: 'CS 169', title: 'Software Engineering', term: 'fall', year: 2026, topics: ['software-engineering', 'testing'], level: 'advanced', daysAgo: 11, credits: 4, desc: 'Team-based software engineering: requirements, architecture, testing, deployment and agile development, culminating in a semester-long project.' },
  { domain: 'berkeley.edu', code: 'CS 188', title: 'Introduction to Artificial Intelligence', term: 'fall', year: 2026, topics: ['ai', 'ml'], level: 'core', daysAgo: 0, credits: 4, desc: 'Foundations of intelligent systems: search, constraint satisfaction, probabilistic reasoning, machine learning and sequential decision making.' },
  { domain: 'stanford.edu', code: 'CS 142', title: 'Web Applications', term: 'fall', year: 2026, topics: ['web', 'software-engineering'], level: 'advanced', daysAgo: 5, credits: 4, desc: 'Full-stack web application development covering HTTP, HTML/CSS, JavaScript, server-side frameworks, databases and deployment.' },
  { domain: 'stanford.edu', code: 'CS 229', title: 'Machine Learning', term: 'fall', year: 2026, topics: ['ml', 'deep-learning'], level: 'advanced', daysAgo: 8, credits: 4, desc: 'Supervised and unsupervised learning, generalization, optimization and probabilistic models, with theoretical foundations and practical assignments.' },
  { domain: 'stanford.edu', code: 'CS 224N', title: 'Natural Language Processing with Deep Learning', term: 'spring', year: 2026, topics: ['nlp', 'deep-learning'], level: 'advanced', daysAgo: 38, credits: 4, desc: 'Neural methods for natural language understanding and generation, including embeddings, attention, transformers and large language models.' },
  { domain: 'stanford.edu', code: 'CS 231N', title: 'Deep Learning for Computer Vision', term: 'spring', year: 2026, topics: ['vision', 'deep-learning'], level: 'advanced', daysAgo: 22, credits: 4, desc: 'Convolutional and transformer architectures for visual recognition, detection, segmentation and generative modeling.' },
  { domain: 'harvard.edu', code: 'CS50', title: 'Introduction to Computer Science', term: 'fall', year: 2026, topics: ['programming', 'algorithms', 'web'], level: 'intro', daysAgo: 7, credits: 4, desc: 'An introduction to computer science and programming for majors and non-majors, covering algorithms, data structures, memory and web programming.' },
  { domain: 'harvard.edu', code: 'CS 161', title: 'Computer Security', term: 'spring', year: 2026, topics: ['security'], level: 'advanced', daysAgo: 31, credits: 4, desc: 'Security principles and attack techniques, including memory safety, sandboxing, web security, cryptography and secure systems design.' },
  { domain: 'ox.ac.uk', code: 'COMP SCI 4021', title: 'Advanced Computer Security', term: 'fall', year: 2026, topics: ['security'], level: 'advanced', daysAgo: 13, credits: 15, desc: 'Advanced topics in systems security and cryptography, covering threat models, protocol analysis and the design of secure systems.' },
  { domain: 'ox.ac.uk', code: 'COMP SCI 3011', title: 'Software Engineering', term: 'fall', year: 2026, topics: ['software-engineering'], level: 'core', daysAgo: 16, credits: 15, desc: 'Design, implementation and validation of large software systems, with emphasis on requirements, architecture, testing and team practice.' },
  { domain: 'cam.ac.uk', code: 'PAPER 9', title: 'Algorithms', term: 'fall', year: 2026, topics: ['algorithms', 'theory'], level: 'core', daysAgo: 26, credits: 15, desc: 'Algorithm design and analysis, including graph algorithms, dynamic programming, complexity and correctness proofs.' },
  { domain: 'cam.ac.uk', code: 'PAPER 11', title: 'Concurrent and Distributed Systems', term: 'spring', year: 2026, topics: ['distributed', 'os'], level: 'advanced', daysAgo: 40, credits: 15, desc: 'Concurrency and distributed system design, covering synchronization, message passing, consistency and failure models.' },
  { domain: 'ethz.ch', code: '252-0064', title: 'Computer Networks', term: 'fall', year: 2026, topics: ['networks'], level: 'core', daysAgo: 10, credits: 8, desc: 'Architecture and protocols of the Internet, from link layers and routing to transport protocols, congestion control and application protocols.' },
  { domain: 'ethz.ch', code: '263-0006', title: 'Database Systems', term: 'fall', year: 2026, topics: ['databases'], level: 'advanced', daysAgo: 18, credits: 8, desc: 'Storage, indexing, query processing and optimization, transactions and recovery in modern database systems.' },
  { domain: 'ethz.ch', code: '263-3210', title: 'Deep Learning', term: 'fall', year: 2026, topics: ['deep-learning', 'ml'], level: 'advanced', daysAgo: 29, credits: 8, desc: 'Theory and practice of deep neural networks, covering optimization, architectures, generative models and applications.' },
  { domain: 'nus.edu.sg', code: 'CS2103T', title: 'Software Engineering', term: 'fall', year: 2026, topics: ['software-engineering'], level: 'core', daysAgo: 12, credits: 4, desc: 'Software engineering principles and practice, including requirements, design, testing, project management and teamwork.' },
  { domain: 'nus.edu.sg', code: 'CS2102', title: 'Database Systems', term: 'fall', year: 2026, topics: ['databases'], level: 'core', daysAgo: 21, credits: 4, desc: 'Relational data modeling, SQL, database design, transactions and query processing, with hands-on projects.' },
  { domain: 'nus.edu.sg', code: 'CS3243', title: 'Introduction to Artificial Intelligence', term: 'spring', year: 2026, topics: ['ai'], level: 'advanced', daysAgo: 47, credits: 4, desc: 'Intelligent agents, search, games, knowledge representation, probabilistic reasoning and machine learning.' },
  { domain: 'nus.edu.sg', code: 'CS3223', title: 'Database Systems Implementation', term: 'fall', year: 2026, topics: ['databases'], level: 'advanced', daysAgo: 6, credits: 4, desc: 'Implementation techniques for relational database engines, including storage, indexing, query execution and transaction management.' },
  { domain: 'tsinghua.edu.cn', code: 'DS 2026', title: 'Data Structures', term: 'fall', year: 2026, topics: ['data-structures', 'algorithms'], level: 'core', daysAgo: 15, credits: 4, desc: 'Fundamental data structures and algorithms, including lists, trees, graphs, hashing and complexity analysis.' },
  { domain: 'toronto.edu', code: 'CSC 369', title: 'Operating Systems', term: 'fall', year: 2026, topics: ['os'], level: 'core', daysAgo: 24, credits: 4, desc: 'Operating system concepts and implementation: processes, threads, scheduling, memory management, file systems and concurrency.' },
  { domain: 'toronto.edu', code: 'CSC 311', title: 'Machine Learning', term: 'spring', year: 2026, topics: ['ml'], level: 'advanced', daysAgo: 36, credits: 4, desc: 'Foundations of machine learning, including regression, classification, model selection, ensemble methods and neural networks.' },
  { domain: 'washington.edu', code: 'CSE 455', title: 'Computer Vision', term: 'spring', year: 2026, topics: ['vision'], level: 'advanced', daysAgo: 42, credits: 4, desc: 'Image formation, feature detection, recognition, motion and deep learning methods for visual understanding.' },
  { domain: 'ucl.ac.uk', code: 'COMP0005', title: 'Algorithms', term: 'fall', year: 2026, topics: ['algorithms'], level: 'core', daysAgo: 20, credits: 15, desc: 'Algorithm design and analysis with an emphasis on correctness, efficiency and practical implementation.' },
  { domain: 'ucl.ac.uk', code: 'COMP0067', title: 'Software Engineering', term: 'fall', year: 2026, topics: ['software-engineering'], level: 'core', daysAgo: 2, credits: 15, desc: 'Engineering principles for building maintainable software, covering design, testing, version control and team-based development.' },
  { domain: 'ed.ac.uk', code: 'INFR10069', title: 'Machine Learning', term: 'fall', year: 2026, topics: ['ml'], level: 'advanced', daysAgo: 17, credits: 20, desc: 'Probabilistic and statistical approaches to machine learning, including classification, regression and model evaluation.' },
  { domain: 'imperial.ac.uk', code: 'CO317', title: 'Computer Vision', term: 'fall', year: 2026, topics: ['vision'], level: 'advanced', daysAgo: 33, credits: 10, desc: 'Geometry and learning for computer vision, covering image formation, features, motion and modern deep visual models.' },
  { domain: 'umich.edu', code: 'EECS 482', title: 'Introduction to Operating Systems', term: 'fall', year: 2026, topics: ['os'], level: 'advanced', daysAgo: 30, credits: 4, desc: 'Operating system design and implementation, including threads, scheduling, virtual memory, file systems and distributed systems.' },
  { domain: 'umich.edu', code: 'EECS 485', title: 'Web Systems', term: 'fall', year: 2026, topics: ['web', 'databases'], level: 'advanced', daysAgo: 3, credits: 4, desc: 'Full-stack web system design and implementation, including client-side applications, server-side frameworks, databases and deployment.' },
];

const db = openDb(demoDbPath);
db.upsertUniversities(universities);
db.upsertTopics(topics);

const runId = db.startRun({ mode: 'demo', startedAt: new Date(now.getTime() - 12 * 60000).toISOString() });

for (const item of demoCourses) {
  const university = universities.find((entry) => entry.domain === item.domain);
  const slug = slugify(`${item.code}-${item.title}-${item.term}-${item.year}`);
  const url = `https://${item.domain}/demo/${slug}`;
  const firstSeen = new Date(now.getTime() - item.daysAgo * 86400000).toISOString();
  const confidence = 0.74 + ((slug.length % 20) / 100);
  const course = {
    university: university.name,
    universityDomain: university.domain,
    country: university.country,
    region: university.region,
    title: item.title,
    courseCode: item.code,
    url,
    finalUrl: url,
    canonicalUrl: url,
    term: {
      season: item.term,
      year: item.year,
      label: `${item.term[0].toUpperCase()}${item.term.slice(1)} ${item.year}`,
    },
    level: item.level,
    language: 'en',
    description: item.desc,
    instructors: [],
    credits: item.credits,
    syllabusUrl: `${url}/syllabus`,
    materials: [
      { type: 'schedule', label: 'Schedule', url: `${url}/schedule` },
      { type: 'lecture', label: 'Lecture notes', url: `${url}/lectures` },
    ],
    topics: item.topics,
    status: 'active',
    recencyBasis: 'term',
    confidence: Math.min(0.97, Number(confidence.toFixed(2))),
    needsReview: confidence < 0.75,
    evidence: {
      termText: `${item.term[0].toUpperCase()}${item.term.slice(1)} ${item.year}`,
      titleText: item.title,
      syllabusLink: true,
      quote: 'DEMO — dữ liệu minh hoạ, không phải lịch giảng thật',
      httpStatus: 200,
      finalUrl: url,
      fetchedAt: firstSeen,
      recencyBasis: 'term',
      demo: true,
    },
    source: 'demo',
    firstSeen,
  };
  db.upsertCourse(course, { runId, source: 'demo', now: new Date(now.getTime() - item.daysAgo * 86400000) });
}

const scannedTopics = new Map();
for (const item of demoCourses) {
  const key = `${item.domain}|${item.topics[0]}`;
  scannedTopics.set(key, (scannedTopics.get(key) || 0) + 1);
}
for (const [key, accepted] of scannedTopics) {
  const [domain, topicId] = key.split('|');
  db.recordCoverage({ universityDomain: domain, topicId, accepted, now });
}

db.finishRun(runId, {
  queries: demoCourses.length,
  pages: demoCourses.length,
  accepted: demoCourses.length,
  rejected: 0,
  llmCalls: 0,
  errors: 0,
  mode: 'demo',
});

exportAll(db, { mode: 'demo', windowDays: cfg.windowDays, now });
writeJson(path.join(ROOT, 'data/demo-manifest.json'), {
  generatedAt: now.toISOString(),
  note: 'Dữ liệu minh hoạ cho giao diện. Không dùng để trích dẫn. Chạy npm run scan để có dữ liệu thật.',
  courses: demoCourses.length,
  universities: new Set(demoCourses.map((item) => item.domain)).size,
});
db.close();

console.log(`Đã tạo ${demoCourses.length} môn DEMO từ ${new Set(demoCourses.map((item) => item.domain)).size} trường → web/public/data`);
