-- 비슷한 실수 찾기(임베딩 의미 검색). SQL Editor에서 한 번 실행한다.
-- 다시 실행해도 안전하다.
-- schema.sql에는 이미 반영되어 있으므로 새 프로젝트에서는 실행하지 않아도 된다.
--
-- 설계 원칙
-- - 임베딩은 별도 테이블에 두고 공개 키로는 직접 읽거나 쓸 수 없게 막는다.
-- - 검색 함수는 글 id와 유사도만 돌려준다. 글 내용과 작성자(익명 처리 포함)는
--   기존 post_feed 뷰로만 가져오므로 익명 글의 작성자가 드러나지 않는다.

create extension if not exists vector with schema extensions;

create table if not exists public.post_embeddings (
  post_id uuid primary key references public.posts (id) on delete cascade,
  embedding extensions.vector(1536) not null,
  created_at timestamptz not null default now()
);

alter table public.post_embeddings enable row level security;
revoke all on public.post_embeddings from anon, authenticated;

-- 글의 제목, 상황, 나의 행동이 바뀌면 오래된 임베딩을 지운다. 다음 조회 때 다시 만든다.
create or replace function public.clear_stale_embedding()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.title is distinct from old.title
    or new.situation is distinct from old.situation
    or new.mistake is distinct from old.mistake then
    delete from public.post_embeddings where post_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_stale_embedding on public.posts;
create trigger clear_stale_embedding
  after update of title, situation, mistake on public.posts
  for each row execute function public.clear_stale_embedding();

-- 임베딩이 아직 없는 글(기존 글, 방금 수정한 글)을 알려 준다.
-- 내용은 post_feed로 누구나 읽을 수 있는 공개 정보다.
create or replace function public.posts_missing_embedding(max_count int default 50)
returns table (id uuid, title text, situation text, mistake text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.title, p.situation, p.mistake
  from public.posts p
  where not exists (
    select 1 from public.post_embeddings e where e.post_id = p.id
  )
  order by p.created_at desc
  limit least(greatest(max_count, 1), 50);
$$;

-- 임베딩 저장. 이미 있으면 덮어쓰지 않는다(수정 시에는 트리거가 먼저 지운다).
create or replace function public.set_post_embedding(
  target uuid,
  vec extensions.vector(1536)
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.post_embeddings (post_id, embedding)
  select target, vec
  where auth.uid() is not null
    and exists (select 1 from public.posts p where p.id = target)
  on conflict (post_id) do nothing;
$$;

-- 의미가 가까운 글의 id와 유사도(0~1)만 돌려준다.
create or replace function public.similar_posts(
  target uuid,
  max_count int default 3,
  min_similarity float8 default 0.35
)
returns table (id uuid, similarity float8)
language sql
stable
security definer
set search_path = ''
as $$
  select e2.post_id, 1 - (e2.embedding operator(extensions.<=>) e1.embedding)
  from public.post_embeddings e1
  join public.post_embeddings e2 on e2.post_id <> e1.post_id
  where e1.post_id = target
    and 1 - (e2.embedding operator(extensions.<=>) e1.embedding) >= min_similarity
  order by e2.embedding operator(extensions.<=>) e1.embedding
  limit least(greatest(max_count, 1), 10);
$$;

revoke all on function public.clear_stale_embedding() from public;
revoke all on function public.posts_missing_embedding(int) from public;
revoke all on function public.set_post_embedding(uuid, extensions.vector) from public;
revoke all on function public.similar_posts(uuid, int, float8) from public;
grant execute on function public.posts_missing_embedding(int) to authenticated;
grant execute on function public.set_post_embedding(uuid, extensions.vector) to authenticated;
grant execute on function public.similar_posts(uuid, int, float8) to authenticated;
