"use client"

import { Suspense, useEffect } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ArrowLeft } from "lucide-react"

import { Button } from "@/components/ui/button"

// 앱 안에서 이동한 경로를 기억한다. 새로고침하거나 링크로 바로 들어오면 비어 있다.
let currentPath: string | null = null
let previousPath: string | null = null

function PathRecorder() {
  const pathname = usePathname()

  useEffect(() => {
    if (pathname === currentPath) return
    previousPath = currentPath
    currentPath = pathname
  }, [pathname])

  return null
}

// 레이아웃에 한 번 둔다. usePathname은 Suspense 안에 있어야 한다.
export function NavigationTracker() {
  return (
    <Suspense>
      <PathRecorder />
    </Suspense>
  )
}

// 기록이 갱신되기 전(이 화면이 처음 그려질 때)이면 currentPath가 바로 직전 화면이다.
function getPreviousPath(pathname: string) {
  return currentPath === pathname ? previousPath : currentPath
}

function labelFor(path: string) {
  if (path.startsWith("/me")) return "마이페이지"
  if (path.startsWith("/posts/")) return "이전 글"
  return "피드"
}

/**
 * 앱 안에서 들어왔으면 브라우저 뒤로 가기로 돌아간다. 숨겨 둔 이전 화면이 그대로 보여서
 * 스크롤 위치와 필터가 유지된다. 바로 들어왔으면 돌아갈 화면이 없으니 피드로 이동한다.
 */
export function BackButton({ pathname }: { pathname: string }) {
  const router = useRouter()
  const previous = getPreviousPath(pathname)

  if (!previous) {
    return (
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/">
          <ArrowLeft aria-hidden="true" />
          피드
        </Link>
      </Button>
    )
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="-ml-2"
      onClick={() => router.back()}
    >
      <ArrowLeft aria-hidden="true" />
      {labelFor(previous)}
    </Button>
  )
}
