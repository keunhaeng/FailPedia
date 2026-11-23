"use client"

import { useEffect, useState } from "react"
import { Layers } from "lucide-react"

import { PostCard } from "@/components/post-card"
import { useAppStore } from "@/lib/store"
import { getSupabase } from "@/lib/supabase"

// 비슷한 글은 새로 만든 문장이 아니라, 이미 올라온 글을 그대로 보여 준다.
export function SimilarPosts({ postId }: { postId: string }) {
  const { posts, user } = useAppStore()
  const [ids, setIds] = useState<string[]>([])
  const loggedIn = Boolean(user)

  useEffect(() => {
    if (!loggedIn) return
    let cancelled = false

    const load = async () => {
      try {
        const { data } = await getSupabase().auth.getSession()
        const response = await fetch("/api/similar", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${data.session?.access_token ?? ""}`,
          },
          body: JSON.stringify({ postId }),
        })
        if (!response.ok) return
        const result = await response.json()
        if (!cancelled) setIds(result.ids)
      } catch {
        // 부가 기능이므로 실패해도 조용히 숨긴다.
      }
    }
    load()

    return () => {
      cancelled = true
    }
  }, [postId, loggedIn])

  const similar = ids
    .map((id) => posts.find((post) => post.id === id))
    .filter((post) => post !== undefined)
  if (similar.length === 0) return null

  // 본문과 피드백 영역과 구분되도록 민트색 바탕의 별도 영역으로 만든다.
  return (
    <section
      className="mt-6 space-y-5 rounded-xl bg-[var(--signature-mint)]/25 p-5 sm:p-6"
      aria-labelledby="similar-heading"
    >
      <div className="space-y-1">
        <h2
          id="similar-heading"
          className="flex items-center gap-2 text-xl font-bold"
        >
          <Layers aria-hidden="true" className="size-5" />
          비슷한 실수
        </h2>
        <p className="text-sm text-muted-foreground">
          표현은 달라도 비슷한 배움을 담은 기록이에요. 이 글에서 놓친 힌트를
          찾아보세요.
        </p>
      </div>
      <div className="space-y-4">
        {similar.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
      </div>
    </section>
  )
}
