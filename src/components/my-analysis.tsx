"use client"

import { useState } from "react"
import Link from "next/link"
import { ChevronRight, Loader2, PieChart, Sparkles } from "lucide-react"
import { toast } from "sonner"

import { CategoryBadge } from "@/components/post-parts"
import { SegmentedFilter } from "@/components/segmented-filter"
import { Button } from "@/components/ui/button"
import { CATEGORIES, type Post } from "@/lib/types"
import { formatDate } from "@/lib/format"
import { useAppStore } from "@/lib/store"
import { getSupabase } from "@/lib/supabase"

const MIN_POSTS = 5
const PROMPT_VERSION = "v6"

// 어떤 글을 분석할지 고른다. 복기 완료 글만 따로 보는 선택지는 두지 않는다.
const SCOPES = [
  { value: "all", label: "전체", matches: () => true },
  {
    value: "reviewing",
    label: "복기 중",
    matches: (post: Post) => !post.isReviewed,
  },
] as const
type Scope = (typeof SCOPES)[number]["value"]

// 범위마다 결과를 따로 저장해서, 필터를 바꿔도 앞서 본 결과가 남아 있게 한다.
// 전체는 예전 키를 그대로 써서 이미 저장된 결과를 이어 쓴다.
function storageKeyFor(userId: string, scope: Scope) {
  const base = `failpedia:analysis:${userId}`
  return scope === "all" ? base : `${base}:${scope}`
}

type Group = { name: string; when: string; ids: number[] }
type Analysis = { groups: Group[]; insights: string[]; analyzed: number }
type Saved = { hash: string; result: Analysis }

// 같은 글로는 AI를 다시 부르지 않도록, 글 내용의 해시와 함께 결과를 브라우저에 저장한다.
function hashOf(text: string) {
  let hash = 5381
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  }
  return String(hash)
}

function readSaved(key: string): Saved | null {
  if (typeof window === "undefined") return null
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null")
  } catch {
    return null
  }
}

// 카테고리 배지와 같은 색을 쓰되, SVG 선에는 CSS 변수로 색을 넣는다.
const CATEGORY_COLORS: Record<(typeof CATEGORIES)[number], string> = {
  학업: "var(--signature-mint)",
  취업: "var(--signature-peach)",
  연애: "var(--signature-yellow)",
  관계: "var(--signature-cream)",
  기타: "var(--surface-strong)",
}

function CategoryDistribution({
  posts,
  caption,
}: {
  posts: Post[]
  caption: string
}) {
  const counts = CATEGORIES.map((category) => ({
    category,
    count: posts.filter((post) => post.category === category).length,
  })).filter((item) => item.count > 0)

  const radius = 42
  const circumference = 2 * Math.PI * radius
  // 각 조각이 시작하는 위치(앞 조각들의 길이 합)를 미리 계산한다.
  const segments = counts.map((item, index) => ({
    ...item,
    length: (item.count / posts.length) * circumference,
    start: counts
      .slice(0, index)
      .reduce((sum, prev) => sum + (prev.count / posts.length) * circumference, 0),
  }))

  return (
    <div className="space-y-4">
      <h3 className="flex items-center gap-2 text-base font-bold">
        <PieChart aria-hidden="true" className="size-4" />
        어떤 영역에서 실수했나요
      </h3>
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:gap-10">
        <svg
          viewBox="0 0 100 100"
          className="size-44 shrink-0"
          role="img"
          aria-label={counts
            .map(({ category, count }) => `${category} ${count}건`)
            .join(", ")}
        >
          <g transform="rotate(-90 50 50)">
            {segments.map(({ category, length, start }) => {
              // 조각 사이에 얇은 틈을 둬서 경계가 구분되게 한다.
              const gap = segments.length > 1 ? 1.2 : 0
              return (
                <circle
                  key={category}
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke={CATEGORY_COLORS[category]}
                  strokeWidth="16"
                  strokeDasharray={`${Math.max(length - gap, 0)} ${circumference - length + gap}`}
                  strokeDashoffset={-start}
                />
              )
            })}
          </g>
          <text
            x="50"
            y="48"
            textAnchor="middle"
            className="fill-foreground text-[15px] font-bold"
          >
            {posts.length}건
          </text>
          <text
            x="50"
            y="60"
            textAnchor="middle"
            className="fill-muted-foreground text-[7px]"
          >
            {caption}
          </text>
        </svg>
        <ul className="w-full space-y-2 text-sm">
          {counts.map(({ category, count }) => (
            <li key={category} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-3 shrink-0 rounded-full border border-black/10"
                style={{ background: CATEGORY_COLORS[category] }}
              />
              <span className="font-medium">{category}</span>
              <span className="ml-auto tabular-nums text-muted-foreground">
                {count}건 · {Math.round((count / posts.length) * 100)}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function GroupCard({
  group,
  posts,
  max,
}: {
  group: Group
  posts: Post[]
  max: number
}) {
  const members = group.ids.map((id) => posts[id - 1]).filter(Boolean)
  const shown = members.slice(0, 5)

  return (
    <li className="space-y-3 rounded-md border border-l-4 border-l-signature-peach bg-card p-5">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-base font-bold">{group.name}</h4>
          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
            {members.length}건
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-signature-peach"
            style={{ width: `${(members.length / max) * 100}%` }}
          />
        </div>
      </div>
      {group.when && (
        <p className="text-sm">
          <span className="font-medium">주로 이럴 때</span>{" "}
          <span className="text-muted-foreground">{group.when}</span>
        </p>
      )}
      <ul className="space-y-2 border-t pt-4">
        {shown.map((post) => (
          <li key={post.id}>
            <Link
              href={`/posts/${post.id}`}
              className="group flex items-center gap-3 rounded-md border bg-background px-3 py-2.5 text-sm transition-colors hover:border-signature-peach hover:bg-signature-cream/40 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <CategoryBadge category={post.category} />
              <span className="min-w-0 flex-1 truncate font-medium">
                {post.title}
              </span>
              <time
                dateTime={post.createdAt}
                className="hidden shrink-0 text-xs text-muted-foreground sm:block"
              >
                {formatDate(post.createdAt)}
              </time>
              <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
              />
            </Link>
          </li>
        ))}
        {members.length > shown.length && (
          <li className="px-1 text-xs text-muted-foreground">
            외 {members.length - shown.length}건
          </li>
        )}
      </ul>
    </li>
  )
}

export function MyAnalysis({ posts }: { posts: Post[] }) {
  const { user } = useAppStore()
  const userId = user?.id ?? ""
  const [scope, setScope] = useState<Scope>("all")
  const [saved, setSaved] = useState<Record<Scope, Saved | null>>(() => ({
    all: readSaved(storageKeyFor(userId, "all")),
    reviewing: readSaved(storageKeyFor(userId, "reviewing")),
  }))
  const [pending, setPending] = useState(false)

  const scopeInfo = SCOPES.find((item) => item.value === scope) ?? SCOPES[0]
  const storageKey = storageKeyFor(userId, scope)
  // 고른 범위의 글을 모두 분석한다. 번호가 매번 같도록 최신순으로 정렬한다.
  const recent = posts
    .filter(scopeInfo.matches)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const payload = recent.map((post) => ({
    title: post.title,
    mistake: post.mistake,
    action: post.selfAction,
  }))
  // 프롬프트가 바뀌면 이전 저장 결과를 쓰지 않도록 버전을 해시에 넣는다.
  const hash = hashOf(PROMPT_VERSION + JSON.stringify(payload))
  const current = saved[scope]
  const result = current?.hash === hash ? current.result : null

  const analyze = async () => {
    // 분석 중에 필터를 바꿔도 결과는 요청한 범위에 저장한다.
    const requested = scope
    setPending(true)
    try {
      const { data } = await getSupabase().auth.getSession()
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${data.session?.access_token ?? ""}`,
        },
        body: JSON.stringify({ posts: payload }),
      })
      const body = await response.json()
      if (!response.ok) {
        toast.error(body.error ?? "분석하지 못했어요.")
        return
      }
      const next = { hash, result: body as Analysis }
      setSaved((prev) => ({ ...prev, [requested]: next }))
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        // 저장 공간이 없어도 이번 결과는 화면에 보여 준다.
      }
    } catch {
      toast.error("분석하지 못했어요. 잠시 후 다시 시도해 주세요.")
    } finally {
      setPending(false)
    }
  }

  return (
    <section
      className="mt-8 space-y-6 rounded-xl bg-[var(--signature-mint)]/25 p-5 sm:p-6"
      aria-labelledby="analysis-heading"
    >
      <div className="space-y-1">
        <h2 id="analysis-heading" className="text-xl font-bold">
          내 실수 분석
        </h2>
        <p className="text-sm text-muted-foreground">
          기록을 모아 어떤 실수를 반복하고, 어떤 상황에서 생기는지 보여 줘요.
        </p>
      </div>

      <SegmentedFilter
        label="분석할 글"
        options={SCOPES.map(({ value, label, matches }) => ({
          value,
          label,
          count: posts.filter(matches).length,
        }))}
        value={scope}
        onChange={setScope}
      />

      {recent.length < MIN_POSTS ? (
        <div className="rounded-md border border-dashed bg-background/70 px-5 py-8 text-center text-sm text-muted-foreground">
          {scope === "all" ? "글이" : "복기 중인 글이"} {MIN_POSTS}개 이상
          쌓이면 분석할 수 있어요.
          <br />
          지금은{" "}
          <span className="font-medium text-foreground tabular-nums">
            {recent.length}/{MIN_POSTS}
          </span>
          개예요.
        </div>
      ) : (
        <>
          <div className="rounded-md bg-background p-5">
            <CategoryDistribution
              posts={recent}
              caption={scope === "all" ? "전체 글" : "복기 중"}
            />
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <Sparkles aria-hidden="true" className="size-4" />
                반복하는 실수 유형
              </h3>
              <Button
                type="button"
                size="sm"
                variant={result ? "outline" : "default"}
                disabled={pending}
                onClick={analyze}
              >
                {pending ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Sparkles aria-hidden="true" />
                )}
                {pending ? "분석하는 중…" : result ? "다시 분석" : "AI로 분석하기"}
              </Button>
            </div>

            {!result && !pending && (
              <p className="text-sm text-muted-foreground">
                버튼을 누르면 AI가{" "}
                {scope === "all" ? "내 글 전체를" : "복기 중인 글을 모두"} 읽고
                같은 유형끼리 묶어 줘요.
              </p>
            )}

            {result && (
              <>
                {result.insights?.length > 0 && (
                  <div className="space-y-2 rounded-md bg-signature-cream p-5">
                    <p className="text-xs font-bold">AI 진단</p>
                    {/* 이름은 AI에 보내지 않고, 화면에서 닉네임으로 붙인다. */}
                    <p className="font-medium">
                      {user?.nickname ?? "회원"}님은 이런 경향이 있어요
                    </p>
                    <ul className="list-disc space-y-1.5 pl-5 leading-relaxed marker:text-signature-peach">
                      {result.insights.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.groups.length > 0 ? (
                  <ul className="space-y-3">
                    {result.groups.map((group) => (
                      <GroupCard
                        key={`${group.name}-${group.ids[0]}`}
                        group={group}
                        posts={recent}
                        max={result.groups[0].ids.length}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-md bg-background p-5 text-sm text-muted-foreground">
                    아직 뚜렷하게 반복되는 유형이 없어요. 글이 더 쌓이면 다시
                    분석해 보세요.
                  </p>
                )}

                <p className="text-xs text-muted-foreground">
                  AI 분석이라 틀릴 수 있어요. 묶음 아래 글을 눌러 직접
                  확인해 보세요. {scope === "all" ? "" : "복기 중인 "}글{" "}
                  {result.analyzed}개를 분석했어요.
                </p>
              </>
            )}
          </div>
        </>
      )}
    </section>
  )
}
