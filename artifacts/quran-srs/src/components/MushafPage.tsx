import { PageData, QpcWord } from "@/lib/quran-page-api";
import { SurahProgress, stageMaskLevel } from "@/lib/srs";

interface MushafPageProps {
  pageData: PageData;
  surahNumber: number;
  /** 1-based ayah number of the currently active (being reviewed) ayah */
  activeAyahNumber: number;
  /** Whether the active ayah has been revealed by the user */
  revealed: boolean;
  /** Progress for the current surah, indexed 0-based */
  progress: SurahProgress;
}

type WordMask = "visible" | "masked" | "dim";

export default function MushafPage({
  pageData,
  surahNumber,
  activeAyahNumber,
  revealed,
  progress,
}: MushafPageProps) {
  // ── Masking precomputation ────────────────────────────────────────────────

  const ayahWordCounts: Record<string, number> = {};
  for (const verse of pageData.verses) {
    ayahWordCounts[verse.verse_key] = verse.words.filter(w => w.char_type_name === "word").length;
  }

  const activeKey = `${surahNumber}:${activeAyahNumber}`;
  const activeStage = progress[activeAyahNumber - 1]?.stage ?? 0;
  const activeLevel = stageMaskLevel(activeStage);
  const activeTotal = ayahWordCounts[activeKey] ?? 0;

  let maskedFromEnd = 0;
  if (!revealed && activeLevel > 1) {
    if (activeLevel === 5) {
      maskedFromEnd = Math.max(0, activeTotal - 1);
    } else {
      const fractions: Record<number, number> = { 2: 0.25, 3: 0.5, 4: 0.75 };
      maskedFromEnd = Math.round(activeTotal * (fractions[activeLevel] ?? 0));
    }
  }

  // Track how many "word" tokens we've seen per ayah (for masking offset)
  const ayahWordPositions: Record<string, number> = {};

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div
      className="hafs w-full select-none text-right tracking-normal"
      dir="rtl"
      style={{
        fontSize: "1.9rem",
        lineHeight: "3.6rem",
        letterSpacing: "0px",
        wordSpacing: "0px",
        fontVariantLigatures: "normal",
        fontFeatureSettings: '"liga" 1, "dlig" 1',
      }}
      data-testid="mushaf-page"
    >
      {pageData.lines.map((lineWords, lineIdx) => {
        if (lineWords.length === 0) return null;

        return (
          <div
            key={lineIdx}
            className="flex flex-row justify-between items-center w-full leading-none"
            data-testid={`mushaf-line-${lineIdx + 1}`}
          >
            {lineWords.map((word: QpcWord) => {
              const [wSurah, wAyah] = word.verse_key.split(":").map(Number);
              const isActiveAyah = wSurah === surahNumber && wAyah === activeAyahNumber;
              const isWordToken = word.char_type_name === "word";

              // Track per-ayah word index for masking threshold
              let posInAyah = 0;
              if (isWordToken) {
                const k = word.verse_key;
                posInAyah = ayahWordPositions[k] ?? 0;
                ayahWordPositions[k] = posInAyah + 1;
              }

              // ── Three-state masking ──────────────────────────────────────
              // State A: future / locked ayahs → dim
              // State B: active ayah, before reveal → ALL tokens masked
              // State C: active ayah, after reveal → SRS partial masking
              let mask: WordMask = "visible";

              const ayahIdx = wAyah - 1;
              const activeIdx = activeAyahNumber - 1;

              if (wSurah !== surahNumber) {
                // Different surah on same page — show as context
                mask = "visible";
              } else if (isActiveAyah) {
                if (!revealed) {
                  // State B: entire active ayah hidden (words + markers)
                  mask = "masked";
                } else {
                  // State C: SRS partial masking (words only; markers always visible)
                  if (!isWordToken) {
                    mask = "visible";
                  } else {
                    const maskThreshold = activeTotal - maskedFromEnd;
                    mask = posInAyah >= maskThreshold ? "masked" : "visible";
                  }
                }
              } else if (ayahIdx < activeIdx) {
                // Preceding ayahs — visible if unlocked, dim if locked
                mask = progress[ayahIdx]?.status === "locked" ? "dim" : "visible";
              } else {
                // Future ayahs — State A
                mask = "dim";
              }

              return (
                <span
                  key={`${word.verse_key}-${word.position}`}
                  className={
                    mask === "masked"
                      ? "text-transparent bg-gray-300 rounded-sm select-none transition-all duration-300"
                      : mask === "dim"
                      ? "opacity-20 transition-opacity duration-300"
                      : "bg-transparent transition-all duration-300"
                  }
                  data-testid={`word-${word.verse_key}-${word.position}`}
                >
                  {word.text_uthmani}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
