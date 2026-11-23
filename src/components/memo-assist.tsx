"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { ChevronDown, Loader2, Mic, Sparkles, Square } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { getSupabase } from "@/lib/supabase"
import { CATEGORIES, type Category } from "@/lib/types"

export type OrganizedDraft = {
  category: Category | ""
  title: string
  situation: string
  mistake: string
  selfAction: string
  tags: string[]
}

// 브라우저 내장 음성 인식(Web Speech API). 지원하지 않는 브라우저에서는 마이크 버튼을 숨긴다.
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: RecognitionEvent) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}
type RecognitionEvent = {
  resultIndex: number
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
}

function getRecognitionClass(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as Record<string, new () => Recognition>
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function MemoAssist({
  onOrganized,
}: {
  onOrganized: (draft: OrganizedDraft) => void
}) {
  const [open, setOpen] = useState(false)
  const [memo, setMemo] = useState("")
  const [listening, setListening] = useState(false)
  const [pending, setPending] = useState(false)
  // 서버 렌더링에서는 false, 브라우저에서는 실제 지원 여부를 쓴다.
  const canListen = useSyncExternalStore(
    () => () => {},
    () => Boolean(getRecognitionClass()),
    () => false,
  )
  const recognition = useRef<Recognition | null>(null)

  useEffect(() => {
    return () => recognition.current?.stop()
  }, [])

  const toggleListening = () => {
    if (listening) {
      recognition.current?.stop()
      return
    }
    const Ctor = getRecognitionClass()
    if (!Ctor) return

    const instance = new Ctor()
    instance.lang = "ko-KR"
    instance.continuous = true
    instance.interimResults = false
    instance.onresult = (event) => {
      let text = ""
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) text += event.results[i][0].transcript
      }
      if (text) setMemo((prev) => (prev ? `${prev} ${text.trim()}` : text.trim()))
    }
    instance.onerror = () => {
      toast.error("음성을 인식하지 못했어요. 마이크 권한을 확인해 주세요.")
    }
    instance.onend = () => setListening(false)
    recognition.current = instance
    instance.start()
    setListening(true)
  }

  const organize = async () => {
    recognition.current?.stop()
    setPending(true)
    try {
      const { data } = await getSupabase().auth.getSession()
      const response = await fetch("/api/organize", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${data.session?.access_token ?? ""}`,
        },
        body: JSON.stringify({ memo }),
      })
      const result = await response.json()
      if (!response.ok) {
        toast.error(result.error ?? "AI가 정리하지 못했어요.")
        return
      }
      onOrganized({
        ...result,
        category: CATEGORIES.includes(result.category) ? result.category : "",
      })
      setOpen(false)
      toast.success("초안을 채웠어요. 아래 내용을 확인하고 고쳐 주세요.")
    } catch {
      toast.error("AI가 정리하지 못했어요. 잠시 후 다시 시도해 주세요.")
    } finally {
      setPending(false)
    }
  }

  // 기본은 직접 쓰기다. 쓰기 귀찮을 때만 펼쳐 쓰도록 접어 둔다.
  if (!open) {
    return (
      <button
        type="button"
        aria-expanded={false}
        aria-controls="memo-assist-panel"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-dashed border-[var(--signature-peach)] bg-[var(--signature-cream)]/50 px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-[var(--signature-cream)]"
      >
        <span className="flex items-center gap-1.5">
          <Sparkles aria-hidden="true" className="size-4" />
          쓰기 귀찮다면? 말하거나 메모만 남기면 AI가 초안을 만들어 줘요
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
      </button>
    )
  }

  return (
    <div
      id="memo-assist-panel"
      className="space-y-3 rounded-md border border-dashed border-[var(--signature-peach)] bg-[var(--signature-cream)]/60 p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <Label htmlFor="memo-assist" className="flex items-center gap-1.5">
            <Sparkles aria-hidden="true" className="size-4" />
            AI로 초안 만들기
          </Label>
          <p className="text-xs text-muted-foreground">
            말하거나 메모를 적으면 아래 항목을 AI가 채워 줘요. 초안은 꼭
            확인하고 고쳐 주세요.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            recognition.current?.stop()
            setOpen(false)
          }}
        >
          접기
        </Button>
      </div>
      <Textarea
        id="memo-assist"
        rows={4}
        value={memo}
        maxLength={3000}
        placeholder="두서없이 편하게 적어 보세요. 어떤 일이 있었고, 왜 그랬고, 어떤 기분이었는지 등"
        onChange={(event) => setMemo(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {canListen && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleListening}
          >
            {listening ? (
              <Square aria-hidden="true" />
            ) : (
              <Mic aria-hidden="true" />
            )}
            {listening ? "녹음 끝내기" : "음성으로 말하기"}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={pending || memo.trim().length < 10}
          onClick={organize}
        >
          {pending ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Sparkles aria-hidden="true" />
          )}
          {pending ? "정리하는 중…" : "AI로 정리하기"}
        </Button>
      </div>
    </div>
  )
}
