export type AyahStatus = "locked" | "learning" | "graduated";

export interface AyahProgress {
  status: AyahStatus;
  level: number;       // 1–6
  interval: number;    // days until next review
  nextReviewDate: number | null; // timestamp ms
}

export type SurahProgress = AyahProgress[];

export interface UserProgress {
  [surahNumber: string]: SurahProgress;
}

const INTERVALS: Record<number, number> = {
  1: 1,
  2: 3,
  3: 7,
  4: 14,
  5: 21,
  6: 30,
};

const MAX_LEVEL = 6;
const MIN_LEVEL = 1;

export function defaultAyahProgress(): AyahProgress {
  return { status: "locked", level: 1, interval: 0, nextReviewDate: null };
}

export function getSurahProgress(surahNumber: number, totalAyahs: number): SurahProgress {
  const raw = localStorage.getItem(`progress_surah_${surahNumber}`);
  if (raw) {
    const parsed: SurahProgress = JSON.parse(raw);
    // Ensure it matches current total
    while (parsed.length < totalAyahs) {
      parsed.push(defaultAyahProgress());
    }
    return parsed.slice(0, totalAyahs);
  }
  // First time: unlock first ayah
  const progress: SurahProgress = Array.from({ length: totalAyahs }, () => defaultAyahProgress());
  if (totalAyahs > 0) {
    progress[0].status = "learning";
    progress[0].level = 1;
    progress[0].interval = 1;
    progress[0].nextReviewDate = Date.now(); // due now
  }
  saveSurahProgress(surahNumber, progress);
  return progress;
}

export function saveSurahProgress(surahNumber: number, progress: SurahProgress): void {
  localStorage.setItem(`progress_surah_${surahNumber}`, JSON.stringify(progress));
}

export function getDueAyahs(progress: SurahProgress): number[] {
  const now = Date.now();
  return progress
    .map((a, i) => ({ ...a, i }))
    .filter(a => a.status === "learning" && a.nextReviewDate !== null && a.nextReviewDate <= now)
    .map(a => a.i);
}

export function getNextSession(progress: SurahProgress): number[] {
  const due = getDueAyahs(progress);
  if (due.length > 0) return due;

  // No due lines — unlock next locked
  const nextLocked = progress.findIndex(a => a.status === "locked");
  if (nextLocked !== -1) {
    return [nextLocked];
  }
  return [];
}

export function applyReview(
  progress: SurahProgress,
  ayahIndex: number,
  remembered: boolean
): SurahProgress {
  const updated = [...progress.map(a => ({ ...a }))];
  const ayah = updated[ayahIndex];

  if (remembered) {
    const newLevel = Math.min(ayah.level + 1, MAX_LEVEL);
    const newInterval = INTERVALS[newLevel] ?? 30;
    const nextDate = Date.now() + newInterval * 24 * 60 * 60 * 1000;
    ayah.level = newLevel;
    ayah.interval = newInterval;
    ayah.nextReviewDate = nextDate;
    ayah.status = newLevel >= MAX_LEVEL ? "graduated" : "learning";

    // Unlock next locked ayah if this was newly unlocked
    const nextLocked = updated.findIndex((a, i) => i > ayahIndex && a.status === "locked");
    if (nextLocked !== -1 && ayah.level >= 2) {
      updated[nextLocked].status = "learning";
      updated[nextLocked].level = 1;
      updated[nextLocked].interval = 1;
      updated[nextLocked].nextReviewDate = Date.now();
    }
  } else {
    const newLevel = Math.max(ayah.level - 1, MIN_LEVEL);
    ayah.level = newLevel;
    ayah.interval = 1;
    ayah.nextReviewDate = Date.now() + 24 * 60 * 60 * 1000;
    ayah.status = "learning";
  }

  return updated;
}

export function unlockNextAyah(progress: SurahProgress): SurahProgress {
  const updated = [...progress.map(a => ({ ...a }))];
  const nextLocked = updated.findIndex(a => a.status === "locked");
  if (nextLocked !== -1) {
    updated[nextLocked].status = "learning";
    updated[nextLocked].level = 1;
    updated[nextLocked].interval = 1;
    updated[nextLocked].nextReviewDate = Date.now();
  }
  return updated;
}

export function getNextReviewTime(progress: SurahProgress): number | null {
  const now = Date.now();
  const futureDates = progress
    .filter(a => a.status === "learning" && a.nextReviewDate !== null && a.nextReviewDate > now)
    .map(a => a.nextReviewDate as number);
  if (futureDates.length === 0) return null;
  return Math.min(...futureDates);
}

export function formatTimeUntil(ts: number): string {
  const diff = ts - Date.now();
  if (diff <= 0) return "now";
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** Mask Arabic words based on level.
 * Level 1: fully visible
 * Level 2: last 30% masked
 * Level 3: last 60% masked
 * Level 4: last 90% masked
 * Level 5: only first word visible (rest masked)
 * Level 6: all words shown as line placeholders
 */
export function getMaskConfig(level: number): { maskFraction: number; hideAll: boolean } {
  switch (level) {
    case 1: return { maskFraction: 0, hideAll: false };
    case 2: return { maskFraction: 0.30, hideAll: false };
    case 3: return { maskFraction: 0.60, hideAll: false };
    case 4: return { maskFraction: 0.90, hideAll: false };
    case 5: return { maskFraction: 1, hideAll: false }; // first word only
    case 6: return { maskFraction: 1, hideAll: true };
    default: return { maskFraction: 0, hideAll: false };
  }
}
