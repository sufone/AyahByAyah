import { getMaskConfig } from "@/lib/srs";

interface MaskedTextProps {
  text: string;
  level: number;
  revealed: boolean;
}

export function MaskedText({ text, level, revealed }: MaskedTextProps) {
  const words = text.trim().split(/\s+/);
  const { maskFraction, hideAll } = getMaskConfig(level);

  if (revealed) {
    return (
      <p className="hafs text-3xl leading-loose text-right" dir="rtl" data-testid="text-ayah-revealed">
        {text}
      </p>
    );
  }

  if (hideAll) {
    // Level 6: show all words as line placeholders
    return (
      <p className="text-right leading-loose flex flex-wrap justify-end gap-1" dir="rtl" data-testid="text-ayah-hidden">
        {words.map((word, i) => {
          const charCount = word.length;
          const width = Math.max(24, charCount * 7);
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

  // For RTL Arabic: "last N%" means the leftmost words visually (end of sentence semantically)
  // We mask from the end of the words array (which is visually on the left in RTL)
  const totalWords = words.length;
  let maskedCount = Math.round(totalWords * maskFraction);

  if (level === 5) {
    // Only first word visible → mask all except first (index 0 in array = rightmost in RTL display = beginning)
    maskedCount = totalWords - 1;
  }

  // In the array, index 0 is the first word (rightmost in RTL display)
  // We mask from the end of the array (which appears on the left in RTL)
  const visibleUpTo = totalWords - maskedCount; // words from index 0..visibleUpTo-1 are visible

  return (
    <p className="hafs text-3xl leading-loose text-right" dir="rtl" data-testid="text-ayah-masked">
      {words.map((word, i) => {
        const isMasked = i >= visibleUpTo;
        if (isMasked) {
          const charCount = word.length;
          const width = Math.max(20, charCount * 8);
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
        return (
          <span key={i}>
            {i > 0 ? " " : ""}{word}
          </span>
        );
      })}
    </p>
  );
}
