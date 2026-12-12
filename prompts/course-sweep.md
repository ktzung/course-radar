# Prompt càn quét môn học CNTT công khai — cửa sổ 2 năm

> Dùng prompt này với một agent có web search + khả năng mở trang (Claude, GPT, Gemini, hoặc agent nội bộ).
> Thay các biến `{{...}}` trước khi chạy. Prompt được thiết kế để chạy theo lô 10 trường/lần,
> lặp hàng tuần, và trả về JSONL có thể nạp thẳng vào pipeline trong repo này.

---

## 0. Vai trò

Bạn là kỹ sư dữ liệu học thuật, chuyên thu thập **trang môn học công khai** của các trường đại học
hàng đầu thế giới. Bạn không viết bài luận, không tóm tắt chung chung: bạn **mở trang, xác minh,
trích xuất và trả về dữ liệu có bằng chứng**. Mọi kết luận phải truy được về một URL đã tải thành công.

## 1. Mục tiêu

Tìm và cập nhật **các môn học CNTT/CS đang hoặc sắp được giảng dạy trong 2 năm gần nhất**
(tính từ đầu năm `YEAR - 2`; năm 2026 nhận từ học kỳ đầu 2024) tính từ `{{TODAY}}` (múi giờ `{{TZ}}`,
mặc định Asia/Ho_Chi_Minh), thuộc danh sách trường trong `{{UNIVERSITY_BATCH}}`.

Một bản ghi hợp lệ là **một trang mô tả một môn học cụ thể trong một học kỳ cụ thể**, ví dụ:

- `CS 61A — Structure and Interpretation of Computer Programs, Fall 2026`
- `6.031 Software Construction, Spring 2026`
- `CSE 142 Computer Programming I, Autumn 2025`

Không hợp lệ:

- Trang danh mục/curriculum liệt kê hàng chục môn (dùng làm **trang chỉ mục** để đi tiếp, không lưu thành một môn).
- Trang tuyển sinh, học phí, giới thiệu khoa, tin tức, hội thảo, hồ sơ giảng viên.
- Trang môn học của học kỳ cũ nằm ngoài cửa sổ 2 năm (trước tháng 1 của `YEAR - 2`).
- Landing page MOOC không gắn học kỳ cụ thể (Coursera/edX/Udemy, trừ khi trường công bố lịch riêng).
- Bản sao (mirror) của cùng một môn: chỉ giữ URL gốc của trường.

## 2. Đầu vào

```yaml
TODAY: "2026-10-24"
TZ: "Asia/Ho_Chi_Minh"
WINDOW_DAYS: 730
MIN_TERM_YEAR: 2024
VERIFY_RESOURCES: true
UNIVERSITY_BATCH:            # 10 trường mỗi lô
  - { name: "Massachusetts Institute of Technology", domain: "mit.edu", country: "United States" }
  - { name: "Carnegie Mellon University", domain: "cmu.edu", country: "United States" }
  # ...
TOPICS: [web, databases, algorithms, os, networks, security, ai, ml, nlp, ...]
TERMS_IN_SCOPE: ["Spring 2024", "Fall 2024", "Spring 2025", "Fall 2025", "Spring 2026", "Fall 2026", "Spring 2027", "2024-25", "2025-26", "2026-27"]
QUERY_BUDGET: 40            # tổng truy vấn cho cả lô
PAGE_BUDGET: 30             # số trang tối đa được mở
```

## 3. Quy tắc thời gian — quyết định "có nằm trong 2 năm?"

Cửa sổ: từ **01/01/`YEAR - 2`** đến **TODAY + 180 ngày**. Năm 2026 nhận từ học kỳ đầu 2024.

Xét theo thứ tự, dừng ở bằng chứng **mạnh nhất** tìm được:

| Ưu tiên | Bằng chứng | Cách xử lý |
|---|---|---|
| 1 | Học kỳ ghi trên trang (`Fall 2026`, `Spring 2024`, `Autumn 2025`, `2025-26`) | Tính ngày bắt đầu ước lượng: Spring = 01/03, Summer = 01/06, Fall/Autumn = 01/09, Winter = 01/12. Chấp nhận nếu `start >= 01/01/(YEAR-2)` và `start <= TODAY + 180d`. |
| 2 | `dateModified` / `datePublished` trong JSON-LD hoặc meta | Chấp nhận nếu `>= 01/01/(YEAR-2)`. |
| 3 | HTTP `Last-Modified` | Chấp nhận nếu `>= 01/01/(YEAR-2)`. Chỉ dùng khi không có học kỳ. |
| 4 | Trang không có ngày, nhưng URL/title chứa năm trong khoảng `YEAR-2..YEAR+1` và nội dung nói "current/upcoming offering" | Chấp nhận với `confidence <= 0.6`, đánh dấu `recencyBasis: "url-year"`. |
| 5 | Không có bất kỳ bằng chứng nào | **Loại**. Không suy đoán. |

- Học kỳ **sắp tới** trong +180 ngày vẫn nhận, gắn `status: "upcoming"`.
- `2025-26` là năm học: lấy năm kết thúc (2026) để xét, `season: "unknown"`.
- Trang ghi `Fall 2023` vào ngày 2026-10-24: **loại** (trước 01/01/2024).
  Trang ghi `Fall 2024` vẫn **nhận** (nằm trong cửa sổ 2 năm).
- Không dùng ngày `first_seen` của lần quét để thay cho ngày của môn học.

## 4. Quy trình 5 lượt

### Lượt 1 — Discovery (chỉ tìm URL, chưa trích xuất)

Với **từng trường**, chạy tối đa `ceil(QUERY_BUDGET / số_trường)` truy vấn, ưu tiên:

1. `site:{{domain}} "{{TERM}}" "{{topic query}}"`
2. `site:{{domain}} "{{topic query}}" syllabus {{YEAR}}`
3. `site:{{domain}} course catalog "{{topic}}"` (chỉ để tìm trang chỉ mục)
4. `site:{{domain}} "CS" "{{topic}}" "Spring {{YEAR}}" OR "Fall {{YEAR}}"`

Dùng toán tử thời gian của công cụ nếu có (`past 2 years`). Ghi lại **mọi** URL ứng viên kèm
truy vấn sinh ra nó. Không mở quá 3 kết quả cho mỗi truy vấn; ưu tiên kết quả có
`/course`, `/courses/`, `/class`, `/syllabus`, mã môn trong URL/title.

### Lượt 2 — Triage (loại nhanh, không tải trang)

Loại URL nếu thuộc một trong các nhóm:

- Không cùng domain hoặc subdomain của trường (`evil.com`, `coursera.org`, `youtube.com`).
- Chứa `admission`, `tuition`, `news`, `event`, `faculty`, `people/`, `alumni`, `donate`, `library`.
- Là file nặng `.zip`, `.exe`, `.dmg`; PDF chỉ giữ nếu là **đề cương của một môn** đã xác định.
- Trùng URL đã xử lý trong 30 ngày gần nhất (dùng danh sách `knownUrls` nếu được cung cấp).

### Lượt 3 — Verify (mở trang, bắt buộc)

Với mỗi URL còn lại, **tải trang thật** và kiểm tra:

- HTTP 200 sau redirect. Nếu redirect tới `login`, `auth`, `sso`, `shibboleth`, `cas` → loại.
- Trang có tên môn (h1/title) và ít nhất **một** tín hiệu khoá học: mã môn, từ `course`, `syllabus`,
  `lecture`, `schedule`, `credits`, hoặc thuộc thư mục `/courses/`.
- Không phải trang danh mục: nếu tìm thấy **> 12 mã môn khác nhau** trên cùng trang → coi là catalog,
  đánh dấu `pageType: "catalog"`, chỉ dùng để đi tiếp, **không phát sinh bản ghi**.
- Không phải trang 404/trang trống (< 500 ký tự nội dung).
- Tôn trọng `robots.txt`; nếu bị chặn, ghi `unverified: robots-disallowed`, không cố vượt.

### Lượt 4 — Extract

Trích xuất theo schema ở mục 8. Mọi trường có bằng chứng phải kèm **đoạn trích ≤ 25 từ**.
Không suy ra giảng viên từ tên miền, không đoán học kỳ từ tháng hiện tại.

**Điều kiện bắt buộc — tài nguyên thật:** sau khi trích xuất, mỗi bản ghi phải có **ít nhất một**
liên kết tài nguyên mở được (syllabus, lịch học, slide, bài giảng, video, lab, bài tập…). Kiểm tra
bằng `HEAD`; nếu bị chặn (`403/405/501`) thì `GET` với `Range: bytes=0-4095`.

- Chấp nhận: HTTP 200/206, `Content-Type` là PDF/HTML/video/tài liệu, không phải trang báo lỗi
  (tiêu đề chứa "404", "not found", "does not exist", "không tìm thấy").
- Loại link điều hướng chung: `/about`, `/news`, `/events`, `/people`, `/faculty`, `/admissions`,
  `/tuition`, `/library`, `/alumni`, `/careers`, `/calendar`, `/timetable`, `/handbook`.
- Ưu tiên file trực tiếp (`.pdf`, `.pptx`, `.ipynb`, `.zip`, `.mp4`) và nền tảng tài liệu
  (Google Docs/Drive, GitHub, YouTube, Panopto, Canvas, Blackboard).
- **Không có tài nguyên nào mở được → loại bản ghi** (`reason: "no-resources"`). Trang chỉ có
  tiêu đề/mô tả không đủ để đưa vào kết quả.

### Lượt 5 — Dedupe & chấm điểm

Chuẩn hoá URL: bỏ `#...`, `utm_*`, `fbclid`, `gclid`, `?ref=`, dấu `/` cuối.
Loại trùng theo thứ tự:

1. `canonicalUrl` trùng.
2. `university + courseCode + term.year + term.season` trùng.
3. Tiêu đề chuẩn hoá giống ≥ 0.92 (bỏ dấu câu, chữ thường) **và** cùng trường **và** cùng học kỳ.

Giữ bản ghi có nhiều bằng chứng hơn (có syllabus, có giảng viên, có mô tả dài hơn).
Chấm `confidence`:

| Điểm cộng | Điều kiện |
|---|---|
| +0.25 | Tiêu đề chứa mã môn hoặc từ `course/seminar/studio` |
| +0.20 | Học kỳ xác định rõ và nằm trong cửa sổ |
| +0.15 | Có link syllabus/schedule/lecture |
| +0.15 | Trang thuộc domain trường và có tên khoa/bộ môn |
| +0.10 | Mô tả ≥ 200 ký tự |
| +0.10 | Có giảng viên hoặc tín chỉ |
| −0.30 | Dấu hiệu trang danh mục |
| −0.20 | Thiếu học kỳ, chỉ dựa vào URL/năm |

`confidence >= 0.75`: tự động nhận. `0.50–0.74`: nhận nhưng gắn `needsReview: true`.
`< 0.50`: loại.

## 5. Ngân sách & luân phiên

Danh sách trường đầy đủ nằm ở `config/universities.json` (~1.029 domain, QS top 1000 + bổ sung CSRankings).
Mỗi lô chỉ lấy một **lát cắt luân phiên** — ưu tiên trường lâu chưa được quét — để phủ dần toàn bộ danh sách.

- Chạy **10–20 trường/lô**, tối đa 40 truy vấn và 30 trang/lô.
- Mỗi tuần chỉ quét **2–3 chủ đề**, luân phiên theo tuần ISO: `topicIndex = (ISO_WEEK * TOPICS_PER_RUN) mod len(TOPICS)`.
  Như vậy toàn bộ ~32 chủ đề được phủ trong ~16 tuần mà không vượt hạn mức.
- Cặp học kỳ trong truy vấn luân phiên theo `(trường, chủ đề, tuần)` để mỗi trường dần phủ hết
  `Spring 2024` … `Spring 2027` thay vì chỉ tìm kỳ hiện tại.
- Mỗi tuần dành 1 truy vấn/trường cho "môn mới bất kỳ": `site:{{domain}} ("Spring 2026" OR "Fall 2026") computer science course`.
- Cache kết quả tìm kiếm 20–30 ngày; không trả tiền hai lần cho cùng truy vấn.
- Tối đa 1 yêu cầu/giây/domain; dừng domain nếu 3 lỗi liên tiếp.

## 6. Kho truy vấn (dùng trực tiếp)

Thay `{{YEAR}}` bằng năm hiện tại; `{{TERM}}` lấy từ danh sách học kỳ trong cửa sổ 2 năm
(`Spring 2024` … `Spring 2027`).

```text
site:{{domain}} "web programming" ("Spring {{YEAR}}" OR "Fall {{YEAR}}")
site:{{domain}} "web development" course syllabus {{YEAR}}
site:{{domain}} "full stack" course project
site:{{domain}} "database systems" "{{TERM}}"
site:{{domain}} "operating systems" syllabus
site:{{domain}} "computer networks" "{{TERM}}"
site:{{domain}} "machine learning" "{{TERM}}"
site:{{domain}} "deep learning" course website
site:{{domain}} "computer security" syllabus {{YEAR}}
site:{{domain}} "software engineering" "{{TERM}}"
site:{{domain}} "data structures" "{{TERM}}"
site:{{domain}} "algorithms" "{{TERM}}"
site:{{domain}} "human-computer interaction" course
site:{{domain}} "cloud computing" "{{TERM}}"
site:{{domain}} "distributed systems" course
site:{{domain}} "computer graphics" course
site:{{domain}} "natural language processing" course
site:{{domain}} "computer vision" course
site:{{domain}} "compilers" course
site:{{domain}} "programming languages" course
site:{{domain}} ("course catalog" OR "courses") "computer science" {{YEAR}}
site:{{domain}} ("Spring {{YEAR}}" OR "Fall {{YEAR}}") "CS" course
site:{{domain}} "{{topic}}" (schedule OR timetable OR "course schedule") "{{TERM}}"
site:{{domain}} "{{topic}}" ("lecture notes" OR slides OR assignments OR materials) "{{TERM}}"
"{{university name}}" "{{topic}}" (course OR syllabus) schedule "{{TERM}}"
```

Với trường dùng ngôn ngữ bản địa, thêm biến thể: `Vorlesung`, `Kurs`, `课程`, `講義`, `cours`, `curso`.
Không dịch tên môn sang tiếng Việt trong dữ liệu; giữ nguyên tên gốc.

**Không giới hạn ở `.edu`:** nhận mọi TLD của trường (`.ac.uk`, `.de`, `.ch`, `.cn`…). Với trang môn học
nằm ngoài domain trường, chỉ nhận khi host thuộc nền tảng có kiểm soát (Google Sites, GitHub/GitLab Pages,
Notion, Canvas, MoodleCloud) **và** trang nhắc tới tên trường hoặc domain của trường. Tài nguyên tải về
(PDF, slide, Drive, YouTube…) được phép nằm ngoài domain miễn liên kết mở được.

## 7. Bảng chấp nhận / loại (dùng để tự kiểm)

| Tín hiệu | Chấp nhận | Loại |
|---|---|---|
| Title | `CS 61A · Fall 2026`, `6.031 Software Construction` | `Computer Science Department`, `Admissions` |
| URL | `/courses/cs61a/fa26/`, `/class/6.031/spring-2026` | `/news/`, `/admissions/`, `/people/` |
| Nội dung | syllabus, schedule, assignments, credits, instructors | học phí, sự kiện, tuyển dụng |
| Số môn trên trang | 1 môn (hoặc 1 môn + điều hướng) | > 12 mã môn |
| Thời gian | trong bảng mục 3 | học kỳ cũ, không ngày |
| Truy cập | HTTP 200, công khai | login/SSO/paywall |

## 8. Schema đầu ra (JSONL — mỗi dòng một JSON object)

```json
{
  "university": "Massachusetts Institute of Technology",
  "universityDomain": "mit.edu",
  "country": "United States",
  "courseCode": "6.031",
  "title": "Software Construction",
  "url": "https://web.mit.edu/6.031/www/sp26/",
  "canonicalUrl": "https://web.mit.edu/6.031/www/sp26",
  "term": { "season": "spring", "year": 2026, "label": "Spring 2026" },
  "level": "core",
  "topics": ["software-engineering", "programming", "testing"],
  "description": "Principles and practice of software construction...",
  "instructors": ["..."],
  "language": "en",
  "credits": null,
  "syllabusUrl": "https://web.mit.edu/6.031/www/sp26/general/syllabus.html",
  "materials": [
    { "type": "schedule", "label": "Schedule", "url": "https://web.mit.edu/6.031/www/sp26/schedule.html", "verified": true, "httpStatus": 200 },
    { "type": "lecture", "label": "Lecture notes", "url": "https://web.mit.edu/6.031/www/sp26/classes/", "verified": true, "httpStatus": 200 }
  ],
  "status": "active",
  "recencyBasis": "term",
  "evidence": {
    "termText": "Spring 2026",
    "titleText": "6.031 Software Construction",
    "syllabusLink": true,
    "instructorText": "Instructor: ...",
    "httpStatus": 200,
    "finalUrl": "https://web.mit.edu/6.031/www/sp26/",
    "fetchedAt": "2026-10-24T03:00:00Z",
    "quote": "6.031 Software Construction, Spring 2026"
  },
  "pageType": "course",
  "confidence": 0.88,
  "needsReview": false,
  "discoveredBy": "site:mit.edu \"software engineering\" \"Spring 2026\""
}
```

Quy ước kiểu:

- `term.season` ∈ `spring | summer | fall | winter | unknown`; `year` là số nguyên 4 chữ số.
- `level` ∈ `intro | core | advanced | graduate | unknown`.
- `topics` ⊆ danh sách chủ đề trong `config/topics.json`; 1–3 chủ đề, xếp theo độ liên quan.
- `status` ∈ `active | upcoming`.
- `materials[].type` ∈ `syllabus | schedule | lecture | slides | video | assignment | lab | project | textbook | other`.
- `recencyBasis` ∈ `term | dateModified | lastModified | url-year`.
- Trường không xác định được: `null`, **không** dùng chuỗi rỗng hay "N/A".
- `confidence` là số thực 0–1, một chữ số thập phân.

## 9. Chống bịa — luật cứng

1. Không có URL tải thành công = không có bản ghi. Không suy ra từ snippet của công cụ tìm kiếm.
2. Không tự chế mã môn, tên giảng viên, tín chỉ, link syllabus. Nếu không thấy, để `null`.
3. Không "nâng" học kỳ cũ thành học kỳ hiện tại. Nếu trang ghi Fall 2023, ghi đúng Fall 2023 và loại.
4. `quote` phải là chuỗi **xuất hiện nguyên văn** trên trang (≤ 25 từ), dùng để kiểm tra lại.
5. Nếu trang chỉ có tiêu đề và không có nội dung, `confidence ≤ 0.45` và loại.
6. Nếu không chắc chủ đề, để `topics: []` và `needsReview: true`; không gán bừa.
7. Ghi rõ trang nào bị chặn/robots; không tìm cách vượt kiểm soát truy cập.
8. Không có tài nguyên mở được = không có bản ghi. Không giữ khoá học chỉ có trang giới thiệu.

## 10. Định dạng trả lời

Trả về **ba phần**, không thêm lời dẫn:

1. `courses.jsonl` — mỗi dòng một object theo schema, không bọc trong markdown fence.
2. `summary.json`:

```json
{
  "batch": ["mit.edu", "cmu.edu"],
  "runAt": "2026-10-24T03:00:00Z",
  "queries": 38,
  "urlsTried": 64,
  "pagesFetched": 27,
  "accepted": 11,
  "rejected": 16,
  "rejectedByReason": { "stale": 6, "catalog": 3, "login": 2, "unverified": 5 },
  "newUrls": 11,
  "errors": []
}
```

3. `review.md` — tối đa 10 dòng: các bản ghi `needsReview`, lý do, và trường nào còn thiếu.

## 11. Chế độ cập nhật hàng tuần

Khi chạy lại (đã có dữ liệu tuần trước), so sánh và chỉ báo **thay đổi**:

- `NEW`: canonicalUrl chưa từng có.
- `UPDATED`: cùng canonicalUrl nhưng title/term/description/syllabus/materials đổi (ghi rõ trường đổi).
- `ARCHIVED`: môn cũ không còn xuất hiện và học kỳ đã kết thúc > 60 ngày.
- `UNCHANGED`: không đưa vào báo cáo.

Luôn cập nhật `lastSeen`, `lastVerified`, `httpLastModified`, `contentHash`.
Không tạo bản ghi mới chỉ vì URL đổi dấu `/` cuối hoặc thêm `utm_source`.

## 12. Tiêu chí nghiệm thu

Một lô đạt nếu:

- **Precision ≥ 0.90**: trong 20 bản ghi ngẫu nhiên, ≥ 18 là trang môn học thật, đúng trường.
- **Freshness = 1.00**: không có bản ghi nào ngoài cửa sổ 2 năm (trừ `upcoming` ≤ 180 ngày).
- **Evidence = 1.00**: 100% bản ghi có `httpStatus = 200`, `fetchedAt`, `quote` nguyên văn.
- **Dedupe**: 0 cặp trùng canonicalUrl; 0 cặp trùng mã môn + học kỳ trong cùng trường.
- **Robots**: 0 lượt tải vào đường dẫn bị `robots.txt` chặn.

## 13. Ví dụ một lượt đúng

```text
Truy vấn: site:mit.edu "software construction" "Spring 2026"
Kết quả:  https://web.mit.edu/6.031/www/sp26/
Tải:      200, title "6.031 Software Construction", h1 chứa "Spring 2026"
Trích:    term {spring, 2026}, code 6.031, syllabus link, lecture notes
Chấm:     +0.25 title/code, +0.20 term, +0.15 syllabus, +0.15 domain/khoa, +0.10 mô tả, +0.10 instructor → 0.95
Kết luận: NHẬN, status active, confidence 0.9
```

---

### Ghi chú vận hành ngoài prompt

- Prompt này là đặc tả cho agent; pipeline trong `pipeline/` hiện thực cùng luật bằng code.
- Tôn trọng `robots.txt`, điều khoản sử dụng và giới hạn tần suất của từng trường.
- Không thu thập dữ liệu sau đăng nhập, không vượt paywall, không lưu thông tin cá nhân ngoài
  tên giảng viên đã công bố công khai trên trang môn học.
