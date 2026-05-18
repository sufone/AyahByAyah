export interface QpcWord {
  id: number;
  position: number;
  char_type_name: string; // "word" | "end" | "pause" | "sajdah" | "rubel"
  text_uthmani: string;
  line_number: number;
  verse_key: string; // e.g. "1:1" — annotated during processing
}

export interface QpcVerse {
  id: number;
  verse_number: number;
  verse_key: string;
  page_number: number;
  words: QpcWord[];
}

export interface PageData {
  pageNumber: number;
  verses: QpcVerse[];
  /** Words grouped by 1-based line_number index */
  lines: QpcWord[][];
}

const PAGE_CACHE_PREFIX = "qpc_page_v3_";
const AYAH_PAGE_PREFIX = "qpc_ayah_page_";

export async function fetchPageData(pageNumber: number): Promise<PageData> {
  const key = `${PAGE_CACHE_PREFIX}${pageNumber}`;
  const cached = localStorage.getItem(key);
  if (cached) {
    const parsed: PageData = JSON.parse(cached);
    if (!parsed.lines) return buildAndCache(pageNumber, parsed.verses);
    return parsed;
  }

  const url = `https://api.quran.com/api/v4/verses/by_page/${pageNumber}?words=true&word_fields=text_uthmani,line_number&per_page=50`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Failed to fetch page ${pageNumber} (${res.status})`);
  const data = await res.json();

  const rawVerses: Array<{
    verse_number: number;
    verse_key: string;
    page_number: number;
    words: Array<{
      id: number;
      position: number;
      char_type_name: string;
      text_uthmani?: string;
      line_number?: number;
    }>;
  }> = data.verses ?? [];

  const verses: QpcVerse[] = rawVerses.map(v => ({
    id: v.verse_number,
    verse_number: v.verse_number,
    verse_key: v.verse_key,
    page_number: v.page_number ?? pageNumber,
    words: v.words
      .filter(w => w.text_uthmani)
      .map(w => ({
        id: w.id,
        position: w.position,
        char_type_name: w.char_type_name,
        text_uthmani: w.text_uthmani!,
        line_number: w.line_number ?? 1,
        verse_key: v.verse_key,
      })),
  }));

  return buildAndCache(pageNumber, verses);
}

function buildAndCache(pageNumber: number, verses: QpcVerse[]): PageData {
  const lineMap: Record<number, QpcWord[]> = {};
  for (const verse of verses) {
    for (const word of verse.words) {
      if (!lineMap[word.line_number]) lineMap[word.line_number] = [];
      lineMap[word.line_number].push(word);
    }
  }

  const lineNumbers = Object.keys(lineMap).map(Number);
  const maxLine = lineNumbers.length > 0 ? Math.max(...lineNumbers) : 0;
  const lines: QpcWord[][] = Array.from({ length: maxLine }, (_, i) => lineMap[i + 1] ?? []);

  const pageData: PageData = { pageNumber, verses, lines };
  localStorage.setItem(`${PAGE_CACHE_PREFIX}${pageNumber}`, JSON.stringify(pageData));
  return pageData;
}

/** Fetch the Mushaf page number for a given surah:ayah. */
export async function fetchAyahPage(surahNumber: number, ayahNumber: number): Promise<number> {
  const key = `${AYAH_PAGE_PREFIX}${surahNumber}_${ayahNumber}`;
  const cached = localStorage.getItem(key);
  if (cached) return parseInt(cached, 10);

  const url = `https://api.quran.com/api/v4/verses/by_key/${surahNumber}:${ayahNumber}?words=false&fields=page_number`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Failed to fetch ayah ${surahNumber}:${ayahNumber}`);
  const data = await res.json();
  const page: number = data.verse?.page_number ?? 1;
  localStorage.setItem(key, page.toString());
  return page;
}
