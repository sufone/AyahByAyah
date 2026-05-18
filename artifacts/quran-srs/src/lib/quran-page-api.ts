export interface QpcWord {
  id: number;
  position: number;
  char_type_name: string; // "word" | "end" | "pause" | "sajdah" | "rubel"
  code_v1: string;
  line_number: number;
  v1_page: number;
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

const PAGE_CACHE_PREFIX = "qpc_page_v1_";
const AYAH_PAGE_PREFIX = "qpc_ayah_page_";

export async function fetchPageData(pageNumber: number): Promise<PageData> {
  const key = `${PAGE_CACHE_PREFIX}${pageNumber}`;
  const cached = localStorage.getItem(key);
  if (cached) {
    const parsed: PageData = JSON.parse(cached);
    // Re-derive lines in case cached data is from an old schema
    if (!parsed.lines) return buildAndCache(pageNumber, parsed.verses);
    return parsed;
  }

  const url = `https://api.quran.com/api/v4/verses/by_page/${pageNumber}?words=true&word_fields=code_v1,line_number,v1_page&per_page=50`;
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
      code_v1?: string;
      line_number?: number;
      v1_page?: number;
    }>;
  }> = data.verses ?? [];

  const verses: QpcVerse[] = rawVerses.map(v => ({
    id: v.verse_number,
    verse_number: v.verse_number,
    verse_key: v.verse_key,
    page_number: v.page_number ?? pageNumber,
    words: v.words
      .filter(w => w.code_v1)
      .map(w => ({
        id: w.id,
        position: w.position,
        char_type_name: w.char_type_name,
        code_v1: w.code_v1!,
        line_number: w.line_number ?? 1,
        v1_page: w.v1_page ?? pageNumber,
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

/** Load the QPC page font dynamically via the FontFace API. Returns the CSS font-family name. */
export async function loadPageFont(pageNumber: number): Promise<string> {
  const fontFamily = `qpc-page-${pageNumber}`;
  // Already registered?
  if (document.fonts.check(`1em "${fontFamily}"`)) return fontFamily;

  const padded = pageNumber.toString().padStart(3, "0");

  // Try multiple CDNs in order
  const candidates = [
    `https://fonts.qurancdn.com/fonts/qurancdn/QCF_P${padded}.ttf`,
    `https://cdn.jsdelivr.net/gh/alquran-cloud/quran-kfgqpc-font@main/fonts/QCF_P${padded}.ttf`,
    `https://cdn.jsdelivr.net/gh/islamic-network/cdn@master/info/fonts/quran-font/QCF_P${padded}.ttf`,
  ];

  let lastError: unknown;
  for (const url of candidates) {
    try {
      const face = new FontFace(fontFamily, `url(${url})`);
      const loaded = await face.load();
      document.fonts.add(loaded);
      return fontFamily;
    } catch (err) {
      lastError = err;
      // try next candidate
    }
  }

  console.error(`QPC font failed for page ${pageNumber}:`, lastError);
  throw lastError;
}
