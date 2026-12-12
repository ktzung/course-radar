-- Course Radar — dữ liệu chung (lượt thích, bình luận, góp ý) trên Supabase.
-- Chạy một lần: Supabase dashboard → SQL Editor → New query → dán tệp này → Run.
-- Site tĩnh gọi thẳng PostgREST bằng anon key, nên mọi ràng buộc phải nằm ở đây, không ở trình duyệt.

create extension if not exists pgcrypto;

-- 1) Bảng ---------------------------------------------------------------
create table if not exists public.course_likes (
  id         uuid primary key default gen_random_uuid(),
  course_id  text not null,
  visitor    text not null,
  created_at timestamptz not null default now(),
  unique (course_id, visitor)
);

create table if not exists public.course_comments (
  id         uuid primary key default gen_random_uuid(),
  course_id  text not null,
  visitor    text not null,
  author     text,
  body       text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  name       text,
  email      text,
  body       text not null,
  visitor    text,
  created_at timestamptz not null default now()
);

create table if not exists public.comment_reports (
  id         uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.course_comments (id) on delete cascade,
  course_id  text not null,
  visitor    text not null,
  reason     text not null default '',
  created_at timestamptz not null default now(),
  unique (comment_id, visitor)
);

create index if not exists course_comments_course_idx
  on public.course_comments (course_id, created_at desc);

create index if not exists comment_reports_recent_idx
  on public.comment_reports (created_at desc);

-- Đếm lượt thích: view chạy với quyền của chủ thể (postgres) nên anon đọc được
-- mà không thấy danh sách visitor.
create or replace view public.course_like_counts as
  select course_id, count(*)::int as count
  from public.course_likes
  group by course_id;

-- 2) Quyền và RLS -------------------------------------------------------
alter table public.course_likes    enable row level security;
alter table public.course_comments enable row level security;
alter table public.contact_messages enable row level security;
alter table public.comment_reports  enable row level security;

revoke all on public.course_likes       from anon, authenticated;
revoke all on public.course_comments    from anon, authenticated;
revoke all on public.contact_messages   from anon, authenticated;
revoke all on public.comment_reports    from anon, authenticated;
revoke all on public.course_like_counts from anon, authenticated;

grant select on public.course_like_counts to anon, authenticated;
grant select, insert, delete on public.course_likes to anon, authenticated;
grant select, insert        on public.course_comments to anon, authenticated;
grant insert                on public.contact_messages to anon, authenticated;
-- Báo cáo bình luận: chỉ ghi, không đọc — danh sách báo cáo chỉ thầy xem được qua dashboard.
grant insert                on public.comment_reports to anon, authenticated;

-- Không cho anon đọc thô bảng like: visitor là khoá ẩn danh, đọc được là suy ra
-- môn nào ai đã thích. Trạng thái "đã thích" trình duyệt tự nhớ (ccr:likes).
drop policy if exists "like: tự ghi của mình" on public.course_likes;
create policy "like: tự ghi của mình" on public.course_likes
  for insert to anon, authenticated
  with check (char_length(visitor) between 8 and 64 and char_length(course_id) between 4 and 64);

drop policy if exists "like: tự xoá của mình" on public.course_likes;
create policy "like: tự xoá của mình" on public.course_likes
  for delete to anon, authenticated
  using (char_length(visitor) >= 8);

drop policy if exists "comment: đọc công khai" on public.course_comments;
create policy "comment: đọc công khai" on public.course_comments
  for select to anon, authenticated
  using (true);

-- Chặn spam ngay ở máy chủ: client có bị bỏ qua thì vẫn không ghi nổi.
drop policy if exists "comment: ghi có kiểm tra" on public.course_comments;
create policy "comment: ghi có kiểm tra" on public.course_comments
  for insert to anon, authenticated
  with check (
    char_length(body) between 1 and 600
    and (author is null or char_length(author) <= 60)
    and char_length(visitor) between 8 and 64
    and char_length(course_id) between 4 and 64
    and not exists (
      select 1 from public.course_comments recent
      where recent.visitor = course_comments.visitor
        and recent.created_at > now() - interval '60 seconds'
    )
  );

drop policy if exists "gopy: chi gui" on public.contact_messages;
create policy "gopy: chi gui" on public.contact_messages
  for insert to anon, authenticated
  with check (char_length(body) between 1 and 600);

-- Bình luận hiện ngay, không qua hàng đợi — nên báo cáo là tín hiệu duy nhất
-- để bản ghi rác tự nổi lên. Nhịp 60 giây chặn người bấm liên tục.
drop policy if exists "baocao: chi ghi" on public.comment_reports;
create policy "baocao: chi ghi" on public.comment_reports
  for insert to anon, authenticated
  with check (
    char_length(reason) <= 200
    and char_length(visitor) between 8 and 64
    and char_length(course_id) between 4 and 64
    and not exists (
      select 1 from public.comment_reports recent
      where recent.visitor = comment_reports.visitor
        and recent.created_at > now() - interval '60 seconds'
    )
  );

-- 3) Đọc góp ý và báo cáo bằng SQL (dashboard, không có giao diện admin) --
-- select created_at, name, email, body from public.contact_messages order by created_at desc limit 50;
-- select course_id, author, body, created_at from public.course_comments order by created_at desc limit 50;
-- select r.created_at, r.reason, c.course_id, c.body
--   from public.comment_reports r join public.course_comments c on c.id = r.comment_id
--  order by r.created_at desc limit 50;
-- xoá bình luận kèm luôn các báo cáo của nó nhờ on delete cascade:
-- delete from public.course_comments where id = '<uuid-cua-bai-vi-pham>';
