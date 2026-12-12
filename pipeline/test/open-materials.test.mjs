import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OCW_DOCUMENT_FORMATS,
  filterDepartments,
  newestPerCode,
  ocwKindOf,
  ocwSectionsToExpand,
  parseOcwDownloadPage,
  parseOcwResourcePage,
  parseOcwSizeLabel,
  parseOcwSlug,
  parseSitemapIndex,
  rankForRadar,
  titleSimilarity,
  topicsOf,
} from '../lib/open-materials.mjs';

const BASE = 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/download';

function row({ href, label, type, size, resource }) {
  return `
    <div class="resource-item resource-list-page"><div class="row"><div class="d-inline-flex">
      <a class="resource-thumbnail" href="${href}" target="_blank" download>
        <div class="resource-type-thumbnail ${type}"><div>${type}</div></div>
        <div class="resource-list-file-size">${size}</div>
      </a>
      <div class="resource-list-item-details">
        <a class="resource-list-title" href="${resource}">${label}</a>
      </div>
    </div></div></div>`;
}

const DOWNLOAD_HTML = `
<div class="card-body">
  <div class="resource-list">
    <h4><a href="#resource-list-container-lecture-videos">Lecture Videos</a></h4>
    <div class="collapse show" id="resource-list-container-lecture-videos">
      ${row({ href: '/courses/6-006-x/MIT6_006S20_lec1_300k.mp4', label: 'Lecture 1', type: 'video', size: '102 MB', resource: '/courses/6-006-x/resources/lecture-1/' })}
    </div>
    <a href="/courses/6-006-x/resources/lecture-videos/">See all <i>arrow_forward</i></a>
  </div>
  <div class="resource-list">
    <h4>Lecture Notes</h4>
    <div class="collapse show" id="resource-list-container-lecture-notes">
      ${row({ href: '/courses/6-006-x/e882_MIT6_006S20_lec1.pdf', label: 'Lecture 1: Introduction', type: 'pdf', size: '232 kB', resource: '/courses/6-006-x/resources/mit6_006s20_lec1/' })}
      ${row({ href: '/courses/6-006-x/aa4f264093faf990054cc4820553bb46_MIT6_006S20_lec2.pdf', label: '', type: 'pdf', size: '217 kB', resource: '/courses/6-006-x/resources/mit6_006s20_lec2/' })}
    </div>
    <a href="/courses/6-006-x/resources/lecture-notes/">See all</a>
  </div>
  <div class="resource-list">
    <h4>Problem Set Solutions</h4>
    <div class="collapse show" id="resource-list-container-problem-set-solutions">
      ${row({ href: '/courses/6-006-x/9b21_MIT6_006S20_ps1_sol.docx', label: 'PS 1 Solutions', type: 'file', size: '44 kB', resource: '/courses/6-006-x/resources/ps1-sol/' })}
    </div>
  </div>
  <a class="text-decoration-none" href="/courses/6-006-x/6.006-spring-2020.zip">file_download Download Course</a>
</div>`;

test('parseOcwDownloadPage tách từng mục kèm nhãn, kích thước và liên kết tuyệt đối', () => {
  const result = parseOcwDownloadPage(DOWNLOAD_HTML, BASE);
  assert.deepEqual(result.sections.map((section) => section.key), ['lecture-videos', 'lecture-notes', 'problem-set-solutions']);
  const notes = result.sections.find((section) => section.key === 'lecture-notes');
  assert.equal(notes.label, 'Lecture Notes');
  assert.equal(notes.kind, 'notes');
  assert.equal(notes.documentCount, 2);
  assert.equal(notes.seeAllUrl, 'https://ocw.mit.edu/courses/6-006-x/resources/lecture-notes');
  assert.equal(notes.files[0].url, 'https://ocw.mit.edu/courses/6-006-x/e882_MIT6_006S20_lec1.pdf');
  assert.equal(notes.files[0].format, 'pdf');
  assert.equal(notes.files[0].sizeBytes, 232000);
  assert.equal(notes.files[0].sizeLabel, '232 kB');
  assert.equal(notes.files[0].title, 'Lecture 1: Introduction');
  // Tiêu đề trống thì lấy tên tệp đã tách hash, đừng để ô danh sách bị trắng.
  assert.equal(notes.files[1].title, 'MIT6 006S20 lec2');
  assert.equal(result.sections[2].seeAllUrl, null, 'mục dưới 10 tệp không có See all');
  assert.equal(result.sections[2].kind, 'solutions');
  assert.equal(result.zipUrl, 'https://ocw.mit.edu/courses/6-006-x/6.006-spring-2020.zip');
  assert.equal(result.files.length, 4);
  assert.equal(result.files.filter((file) => file.document).length, 3);
});

test('parseOcwDownloadPage chịu được trang lỗi và trang không có danh mục', () => {
  for (const html of ['', null, undefined, '<div>broken']) {
    const result = parseOcwDownloadPage(html, BASE);
    assert.deepEqual(result.sections, []);
    assert.equal(result.zipUrl, null);
  }
});

test('parseOcwResourcePage gán nhãn mục cho toàn bộ tệp khi mở "See all"', () => {
  const html = `<h1>Lecture Notes</h1><div class="resource-item"><a class="resource-thumbnail" href="/courses/6-006-x/x_lec3.pdf"><span class="resource-type-thumbnail pdf">pdf</span><div class="resource-list-file-size">1,2 MB</div></a><a class="resource-list-title" href="/courses/6-006-x/resources/lec3/">Lecture 3</a></div>`;
  const files = parseOcwResourcePage(html, 'https://ocw.mit.edu/courses/6-006-x/resources/lecture-notes/', { sectionKey: 'lecture-notes' });
  assert.equal(files.length, 1);
  assert.deepEqual(
    { kind: files[0].kind, label: files[0].sectionLabel, bytes: files[0].sizeBytes, url: files[0].url },
    { kind: 'notes', label: 'Lecture Notes', bytes: 1200000, url: 'https://ocw.mit.edu/courses/6-006-x/x_lec3.pdf' },
  );
});

test('ocwSectionsToExpand chỉ mở mục có tệp tài liệu và còn tệp ẩn', () => {
  const { sections } = parseOcwDownloadPage(DOWNLOAD_HTML, BASE);
  const picked = ocwSectionsToExpand(sections, { max: 3 });
  assert.deepEqual(picked.map((section) => section.key), ['lecture-notes'], 'bỏ mục video và mục đã lộ hết tệp');
  assert.deepEqual(ocwSectionsToExpand(sections, { max: 0 }), []);
});

test('ocwKindOf ưu tiên đáp án và phân loại theo cả nhãn tiếng Anh', () => {
  assert.equal(ocwKindOf('problem-set-solutions', 'Problem Set Solutions'), 'solutions');
  assert.equal(ocwKindOf('problem-sets', 'Problem Sets'), 'exercises');
  assert.equal(ocwKindOf('lecture-slides', 'Presentation Slides'), 'slides');
  assert.equal(ocwKindOf('reading-lists', 'Reading Lists'), 'readings');
  assert.equal(ocwKindOf('final-exams', 'Final Exams'), 'exams');
  assert.equal(ocwKindOf('midterm-1', 'Midterm 1'), 'exams');
  assert.equal(ocwKindOf('instructor-insights', 'Instructor Insights'), 'other');
});

test('parseOcwSizeLabel đọc cả đơn vị thập phân lẫn nhị phân', () => {
  assert.equal(parseOcwSizeLabel('467 kB'), 467000);
  assert.equal(parseOcwSizeLabel('102 MB'), 102000000);
  assert.equal(parseOcwSizeLabel('812 MiB'), 812 * 1024 * 1024);
  assert.equal(parseOcwSizeLabel('1,2 GB'), 1200000000);
  assert.equal(parseOcwSizeLabel('1,024 kB'), 1024000);
  assert.equal(parseOcwSizeLabel(''), null);
  assert.equal(parseOcwSizeLabel(null), null);
});

test('OCW_DOCUMENT_FORMATS không nhận video', () => {
  assert.equal(OCW_DOCUMENT_FORMATS.has('pdf'), true);
  assert.equal(OCW_DOCUMENT_FORMATS.has('pptx'), true);
  assert.equal(OCW_DOCUMENT_FORMATS.has('mp4'), false);
  assert.equal(OCW_DOCUMENT_FORMATS.has('zip'), false);
});

test('danh mục OCW: slug → mã môn, học kỳ, gộp bản mới nhất theo mã', () => {
  const index = `
    <urlset><url><loc>https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/sitemap.xml</loc></url>
    <url><loc>https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/sitemap.xml</loc></url>
    <url><loc>https://ocw.mit.edu/courses/21w-430-reading-and-writing-about-literature-fall-2017/sitemap.xml</loc></url></urlset>`;
  const entries = parseSitemapIndex(index).map(parseOcwSlug).filter(Boolean);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].code, '6.006');
  assert.deepEqual({ term: entries[0].term, year: entries[0].year }, { term: 'spring', year: 2020 });
  const cs = newestPerCode(filterDepartments(entries, ['6']));
  assert.equal(cs.length, 1, 'môn ngoài khoa 6 bị loại, bản cũ bị gộp');
  assert.equal(cs[0].year, 2020);
});

test('xếp hạng theo môn trong radar dùng mã hoặc độ giống tiêu đề', () => {
  const entries = [parseOcwSlug('https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/')];
  const ranked = rankForRadar(entries, [
    { id: 'mit-6006', title: 'Introduction to Algorithms', courseCode: '6.006' },
    { id: 'other', title: 'Human Computer Interaction', courseCode: 'CS197' },
  ]);
  assert.equal(ranked[0].matchedCourseId, 'mit-6006');
  assert.ok(ranked[0].matchScore >= 0.9);
  assert.equal(titleSimilarity('Introduction to Algorithms', 'Algorithms'), 1);
  assert.deepEqual(topicsOf('Introduction to Algorithms', [{ id: 'alg', label: 'Thuật toán', keywords: ['algorithms'] }]).map((t) => t.id), ['alg']);
});
