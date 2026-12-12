import fs from 'node:fs';
import path from 'node:path';
import { config } from './lib/env.mjs';
import { openDb } from './lib/db.mjs';
import { classifyTopics } from './lib/classify.mjs';
import { looksLikeProgramPage } from './lib/extract.mjs';
import { verifyMaterials } from './lib/resources.mjs';
import { pLimit, ROOT } from './lib/util.mjs';

const cfg = config();
const db = openDb();
const now = new Date();
const topicConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/topics.json'), 'utf8')).topics;

const courses = db.getAllCourses().filter((course) => course.status !== 'archived');
let verifiedCourses = 0;
let archived = 0;
let offTopic = 0;
let programPages = 0;
let checkedLinks = 0;

const limit = pLimit(3);
await Promise.all(
  courses.map((course) =>
    limit(async () => {
      if (looksLikeProgramPage({ title: course.title, courseCode: course.courseCode, url: course.canonicalUrl })) {
        db.updateCourseResources({
          id: course.id,
          materials: [],
          syllabusUrl: null,
          topics: [],
          evidence: course.evidence,
          status: 'archived',
          now,
        });
        programPages += 1;
        console.log(`[program] ${course.universityDomain} · ${course.title}`);
        return;
      }

      const topics = classifyTopics(
        `${course.title} ${course.description || ''} ${course.courseCode || ''}`,
        { topics: topicConfig, max: 3 },
      );
      if (!topics.length) {
        db.updateCourseResources({
          id: course.id,
          materials: [],
          syllabusUrl: null,
          topics: [],
          evidence: course.evidence,
          status: 'archived',
          now,
        });
        offTopic += 1;
        console.log(`[off-topic] ${course.universityDomain} · ${course.title}`);
        return;
      }

      const candidates = [
        ...(course.syllabusUrl
          ? [{ type: 'syllabus', label: 'Đề cương môn học', url: course.syllabusUrl, verified: false }]
          : []),
        ...(course.materials || []).map((material) => ({
          type: material.type || 'other',
          label: material.label || material.url,
          url: material.url,
        })),
      ];
      const result = await verifyMaterials(candidates, {
        cacheGet: db.getResourceCheck.bind(db),
        cacheSet: db.setResourceCheck.bind(db),
        cacheDays: cfg.resourceCacheDays,
        timeoutMs: cfg.resourceTimeoutMs,
        max: cfg.maxResourcesPerCourse,
        now,
      });
      checkedLinks += result.checked;
      const evidence = {
        ...course.evidence,
        resources: {
          checked: result.checked,
          verified: result.materials.length,
          rejected: result.rejected,
        },
      };

      if (!result.materials.length) {
        db.updateCourseResources({
          id: course.id,
          materials: [],
          syllabusUrl: null,
          topics,
          evidence,
          status: 'archived',
          now,
        });
        archived += 1;
        console.log(`[archive] ${course.universityDomain} · ${course.title} — không có tài nguyên mở được`);
        return;
      }

      const verified = result.materials.map((material) => ({
        type: material.type,
        label: material.label,
        url: material.url,
        verified: true,
        httpStatus: material.httpStatus,
        contentType: material.contentType,
        checkedAt: material.checkedAt,
      }));
      db.updateCourseResources({
        id: course.id,
        materials: verified,
        syllabusUrl: verified.find((material) => material.type === 'syllabus')?.url || null,
        topics,
        evidence,
        now,
      });
      verifiedCourses += 1;
    }),
  ),
);

console.log(
  `Đã kiểm tra ${checkedLinks} liên kết · ${verifiedCourses} môn đạt · ${archived} môn bị loại (không tài nguyên) · ${offTopic} môn ngoài chủ đề · ${programPages} trang chương trình.`,
);
db.close();
