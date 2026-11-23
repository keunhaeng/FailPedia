import { createClient } from "@supabase/supabase-js"

const MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini"
const GENERIC_ERROR = "AI가 정리하지 못했어요. 다시 시도해 주세요."

export function fail(message: string, status: number) {
  return Response.json({ error: message }, { status })
}

// LLM에 보내기 전에 연락처 같은 식별 정보를 가린다.
export function maskPersonalInfo(text: string) {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[이메일]")
    .replace(/0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g, "[전화번호]")
}

export function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : ""
}

// 키가 설정돼 있고 로그인한 사용자일 때만 null, 아니면 오류 응답을 돌려준다.
// 로그인한 사용자만 쓰게 해서 API 비용 남용을 막는다.
export async function checkAccess(request: Request) {
  if (!process.env.OPENAI_API_KEY) {
    return fail("AI 기능이 설정되지 않았어요.", 503)
  }
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "")
  if (!token) return fail("로그인이 필요해요.", 401)

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  )
  const { data } = await supabase.auth.getUser(token)
  return data.user ? null : fail("로그인이 필요해요.", 401)
}

// JSON 스키마를 강제해 OpenAI를 호출하고 파싱한 객체를 돌려준다. 실패하면 null.
export async function askJson(
  system: string,
  user: string,
  schema: object,
  options: { model?: string; temperature?: number; maxTokens?: number } = {},
): Promise<Record<string, unknown> | null> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: options.model ?? MODEL,
      // 같은 입력에는 같은 결과가 나오도록 하고, 출력 길이를 제한해 토큰을 아낀다.
      temperature: options.temperature,
      max_completion_tokens: options.maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: maskPersonalInfo(user) },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "result", strict: true, schema },
      },
    }),
  }).catch(() => null)
  if (!response?.ok) return null

  try {
    const result = await response.json()
    return JSON.parse(result.choices?.[0]?.message?.content)
  } catch {
    return null
  }
}

// 텍스트를 임베딩 벡터로 바꾼다. 실패하면 null.
export async function embed(texts: string[]): Promise<number[][] | null> {
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      // 예시 글 30개로 비교해 가장 정확했던 모델. DB 컬럼(1536차원)에 맞춰 줄인다.
      model: "text-embedding-3-large",
      dimensions: 1536,
      input: texts.map(maskPersonalInfo),
    }),
  }).catch(() => null)
  if (!response?.ok) return null

  try {
    const result = await response.json()
    const vectors = result.data.map(
      (item: { embedding: number[] }) => item.embedding,
    )
    return vectors.length === texts.length ? vectors : null
  } catch {
    return null
  }
}

export { GENERIC_ERROR }
