import {
  askJson,
  checkAccess,
  cleanText,
  fail,
  GENERIC_ERROR,
} from "@/lib/ai-server"

// 분석에는 정확도가 중요해서 mini 모델이 아닌 모델을 쓴다. (예시 글 측정: mini는 정확도 약 50%)
const MODEL = process.env.OPENAI_ANALYSIS_MODEL ?? "gpt-4.1"

const MIN_POSTS = 5
// 화면에서는 고른 글을 모두 보낸다. 이 값은 비정상적으로 큰 요청만 막는 안전장치다.
const MAX_POSTS = 500

// 토큰 절감: 상황 항목은 보내지 않고, 항목별 길이를 제한한다.
// (측정: 상황을 빼도 정확도는 같고 입력 토큰이 약 16% 줄었다.)
const LIMITS = { title: 80, mistake: 120, action: 100 }

// 이 프롬프트는 호출마다 같아야 OpenAI의 자동 캐시가 적용될 수 있다. 가변 내용은 user 메시지에만 넣는다.
const SYSTEM_PROMPT = `사용자의 실수 회고 글을 '실수 유형'별로 묶는다.
- 장면(면접, 연애 등)이 아니라 행동 패턴의 본질이 같은 글끼리 묶는다.
- 한 글은 한 묶음에만 넣고, 묶음은 글 2개 이상이어야 한다. 맞지 않는 글은 제외한다.
- name: 행동 패턴을 구체적으로 쓴 15자 이내 명사구. '반복된 실수' 같은 포괄적 이름 금지.
- when: 이 실수가 주로 생기는 상황을 20자 이내로.
- summary: 이 사람의 경향을 한두 문장으로. 반드시 '{이름}님은'으로 시작하고, 존댓말(~해요, ~있어요)로 쓴다. '{이름}'은 글자 그대로 쓴다. 글에 없는 내용은 지어내지 않는다.
각 글은 '번호|제목|나의 행동|다시 돌아간다면' 형식이다.`

const SCHEMA = {
  type: "object",
  properties: {
    groups: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          when: { type: "string" },
          ids: { type: "array", items: { type: "integer" } },
        },
        required: ["name", "when", "ids"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
  },
  required: ["groups", "summary"],
  additionalProperties: false,
}

type Input = { title?: unknown; mistake?: unknown; action?: unknown }
type Group = { name: string; when: string; ids: number[] }

export async function POST(request: Request) {
  const denied = await checkAccess(request)
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const input: Input[] = Array.isArray(body?.posts) ? body.posts : []
  if (input.length < MIN_POSTS) {
    return fail(`글이 ${MIN_POSTS}개 이상 쌓이면 분석할 수 있어요.`, 400)
  }
  // 일부만 몰래 잘라 분석하지 않고, 너무 많으면 거절한다.
  if (input.length > MAX_POSTS) {
    return fail(`한 번에 ${MAX_POSTS}개까지 분석할 수 있어요.`, 400)
  }

  // 번호(1부터)로만 글을 가리켜서 긴 id를 프롬프트에 넣지 않는다.
  const posts = input
  const lines = posts.map((post, index) =>
    [
      index + 1,
      cleanText(post.title, LIMITS.title),
      cleanText(post.mistake, LIMITS.mistake),
      cleanText(post.action, LIMITS.action),
    ]
      .join("|")
      .replace(/\n+/g, " "),
  )

  const result = await askJson(SYSTEM_PROMPT, lines.join("\n"), SCHEMA, {
    model: MODEL,
    temperature: 0,
    // 글이 많으면 묶음의 번호 목록도 길어지므로, 글 수에 맞춰 응답 한도를 늘린다.
    maxTokens: Math.min(800 + posts.length * 10, 6000),
  })
  if (!result || !Array.isArray(result.groups)) {
    return fail(GENERIC_ERROR, 502)
  }

  // 모델이 규칙을 어길 수 있어서 서버에서 다시 검증한다: 없는 번호, 중복 배정, 1개짜리 묶음을 걸러낸다.
  const used = new Set<number>()
  const groups: Group[] = []
  for (const raw of result.groups as Group[]) {
    const ids = (Array.isArray(raw.ids) ? raw.ids : []).filter(
      (id) =>
        Number.isInteger(id) && id >= 1 && id <= posts.length && !used.has(id),
    )
    const unique = [...new Set(ids)]
    if (unique.length < 2) continue
    unique.forEach((id) => used.add(id))
    groups.push({
      name: cleanText(raw.name, 30),
      when: cleanText(raw.when, 40),
      ids: unique,
    })
  }
  groups.sort((a, b) => b.ids.length - a.ids.length)

  return Response.json({
    groups,
    summary: cleanText(result.summary, 300),
    analyzed: posts.length,
  })
}
