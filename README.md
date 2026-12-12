# Course Radar

Radar môn học CNTT/CS còn mới (trong 2 năm gần nhất, tính từ đầu năm hiện tại − 2) từ hơn 1.000 đại học hàng đầu, tự quét lại mỗi sáng và xuất thành một site tĩnh có bảng, biểu đồ, bộ lọc, trang chi tiết kèm bằng chứng, danh mục giáo trình (PDF/PPTX) và tài nguyên đã kiểm tra liên kết.

- **Pipeline**: Search API → lọc miền → robots.txt → tải trang công khai → trích xuất bằng luật + LLM (tuỳ chọn) → kiểm tra độ mới → SQLite → JSON/CSV.
- **Web**: Vite + React 19 + TypeScript, không máy chủ, chạy được trên GitHub Pages.
- **Tự động**: GitHub Actions quét lúc **05:00 Asia/Ho_Chi_Minh mỗi ngày**, commit dữ liệu và deploy.

> Dữ liệu trong repo là **kết quả quét thật** (`meta.mode = live` cùng ngày quét trong `web/public/data/meta.json`). Mỗi sáng, workflow trên GitHub quét lại phần thay đổi, commit và tự deploy.

## Bắt đầu nhanh

Yêu cầu: Node.js 24 trở lên (dùng `node:sqlite` có sẵn).

```bash
npm install
npm run seed:demo     # tạo dữ liệu minh hoạ + xuất vào web/public/data
npm run dev           # http://127.0.0.1:5173
```

Build và xem bản tĩnh:

```bash
npm run build         # tsc + vite → dist/
npm run preview       # http://127.0.0.1:4173
npm test              # unit test cho dates/extract/resources
```

## Quét dữ liệu thật

1. Sao chép cấu hình mẫu và điền ít nhất một khoá tìm kiếm:

   ```bash
   cp .env.example .env
   # SERPER_API_KEY=...   hoặc   TAVILY_API_KEY=...
   ```

   `SEARCH_PROVIDER=auto` ưu tiên Serper, sau đó Tavily. `OPENAI_API_KEY` là tuỳ chọn: chỉ dùng cho các trang có độ tin cậy thấp và bị giới hạn bởi `MAX_LLM_CALLS`. Đặt `VERIFY_RESOURCES=0` để tắt kiểm chứng tài nguyên (mặc định bật).

2. Chạy thử vài truy vấn trước khi quét toàn bộ:

   ```bash
   npm run scan -- --dry
   npm run scan -- --topic=web,security --limit=10 --max-pages=20
   ```

3. Quét theo lịch tuần (luân phiên chủ đề, có cache tìm kiếm):

   ```bash
   npm run scan
   ```

   Kết quả được xuất ngay vào `web/public/data/` và `data/last-run.json`. Database trạng thái nằm ở `data/course-radar.db`.

4. Xuất lại mà không quét (ví dụ sau khi sửa code export):

   ```bash
   npm run export
   ```

### Quét từ danh sách URL

Dùng khi bạn đã có URL cụ thể và muốn bỏ qua bước tìm kiếm:

```bash
# data/seed-urls.txt, mỗi dòng: URL | domain-trong-config
npm run scan:urls
npm run scan:urls -- --max-pages=10
```

### Nhập từ danh mục khóa học video

Nguồn bổ sung: danh mục khóa học video miễn phí **Developer-Y/cs-video-courses**. Pipeline riêng `import:video` đọc `README.md` của repo đó (clone tự động vào `data/cs-video-courses/` nếu chưa có), chỉ giữ môn **CNTT/CS trong cửa sổ 2 năm** (giữ nguyên chuẩn `MIN_TERM_YEAR`), ánh xạ chủ đề theo `config/topics.json`, và ghi thẳng vào SQLite + xuất site — không cào trang, không cần search API:

```bash
npm run import:video            # clone (nếu chưa có) + nhập + xuất
npm run import:video -- --db=data/other.db   # dùng database khác
# VIDEO_SRC=…/README.md để trỏ tới file đã có sẵn thay vì clone
```

- Môn không ghi năm hoặc có năm ngoài cửa sổ sẽ bị loại (đúng triết lý "môn còn mới").
- Khóa không gán được tên trường cụ thể được gắn cho trường đại diện **Open Video Courses** (`opencourse.video`) trong `config/universities.json`; nguồn ghi nhận là `source: 'video'`.
- Không phải mọi mục trong danh mục đều là môn "mới": nhiều khóa đã ra mắt nhiều năm nên bị lọc. Số lượng chấp nhận phản ánh đúng cửa sổ thời gian của radar.

### Các tham số hữu ích

| Tham số | Ý nghĩa |
| --- | --- |
| `--topic=web,security` | Chỉ quét các chủ đề này (id trong `config/topics.json`) |
| `--region=Asia` | Giới hạn theo khu vực |
| `--university=mit.edu,cmu.edu` | Giới hạn theo miền |
| `--limit=20` | Chỉ lấy 20 trường đầu danh sách |
| `--max-queries=100` | Giới hạn số truy vấn tìm kiếm |
| `--max-pages=40` | Giới hạn số trang sẽ tải |
| `--no-llm` | Tắt hoàn toàn lớp LLM cho lượt chạy |
| `--refresh` | Bỏ qua cache "đã xem gần đây", tải lại trang |
| `--db=data/other.db` | Dùng database khác |
| `--dry` | In truy vấn, không gọi tìm kiếm/tải trang |

Tham số dạng `--key=value` (không phải `--key value`).

## Prompt càn quét

- [`prompts/course-sweep.md`](prompts/course-sweep.md) — prompt điều phối cho một agent/chat có công cụ tìm kiếm: định nghĩa môn hợp lệ, 5 lượt quét, ngân sách truy vấn, quy tắc chấp nhận/loại, schema JSONL, quy trình so sánh tuần và tiêu chí nghiệm thu.
- [`prompts/extract-course.md`](prompts/extract-course.md) — system prompt trích xuất một trang thành JSON nghiêm ngặt, kèm phòng chống prompt injection (nội dung trang chỉ là dữ liệu, không phải chỉ dẫn).

Prompt dùng độc lập được với ChatGPT/Claude/Gemini; pipeline trong repo hiện thực hoá cùng quy tắc bằng code.

## Dữ liệu

`web/public/data/` (nguồn của site):

| Tệp | Nội dung |
| --- | --- |
| `courses.json` | Môn học đã chuẩn hoá, kèm `evidence`, `confidence`, `isNew`, `isEnded` |
| `topics.json` | Danh mục chủ đề và màu hiển thị |
| `meta.json` | Tổng hợp, facet, lượt chạy gần nhất, thời điểm cập nhật kế tiếp, `mode` |
| `coverage.json` | Độ phủ theo trường/chủ đề |
| `courses.csv` | Bản CSV tiện tải về |
| `digests.json` | Bản tóm tắt do mô hình tạo cho từng môn (tuỳ chọn — thiếu thì người đọc tự sinh trong trình duyệt) |

`meta.mode` nhận `demo`, `live`, `mixed` hoặc `empty`. Giao diện khoá liên kết ngoài và hiện cảnh báo khi dữ liệu là demo.

SQLite (`data/course-radar.db`) lưu trạng thái giữa các tuần: `first_seen`, `last_seen`, `last_verified`, hash nội dung, sự kiện thay đổi, lịch sử lượt chạy, độ phủ và cache tìm kiếm. Tệp này **không commit** (nặng tới cỡ 16 MB và git không nén được nhị phân) — nó sống ở máy chạy scanner; môi trường CI quét lại trong phạm vi các trần `MAX_QUERIES_PER_RUN`/`MAX_PAGES_PER_RUN`, còn thứ được đưa lên repo là JSON xuất ra mà site đọc trực tiếp.

## Tóm tắt môn học bằng AI

Hai đường tạo bản tóm tắt, cùng một prompt (`pipeline/lib/digest-prompt.mjs` và bản sao trình duyệt
`web/src/lib/digestPrompt.ts` — `pipeline/test/digest-prompt.test.mjs` so từng chuỗi, sửa một bên quên bên kia là test đỏ):

- **CI tính trước** cho mọi môn: `npm run digest` (mặc định 40 môn/lượt, chỉ gọi lại môn có dữ liệu đổi —
  hash của `digestInput` lưu trong `digests.json`). Cần `OPENAI_API_KEY` + `OPENAI_BASE_URL` + `OPENAI_MODEL`;
  `MAX_DIGESTS_PER_RUN` và `DIGEST_DELAY_MS` chỉnh nhịp. Không có khoá thì bước tự bỏ qua.
- **Người đọc tự sinh** ngay trong drawer: bấm **AI** trên header → khai base URL OpenAI-compatible, tên model,
  khoá → lưu vào `localStorage` của chính trình duyệt. Site tĩnh không có máy chủ trung gian, nên khoá chỉ đi
  từ máy người dùng tới endpoint họ tự điền. Bản sinh ra cache theo `course.id` (`ccr:ai-digests`), nút
  **Xoá khoá + cache** thu hồi cả hai.

Cổng chống bịa: `parseDigest` chỉ nhận JSON đúng schema, `summary` 60–1200 ký tự, và **mọi URL trong
`readFirst` phải xuất hiện nguyên văn trong `course.materials`** của môn đó — liên kết lạ bị loại trước khi ra
giao diện. Môn demo bị khoá không cho tóm tắt (dữ liệu giả thì tổng hợp cũng giả). Giao diện luôn ghi rõ
"Do mô hình … tạo từ dữ liệu đã quét" kèm nút đối chiếu trang gốc.

Nghiệm thu bằng Chromium thật: chạy `npm run build && npm run preview`, rồi
`npm run qa:ai "http://127.0.0.1:4173/?page=courses"`. Script tự dựng `pipeline/mock-openai.mjs` (endpoint
giả, không cần khoá), bấm qua 4 luồng — chưa cấu hình → lưu cấu hình → sinh & cache → bản của pipeline — ở
1440px và 360px, đo tràn ngang và kiểm liên kết "đọc trước" nằm trong danh mục tài liệu.

## Dữ liệu chung: lượt thích, bình luận, góp ý

Site vẫn là trang tĩnh trên Pages. Phần ghi chép chung đi thẳng từ trình duyệt tới
**Supabase PostgREST** (`web/src/lib/store.ts`), không có máy chủ trung gian của riêng ai và không nạp SDK —
chỉ `fetch` với `apikey` + `Authorization: Bearer <anon key>`.

Bật một lần:

1. Tạo project Supabase, mở **SQL Editor**, dán và chạy [`supabase/shared.sql`](supabase/shared.sql).
2. Lấy **Project URL** + **anon key** (Settings → API).
3. Muốn khách đọc ghi được trên bản phát hành: khai `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` khi build
   (hai biến này nằm trong bundle công khai — **đừng** nhét service_role key vào đây). Muốn thử tại chỗ thì
   nhập trong hộp **Cấu hình AI và dữ liệu chung**; giá trị chỉ sống trong `localStorage` máy đang dùng.

Mọi ràng buộc nằm ở RLS chứ không ở trình duyệt: `contact_messages` chỉ cho `insert` (không ai đọc/ghi đè qua
API công khai), bình luận bị chặn nếu quá 600 ký tự hoặc cùng một `visitor` gửi cách nhau dưới 60 giây,
bảng `course_likes` **không** cho anon đọc thô — chỉ đọc view `course_like_counts`, vì đọc được từng dòng sẽ
lộ ai đã thích môn nào. Anon key là khoá công khai theo thiết kế Supabase, không phải secret.

Kiểm duyệt: bình luận **hiển thị ngay, không qua hàng đợi**, và giao diện gắn nhãn "chưa kiểm duyệt" cạnh tiêu đề
Cộng đồng. Người đọc có nút **Báo cáo** (bảng `comment_reports`, chỉ ghi — không lộ danh tính người báo cáo với
anon). Dọn rác bằng SQL trong dashboard:

```sql
select r.created_at, r.reason, c.course_id, c.body
  from public.comment_reports r join public.course_comments c on c.id = r.comment_id
 order by r.created_at desc limit 50;
delete from public.course_comments where id = '<uuid-vi-pham>';  -- kéo theo báo cáo nhờ on delete cascade
```

`visitor` (`ccr:visitor`) là khoá ẩn danh tự sinh, không phải cookie theo dõi — nó chỉ để một người không
thích/gửi trùng. Trạng thái "đã thích" của môn nào được nhớ ở máy người dùng (`ccr:likes`) chứ không đọc từ
máy chủ. Form góp ý có bẫy bot (trường `company` ẩn khỏi màn hình, điền vào là bị từ chối trước khi gọi mạng).

Nghiệm thu: `npm run qa:community "http://127.0.0.1:4173/?page=courses"` — script tự dựng
`pipeline/mock-supabase.mjs` (giả PostgREST **và** RLS: thiếu apikey trả 403/401, gửi dồn bị chặn), bấm qua 6
luồng ở 1440px và 360px, rồi đọc `/_state` để xác nhận bản ghi nằm trong kho thật thay vì chỉ tin nhãn trên màn hình.

## Thư viện giáo trình mở (MIT OCW)

Tab **Giáo trình mở** liệt kê tệp tải trực tiếp của các môn MIT OpenCourseWare thuộc khoa 6 — Điện – Khoa học
máy tính — để người học đọc trước giáo trình thay vì chỉ thấy tên môn. Bản quét 2026-12-12: 157/179 môn,
3.321 tệp đang liệt kê trên 5.988 tệp tìm thấy (~2,2 GB). Định dạng gần như toàn bộ là PDF vì OCW phát hành
slide bài giảng dưới dạng PDF; pipeline vẫn nhận PPTX/DOCX/EPUB khi trường công bố.

```bash
npm run scan:open                    # quét 12 môn/lượt theo danh mục còn thiếu
npm run scan:open -- --all           # đi hết danh mục (~180 môn, chạy một lần tại máy)
npm run scan:open -- --course=6.006  # quét lại đúng một môn
npm run scan:open -- --limit=5 --expand=2 --verify=30 --dry
```

Cách lấy dữ liệu, theo đúng thứ tự rẻ nhất về số request:

1. `https://ocw.mit.edu/sitemap.xml` → danh sách môn → giữ môn có mã khoa `6` (gộp bản mới nhất theo mã).
2. Trang `/download` của từng môn — danh mục tệp chính thức nhà trường công bố, kèm nhãn người đọc
   ("Lecture 5: Linear Sorting"), kích thước và mục chứa (`Lecture Notes`, `Problem Sets`, `Exams`…).
   Mỗi mục chỉ hiện tối đa 10 tệp, nên bước 3 mở thêm trang `/resources/<mục>/` ("See all") cho
   tối đa `--expand` mục có tệp tài liệu.
3. Chỉ thị mục **đã quét** nằm trong `open_courses`/`open_files` của `data/course-radar.db`; vì thế
   lượt hằng ngày chỉ lấy phần còn thiếu và bản thân sitemap.
4. Mỗi lượt bounded ba tầng: `OPEN_MAX_COURSES_PER_RUN` môn (mặc định 12, nhịp CI đặt 8), ngừng khi vượt
   `OPEN_TIME_BUDGET_MIN` phút (CI mặc định 12), và `OPEN_VERIFY_PER_RUN` tệp cần kiểm. Kinh nghiệm từ lượt
   quét môn học: trần đầu tiên là trần số lượt tải trang web, trần thứ hai là trần thời gian của toàn bước
   — thiếu một trong hai thì một chạy có thể chạm trần của Actions và mất phần commit. Môn chưa tới lượt giữ
   nguyên bản đã lưu nên thư viện phủ dần mỗi ngày; quét nền toàn bộ thì dùng `--all` tại máy.

Liên kết tệp được kiểm tra còn tải được bằng `HEAD`/`GET` một phần, dùng lại cache `resource_checks`
(`RESOURCE_CACHE_DAYS`, mặc định 45 ngày) với ngân sách `--verify` tệp mỗi lượt — ưu tiên môn khớp radar
và môn mới nhất. Tệp kiểm tra mà **không còn tải được thì loại khỏi danh sách**, chỉ đánh số trong
`totals.dropped`; tệp chưa tới lượt kiểm thì ghi rõ "chưa kiểm tra", không gắn nhãn đã kiểm chứng.
Toàn bộ đều là trang công khai, tôn trọng `robots.txt`, nhịp `REQUEST_DELAY_MS`, User-Agent có địa chỉ
liên hệ; không vượt tường đăng nhập, không lần qua nội dung chỉ dành cho sinh viên.

Giấy phép **CC BY-NC-SA 4.0**: học và trích dẫn được, dùng phi thương mại, phải ghi nguồn MIT OCW.

Xuất ra `web/public/data/open-materials.json` (mỗi môn tối đa 24 tệp, phần còn lại trỏ về trang
`/download` và bản `.zip` của môn). Nghiệm thu: `npm run build && npm run preview` rồi
`npm run qa:library "http://127.0.0.1:4173/?page=library"` — bấm qua bộ lọc loại tệp, bộ lọc định dạng,
"chỉ tệp đã kiểm chứng", hiện thêm tệp, nhãn mở drawer môn học, trạng thái thiếu dữ liệu, và đo tràn
ngang ở 1440px/360px.

## Trang việc làm remote đã kiểm chứng

`remote.html` là trang thứ hai của site: danh mục 232 công ty remote-first lấy từ
[lukasz-madon/awesome-remote-job](https://github.com/lukasz-madon/awesome-remote-job) (CC0),
nhưng trạng thái tuyển dụng không copy theo danh sách — máy tự đọc API công khai của bảng việc làm
(Greenhouse, Lever, Ashby, Workable, Breezy) rồi ghi lại bằng chứng cho từng công ty.

```bash
npm run scan:remote     # quét 232 công ty → data/remote-radar.db
npm run export:remote   # xuất web/public/remote/*.json + data/export/remote-*.csv
npm run qa:remote       # dựng thật trang trong Chromium: 4 tab, bộ lọc, CSV, tràn ngang 1440px/360px
```

Mỗi công ty chỉ mang một trong bốn nhãn, không suy đoán thêm: `hiring` (bảng trả về tin),
`no_roles` (bảng đọc được nhưng đang trống), `unverifiable` (không đọc được bảng, kèm lý do),
`dead_or_renamed` (trang tuyển dụng chết hoặc đổi chủ). Bộ xuất chỉ đưa tin của công ty `hiring`
vào `roles.json`, nên số liệu trên trang luôn khớp lần quét gần nhất.

`qa:remote` dựng trang thật trong Chromium nên cần browser cục bộ (`npx playwright install chromium-headless-shell`,
hoặc trỏ `BROWSER_EXECUTABLE` tới bản có sẵn) và một bản build đang chạy: `npm run build && npm run preview`
rồi `npm run qa:remote http://127.0.0.1:4173/remote.html`. Ảnh chụp nghiệm thu ghi vào `data/qa/` (không commit).

## Tự động hoá hằng ngày

Workflow [`.github/workflows/daily.yml`](.github/workflows/daily.yml):

- `cron: '0 22 * * *'` = **05:00 sáng** giờ Việt Nam (UTC+7). GitHub có thể chạy trễ vài phút.
- Job `scan`: khôi phục cache từ nhánh `state` → quét môn học → `web/public/data/`, rồi quét 232 công ty remote →
  `web/public/remote/`; kiểm tra cả hai bộ tệp xuất rồi commit `data/last-run.json`, `data/last-run-remote.json`,
  `web/public/data/`, `web/public/remote/`. Database SQLite của hai scanner đều gitignore — repo chính chỉ mang
  JSON mà site đọc; bản DB đẩy nhất quán được giữ trên nhánh `state` (một commit, force-push).
- Cả hai bước quét chạy `continue-on-error`: thiếu khoá tìm kiếm hay một nhà cung cấp chặn bot không được kéo
  chết phần còn lại. Bộ dữ liệu nào lỗi thì `web/public/` giữ nguyên bản tốt gần nhất (ngày quét ghi trong `meta.json`).
- `data/remote-radar.db` nằm trong `.gitignore` — đó là kho làm việc của scanner (kèm mô tả tin), chỉ JSON xuất
  ra mới là thứ site cần.
- `pipeline/sync-state.mjs push` tạo nhánh `state` ở lần chạy đầu (repo tạm phải được gắn remote rồi mới push);
  nếu nhánh đã có mà clone lỗi thì script dừng, không force-push đè bản cache tốt. Kiểm bằng
  `npm run state push` rồi `git ls-remote --heads origin state`.

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) tách riêng việc phát hành: chạy theo mỗi `push`
vào `main` (và `workflow_dispatch`), chạy `npm test` (70 kiểm tra thuần offline, ~0,2s) để chặn mã hỏng, chặn
dataset rỗng, rồi gọi cùng script `npm run publish:pages`.
Repo không chứa `dist/`; nếu dữ liệu rỗng thì workflow dừng và bản đang live vẫn nguyên.

### Hai đường phát hành — cùng một cơ chế `gh-pages`

Cả hai đều build `dist/` ở máy/chạy nào gọi, kiểm các tệp bắt buộc có mặt và không rỗng, rồi đẩy nguyên `dist/`
(kèm `.nojekyll`) lên nhánh **`gh-pages`**; Pages đọc trực tiếp nhánh đó. Không có thay đổi thì báo thẳng, không
tạo commit rỗng.

- `npm run publish:pages` ([`pipeline/publish-pages.mjs`](pipeline/publish-pages.mjs)): dùng ngay giữa hai lượt quét CI.
- `.github/workflows/daily.yml`: cuối job quét gọi luôn script này, vì commit do `GITHUB_TOKEN` đẩy lên `main`
  **không** kích hoạt workflow khác — nên bước phát hành phải nằm trong cùng lượt chạy.
- `.github/workflows/deploy.yml`: cho mỗi push code vào `main` và cho `workflow_dispatch`.

Lý do không dùng `actions/deploy-pages`: môi trường `github-pages` do GitHub tự tạo mang luật *chỉ nhánh được phép
mới deploy được*, và nhánh `main` không nằm trong danh sách đó; thêm nhánh qua REST
(`PUT/POST .../environments/github-pages/deployment-branches`) trả 404 với token current. Nếu sau này thầy bật
`main` trong **Settings → Environments → github-pages → Deployment branches**, có thể chuyển sang
`configure-pages` + `upload-pages-artifact` + `deploy-pages` mà không đổi gì ở phần quét.

Thiết lập một lần:

1. Pages đã bật theo kiểu *Deploy from a branch* → `gh-pages` / `/ (root)`; không cần chọn lại Source. Chạy
   **Actions → Build và publish GitHub Pages → Run workflow** để kiểm tra chuỗi build + push.
2. **Settings → Secrets and variables → Actions → Secrets**: thêm `SERPER_API_KEY` hoặc `TAVILY_API_KEY`; thêm
   `OPENAI_API_KEY` nếu muốn site có sẵn bản tóm tắt (không có thì người đọc tự cấu hình trong trình duyệt).
3. **Variables** (tuỳ chọn): `TOPICS_PER_RUN`, `MAX_QUERIES_PER_RUN`, `MAX_PAGES_PER_RUN`, `CONTACT_EMAIL`, `ATS_DELAY_MS`, `OPENAI_MODEL`, `OPENAI_BASE_URL`, `MATERIAL_HOPS`, `MAX_DIGESTS_PER_RUN`, `DIGEST_DELAY_MS`.
   `CONTACT_EMAIL` nên có: scanner tự khai danh tính trong User-Agent, thiếu email thì chủ site có quyền chặn.
4. Nếu bật bảo vệ nhánh `main`, phải cho phép `github-actions[bot]` push; nếu không, job commit sẽ thất bại.
5. Chạy thử bằng **Actions → Cập nhật dữ liệu hằng ngày → Run workflow**.

### Hạn mức và chi phí

Mặc định mỗi tuần: 1.029 trường × 2 chủ đề ≈ 2.058 truy vấn, nhưng trần `MAX_QUERIES_PER_RUN=400` nên mỗi vòng chỉ phủ một phần danh sách (ưu tiên trường lâu chưa quét và nhóm QS cao). Serper tặng khoảng 2.500 credit (dùng một lần), Tavily khoảng 1.000 credit/tháng. Vì vậy:

- Giảm `TOPICS_PER_RUN=1`, tăng dần `MAX_QUERIES_PER_RUN` theo hạn mức, hoặc dùng `--region`/`--university` để tiết kiệm.
- Cache tìm kiếm 21 ngày và `REFETCH_AFTER_DAYS=14` giúp tránh lặp lại.
- LLM chỉ gọi tối đa `MAX_LLM_CALLS` lần mỗi lượt, cho các trang dưới ngưỡng tin cậy.
- Kiểm chứng tài nguyên có cache 45 ngày (`RESOURCE_CACHE_DAYS`), nên các vòng sau gần như không tốn thêm yêu cầu.

## Kiến trúc

```
config/universities.json ─┐
config/topics.json ───────┤
                          ▼
Search API (Serper/Tavily) ──► lọc domain/URL ──► robots.txt ──► tải trang
                                                                   │
                                          trích xuất luật + LLM ◄──┘
                                                   │
                                        kiểm tra độ mới/học kỳ
                                                   │
                                             SQLite (trạng thái)
                                                   │
                              web/public/data/*.json,*.csv ──► React static site
                                                   │
                                          GitHub Actions ──► GitHub Pages
```

Các lớp chính trong `pipeline/lib/`:

- `search.mjs` — Serper/Tavily, cache, ngân sách.
- `robots.mjs`, `http.mjs` — robots.txt, delay theo host, phát hiện login wall/chuyển hướng.
- `extract.mjs` — nhận diện trang môn học, mã môn, học kỳ, đề cương, bằng chứng.
- `llm.mjs` — JSON schema + few-shot, chỉ dùng khi cần.
- `dates.mjs` — cửa sổ 2 năm (từ tháng 1 của năm hiện tại − 2, cộng 180 ngày tương lai), chuẩn hoá học kỳ.
- `resources.mjs` — kiểm tra HEAD/GET, phát hiện soft-404, cache kết quả trong SQLite; môn không có tài nguyên tải/xem được sẽ bị loại.
- `db.mjs`, `export.mjs` — lưu vết thay đổi và xuất dữ liệu tĩnh.

## Kiểm thử và tiêu chí chất lượng

```bash
npm test
npm run build
npm run qa:remote "http://127.0.0.1:4173/remote.html"   # dựng thật trang remote trong Chromium
npm run qa:ai "http://127.0.0.1:4173/?page=courses"     # dựng thật drawer + hộp AI, có endpoint giả
npm run qa:community "http://127.0.0.1:4173/?page=courses"  # thích/bình luận/báo cáo/góp ý với Supabase giả
```

Tiêu chí nghiệm thu của một lượt quét (chi tiết trong prompt):

- Độ chính xác ≥ 0,90; mọi môn có bằng chứng nguyên văn và liên kết gốc.
- Không trùng URL chuẩn hoá; không vượt robots.txt; không lấy trang sau đăng nhập.
- Độ mới đúng: chỉ nhận học kỳ từ tháng 1 của năm hiện tại − 2 (hoặc tương lai ≤ 180 ngày); trang không ghi học kỳ phải có ngày sửa đổi/Last-Modified sau mốc đó.
- Tài nguyên thật: ít nhất một liên kết đề cương/bài giảng/bài tập/tài liệu trong trang môn phải trả về HTTP thành công và không phải trang soft-404; liên kết đã kiểm tra được đánh dấu trong drawer.

## Tuân thủ và giới hạn

- Chỉ đọc trang công khai, tôn trọng `robots.txt`, giãn cách yêu cầu và giới hạn miền thuộc danh sách cấu hình.
- Chỉ lưu metadata, đoạn trích ngắn làm bằng chứng và URL gốc; không sao chép toàn văn trang.
- Đặt `CONTACT_EMAIL` để User-Agent có liên hệ; kiểm tra điều khoản của từng trường và của nhà cung cấp search API trước khi dùng ở quy mô lớn.
- Không phải mọi trường công bố lịch mở môn ở dạng dễ đọc; một số trang chỉ có PDF/JS. Khi không đủ bằng chứng, môn bị loại thay vì suy đoán.
- Dữ liệu DEMO trong repo không đại diện cho trường nào và không dùng để trích dẫn.
- Đây là công cụ khám phá, không thay thế catalogue chính thức của trường.

## Cấu trúc thư mục

```
config/        danh sách trường, chủ đề, truy vấn
prompts/       prompt càn quét và prompt trích xuất
pipeline/      scan, export, import:video, seed demo, thư viện và test
web/           React app + dữ liệu tĩnh public/data
supabase/      shared.sql — bảng, grant và chính sách RLS cho dữ liệu chung
data/          SQLite trạng thái, lượt chạy gần nhất
.github/       workflow quét hằng ngày và deploy Pages
```
