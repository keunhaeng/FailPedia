"use client"

import { useState } from "react"
import { Loader2, Sparkles } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { getSupabase } from "@/lib/supabase"

type Props = {
  situation: string
  mistake: string
  selfAction: string
  onPick: (text: string) => void
}

// "다시 돌아간다면?"이 막막하거나 막연할 때 사용자가 직접 불러 쓰는 도우미.
export function ActionSuggest({ situation, mistake, selfAction, onPick }: Props) {
  const [pending, setPending] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])

  const canAsk = situation.trim() !== "" || mistake.trim() !== ""

  const ask = async () => {
    setPending(true)
    try {
      const { data } = await getSupabase().auth.getSession()
      const response = await fetch("/api/specify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${data.session?.access_token ?? ""}`,
        },
        body: JSON.stringify({ situation, mistake, selfAction }),
      })
      const result = await response.json()
      if (!response.ok) {
        toast.error(result.error ?? "후보를 만들지 못했어요.")
        return
      }
      setSuggestions(result.suggestions)
    } catch {
      toast.error("후보를 만들지 못했어요. 잠시 후 다시 시도해 주세요.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending || !canAsk}
        onClick={ask}
      >
        {pending ? (
          <Loader2 aria-hidden="true" className="animate-spin" />
        ) : (
          <Sparkles aria-hidden="true" />
        )}
        {pending
          ? "만드는 중…"
          : suggestions.length > 0
            ? "다른 후보 보기"
            : "구체적인 행동 후보 받기"}
      </Button>
      {!canAsk && (
        <p className="text-xs text-muted-foreground">
          상황이나 나의 행동을 먼저 적으면 후보를 받을 수 있어요.
        </p>
      )}

      {suggestions.length > 0 && (
        <div className="space-y-2 rounded-md border border-dashed border-[var(--signature-peach)] bg-[var(--signature-cream)]/60 p-3">
          <p className="text-xs text-muted-foreground">
            AI 제안이에요. 고르면 위 칸에 들어가고, 고쳐서 쓸 수 있어요.
          </p>
          <ul className="space-y-2">
            {suggestions.map((text) => (
              <li key={text}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(text)
                    setSuggestions([])
                  }}
                  className="w-full rounded-md border bg-background px-3 py-2 text-left text-sm transition-colors hover:border-[var(--signature-peach)]"
                >
                  {text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
