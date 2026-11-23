-- 비슷한 실수 찾기 정확도 개선. 004를 실행한 뒤 SQL Editor에서 한 번 실행한다.
-- 다시 실행해도 안전하다.
-- schema.sql에는 이미 반영되어 있으므로 새 프로젝트에서는 실행하지 않아도 된다.
--
-- 변경 내용
-- - 임베딩 입력을 '제목 + 다시 돌아간다면?'으로 바꾼다(상황 묘사의 겉모습이 아니라
--   배운 점과 행동 계획이 비슷한 글을 찾기 위해). 그래서 임베딩에 쓰는 컬럼이 바뀐다.
-- - 유사도 기준을 0.35에서 0.45로 올린다. 예시 글 30개로 측정한 결과다.
-- - 입력이 바뀌었으므로 기존 임베딩은 모두 지우고, 다음 조회 때 다시 만든다.

delete from public.post_embeddings;

-- 반환 컬럼이 바뀌므로 지우고 다시 만든다.
drop function if exists public.posts_missing_embedding(int);
create function public.posts_missing_embedding(max_count int default 50)
returns table (id uuid, title text, self_action text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.title, p.self_action
  from public.posts p
  where not exists (
    select 1 from public.post_embeddings e where e.post_id = p.id
  )
  order by p.created_at desc
  limit least(greatest(max_count, 1), 50);
$$;

revoke all on function public.posts_missing_embedding(int) from public;
grant execute on function public.posts_missing_embedding(int) to authenticated;

-- 제목이나 '다시 돌아간다면?'이 바뀌면 오래된 임베딩을 지운다.
create or replace function public.clear_stale_embedding()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.title is distinct from old.title
    or new.self_action is distinct from old.self_action then
    delete from public.post_embeddings where post_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_stale_embedding on public.posts;
create trigger clear_stale_embedding
  after update of title, self_action on public.posts
  for each row execute function public.clear_stale_embedding();

-- 기본 유사도 기준을 0.45로 올린다.
drop function if exists public.similar_posts(uuid, int, float8);
create function public.similar_posts(
  target uuid,
  max_count int default 3,
  min_similarity float8 default 0.45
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

revoke all on function public.similar_posts(uuid, int, float8) from public;
grant execute on function public.similar_posts(uuid, int, float8) to authenticated;
