import { Problem } from '../problem';
import { pdfToText } from './pdfText';

export interface OpenedFile { name: string; sha256: string; text: string; /** The document itself, to keep in Drive. */ original: Blob }

/** Turns a Word file into text. Needs Google Drive, so the demo has none. */
export type ReadWord = (file: Blob, name: string) => Promise<string>;

export async function sha256(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function openText(text: string, name = 'Pasted text'): Promise<OpenedFile> {
  // Spacing at line ends changes from one copy to the next, so it doesn't count as a different report.
  const same = text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
  return { name, text, sha256: await sha256(new TextEncoder().encode(same)), original: new Blob([text], { type: 'text/plain' }) };
}

export async function openFile(file: File, readWord?: ReadWord): Promise<OpenedFile> {
  const data = new Uint8Array(await file.arrayBuffer());
  // pdf.js takes over the bytes it is given, so it gets its own copy.
  const starts = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46)) {
    const hash = await sha256(data);
    let text: string;
    try {
      text = await pdfToText(data.slice());
    } catch {
      throw new Problem('This PDF couldn’t be read. It may be damaged or locked with a password.');
    }
    if (!text.trim()) throw new Problem('This PDF is a picture of a page, so there are no words to read. Paste the text instead.');
    return { name: file.name, sha256: hash, text, original: new Blob([data], { type: 'application/pdf' }) };
  }
  const oldWord = starts(0xd0, 0xcf, 0x11, 0xe0) && !/\.(xls|ppt)$/i.test(file.name);
  const newWord = starts(0x50, 0x4b, 0x03, 0x04) && /\.docx$/i.test(file.name);
  if (oldWord || newWord) {
    if (!readWord) throw new Problem('Word files need Google Drive, so the demo can’t open them. Open it in Word, select everything, copy it, and paste it below.');
    const type = oldWord ? 'application/msword' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const original = new Blob([data], { type });
    return { name: file.name, sha256: await sha256(data), text: await readWord(original, file.name), original };
  }
  if (/\.txt$/i.test(file.name) || file.type === 'text/plain') return openText(new TextDecoder().decode(data), file.name);
  if (/\.(csv|xlsx?)$/i.test(file.name)) throw new Problem('The app doesn’t need the full Keela export, with everyone’s details in it. Paste the campaign totals below instead.');
  throw new Problem('This kind of file can’t be read. Use a PDF, or paste the text below.');
}
