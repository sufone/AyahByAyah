import { useState, useEffect, useCallback, useRef } from "react";
import { useLocation, useParams } from "wouter";
import { fetchSurahDetail, SurahDetail } from "@/lib/quran-api";
import {
  getSurahProgress,
  saveSurahProgress,
  getDueAyahs,
  applyReview,
  unlockNextAyah,
  getNextReviewTime,
  formatTimeUntil,
  SurahProgress,
} from "@/lib/srs";
import { MaskedText } from "@/components/MaskedText";
import { SegmentedBar } from "@/components/SegmentedBar";

export default function Review() {
  const params = useParams<{ surahNumber: string }>();
  const surahNumber = parseInt(params.surahNumber ?? "1", 10);
  const [, setLocation] = useLocation();

  const [surah, setSurah] = useState<SurahDetail | null>(null);
  const [progress, setProgress] = useState<SurahProgress>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Session state
  const [sessionQueue, setSessionQueue] = useState<number[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [sessionDone, setSessionDone] = useState(false);
  const [justUnlocked, setJustUnlocked] = useState(false);

  const activeRef = useRef<HTMLDivElement>(null);

  // Load surah + progress
  useEffect(() => {
    fetchSurahDetail(surahNumber)
      .then(detail => {
        setSurah(detail);
        const prog = getSurahProgress(surahNumber, detail.numberOfAyahs);
        setProgress(prog);
        const queue = buildSession(prog);
        setSessionQueue(queue);
        setSessionDone(queue.length === 0);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [surahNumber]);

  // Scroll active ayah into view whenever it changes
  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [currentIndex, sessionQueue]);

  function buildSession(prog: SurahProgress): number[] {
    const due = getDueAyahs(prog);
    if (due.length > 0) return due;
    const nextLocked = prog.findIndex(a => a.status === "locked");
    if (nextLocked !== -1) return [nextLocked];
    return [];
  }

  const currentAyahIndex = sessionQueue[currentIndex] ?? -1;
  const currentAyah = surah?.ayahs[currentAyahIndex] ?? null;
  const currentProgress = currentAyahIndex >= 0 ? progress[currentAyahIndex] : null;

  const handleReveal = () => setRevealed(true);

  const handleGrade = useCallback((remembered: boolean) => {
    if (!surah || currentAyahIndex < 0) return;
    const updatedProgress = applyReview(progress, currentAyahIndex, remembered);
    setJustUnlocked(false);
    saveSurahProgress(surahNumber, updatedProgress);
    setProgress(updatedProgress);

    const nextIndex = currentIndex + 1;
    if (nextIndex >= sessionQueue.length) {
      setSessionDone(true);
    } else {
      setCurrentIndex(nextIndex);
      setRevealed(false);
    }
  }, [surah, progress, currentAyahIndex, currentIndex, sessionQueue, surahNumber]);

  const handleSkipUnlock = () => {
    if (!surah) return;
    const updated = unlockNextAyah(progress);
    saveSurahProgress(surahNumber, updated);
    setProgress(updated);
    const newQueue = buildSession(updated);
    setSessionQueue(newQueue);
    setCurrentIndex(0);
    setRevealed(false);
    setSessionDone(newQueue.length === 0);
    setJustUnlocked(true);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="font-mono text-muted-foreground text-sm animate-pulse tracking-widest uppercase">Loading…</p>
      </div>
    );
  }

  if (error || !surah) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="font-mono text-destructive text-sm">{error ?? "Failed to load surah"}</p>
      </div>
    );
  }

  const dueCount = getDueAyahs(progress).length;
  const unlockedCount = progress.filter(a => a.status !== "locked").length;
  const totalAyahs = surah.numberOfAyahs;
  const nextReviewTs = getNextReviewTime(progress);

  // All ayahs that come before the current one in the surah (by surah order, not queue order)
  const precedingAyahs = currentAyahIndex > 0
    ? surah.ayahs.slice(0, currentAyahIndex)
    : [];

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Sticky header */}
      <div className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="max-w-2xl mx-auto px-4 py-4">
          <button
            className="font-mono text-xs text-muted-foreground hover:text-foreground mb-2 transition-colors"
            onClick={() => setLocation("/")}
            data-testid="button-back"
          >
            ← back
          </button>
          <div className="text-center">
            <h1 className="hafs text-xl text-foreground" data-testid="text-surah-name">{surah.name}</h1>
            <p className="font-mono text-xs text-muted-foreground mt-0.5">
              {surah.englishName} · {surah.englishNameTranslation}
            </p>
          </div>
          <div className="mt-3">
            <SegmentedBar
              total={Math.min(totalAyahs, 40)}
              due={Math.round((dueCount / totalAyahs) * Math.min(totalAyahs, 40))}
              unlocked={Math.round((unlockedCount / totalAyahs) * Math.min(totalAyahs, 40))}
              className="w-full"
            />
            <p className="font-mono text-xs text-muted-foreground mt-1">
              {unlockedCount}/{totalAyahs} unlocked ·{" "}
              <span style={{ color: "#e03b24" }}>{dueCount} due for review</span>
            </p>
          </div>
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 max-w-2xl mx-auto w-full px-4">
        {sessionDone ? (
          <div className="flex items-center justify-center py-20">
            <SessionComplete
              nextReviewTs={nextReviewTs}
              onUnlock={handleSkipUnlock}
              hasLocked={progress.some(a => a.status === "locked")}
            />
          </div>
        ) : (
          <div className="py-8 flex flex-col gap-0">
            {/* Preceding ayahs — fully revealed, muted style */}
            {precedingAyahs.map((ayah, i) => (
              <div
                key={ayah.numberInSurah}
                className="py-5 border-b border-border/50"
                data-testid={`preceding-ayah-${ayah.numberInSurah}`}
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <span className="font-mono text-xs text-muted-foreground/60 flex-shrink-0 mt-1">
                    {ayah.numberInSurah}
                  </span>
                  <p
                    className="hafs text-2xl leading-loose text-right text-muted-foreground/70 flex-1"
                    dir="rtl"
                  >
                    {ayah.text}
                  </p>
                </div>
              </div>
            ))}

            {/* Active ayah */}
            {currentAyah && currentProgress && (
              <div ref={activeRef} className="py-8">
                <ActiveAyahCard
                  ayah={currentAyah}
                  level={currentProgress.level}
                  revealed={revealed}
                  queuePosition={currentIndex + 1}
                  queueTotal={sessionQueue.length}
                  onReveal={handleReveal}
                  onGrade={handleGrade}
                />
              </div>
            )}

            {/* Bottom spacer so the active card isn't flush against bottom */}
            <div className="h-24" />
          </div>
        )}
      </div>
    </div>
  );
}

interface ActiveAyahCardProps {
  ayah: { numberInSurah: number; text: string };
  level: number;
  revealed: boolean;
  queuePosition: number;
  queueTotal: number;
  onReveal: () => void;
  onGrade: (remembered: boolean) => void;
}

function ActiveAyahCard({ ayah, level, revealed, queuePosition, queueTotal, onReveal, onGrade }: ActiveAyahCardProps) {
  return (
    <div className="w-full flex flex-col items-center gap-6">
      {/* Ayah meta */}
      <div className="w-full flex items-center justify-between font-mono text-xs text-muted-foreground">
        <span data-testid="text-session-progress">{queuePosition} of {queueTotal}</span>
        <span data-testid="text-ayah-number">Ayah {ayah.numberInSurah} · Level {level}</span>
      </div>

      {/* Active text card */}
      <div className="w-full rounded-sm border-2 border-foreground bg-card p-6 min-h-[7rem] flex items-center justify-center shadow-md">
        <MaskedText text={ayah.text} level={level} revealed={revealed} />
      </div>

      {/* Controls */}
      {!revealed ? (
        <button
          className="px-8 py-3 bg-foreground text-background font-mono text-sm font-medium tracking-wide hover:opacity-80 transition-opacity"
          onClick={onReveal}
          data-testid="button-reveal"
        >
          Reveal Line
        </button>
      ) : (
        <div className="flex flex-col items-center gap-4 w-full">
          <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">
            Did you remember this line?
          </p>
          <div className="flex gap-4">
            <button
              className="px-10 py-3 border-2 border-foreground font-mono text-sm font-bold tracking-wide hover:bg-foreground hover:text-background transition-colors"
              onClick={() => onGrade(false)}
              data-testid="button-no"
            >
              No
            </button>
            <button
              className="px-10 py-3 font-mono text-sm font-bold tracking-wide text-white hover:opacity-85 transition-opacity"
              style={{ backgroundColor: "#e03b24" }}
              onClick={() => onGrade(true)}
              data-testid="button-yes"
            >
              Yes
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface SessionCompleteProps {
  nextReviewTs: number | null;
  onUnlock: () => void;
  hasLocked: boolean;
}

function SessionComplete({ nextReviewTs, onUnlock, hasLocked }: SessionCompleteProps) {
  return (
    <div className="text-center flex flex-col items-center gap-6" data-testid="session-complete">
      <div className="w-12 h-1 bg-foreground" />
      <div>
        <p className="font-mono text-sm font-medium text-foreground">No lines due.</p>
        {nextReviewTs ? (
          <p className="font-mono text-xs text-muted-foreground mt-1">
            Next review in{" "}
            <span style={{ color: "#e03b24" }}>{formatTimeUntil(nextReviewTs)}</span>
          </p>
        ) : hasLocked ? (
          <p className="font-mono text-xs text-muted-foreground mt-1">All unlocked lines are mastered.</p>
        ) : (
          <p className="font-mono text-xs text-muted-foreground mt-1">All lines are graduated — well done.</p>
        )}
      </div>
      {hasLocked && (
        <button
          className="px-6 py-2.5 border border-border font-mono text-xs hover:bg-accent/60 transition-colors"
          onClick={onUnlock}
          data-testid="button-unlock-next"
        >
          Unlock next line now
        </button>
      )}
    </div>
  );
}
