import {
  askJson,
  checkAccess,
  cleanText,
  fail,
  GENERIC_ERROR,
} from "@/lib/ai-server"

const SYSTEM_PROMPT = `당신은 실수 회고를 돕는 도우미입니다.
사용자가 "다시 돌아간다면?"에 막연하게 적었거나 아직 못 적었습니다.
상황과 실수 내용을 참고해, "만약 ~이면 ~한다" 형태의 구체적인 행동 후보를 3개 제안하세요.

규칙:
- 각 후보는 조건(언제, 어떤 상황에서)과 행동(무엇을 한다)을 모두 포함하고, 했는지 안 했는지 확인할 수 있어야 합니다.
- "열심히 한다", "조심한다", "잘한다" 같은 다짐은 쓰지 않습니다.
- 상황에 없는 사실(날짜, 사람, 숫자 등)을 지어내지 않습니다. 일반적인 조건으로 씁니다.
- 사용자가 이미 쓴 문장이 있으면 그 의도를 살리되 구체화합니다.
- 한 후보는 1~2문장, 1인칭 평어("~한다")로 씁니다. 서로 다른 접근이어야 합니다.`

const SCHEMA = {
  type: "object",
  properties: { suggestions: { type: "array", items: { type: "string" } } },
  required: ["suggestions"],
  additionalProperties: false,
}

export async function POST(request: Request) {
  const denied = await checkAccess(request)
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const situation = cleanText(body?.situation, 3000)
  const mistake = cleanText(body?.mistake, 3000)
  const selfAction = cleanText(body?.selfAction, 3000)
  if (!situation && !mistake) {
    return fail("상황이나 나의 행동을 먼저 적어 주세요.", 400)
  }

  const result = await askJson(
    SYSTEM_PROMPT,
    `[상황]\n${situation || "(없음)"}\n\n[나의 행동 및 실수]\n${mistake || "(없음)"}\n\n[다시 돌아간다면? (사용자가 쓴 내용)]\n${selfAction || "(아직 없음)"}`,
    SCHEMA,
  )
  const suggestions = Array.isArray(result?.suggestions)
    ? result.suggestions
        .map((item: unknown) => cleanText(item, 300))
        .filter(Boolean)
        .slice(0, 3)
    : []
  if (suggestions.length === 0) return fail(GENERIC_ERROR, 502)

  return Response.json({ suggestions })
}
