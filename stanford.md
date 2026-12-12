# Stanford CS146S: kiểm chứng và cơ hội cho Course Radar

> Nghiên cứu nguồn công khai ngày 24/10/2026. Đây là ghi chú kiểm chứng và đề xuất sản phẩm, không phải syllabus chính thức của Stanford.

## Tóm tắt

Stanford đang dạy CS146S “The Modern Software Developer” trong Autumn 2026. Mô tả hiện hành của khóa học nêu MCP, agent skills, spec-driven development, loop engineering và software factory; lịch khoa CS Stanford cũng liệt kê CS146S trong lịch sơ bộ 2026–27. Vì vậy, đây là ví dụ tốt cho một xu hướng đáng theo dõi: môn học về kỹ nghệ phần mềm đang mở rộng sang quy trình làm việc với coding agents.

Tuy nhiên, bài đăng ban đầu nói “85% giáo trình năm ngoái bị vứt bỏ” và “100% sinh viên ship PR vào codebase production” mà không dẫn nguồn. Mình không tìm thấy xác nhận cho hai con số này trong trang khóa học, lịch chính thức hay bài tập công khai đã kiểm tra. Nên bỏ chúng hoặc chỉ đăng lại khi có bằng chứng cụ thể.

## Nội dung

- [Nguồn và điều đã xác minh](#nguồn-và-điều-đã-xác-minh)
- [Kiểm tra các tuyên bố](#kiểm-tra-các-tuyên-bố)
- [Hàm ý với Course Radar](#hàm-ý-với-course-radar)
- [Nguồn tham khảo](#nguồn-tham-khảo)

## Nguồn và điều đã xác minh

| Phát hiện | Bằng chứng | Mức chắc chắn |
|---|---|---|
| CS146S tồn tại và có tên “The Modern Software Developer”. | [Stanford Bulletin](https://bulletin.stanford.edu/courses/2274401) mô tả khóa học, tín chỉ và điều kiện tiên quyết. | Cao |
| CS146S được liệt kê trong lịch Autumn 2026–27. | [Lịch Autumn của khoa CS](https://www.cs.stanford.edu/academics-courses-schedule-autumn) ghi CS146S, giảng viên Mihail Eric và lịch học; trang ghi rõ đây là lịch sơ bộ. | Cao, có lưu ý lịch sơ bộ |
| Mô tả khóa học Fall 2026 bao gồm MCP, agent skills, spec-driven development, loop engineering và software factory. | [Trang khóa học](https://themodernsoftware.dev/) nêu trực tiếp các chủ đề này và mô tả bài tập thực hành, dự án, khách mời ngành. | Cao cho mô tả công khai hiện tại |
| Bài tập công khai có thực hành coding agent và MCP. | [Kho bài tập của giảng viên](https://github.com/mihail911/modern-software-dev-assignments) ghi CS146S Fall 2026/2025; bài tập tuần 1 yêu cầu ghi lại phiên làm việc với agent trên repo cá nhân, tuần 2 yêu cầu dựng MCP server có các tool kết hợp và một thao tác ghi. | Cao cho nội dung repo công khai; không đại diện toàn bộ lớp |
| Các nguồn trên không xác nhận tỷ lệ thay đổi 85% hay yêu cầu mọi sinh viên đóng góp PR vào repo production của đối tác. | Không thấy các con số/yêu cầu đó trong các nguồn trên; bài tuần 1 được mô tả là làm trên repo cá nhân. | Chưa được chứng minh; không khẳng định là sai tuyệt đối |

## Kiểm tra các tuyên bố

| Tuyên bố trong bản nháp | Kết quả | Cách viết an toàn hơn |
|---|---|---|
| “85% giáo trình năm ngoái bị vứt bỏ.” | Không có số liệu hay so sánh syllabus 2025–2026 từ nguồn chính thức đã kiểm tra. Trang hiện tại có liên kết tới Fall 2025, nhưng không công bố tỷ lệ thay đổi. | “Phiên bản Fall 2026 nhấn mạnh thêm agent skills, spec-driven development, loop engineering và software factory.” |
| “100% sinh viên bắt buộc ship PR vào codebase production và repo mã nguồn mở đối tác.” | Chưa có bằng chứng. Trang khóa học nói có bài tập thực hành và dự án; bài tập công khai tuần 1 yêu cầu làm trên repo cá nhân. | “Khóa học có bài tập thực hành và dự án; chưa xác minh được yêu cầu PR vào dự án đối tác.” |
| “Coding agents tiến bộ nhờ Claude Opus 4.5 từ tháng 11 năm ngoái.” | Đây là diễn giải nguyên nhân và đánh giá năng lực, không được syllabus hay lịch Stanford xác nhận. | Bỏ khỏi phần tường thuật về khóa học, hoặc dẫn nguồn độc lập và nêu rõ đây là nhận định. |
| “MCP portals” | Cách gọi này không xuất hiện trong mô tả khóa học đã xem. Khóa học nêu MCP; bài tập tuần 2 yêu cầu xây MCP server. | Dùng “MCP và thiết kế công cụ cho agent”. |

## Hàm ý với Course Radar

### Khoảng trống hiện tại

`config/topics.json` có `software-engineering`, `ai`, `security` và các cụm tổng quát như LLM, nhưng chưa có nhóm riêng cho **agentic software engineering**. Các cụm phân biệt như coding agents, context engineering, MCP, agentic code review và software factory vì thế có thể bị bỏ sót hoặc phân loại quá rộng thành AI/Software Engineering.

### Cải tiến nên làm tiếp

1. **Thêm chủ đề chuyên biệt** như `agentic-software-engineering`, gồm biến thể “AI-native software development”, “coding agents”, “context engineering”, MCP, spec-driven development, agentic code review và software factory. Không dùng “AI agents” đơn lẻ làm điều kiện đủ vì dễ kéo về môn xây dựng agent/RAG thay vì môn kỹ nghệ phần mềm.
2. **Thêm bộ truy vấn sâu cho Stanford**: `site:stanford.edu CS146S`, `site:themodernsoftware.dev`, `site:cs.stanford.edu/academics-courses-schedule-autumn`, cộng với các cụm chủ đề mới và học kỳ. Giữ nguồn gốc trường/giảng viên và URL trang khóa học làm bằng chứng.
3. **Theo dõi phiên bản theo năm**: lưu syllabus/archive theo term và phát hiện thay đổi theo từng mục (chủ đề, bài tập, đối tác, yêu cầu), thay vì suy ra phần trăm thay đổi từ bản tóm tắt tiếp thị.
4. **Tách trạng thái nguồn khỏi trạng thái khóa học**: lịch khoa ghi Autumn 2026 là sơ bộ; dữ liệu cần phân biệt “được liệt kê trong lịch sơ bộ”, “trang khóa học đang hoạt động” và “đã xác nhận lịch đăng ký”.
5. **Không biến tài nguyên chung thành môn học**: trang CS146S là landing page cấp khóa học; ghi nhận nó như nguồn chính thức để xác minh môn, nhưng chỉ xuất một bản ghi có học kỳ khi extractor tìm thấy term cụ thể và đạt quy tắc bằng chứng/tài nguyên hiện có.

Ưu tiên tiếp theo là mục 2: dùng đường dẫn khóa học Stanford đã xác minh làm seed hoặc khôi phục Search API, rồi đo độ phủ và độ chính xác trước khi mở rộng ngân sách toàn cầu.

### Kết quả thử pipeline — 24/10/2026

Đã thêm `agentic-software-engineering` vào `config/topics.json` (weight 2; từ khóa coding agents, context engineering, MCP server, spec-driven development, agentic code review và software factory). Lượt chạy giới hạn Stanford dùng một truy vấn, tối đa 8 trang và tắt LLM.

| Thử nghiệm | Kết quả |
|---|---|
| Tavily, truy vấn `site:stanford.edu "AI-native software development" (course OR syllabus) ("Fall 2024" OR "Spring 2024")` | Nhà cung cấp trả `432`: vượt hạn mức sử dụng; 0 kết quả. Truy vấn còn chọn kỳ 2024, không kỳ Fall 2026 của CS146S. |
| Serper dự phòng | Trả `403 Unauthorized`; 0 kết quả. |
| URL Stanford Bulletin của CS146S, chạy riêng bằng URL seed trong database tạm | Trang tải được, nhưng bị loại là `stale` vì không có bằng chứng học kỳ cụ thể. Đây là hành vi đúng với tiêu chí chỉ nhận trang gắn term. |
| Phân loại mô tả chính thức của CS146S với taxonomy mới | Kết quả gồm `agentic-software-engineering` và `ai`; chủ đề mới nhận diện đúng ví dụ Stanford mà không chiếm nhãn AI. |
| Đồng bộ giao diện | Chủ đề mới đã được đưa vào `web/public/data/topics.json` để bộ lọc site nhận biết. |

Vì cả hai Search API đều không trả kết quả, lượt này **chưa đo được khả năng discovery thực tế** của topic. Lần đánh giá tiếp theo cần khôi phục quota/ủy quyền Search API hoặc thêm đường dẫn trang khóa học Stanford đã xác minh làm seed. Trang `themodernsoftware.dev` hiện thể hiện Fall 2026 nhưng nằm ngoài `stanford.edu`; pipeline hiện chỉ chấp nhận redirect ngoài miền cho một số nền tảng đã liệt kê, nên cần một chính sách tin cậy có bằng chứng nguồn trước khi crawl host này tự động. Khi chạy discovery một truy vấn, bộ chọn kỳ đã sinh cặp `Fall 2024`/`Spring 2024`; với topic mới, nên ưu tiên kỳ hiện tại và sắp tới để lần quét giới hạn có cơ hội tìm khóa đang hoạt động.

## Nguồn tham khảo

- [CS146S — Stanford Bulletin](https://bulletin.stanford.edu/courses/2274401)
- [Stanford CS Course Schedule — Autumn 2026–27](https://www.cs.stanford.edu/academics-courses-schedule-autumn)
- [CS146S: The Modern Software Developer — trang khóa học](https://themodernsoftware.dev/)
- [mihail911/modern-software-dev-assignments — kho bài tập công khai](https://github.com/mihail911/modern-software-dev-assignments)
- [Bài tập tuần 1](https://github.com/mihail911/modern-software-dev-assignments/blob/master/week1/assignment.md)
- [Bài tập tuần 2](https://github.com/mihail911/modern-software-dev-assignments/blob/master/week2/assignment.md)

## Câu hỏi còn mở

- Syllabus đầy đủ Fall 2026 và yêu cầu dự án cuối khóa có công khai, ổn định, và khác đáng kể so với Fall 2025 không?
- Các đối tác mã nguồn mở có yêu cầu đóng góp PR thực tế hay chỉ tham gia khách mời/mentor?
- Stanford có công bố thống kê thay đổi giữa hai phiên bản syllabus không?
