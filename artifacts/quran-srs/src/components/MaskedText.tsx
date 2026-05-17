import { stageMaskLevel } from "@/lib/srs";

interface MaskedTextProps {
  text: string;
  stage: number;
  revealed: boolean;
}

export function MaskedText({ text, stage, revealed }: MaskedTextProps) {
  const level = stageMaskLevel(stage);
  // Split on standard spaces only — preserves diacritics and combining marks attached to each word
  const words = text.trim().split(" ").filter(w => w.length > 0);

  if (revealed || level === 1) {
    return (
      <p className="hafs text-3xl leading-loose text-right" dir="rtl" data-testid="text-ayah-revealed">
        {text}
      </p>
    );
  }

  // Level 6 (not currently used but kept for future): all as line placeholders
  if (level >= 6) {
    return (
      <p className="text-right leading-loose flex flex-wrap justify-end gap-1" dir="rtl" data-testid="text-ayah-hidden">
        {words.map((word, i) => {
          const width = Math.max(24, word.length * 7);
          return (
            <span
              key={i}
              className="inline-block bg-stone-300 rounded-sm"
              style={{ width: `${width}px`, height: "18px", verticalAlign: "middle", margin: "4px 2px" }}
            />
          );
        })}
      </p>
    );
  }

  // Level 2: last 25% masked
  // Level 3: last 50% masked
  // Level 4: last 75% masked
  // Level 5: all except first word masked
  const maskFractionMap: Record<number, number> = { 2: 0.25, 3: 0.50, 4: 0.75, 5: 1 };
  const maskFraction = maskFractionMap[level] ?? 0;

  const totalWords = words.length;
  let maskedCount: number;

  if (level === 5) {
    // Only first word visible (index 0, rightmost in RTL = start of sentence)
    maskedCount = Math.max(0, totalWords - 1);
  } else {
    maskedCount = Math.round(totalWords * maskFraction);
  }

  // In RTL display, the array's end is on the left (end of sentence).
  // We mask from the end of the array (visually left side).
  const visibleUpTo = totalWords - maskedCount;

  return (
    <p className="hafs text-3xl leading-loose text-right" dir="rtl" data-testid="text-ayah-masked">
      {words.map((word, i) => {
        const isMasked = i >= visibleUpTo;
        if (isMasked) {
          const width = Math.max(20, word.length * 8);
          return (
            <span key={i} className="inline-block">
              {" "}
              <span
                className="inline-block bg-stone-200 rounded-sm align-middle"
                style={{ width: `${width}px`, height: "1.2em" }}
                aria-hidden="true"
              />
            </span>
          );
        }
        return <span key={i}>{i > 0 ? " " : ""}{word}</span>;
      })}
    </p>
  );
}
