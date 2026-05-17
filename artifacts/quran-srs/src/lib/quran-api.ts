export interface Surah {
  number: number;
  name: string;
  englishName: string;
  englishNameTranslation: string;
  numberOfAyahs: number;
  revelationType: string;
}

export interface Ayah {
  number: number;
  text: string;
  numberInSurah: number;
}

export interface SurahDetail {
  number: number;
  name: string;
  englishName: string;
  englishNameTranslation: string;
  numberOfAyahs: number;
  revelationType: string;
  ayahs: Ayah[];
}

const SURAH_LIST_KEY = "quran_surah_list";
const SURAH_DETAIL_PREFIX = "quran_surah_detail_uthmani_v1_";

export async function fetchSurahList(): Promise<Surah[]> {
  const cached = localStorage.getItem(SURAH_LIST_KEY);
  if (cached) return JSON.parse(cached);

  const res = await fetch("https://api.alquran.cloud/v1/surah");
  if (!res.ok) throw new Error("Failed to fetch Surah list");
  const data = await res.json();
  const surahs: Surah[] = data.data;
  localStorage.setItem(SURAH_LIST_KEY, JSON.stringify(surahs));
  return surahs;
}

export async function fetchSurahDetail(surahNumber: number): Promise<SurahDetail> {
  const key = `${SURAH_DETAIL_PREFIX}${surahNumber}`;
  const cached = localStorage.getItem(key);
  if (cached) return JSON.parse(cached);

  const res = await fetch(`https://api.alquran.cloud/v1/surah/${surahNumber}/quran-uthmani`);
  if (!res.ok) throw new Error(`Failed to fetch Surah ${surahNumber}`);
  const data = await res.json();
  const detail: SurahDetail = data.data;
  localStorage.setItem(key, JSON.stringify(detail));
  return detail;
}
