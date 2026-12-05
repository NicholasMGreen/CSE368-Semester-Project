// Finds where each reviewed resume line sits on a rendered PDF page.
//
// The backend reviews lines of text it extracted from the PDF. To highlight them
// on the real page we need their boxes, which only pdf.js knows. Both sides see
// the same characters but split differently (pdf.js splits into text runs, the
// backend into lines, and either may wrap), so matching is done on one long
// string of letters and digits per page, ignoring spaces, bullets and case.

export interface PositionedItem {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface HighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

// Lines shorter than this are too likely to match somewhere they don't belong
// ("Python" appears in a dozen places).
const MIN_MATCH_CHARS = 8;

/** Put text items into reading order: top to bottom, then left to right. */
export function readingOrder(items: PositionedItem[]): PositionedItem[] {
  const sorted = [...items].sort((a, b) => a.top - b.top || a.left - b.left);
  const rows: PositionedItem[][] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    // Same row if the vertical centres are within half a line of each other.
    if (row && Math.abs(row[0].top + row[0].height / 2 - (item.top + item.height / 2)) < item.height / 2) {
      row.push(item);
    } else {
      rows.push([item]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.left - b.left));
}

/** Merge item boxes that share a row into one rectangle per row. */
function rowRects(items: PositionedItem[]): HighlightRect[] {
  const rects: HighlightRect[] = [];
  for (const item of items) {
    const last = rects[rects.length - 1];
    const sameRow = last && Math.abs(last.top - item.top) < item.height / 2;
    if (sameRow) {
      const right = Math.max(last.left + last.width, item.left + item.width);
      last.left = Math.min(last.left, item.left);
      last.width = right - last.left;
      last.top = Math.min(last.top, item.top);
      last.height = Math.max(last.height, item.height);
    } else {
      rects.push({ ...item });
    }
  }
  return rects;
}

/**
 * Locate each line on one page.
 *
 * Returns line id -> rectangles (one per row the line covers). Lines are
 * searched in order from where the previous match ended, so a phrase that
 * repeats on the page lands on the right occurrence; if that fails, the whole
 * page is searched.
 */
export function locateLines(
  items: PositionedItem[],
  lines: { id: number; text: string }[],
): Map<number, HighlightRect[]> {
  const ordered = readingOrder(items.filter((item) => normalize(item.text)));

  // One string for the page, plus which item each character came from.
  let pageText = '';
  const owner: number[] = [];
  ordered.forEach((item, index) => {
    const chars = normalize(item.text);
    pageText += chars;
    for (let i = 0; i < chars.length; i += 1) owner.push(index);
  });

  const found = new Map<number, HighlightRect[]>();
  let cursor = 0;
  for (const line of lines) {
    const needle = normalize(line.text);
    if (needle.length < MIN_MATCH_CHARS) continue;

    let start = pageText.indexOf(needle, cursor);
    if (start === -1) start = pageText.indexOf(needle);
    if (start === -1) continue;

    const end = start + needle.length;
    cursor = end;
    const itemIndexes = [...new Set(owner.slice(start, end))];
    found.set(line.id, rowRects(itemIndexes.map((index) => ordered[index])));
  }
  return found;
}
