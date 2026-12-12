import fs from 'node:fs';
import path from 'node:path';
import { config } from './lib/env.mjs';
import { openDb } from './lib/db.mjs';
import { exportAll } from './lib/export.mjs';
import { ROOT } from './lib/util.mjs';

const cfg = config();
const db = openDb();
const universities = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/universities.json'), 'utf8')).universities;
db.upsertUniversities(universities);
const meta = exportAll(db, { mode: 'live', windowDays: cfg.windowDays, minTermYear: cfg.minTermYear });
console.log(`Đã xuất ${meta.totals.courses} môn từ database → web/public/data`);
db.close();
