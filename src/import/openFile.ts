import { pdfToText } from './pdfText';

export interface OpenedFile { name: string; sha256: string; text: string }

/** A problem to show the treasurer in plain words. */
export class FileProblem extends Error {}

export async function sha256(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function openText(text: string, name = 'Pasted text'): Promise<OpenedFile> {
  // Spacing at line ends changes from one copy to the next, so it doesn't count as a different report.
  const same = text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
  return { name, text, sha256: await sha256(new TextEncoder().encode(same)) };
}

export async function openFile(file: File): Promise<OpenedFile> {
  const data = new Uint8Array(await file.arrayBuffer());
  const starts = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46)) {
    const hash = await sha256(data);
    let text: string;
    try {
      text = await pdfToText(data);
    } catch {
      throw new FileProblem('This PDF couldn’t be read. It may be damaged or locked with a password.');
    }
    if (!text.trim()) throw new FileProblem('This PDF is a picture of a page, so there are no words to read. Paste the text instead.');
    return { name: file.name, sha256: hash, text };
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0) || starts(0x50, 0x4b, 0x03, 0x04)) {
    throw new FileProblem('Word files can’t be opened here until Google Drive is connected. For now, open it in Word, select everything, copy it, and paste it below.');
  }
  if (/\.txt$/i.test(file.name) || file.type === 'text/plain') return openText(new TextDecoder().decode(data), file.name);
  throw new FileProblem('This kind of file can’t be read yet. Use a PDF, or paste the text below.');
}
