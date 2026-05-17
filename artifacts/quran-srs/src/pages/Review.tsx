import { useState, useEffect, useCallback } from "react";
import { useLocation, useParams } from "wouter";
import { fetchSurahDetail, SurahDetail } from "@/lib/quran-api";
import {
  getSurahProgress,
  saveSurahProgress,
  getNextSession,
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

  // Load surah + progress
  useEffect(() => {
    fetchSurahDetail(surahNumber)
      .then(detail => {
        setSurah(detail);
        const prog = getSurahProgress(surahNumber, detail.numberOfAyahs);
        setProgress(prog);

        // Build session
        const queue = buildSession(prog);
        setSessionQueue(queue);
        setSessionDone(queue.length === 0);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [surahNumber]);

  function buildSession(prog: SurahProgress): number[] {
    const due = getDueAyahs(prog);
    if (due.length > 0) return due;

    // No due — unlock next locked
    const nextLocked = prog.findIndex(a => a.status === "locked");
    if (nextLocked !== -1) {
      return [nextLocked];
    }
    return [];
  }

  const currentAyahIndex = sessionQueue[currentIndex] ?? -1;
  const currentAyah = surah?.ayahs[currentAyahIndex] ?? null;
  const currentProgress = currentAyahIndex >= 0 ? progress[currentAyahIndex] : null;

  const handleReveal = () => setRevealed(true);

  const handleGrade = useCallback((remembered: boolean) => {
    if (!surah || currentAyahIndex < 0) return;

    let updatedProgress = applyReview(progress, currentAyahIndex, remembered);

    // If this was the first time (unlocking), and they remembered it,
    // ensure the next locked line is unlocked for future sessions
    const wasFirstTime = progress[currentAyahIndex].status === "locked" || 
      (progress[currentAyahIndex].nextReviewDate !== null && 
       progress[currentAyahIndex].nextReviewDate! <= Date.now() &&
       progress[currentAyahIndex].level === 1 &&
       justUnlocked);

    setJustUnlocked(false);
    saveSurahProgress(surahNumber, updatedProgress);
    setProgress(updatedProgress);

    // Move to next
    const nextIndex = currentIndex + 1;
    if (nextIndex >= sessionQueue.length) {
      setSessionDone(true);
    } else {
      setCurrentIndex(nextIndex);
      setRevealed(false);
    }
  }, [surah, progress, currentAyahIndex, currentIndex, sessionQueue, surahNumber, justUnlocked]);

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

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <div className="border-b border-border">
        <div className="max-w-2xl mx-auto px-4 py-5">
          <button
            className="font-mono text-xs text-muted-foreground hover:text-foreground mb-3 transition-colors"
            onClick={() => setLocation("/")}
            data-testid="button-back"
          >
            ← back
          </button>
          <div className="text-center">
            <h1 className="hafs text-2xl text-foreground" data-testid="text-surah-name">{surah.name}</h1>
            <p className="font-mono text-sm text-muted-foreground mt-0.5">
              {surah.englishName} · {surah.englishNameTranslation}
            </p>
          </div>

          {/* Progress bar */}
          <div className="mt-4">
            <SegmentedBar
              total={Math.min(totalAyahs, 40)}
              due={Math.round((dueCount / totalAyahs) * Math.min(totalAyahs, 40))}
              unlocked={Math.round((unlockedCount / totalAyahs) * Math.min(totalAyahs, 40))}
              className="w-full"
            />
            <p className="font-mono text-xs text-muted-foreground mt-1.5">
              {unlockedCount}/{totalAyahs} unlocked · {" "}
              <span style={{ color: "#e03b24" }}>{dueCount} due for review</span>
            </p>
          </div>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-10 max-w-2xl mx-auto w-full">
        {sessionDone ? (
          <SessionComplete
            nextReviewTs={nextReviewTs}
            onUnlock={handleSkipUnlock}
            hasLocked={progress.some(a => a.status === "locked")}
          />
        ) : currentAyah && currentProgress ? (
          <AyahCard
            ayah={currentAyah}
            level={currentProgress.level}
            revealed={revealed}
            queuePosition={currentIndex + 1}
            queueTotal={sessionQueue.length}
            onReveal={handleReveal}
            onGrade={handleGrade}
          />
        ) : null}
      </div>
    </div>
  );
}

interface AyahCardProps {
  ayah: { numberInSurah: number; text: string };
  level: number;
  revealed: boolean;
  queuePosition: number;
  queueTotal: number;
  onReveal: () => void;
  onGrade: (remembered: boolean) => void;
}

function AyahCard({ ayah, level, revealed, queuePosition, queueTotal, onReveal, onGrade }: AyahCardProps) {
  return (
    <div className="w-full flex flex-col items-center gap-8">
      {/* Ayah number + session progress */}
      <div className="flex items-center gap-3 font-mono text-xs text-muted-foreground">
        <span data-testid="text-ayah-number">Ayah {ayah.numberInSurah}</span>
        <span>·</span>
        <span>Level {level}</span>
        <span>·</span>
        <span data-testid="text-session-progress">{queuePosition} of {queueTotal}</span>
      </div>

      {/* The text */}
      <div className="w-full rounded-sm border border-border bg-card p-6 min-h-[8rem] flex items-center justify-center">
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
        <p className="font-mono text-sm font-medium text-foreground">
          No lines due.
        </p>
        {nextReviewTs ? (
          <p className="font-mono text-xs text-muted-foreground mt-1">
            Next review in{" "}
            <span style={{ color: "#e03b24" }}>
              {formatTimeUntil(nextReviewTs)}
            </span>
          </p>
        ) : hasLocked ? (
          <p className="font-mono text-xs text-muted-foreground mt-1">
            All unlocked lines are mastered.
          </p>
        ) : (
          <p className="font-mono text-xs text-muted-foreground mt-1">
            All lines are graduated — well done.
          </p>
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
