import {
  askJson,
  checkAccess,
  cleanText,
  fail,
  GENERIC_ERROR,
} from "@/lib/ai-server"
import { CATEGORIES } from "@/lib/types"

const MAX_MEMO_LENGTH = 3000

const SYSTEM_PROMPT = `당신은 실수 회고 글쓰기를 돕는 도우미입니다.
사용자가 말하거나 적은 두서없는 메모를 받아 회고 게시글 초안으로 정리합니다.

규칙:
- 메모에 있는 내용만 사용하고, 없는 사실이나 감정을 지어내지 않습니다.
- 메모에서 알 수 없는 항목은 빈 문자열("")로 둡니다. 억지로 채우지 않습니다.
- 사용자의 말투를 살려 1인칭 평어("~했다")로 자연스럽게 정리합니다.
- situation: 어떤 상황이었는지.
- mistake: 내가 어떻게 행동했고 무엇이 실수였는지, 그 원인과 당시 감정을 포함.
- title: 배운 점을 한 문장(80자 이내)으로 요약.
- selfAction: 다시 돌아간다면 어떻게 할지, 실행 가능한 행동으로.
- tags: 핵심 키워드 최대 5개 (공백, # 없이).
- category: ${CATEGORIES.join(", ")} 중 가장 알맞은 하나.`

const SCHEMA = {
  type: "object",
  properties: {
    category: { type: "string", enum: [...CATEGORIES] },
    title: { type: "string" },
    situation: { type: "string" },
    mistake: { type: "string" },
    selfAction: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
  },
  required: ["category", "title", "situation", "mistake", "selfAction", "tags"],
  additionalProperties: false,
}

export async function POST(request: Request) {
  const denied = await checkAccess(request)
  if (denied) return denied

  const body = await request.json().catch(() => null)
  const memo = typeof body?.memo === "string" ? body.memo.trim() : ""
  if (memo.length < 10) return fail("메모를 조금 더 길게 적어 주세요.", 400)
  if (memo.length > MAX_MEMO_LENGTH) {
    return fail(`메모는 ${MAX_MEMO_LENGTH}자까지 정리할 수 있어요.`, 400)
  }

  const draft = await askJson(SYSTEM_PROMPT, memo, SCHEMA)
  if (!draft) return fail(GENERIC_ERROR, 502)

  const text = cleanText
  return Response.json({
    category: (CATEGORIES as readonly string[]).includes(draft.category as string)
      ? draft.category
      : "",
    title: text(draft.title, 80),
    situation: text(draft.situation, 3000),
    mistake: text(draft.mistake, 3000),
    selfAction: text(draft.selfAction, 3000),
    tags: Array.isArray(draft.tags)
      ? draft.tags
          .map((tag: unknown) => text(tag, 20).replace(/[#,\s]/g, ""))
          .filter(Boolean)
          .slice(0, 5)
      : [],
  })
}
