import { useState, useEffect, useCallback, useRef } from "react";
import { useLocation, useParams } from "wouter";
import { fetchSurahDetail, SurahDetail } from "@/lib/quran-api";
import {
  getSurahProgress,
  saveSurahProgress,
  getDueAyahs,
  applyReview,
  unlockNextAyah,
  getUpcomingReviewTime,
  formatTimeUntil,
  SurahProgress,
  stageMaskLevel,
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

  // Session queue: array of ayah indices (may have duplicates if re-queued after forgetting)
  const [sessionQueue, setSessionQueue] = useState<number[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  // waitingState: "none" | "waiting" (items in queue but not yet due)
  const [waitingState, setWaitingState] = useState<"none" | "waiting">("none");

  const activeRef = useRef<HTMLDivElement>(null);
  // Track which locked ayahs we've already auto-unlocked this session to avoid spam
  const autoUnlockedRef = useRef<Set<number>>(new Set());
  // Track whether we've already enqueued a particular "upcoming" item (by its nextReviewDate)
  const enqueuedDatesRef = useRef<Set<number>>(new Set());

  // Load surah + progress
  useEffect(() => {
    fetchSurahDetail(surahNumber)
      .then(detail => {
        setSurah(detail);
        const prog = getSurahProgress(surahNumber, detail.numberOfAyahs);
        setProgress(prog);
        const queue = buildInitialQueue(prog);
        setSessionQueue(queue);
        setWaitingState(queue.length === 0 ? "waiting" : "none");
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [surahNumber]);

  // Real-time tick: every 30s check for newly due items and update waiting countdown
  useEffect(() => {
    const id = setInterval(() => {
      setProgress(prev => {
        // Check if any upcoming items are now due
        const nowDue = getDueAyahs(prev);
        if (nowDue.length > 0) {
          setSessionQueue(q => {
            const existing = new Set(q.slice(currentIndex)); // only look at remaining
            const toAdd = nowDue.filter(idx => {
              const nrd = prev[idx].nextReviewDate;
              if (nrd === null) return false;
              if (enqueuedDatesRef.current.has(nrd)) return false;
              return true;
            });
            if (toAdd.length === 0) return q;
            toAdd.forEach(idx => {
              const nrd = prev[idx].nextReviewDate;
              if (nrd !== null) enqueuedDatesRef.current.add(nrd);
            });
            setWaitingState("none");
            return [...q, ...toAdd];
          });
        }
        return prev;
      });
    }, 30_000);
    return () => clearInterval(id);
  }, [currentIndex]);

  // Scroll active ayah into view
  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [currentIndex, sessionQueue.length]);

  function buildInitialQueue(prog: SurahProgress): number[] {
    const due = getDueAyahs(prog);
    if (due.length > 0) {
      due.forEach(idx => {
        const nrd = prog[idx].nextReviewDate;
        if (nrd !== null) enqueuedDatesRef.current.add(nrd);
      });
      return due;
    }
    return [];
  }

  // Handle the "waiting" state: maybe auto-unlock a new line
  useEffect(() => {
    if (waitingState !== "waiting" || !surah) return;
    const prog = progress;
    const upcomingTs = getUpcomingReviewTime(prog);

    // If there's an upcoming item (e.g., 10-min learning step) and locked lines exist → auto-unlock
    if (upcomingTs !== null) {
      const nextLocked = prog.findIndex(a => a.status === "locked");
      if (nextLocked !== -1 && !autoUnlockedRef.current.has(nextLocked)) {
        autoUnlockedRef.current.add(nextLocked);
        const updated = unlockNextAyah(prog);
        saveSurahProgress(surahNumber, updated);
        setProgress(updated);
        const newDue = getDueAyahs(updated);
        if (newDue.length > 0) {
          newDue.forEach(idx => {
            const nrd = updated[idx].nextReviewDate;
            if (nrd !== null) enqueuedDatesRef.current.add(nrd);
          });
          setSessionQueue(q => [...q, ...newDue]);
          setWaitingState("none");
        }
      }
    }
  }, [waitingState, surah, progress, surahNumber]);

  const currentAyahIndex = sessionQueue[currentIndex] ?? -1;
  const currentAyah = surah?.ayahs[currentAyahIndex] ?? null;
  const currentProgress = currentAyahIndex >= 0 ? progress[currentAyahIndex] : null;

  const handleReveal = () => setRevealed(true);

  const handleGrade = useCallback((remembered: boolean) => {
    if (!surah || currentAyahIndex < 0) return;
    const updatedProgress = applyReview(progress, currentAyahIndex, remembered);
    saveSurahProgress(surahNumber, updatedProgress);
    setProgress(updatedProgress);

    const nextQueueIndex = currentIndex + 1;

    if (!remembered) {
      // Re-queue at end of session (forgot → stage 0 → due immediately)
      setSessionQueue(q => [...q, currentAyahIndex]);
      setCurrentIndex(nextQueueIndex);
      setRevealed(false);
    } else if (nextQueueIndex >= sessionQueue.length) {
      // Reached end of queue with no re-queued items
      setWaitingState("waiting");
    } else {
      setCurrentIndex(nextQueueIndex);
      setRevealed(false);
    }
  }, [surah, progress, currentAyahIndex, currentIndex, sessionQueue, surahNumber]);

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
  const upcomingTs = getUpcomingReviewTime(progress);
  const hasLocked = progress.some(a => a.status === "locked");

  // All ayahs before current one in surah order (by ayah index, not queue position)
  const precedingAyahs = currentAyahIndex > 0
    ? surah.ayahs.slice(0, currentAyahIndex)
    : [];

  const showWaiting = waitingState === "waiting" || (currentIndex >= sessionQueue.length && sessionQueue.length > 0);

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

      {/* Content */}
      <div className="flex-1 max-w-2xl mx-auto w-full px-4">
        {showWaiting ? (
          <WaitingState
            upcomingTs={upcomingTs}
            hasLocked={hasLocked}
            onUnlockNow={() => {
              const updated = unlockNextAyah(progress);
              saveSurahProgress(surahNumber, updated);
              setProgress(updated);
              const newDue = getDueAyahs(updated);
              if (newDue.length > 0) {
                newDue.forEach(idx => {
                  const nrd = updated[idx].nextReviewDate;
                  if (nrd !== null) enqueuedDatesRef.current.add(nrd);
                });
                setSessionQueue(q => [...q, ...newDue]);
                setCurrentIndex(prev => prev); // stay at same position; new items appended
                setWaitingState("none");
              }
            }}
          />
        ) : (
          <div className="py-8 flex flex-col gap-0">
            {/* Preceding ayahs — fully revealed, muted */}
            {precedingAyahs.map(ayah => (
              <div
                key={ayah.numberInSurah}
                className="py-5 border-b border-border/50"
                data-testid={`preceding-ayah-${ayah.numberInSurah}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="font-mono text-xs text-muted-foreground/50 flex-shrink-0 mt-1">
                    {ayah.numberInSurah}
                  </span>
                  <p className="hafs text-2xl leading-loose text-right text-muted-foreground/60 flex-1" dir="rtl">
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
                  stage={currentProgress.stage}
                  revealed={revealed}
                  queuePosition={currentIndex + 1}
                  queueTotal={sessionQueue.length}
                  onReveal={handleReveal}
                  onGrade={handleGrade}
                />
              </div>
            )}

            <div className="h-24" />
          </div>
        )}
      </div>
    </div>
  );
}

interface ActiveAyahCardProps {
  ayah: { numberInSurah: number; text: string };
  stage: number;
  revealed: boolean;
  queuePosition: number;
  queueTotal: number;
  onReveal: () => void;
  onGrade: (remembered: boolean) => void;
}

function ActiveAyahCard({ ayah, stage, revealed, queuePosition, queueTotal, onReveal, onGrade }: ActiveAyahCardProps) {
  const level = stageMaskLevel(stage);
  const maskLabel = ["", "Fully visible", "25% masked", "50% masked", "75% masked", "First word only"][level] ?? "";

  return (
    <div className="w-full flex flex-col items-center gap-6">
      <div className="w-full flex items-center justify-between font-mono text-xs text-muted-foreground">
        <span data-testid="text-session-progress">{queuePosition} of {queueTotal}</span>
        <span data-testid="text-ayah-meta">Ayah {ayah.numberInSurah} · Stage {stage} · {maskLabel}</span>
      </div>

      <div className="w-full rounded-sm border-2 border-foreground bg-card p-6 min-h-[7rem] flex items-center justify-center shadow-md">
        <MaskedText text={ayah.text} stage={stage} revealed={revealed} />
      </div>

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

interface WaitingStateProps {
  upcomingTs: number | null;
  hasLocked: boolean;
  onUnlockNow: () => void;
}

function WaitingState({ upcomingTs, hasLocked, onUnlockNow }: WaitingStateProps) {
  const [, forceUpdate] = useState(0);

  // Tick every 30 seconds to refresh the countdown
  useEffect(() => {
    const id = setInterval(() => forceUpdate(n => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex items-center justify-center py-20">
      <div className="text-center flex flex-col items-center gap-6" data-testid="waiting-state">
        <div className="w-12 h-1 bg-foreground" />
        <div>
          {upcomingTs ? (
            <>
              <p className="font-mono text-sm font-medium text-foreground">
                All caught up for now!
              </p>
              <p className="font-mono text-xs text-muted-foreground mt-1">
                Next item due in{" "}
                <span style={{ color: "#e03b24" }}>{formatTimeUntil(upcomingTs)}</span>
              </p>
            </>
          ) : (
            <>
              <p className="font-mono text-sm font-medium text-foreground">No lines due.</p>
              {!hasLocked && (
                <p className="font-mono text-xs text-muted-foreground mt-1">
                  All lines mastered — well done.
                </p>
              )}
            </>
          )}
        </div>

        {hasLocked && (
          <button
            className="px-6 py-2.5 border border-border font-mono text-xs hover:bg-accent/60 transition-colors"
            onClick={onUnlockNow}
            data-testid="button-unlock-next"
          >
            Unlock next line now
          </button>
        )}
      </div>
    </div>
  );
}
