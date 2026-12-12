import path from 'node:path';
import { openCompanyDb } from './lib/company-db.mjs';
import { exportRemote } from './lib/remote-export.mjs';

const db = openCompanyDb(process.argv.includes('--db') ? path.resolve(process.argv.slice(process.argv.indexOf('--db') + 1)[0]) : undefined);
const { meta, datasets, files } = exportRemote(db);

console.log(`Xuất ${datasets.companies.length} công ty · ${datasets.roles.length} tin · ${datasets.skills.length} kỹ năng`);
console.log(`  đang tuyển ${meta.totals.verifiedHiring} · trống ${meta.totals.noRoles} · không xác minh ${meta.totals.unverifiable} · chết/đổi tên ${meta.totals.deadOrRenamed}`);
console.log(`  tin ngỏ cho VN/APAC ${meta.totals.rolesOpenToVn} · công khai lương ${meta.totals.rolesWithSalary} · thực tập mới tốt nghiệp junior mid ${meta.totals.entryRoles}`);
console.log(`  tệp: ${files.join(', ')}`);
db.close();
