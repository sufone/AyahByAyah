export type AyahStatus = "locked" | "learning" | "graduated";

export interface AyahProgress {
  status: AyahStatus;
  stage: number;        // 0 = new/forgot, 1 = learning, 2 = graduating, 3 = reviewing, 4 = mastery, 5+ = long-term
  easeFactor: number;   // Default 2.5, minimum 1.3, used for Stage 5+
  nextReviewDate: number | null; // UNIX timestamp ms
  lastIntervalMs: number; // Tracks previous interval for Stage 5+ calculation
}

export type SurahProgress = AyahProgress[];

// Stage → masking level (used by MaskedText)
export function stageMaskLevel(stage: number): number {
  if (stage <= 0) return 1;
  if (stage === 1) return 2;
  if (stage === 2) return 3;
  if (stage === 3) return 4;
  return 5; // stage 4+
}

// Stage → interval in ms
const STAGE_INTERVALS_MS: Record<number, number> = {
  0: 0,
  1: 10 * 60 * 1000,           // 10 minutes
  2: 12 * 60 * 60 * 1000,      // 12 hours
  3: 3 * 24 * 60 * 60 * 1000,  // 3 days
  4: 7 * 24 * 60 * 60 * 1000,  // 7 days
};

export function getIntervalMsForStage(stage: number, easeFactor: number, lastIntervalMs: number): number {
  if (stage in STAGE_INTERVALS_MS) return STAGE_INTERVALS_MS[stage];
  // Stage 5+: multiply previous interval by ease factor
  return Math.round(lastIntervalMs * easeFactor);
}

export function defaultAyahProgress(): AyahProgress {
  return {
    status: "locked",
    stage: 0,
    easeFactor: 2.5,
    nextReviewDate: null,
    lastIntervalMs: 0,
  };
}

function migrateAyahProgress(raw: Partial<AyahProgress> & Record<string, unknown>): AyahProgress {
  // Migrate from old level/interval-based format
  if ("stage" in raw) {
    return {
      status: (raw.status as AyahStatus) ?? "locked",
      stage: raw.stage ?? 0,
      easeFactor: raw.easeFactor ?? 2.5,
      nextReviewDate: raw.nextReviewDate ?? null,
      lastIntervalMs: raw.lastIntervalMs ?? 0,
    };
  }
  // Old format had level, interval
  const old = raw as { status?: string; level?: number; interval?: number; nextReviewDate?: number | null };
  const level = old.level ?? 1;
  const stage = Math.max(0, level - 1);
  return {
    status: (old.status as AyahStatus) ?? "locked",
    stage,
    easeFactor: 2.5,
    nextReviewDate: old.nextReviewDate ?? null,
    lastIntervalMs: STAGE_INTERVALS_MS[stage] ?? 0,
  };
}

export function getSurahProgress(surahNumber: number, totalAyahs: number): SurahProgress {
  const raw = localStorage.getItem(`progress_surah_${surahNumber}`);
  if (raw) {
    const parsed: AyahProgress[] = (JSON.parse(raw) as Partial<AyahProgress>[]).map(a =>
      migrateAyahProgress(a as Partial<AyahProgress> & Record<string, unknown>)
    );
    while (parsed.length < totalAyahs) parsed.push(defaultAyahProgress());
    return parsed.slice(0, totalAyahs);
  }

  // First time: unlock first ayah, due immediately
  const progress: SurahProgress = Array.from({ length: totalAyahs }, () => defaultAyahProgress());
  if (totalAyahs > 0) {
    progress[0].status = "learning";
    progress[0].stage = 0;
    progress[0].nextReviewDate = Date.now();
  }
  saveSurahProgress(surahNumber, progress);
  return progress;
}

export function saveSurahProgress(surahNumber: number, progress: SurahProgress): void {
  localStorage.setItem(`progress_surah_${surahNumber}`, JSON.stringify(progress));
}

/** Returns indices of ayahs that are currently due (nextReviewDate <= now, status = learning). */
export function getDueAyahs(progress: SurahProgress): number[] {
  const now = Date.now();
  return progress.reduce<number[]>((acc, a, i) => {
    if (a.status === "learning" && a.nextReviewDate !== null && a.nextReviewDate <= now) {
      acc.push(i);
    }
    return acc;
  }, []);
}

/** Returns the nearest upcoming review timestamp for learning items not yet due. */
export function getUpcomingReviewTime(progress: SurahProgress): number | null {
  const now = Date.now();
  const upcoming = progress
    .filter(a => a.status === "learning" && a.nextReviewDate !== null && a.nextReviewDate > now)
    .map(a => a.nextReviewDate as number);
  if (!upcoming.length) return null;
  return Math.min(...upcoming);
}

/** Apply a YES or NO grade. Returns updated progress. */
export function applyReview(
  progress: SurahProgress,
  ayahIndex: number,
  remembered: boolean
): SurahProgress {
  const updated = progress.map(a => ({ ...a }));
  const ayah = updated[ayahIndex];

  if (remembered) {
    const newStage = ayah.stage + 1;
    const intervalMs = getIntervalMsForStage(newStage, ayah.easeFactor, ayah.lastIntervalMs || STAGE_INTERVALS_MS[4]);
    ayah.stage = newStage;
    ayah.lastIntervalMs = intervalMs;
    ayah.nextReviewDate = Date.now() + intervalMs;
    ayah.status = "learning"; // stays learning — only mark graduated manually or at very high stages

    // Unlock next locked ayah when progressing past stage 1
    if (newStage >= 2) {
      const nextLocked = updated.findIndex((a, i) => i > ayahIndex && a.status === "locked");
      if (nextLocked !== -1 && updated[nextLocked].nextReviewDate === null) {
        updated[nextLocked].status = "learning";
        updated[nextLocked].stage = 0;
        updated[nextLocked].nextReviewDate = Date.now();
      }
    }
  } else {
    // Forgot: reset to stage 0, due immediately
    if (ayah.stage >= 5) {
      ayah.easeFactor = Math.max(1.3, ayah.easeFactor - 0.2);
    }
    ayah.stage = 0;
    ayah.lastIntervalMs = 0;
    ayah.nextReviewDate = Date.now();
    ayah.status = "learning";
  }

  return updated;
}

/** Unlock the next locked ayah and make it due immediately. */
export function unlockNextAyah(progress: SurahProgress): SurahProgress {
  const updated = progress.map(a => ({ ...a }));
  const nextLocked = updated.findIndex(a => a.status === "locked");
  if (nextLocked !== -1) {
    updated[nextLocked].status = "learning";
    updated[nextLocked].stage = 0;
    updated[nextLocked].nextReviewDate = Date.now();
  }
  return updated;
}

export function formatTimeUntil(ts: number): string {
  const diff = ts - Date.now();
  if (diff <= 0) return "now";
  const totalMinutes = Math.ceil(diff / (1000 * 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
