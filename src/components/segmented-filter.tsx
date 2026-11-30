"use client"

// 라벨과 버튼을 한 덩어리로 묶은 작은 필터. 마이페이지의 복기 상태, 내 피드백, 내 실수 분석에서 함께 쓴다.
export function SegmentedFilter<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string; count: number }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted p-1 pl-3">
      <span className="text-sm font-medium">{label}</span>
      <div role="group" aria-label={label} className="inline-flex gap-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`rounded-md px-3 py-1 text-sm transition-colors ${
              value === option.value
                ? "bg-background font-medium text-foreground shadow-sm"
                : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
            }`}
          >
            {option.label}
            <span className="ml-1.5 tabular-nums">{option.count}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
