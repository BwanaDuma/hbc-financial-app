// Rebuilds rows from a PDF. Its text arrives in scrambled order, so position is what counts.
export interface PdfItem { str: string; /** [_, _, _, _, x, y] */ transform: number[]; width: number; height: number }

export function rowsFromItems(items: PdfItem[]): string[] {
  const placed = items
    .filter((i) => i.str.trim())
    .map((i) => ({ text: i.str, x: i.transform[4]!, y: i.transform[5]!, width: i.width, size: i.height || Math.abs(i.transform[3]!) || 10 }))
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: (typeof placed)[] = [];
  for (const item of placed) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0]!.y - item.y) < Math.min(row[0]!.size, item.size) * 0.5) row.push(item);
    else rows.push([item]);
  }

  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let text = '';
    let end: number | null = null;
    let last: (typeof placed)[number] | undefined;
    for (const item of row) {
      // Bold is sometimes drawn by printing the same words again in the same place.
      if (last && last.text === item.text && Math.abs(last.x - item.x) < 1.5) continue;
      const gap = end === null ? 0 : item.x - end;
      if (gap > item.size * 1.2) text = `${text.trimEnd()}   `;
      else if (gap > item.size * 0.15 && !text.endsWith(' ')) text += ' ';
      text += item.text;
      end = item.x + item.width;
      last = item;
    }
    return text.trimEnd();
  });
}

export async function pdfToText(data: Uint8Array): Promise<string> {
  // Loaded only when a PDF is opened: it is much bigger than the rest of the app.
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data, disableFontFace: true, useSystemFonts: false });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      pages.push(...rowsFromItems(items.filter((i) => 'str' in i)));
    }
    return pages.join('\n');
  } finally {
    await task.destroy();
  }
}
