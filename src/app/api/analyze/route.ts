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
const MAX_SENTENCES = 3

// 토큰 절감: 상황 항목은 보내지 않고, 항목별 길이를 제한한다.
// (측정: 상황을 빼도 정확도는 같고 입력 토큰이 약 16% 줄었다.)
const LIMITS = { title: 80, mistake: 120, action: 100 }

// 분석은 두 번 호출한다. ① 글을 유형별로 묶고 ② 묶음만 보고 진단 문장을 쓴다.
// 한 번에 시키면 진단 문장 지시가 묶는 방식까지 흔들어서(묶음이 잘게 쪼개짐) 나눴다.
// 이 프롬프트들은 호출마다 같아야 OpenAI의 자동 캐시가 적용될 수 있다. 가변 내용은 user 메시지에만 넣는다.

// "최대한 빠짐없이"를 넣은 이유: 이전 프롬프트는 확실한 몇 쌍만 묶고 멈춰서, 시연 계정 글 32개 중
// 약 29%만 묶였다. 바꾼 뒤 약 70%가 묶였다(5회씩 여러 차례 측정해 평균 67~74%).
// 예시 글 30개(정답 유형이 있는 글)에서 묶음 정확도는 기존 72%와 비슷하거나 높게(평균 67~81%) 유지됐다.
const GROUP_PROMPT = `사용자의 실수 회고 글을 '실수 유형'별로 묶는다. 이 사람이 반복하는 실수를 최대한 빠짐없이 찾는 것이 목표다.
- 모든 글을 하나씩 검토한다. 같은 패턴의 글이 하나라도 더 있으면 묶고, 정말 어디에도 맞지 않는 글만 제외한다. 억지로 묶지는 않는다.
- 장면(면접, 연애 등)이 아니라 행동 패턴의 본질이 같은 글끼리 묶는다.
- 한 글은 한 묶음에만 넣고, 묶음은 글 2개 이상이어야 한다.
- name: 행동 패턴을 구체적으로 쓴 15자 이내 명사구. '반복된 실수' 같은 포괄적 이름 금지.
- when: 이 실수가 주로 생기는 상황을 20자 이내로.
각 글은 '번호|제목|나의 행동|다시 돌아간다면' 형식이다.`

const SUMMARY_PROMPT = `한 사람의 반복 실수 묶음을 보고, 이 사람의 경향을 진단하는 문장을 쓴다.
- 먼저 성격이 가까운 묶음끼리 모아 덩어리를 만든다(예: 연인·친구·가족 등 사람 사이의 말과 감정 / 일정·서류·파일 같은 확인과 관리 / 돈과 중요한 결정). 덩어리 하나가 sentences의 한 문장이 된다.
- 글이 많은 덩어리부터 최대 ${MAX_SENTENCES}문장까지만 쓴다. 담지 못하는 작은 묶음은 뺀다.
- sentences의 각 항목은 정확히 한 문장이다.
- 한 문장에는 한 가지 맥락만 담는다. 상황이나 원인을 쉼표나 '~이나'로 여러 개 나열하지 않는다(나쁜 예: '제출이나 협업 상황에서 추측이나 회피로', '과제, 발표, 공용 파일 작업에서'). 대신 어떤 때에 어떤 행동을 하는지 하나로 구체적으로 쓴다.
- 화면에서 '○○님은 이런 경향이 있어요' 아래에 한 문장씩 목록으로 보여 주므로, 모든 문장은 주어 없이 바로 내용으로 시작한다. 이름, '사용자', '당신' 같은 호칭은 쓰지 않는다.
- 머리말이 이미 '이런 경향이 있어요'이므로 문장 끝에 '경향이 있어요'를 쓰지 않는다. '~할 때 ~해요', '~하는 일이 반복돼요'처럼 행동을 바로 쓰고, '~상황에서'로 시작하는 문장을 되풀이하지 않는다.
- 존댓말 '~해요', '~있어요'체로만 쓴다. '~습니다'는 쓰지 않는다. 묶음에 없는 내용은 지어내지 않는다.
각 줄은 '묶음 이름|주로 이럴 때|글 수|대표 글 제목' 형식이다.`

const GROUP_SCHEMA = {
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
  },
  required: ["groups"],
  additionalProperties: false,
}

const SUMMARY_SCHEMA = {
  type: "object",
  properties: { sentences: { type: "array", items: { type: "string" } } },
  required: ["sentences"],
  additionalProperties: false,
}

type Input = { title?: unknown; mistake?: unknown; action?: unknown }
type Group = { name: string; when: string; ids: number[] }

// 진단 문장을 다듬는다: 한 칸에 여러 문장을 넣었어도 문장 단위로 다시 나눠 최대 개수만 남기고,
// 모델이 붙인 호칭은 떼어 낸다(이름은 화면에서 붙인다).
function toInsights(sentences: unknown) {
  return (Array.isArray(sentences) ? sentences : [])
    .flatMap((line) => cleanText(line, 200).split(/(?<=[.!?])\s+/))
    .map((line) =>
      line.trim().replace(/^(\{?이름\}?|사용자|당신|회원)\s*님?(은|는)\s*/, ""),
    )
    .filter(Boolean)
    .slice(0, MAX_SENTENCES)
}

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

  const result = await askJson(GROUP_PROMPT, lines.join("\n"), GROUP_SCHEMA, {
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

  // 묶음이 있을 때만 진단을 쓴다. 진단이 실패해도 묶음 결과는 그대로 보여 준다.
  let insights: string[] = []
  if (groups.length > 0) {
    const groupLines = groups.map((group) =>
      [
        group.name,
        group.when,
        `${group.ids.length}개`,
        group.ids
          .slice(0, 2)
          .map((id) => cleanText(posts[id - 1].title, LIMITS.title))
          .join(" / "),
      ].join("|"),
    )
    const written = await askJson(
      SUMMARY_PROMPT,
      groupLines.join("\n"),
      SUMMARY_SCHEMA,
      { model: MODEL, temperature: 0, maxTokens: 400 },
    )
    insights = toInsights(written?.sentences)
  }

  return Response.json({ groups, insights, analyzed: posts.length })
}
