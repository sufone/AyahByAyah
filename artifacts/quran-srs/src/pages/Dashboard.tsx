import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { fetchSurahList, Surah } from "@/lib/quran-api";
import { getSurahProgress, getDueAyahs } from "@/lib/srs";
import { SegmentedBar } from "@/components/SegmentedBar";

export default function Dashboard() {
  const [surahs, setSurahs] = useState<Surah[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0); // Forces re-render every minute
  const [, setLocation] = useLocation();

  useEffect(() => {
    fetchSurahList()
      .then(setSurahs)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Refresh due counts every 60 seconds
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="font-mono text-muted-foreground text-sm tracking-widest uppercase animate-pulse">
          Loading Surahs…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="font-mono text-destructive text-sm">Error: {error}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="mb-10">
          <h1 className="text-2xl font-mono font-bold tracking-tight text-foreground" data-testid="text-app-title">
            Quran SRS
          </h1>
          <p className="text-sm text-muted-foreground font-mono mt-1">
            Memorize line by line, day by day.
          </p>
        </div>

        <div className="divide-y divide-border" data-testid="surah-list">
          {surahs.map(surah => (
            <SurahRow
              key={`${surah.number}-${tick}`}
              surah={surah}
              onClick={() => setLocation(`/review/${surah.number}`)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function SurahRow({ surah, onClick }: { surah: Surah; onClick: () => void }) {
  const progress = getSurahProgress(surah.number, surah.numberOfAyahs);
  const dueCount = getDueAyahs(progress).length;
  const unlockedCount = progress.filter(a => a.status !== "locked").length;

  return (
    <button
      className="w-full flex items-center justify-between py-4 px-0 hover:bg-accent/40 transition-colors text-left"
      onClick={onClick}
      data-testid={`surah-row-${surah.number}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-mono text-xs text-muted-foreground w-7 text-right flex-shrink-0">
          {surah.number}
        </span>
        <div className="min-w-0">
          <p className="font-mono text-sm font-medium text-foreground leading-tight">
            {surah.englishName}
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            {surah.englishNameTranslation} · {surah.numberOfAyahs} ayahs
          </p>
        </div>
      </div>

      <div className="flex flex-col items-end gap-1.5 flex-shrink-0 ml-4">
        {unlockedCount > 0 ? (
          <>
            <SegmentedBar
              total={Math.min(surah.numberOfAyahs, 20)}
              due={Math.round((dueCount / surah.numberOfAyahs) * Math.min(surah.numberOfAyahs, 20))}
              unlocked={Math.round((unlockedCount / surah.numberOfAyahs) * Math.min(surah.numberOfAyahs, 20))}
              className="w-24"
            />
            {dueCount > 0 ? (
              <span
                className="font-mono text-xs font-bold"
                style={{ color: "#e03b24" }}
                data-testid={`text-due-count-${surah.number}`}
              >
                {dueCount} due
              </span>
            ) : (
              <span className="font-mono text-xs text-muted-foreground">
                {unlockedCount}/{surah.numberOfAyahs}
              </span>
            )}
          </>
        ) : (
          <span className="font-mono text-xs text-muted-foreground">not started</span>
        )}
      </div>
    </button>
  );
}
