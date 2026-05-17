interface SegmentedBarProps {
  total: number;
  due: number;
  unlocked: number;
  className?: string;
}

export function SegmentedBar({ total, due, unlocked, className = "" }: SegmentedBarProps) {
  if (total === 0) return null;

  return (
    <div className={`flex gap-px ${className}`} data-testid="segmented-bar">
      {Array.from({ length: total }).map((_, i) => {
        const isDue = i < due;
        const isUnlocked = i < unlocked && !isDue;
        return (
          <div
            key={i}
            className={`h-4 flex-1 ${
              isDue
                ? "bg-[#e03b24]"
                : isUnlocked
                ? "bg-[#e03b24]/30"
                : "bg-stone-300"
            }`}
            data-testid={`bar-segment-${i}`}
          />
        );
      })}
    </div>
  );
}
