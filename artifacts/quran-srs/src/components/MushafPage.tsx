import { useState, useEffect } from "react";
import { PageData, QpcWord, loadPageFont } from "@/lib/quran-page-api";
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

/** Decode HTML entities like &#xfb51; into their actual characters */
function decodeHtmlEntities(str: string): string {
  // Use a textarea trick — safe in browser DOM
  const txt = document.createElement("textarea");
  txt.innerHTML = str;
  return txt.value;
}

type WordMask = "visible" | "masked" | "dim";

function getWordMask(
  word: QpcWord,
  surahNumber: number,
  activeAyahNumber: number,
  revealed: boolean,
  progress: SurahProgress,
  activeStage: number
): WordMask {
  const [wSurah, wAyah] = word.verse_key.split(":").map(Number);

  // Words from a different surah — show fully (they're context, not under study)
  if (wSurah !== surahNumber) return "visible";

  // End/pause markers (ayah number circles) — always visible
  if (word.char_type_name !== "word") return "visible";

  const ayahIndex = wAyah - 1; // 0-based index into progress
  const activeIndex = activeAyahNumber - 1;

  // Preceding unlocked ayahs → fully visible
  if (ayahIndex < activeIndex) {
    const p = progress[ayahIndex];
    if (!p || p.status === "locked") return "dim";
    return "visible";
  }

  // Active ayah
  if (ayahIndex === activeIndex) {
    if (revealed) return "visible";
    return wordNeedsTransparency(word, activeAyahNumber, surahNumber, activeStage, progress)
      ? "masked"
      : "visible";
  }

  // Future ayahs → dimmed
  return "dim";
}

/**
 * For the active ayah, decide which specific words should be masked
 * based on the SRS stage, counting words within just this ayah.
 */
function wordNeedsTransparency(
  word: QpcWord,
  activeAyahNumber: number,
  surahNumber: number,
  stage: number,
  progress: SurahProgress
): boolean {
  const level = stageMaskLevel(stage);
  if (level <= 1) return false; // Stage 0 = fully visible

  // Collect all "word" tokens for this ayah on the page, in order
  // We reconstruct from the word's position in its verse, not page-global position
  // MaskFraction table matches MaskedText component:
  // level 2 → 25%, level 3 → 50%, level 4 → 75%, level 5 → all but first
  return true; // caller handles per-ayah masking via MaskedAyahWords
}

interface AyahWordGroup {
  ayahNumber: number;
  words: QpcWord[];
}

export default function MushafPage({
  pageData,
  surahNumber,
  activeAyahNumber,
  revealed,
  progress,
}: MushafPageProps) {
  const [fontFamily, setFontFamily] = useState<string | null>(null);
  const [fontError, setFontError] = useState(false);

  useEffect(() => {
    setFontFamily(null);
    setFontError(false);
    loadPageFont(pageData.pageNumber)
      .then(setFontFamily)
      .catch(() => setFontError(true));
  }, [pageData.pageNumber]);

  // Build a lookup: verse_key → ordered list of "word"-type tokens (for masking fraction)
  const ayahWordCounts: Record<string, number> = {};
  for (const verse of pageData.verses) {
    ayahWordCounts[verse.verse_key] = verse.words.filter(w => w.char_type_name === "word").length;
  }

  // For the active ayah, which word indices (within that ayah) should be masked?
  const activeKey = `${surahNumber}:${activeAyahNumber}`;
  const activeStage = progress[activeAyahNumber - 1]?.stage ?? 0;
  const activeLevel = stageMaskLevel(activeStage);
  const activeTotal = ayahWordCounts[activeKey] ?? 0;

  // Determine the count of masked words (from the end of the word sequence)
  let maskedFromEnd = 0;
  if (!revealed && activeLevel > 1) {
    if (activeLevel === 5) {
      maskedFromEnd = Math.max(0, activeTotal - 1);
    } else {
      const fractions: Record<number, number> = { 2: 0.25, 3: 0.5, 4: 0.75 };
      maskedFromEnd = Math.round(activeTotal * (fractions[activeLevel] ?? 0));
    }
  }

  // Track per-ayah word position for masking offset calculation
  // We need to know each word's position within its own ayah
  const ayahWordPositions: Record<string, number> = {}; // verse_key → next position counter

  return (
    <div
      className="w-full select-none"
      dir="rtl"
      style={{ fontFamily: fontFamily ?? undefined, fontSize: "1.7rem", lineHeight: "3.2rem" }}
      data-testid="mushaf-page"
    >
      {!fontFamily && !fontError && (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <p className="font-mono text-xs text-muted-foreground animate-pulse tracking-widest uppercase">
            Loading page font…
          </p>
          <p className="font-mono text-xs text-muted-foreground/50">
            p. {pageData.pageNumber}
          </p>
        </div>
      )}

      {fontError && (
        <div className="text-center py-6">
          <p className="font-mono text-xs text-destructive">
            Could not load QPC font — check your connection.
          </p>
          <p className="font-mono text-xs text-muted-foreground mt-1">
            The page font must be downloaded to display the Mushaf correctly.
          </p>
        </div>
      )}

      {/* Only render glyphs once the font is confirmed loaded */}
      {fontFamily && pageData.lines.map((lineWords, lineIdx) => {
        if (lineWords.length === 0) return null;

        return (
          <div
            key={lineIdx}
            className="flex flex-row-reverse justify-between w-full items-baseline"
            data-testid={`mushaf-line-${lineIdx + 1}`}
          >
            {lineWords.map((word, wordIdx) => {
              const [wSurah, wAyah] = word.verse_key.split(":").map(Number);
              const isActiveAyah = wSurah === surahNumber && wAyah === activeAyahNumber;
              const isWordToken = word.char_type_name === "word";

              // Track word position within its ayah
              let posInAyah = 0;
              if (isWordToken) {
                const k = word.verse_key;
                posInAyah = ayahWordPositions[k] ?? 0;
                ayahWordPositions[k] = posInAyah + 1;
              }

              // Determine mask state
              let mask: WordMask = "visible";

              if (isWordToken) {
                const ayahIdx = wAyah - 1;
                const activeIdx = activeAyahNumber - 1;

                if (wSurah !== surahNumber) {
                  mask = "visible";
                } else if (ayahIdx < activeIdx) {
                  mask = progress[ayahIdx]?.status === "locked" ? "dim" : "visible";
                } else if (isActiveAyah) {
                  if (revealed) {
                    mask = "visible";
                  } else {
                    // Mask the last `maskedFromEnd` words in this ayah
                    // posInAyah is 0-based; words from index (activeTotal - maskedFromEnd) onward are masked
                    const maskThreshold = activeTotal - maskedFromEnd;
                    mask = posInAyah >= maskThreshold ? "masked" : "visible";
                  }
                } else {
                  // Future ayah
                  mask = "dim";
                }
              }

              const glyph = decodeHtmlEntities(word.code_v1);

              return (
                <span
                  key={`${word.verse_key}-${word.position}`}
                  className={
                    mask === "masked"
                      ? "border-b-2 border-stone-400 transition-colors duration-300 cursor-default"
                      : mask === "dim"
                      ? "transition-colors duration-300"
                      : "transition-colors duration-300"
                  }
                  style={{
                    color:
                      mask === "masked"
                        ? "transparent"
                        : mask === "dim"
                        ? "hsl(var(--muted-foreground) / 0.35)"
                        : undefined,
                  }}
                  data-testid={`word-${word.verse_key}-${word.position}`}
                >
                  {glyph}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
