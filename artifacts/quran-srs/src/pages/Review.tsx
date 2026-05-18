import { useState, useEffect, useCallback, useRef } from "react";
import { useLocation, useParams } from "wouter";
import { fetchSurahDetail } from "@/lib/quran-api";
import { fetchPageData, fetchAyahPage, PageData } from "@/lib/quran-page-api";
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
import MushafPage from "@/components/MushafPage";
import { SegmentedBar } from "@/components/SegmentedBar";

export default function Review() {
  const params = useParams<{ surahNumber: string }>();
  const surahNumber = parseInt(params.surahNumber ?? "1", 10);
  const [, setLocation] = useLocation();

  const [surahName, setSurahName] = useState("");
  const [surahEnglishName, setSurahEnglishName] = useState("");
  const [surahTranslation, setSurahTranslation] = useState("");
  const [totalAyahs, setTotalAyahs] = useState(0);

  const [progress, setProgress] = useState<SurahProgress>([]);
  const [loading, setLoading] = useState(true);
  const [pageLoading, setPageLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Session queue state
  const [sessionQueue, setSessionQueue] = useState<number[]>([]); // ayah indices (0-based)
  const [currentIndex, setCurrentIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [waitingState, setWaitingState] = useState<"none" | "waiting">("none");

  // Mushaf page state
  const [pageData, setPageData] = useState<PageData | null>(null);
  const [currentPageNumber, setCurrentPageNumber] = useState<number | null>(null);

  const enqueuedDatesRef = useRef<Set<number>>(new Set());
  const autoUnlockedRef = useRef<Set<number>>(new Set());

  // ── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    setLoading(true);
    fetchSurahDetail(surahNumber)
      .then(async detail => {
        setSurahName(detail.name);
        setSurahEnglishName(detail.englishName);
        setSurahTranslation(detail.englishNameTranslation);
        setTotalAyahs(detail.numberOfAyahs);

        const prog = getSurahProgress(surahNumber, detail.numberOfAyahs);
        setProgress(prog);

        const queue = buildInitialQueue(prog);
        setSessionQueue(queue);

        if (queue.length === 0) {
          setWaitingState("waiting");
          setLoading(false);
          return;
        }

        // Load the Mushaf page for the first queued ayah
        const firstAyahIndex = queue[0];
        await loadPageForAyah(firstAyahIndex + 1); // 1-based
        setLoading(false);
      })
      .catch(e => {
        setError(e.message);
        setLoading(false);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surahNumber]);

  // ── Load page when current ayah changes ──────────────────────────────────
  useEffect(() => {
    const ayahIndex = sessionQueue[currentIndex] ?? -1;
    if (ayahIndex < 0) return;
    loadPageForAyah(ayahIndex + 1); // 1-based
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, sessionQueue.length]);

  async function loadPageForAyah(ayahNumber: number) {
    setPageLoading(true);
    try {
      const pageNum = await fetchAyahPage(surahNumber, ayahNumber);
      if (pageNum === currentPageNumber) {
        // Same page — no need to reload data, just update state
        setCurrentPageNumber(pageNum);
        setPageLoading(false);
        return;
      }
      setCurrentPageNumber(pageNum);
      const data = await fetchPageData(pageNum);
      setPageData(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPageLoading(false);
    }
  }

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

  // ── Real-time tick (every 30s) ────────────────────────────────────────────
  useEffect(() => {
    const id = setInterval(() => {
      setProgress(prev => {
        const nowDue = getDueAyahs(prev);
        const toAdd = nowDue.filter(idx => {
          const nrd = prev[idx].nextReviewDate;
          return nrd !== null && !enqueuedDatesRef.current.has(nrd);
        });
        if (toAdd.length > 0) {
          toAdd.forEach(idx => {
            const nrd = prev[idx].nextReviewDate;
            if (nrd !== null) enqueuedDatesRef.current.add(nrd);
          });
          setSessionQueue(q => [...q, ...toAdd]);
          setWaitingState("none");
        }
        return prev;
      });
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  // ── Auto-unlock while waiting ─────────────────────────────────────────────
  useEffect(() => {
    if (waitingState !== "waiting") return;
    const upcomingTs = getUpcomingReviewTime(progress);
    if (upcomingTs !== null) {
      const nextLocked = progress.findIndex(a => a.status === "locked");
      if (nextLocked !== -1 && !autoUnlockedRef.current.has(nextLocked)) {
        autoUnlockedRef.current.add(nextLocked);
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
          setWaitingState("none");
        }
      }
    }
  }, [waitingState, progress, surahNumber]);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleReveal = () => setRevealed(true);

  const handleGrade = useCallback((remembered: boolean) => {
    const ayahIndex = sessionQueue[currentIndex];
    if (ayahIndex === undefined) return;

    const updatedProgress = applyReview(progress, ayahIndex, remembered);
    saveSurahProgress(surahNumber, updatedProgress);
    setProgress(updatedProgress);

    const nextQueueIndex = currentIndex + 1;

    if (!remembered) {
      setSessionQueue(q => [...q, ayahIndex]);
      setCurrentIndex(nextQueueIndex);
      setRevealed(false);
    } else if (nextQueueIndex >= sessionQueue.length) {
      setWaitingState("waiting");
    } else {
      setCurrentIndex(nextQueueIndex);
      setRevealed(false);
    }
  }, [progress, currentIndex, sessionQueue, surahNumber]);

  const handleUnlockNow = useCallback(() => {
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
      setCurrentIndex(prev => prev);
      setWaitingState("none");
    }
  }, [progress, surahNumber]);

  // ── Derived values ────────────────────────────────────────────────────────
  const currentAyahIndex = sessionQueue[currentIndex] ?? -1;
  const currentAyahNumber = currentAyahIndex + 1; // 1-based
  const currentStage = currentAyahIndex >= 0 ? (progress[currentAyahIndex]?.stage ?? 0) : 0;
  const currentLevel = stageMaskLevel(currentStage);

  const dueCount = getDueAyahs(progress).length;
  const unlockedCount = progress.filter(a => a.status !== "locked").length;
  const upcomingTs = getUpcomingReviewTime(progress);
  const hasLocked = progress.some(a => a.status === "locked");
  const showWaiting = waitingState === "waiting" || (currentIndex >= sessionQueue.length && sessionQueue.length > 0);

  const maskLabel = ["", "Fully visible", "25% masked", "50% masked", "75% masked", "First word only"][currentLevel] ?? "";

  // ── Render ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="font-mono text-muted-foreground text-sm animate-pulse tracking-widest uppercase">Loading…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center flex-col gap-4">
        <p className="font-mono text-destructive text-sm">{error}</p>
        <button className="font-mono text-xs underline" onClick={() => setLocation("/")}>← back</button>
      </div>
    );
  }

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
            <h1
              className="hafs text-xl text-foreground"
              style={{ fontFamily: currentPageNumber ? `qpc-page-${currentPageNumber}, "hafs18", "Amiri Quran", serif` : undefined }}
              data-testid="text-surah-name"
            >
              {surahName}
            </h1>
            <p className="font-mono text-xs text-muted-foreground mt-0.5">
              {surahEnglishName} · {surahTranslation}
            </p>
          </div>
          <div className="mt-3">
            <SegmentedBar
              total={Math.min(totalAyahs, 40)}
              due={totalAyahs > 0 ? Math.round((dueCount / totalAyahs) * Math.min(totalAyahs, 40)) : 0}
              unlocked={totalAyahs > 0 ? Math.round((unlockedCount / totalAyahs) * Math.min(totalAyahs, 40)) : 0}
              className="w-full"
            />
            <p className="font-mono text-xs text-muted-foreground mt-1">
              {unlockedCount}/{totalAyahs} unlocked ·{" "}
              <span style={{ color: "#e03b24" }}>{dueCount} due for review</span>
            </p>
          </div>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col max-w-2xl mx-auto w-full">
        {showWaiting ? (
          <WaitingState
            upcomingTs={upcomingTs}
            hasLocked={hasLocked}
            onUnlockNow={handleUnlockNow}
          />
        ) : (
          <>
            {/* Page number badge */}
            {currentPageNumber && (
              <div className="px-4 pt-4 flex items-center justify-between">
                <span className="font-mono text-xs text-muted-foreground">
                  Mushaf p. {currentPageNumber}
                </span>
                <span className="font-mono text-xs text-muted-foreground" data-testid="text-ayah-meta">
                  Ayah {currentAyahNumber} · Stage {currentStage} · {maskLabel}
                </span>
              </div>
            )}

            {/* Mushaf page */}
            <div className="flex-1 px-4 py-4">
              {pageLoading || !pageData ? (
                <div className="flex items-center justify-center h-48">
                  <p className="font-mono text-xs text-muted-foreground animate-pulse tracking-widest uppercase">
                    Loading page…
                  </p>
                </div>
              ) : (
                <div className="rounded-sm border border-border bg-card p-5 shadow-sm">
                  <MushafPage
                    pageData={pageData}
                    surahNumber={surahNumber}
                    activeAyahNumber={currentAyahNumber}
                    revealed={revealed}
                    progress={progress}
                  />
                </div>
              )}
            </div>

            {/* Controls */}
            <div className="sticky bottom-0 bg-background/95 backdrop-blur-sm border-t border-border px-4 py-4">
              {!pageLoading && pageData && (
                <>
                  {/* Queue position */}
                  <p className="font-mono text-xs text-muted-foreground text-center mb-3" data-testid="text-session-progress">
                    {currentIndex + 1} of {sessionQueue.length} in queue
                  </p>

                  {!revealed ? (
                    <div className="flex justify-center">
                      <button
                        className="px-8 py-3 bg-foreground text-background font-mono text-sm font-medium tracking-wide hover:opacity-80 transition-opacity"
                        onClick={handleReveal}
                        data-testid="button-reveal"
                      >
                        Reveal Line
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">
                        Did you remember this line?
                      </p>
                      <div className="flex gap-4">
                        <button
                          className="px-10 py-3 border-2 border-foreground font-mono text-sm font-bold tracking-wide hover:bg-foreground hover:text-background transition-colors"
                          onClick={() => handleGrade(false)}
                          data-testid="button-no"
                        >
                          No
                        </button>
                        <button
                          className="px-10 py-3 font-mono text-sm font-bold tracking-wide text-white hover:opacity-85 transition-opacity"
                          style={{ backgroundColor: "#e03b24" }}
                          onClick={() => handleGrade(true)}
                          data-testid="button-yes"
                        >
                          Yes
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────

interface WaitingStateProps {
  upcomingTs: number | null;
  hasLocked: boolean;
  onUnlockNow: () => void;
}

function WaitingState({ upcomingTs, hasLocked, onUnlockNow }: WaitingStateProps) {
  const [, forceUpdate] = useState(0);
  useEffect(() => {
    const id = setInterval(() => forceUpdate(n => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center flex flex-col items-center gap-6 px-4" data-testid="waiting-state">
        <div className="w-12 h-1 bg-foreground" />
        <div>
          {upcomingTs ? (
            <>
              <p className="font-mono text-sm font-medium text-foreground">All caught up for now!</p>
              <p className="font-mono text-xs text-muted-foreground mt-1">
                Next item due in{" "}
                <span style={{ color: "#e03b24" }}>{formatTimeUntil(upcomingTs)}</span>
              </p>
            </>
          ) : (
            <>
              <p className="font-mono text-sm font-medium text-foreground">No lines due.</p>
              {!hasLocked && (
                <p className="font-mono text-xs text-muted-foreground mt-1">All lines mastered — well done.</p>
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
