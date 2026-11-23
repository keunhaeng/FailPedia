import { createClient } from "@supabase/supabase-js"

import { checkAccess, embed, fail } from "@/lib/ai-server"

type MissingPost = {
  id: string
  title: string
  self_action: string
}

export async function POST(request: Request) {
  const denied = await checkAccess(request)
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const postId = typeof body?.postId === "string" ? body.postId : ""
  if (!postId) return fail("글을 찾을 수 없어요.", 400)

  // 사용자 토큰으로 호출하므로 DB 권한 규칙이 그대로 적용된다. 서비스 키는 쓰지 않는다.
  const token = request.headers.get("authorization")!
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: token } } },
  )

  // 임베딩이 없는 글(기존 글, 수정한 글)은 이때 채운다.
  const { data: missing } = await supabase.rpc("posts_missing_embedding", {
    max_count: 50,
  })
  const posts = (missing ?? []) as MissingPost[]
  if (posts.length > 0) {
    const vectors = await embed(
      // 상황 묘사가 아니라 배운 점과 행동 계획이 비슷한 글을 찾는다.
      posts.map((p) => `${p.title}\n${p.self_action}`),
    )
    if (vectors) {
      await Promise.all(
        posts.map((p, i) =>
          supabase.rpc("set_post_embedding", {
            target: p.id,
            vec: JSON.stringify(vectors[i]),
          }),
        ),
      )
    }
  }

  const { data, error } = await supabase.rpc("similar_posts", {
    target: postId,
    max_count: 3,
  })
  if (error) return fail("비슷한 글을 찾지 못했어요.", 502)

  return Response.json({
    ids: (data as { id: string }[]).map((row) => row.id),
  })
}
