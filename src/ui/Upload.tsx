import { useState } from 'preact/hooks';
import { DEMO_APRIL_GIFTS, DEMO_APRIL_STATEMENT, DEMO_APRIL_WIRE } from '../demo/bank';
import { DEMO_MARCH } from '../demo/fieldReports';
import { explain } from '../problem';
import { openFile, openText, type OpenedFile, type ReadWord } from '../import/openFile';

export function Upload({ onOpen, readWord, demo }: { onOpen: (file: OpenedFile) => void; readWord: ReadWord | undefined; demo: boolean }) {
  const [pasted, setPasted] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const open = async (opening: () => Promise<OpenedFile>) => {
    setProblem('');
    setBusy(true);
    try {
      onOpen(await opening());
    } catch (error) {
      setProblem(explain(error, 'Something went wrong while reading this file. Nothing was saved.'));
      setBusy(false);
    }
  };

  return (
    <>
      <p>Add a field report from Kenya, a bank statement or an XE confirmation. Or paste Keela’s campaign totals below. The app works out what each one is.</p>
      {problem && <p class="notice" role="alert">{problem}</p>}
      <label
        class={over ? 'card drop over' : 'card drop'}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer?.files[0];
          if (file) void open(() => openFile(file, readWord));
        }}
      >
        <strong>{busy ? 'Reading…' : demo ? 'Choose a PDF, or drop it here' : 'Choose a Word file or PDF, or drop it here'}</strong>
        <input
          type="file" accept=".pdf,.txt,.doc,.docx" disabled={busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file) void open(() => openFile(file, readWord));
          }}
        />
      </label>
      <section class="card">
        <h2><label for="paste">Or paste text</label></h2>
        <p class="muted">From Keela, copy the “Total Number of Campaigns” table, headings included. From a Word field report, select everything and copy.</p>
        <textarea id="paste" rows={8} value={pasted} onInput={(e) => setPasted(e.currentTarget.value)} />
        <div class="actions">
          <button class="primary" disabled={busy || !pasted.trim()} onClick={() => void open(() => openText(pasted))}>Read it</button>
        </div>
      </section>
      {demo && (
        <section class="card">
          <h2>Or try a made-up one</h2>
          <div class="actions">
            <button disabled={busy} onClick={() => void open(() => openText(DEMO_MARCH, 'Made-up March report'))}>Field report</button>
            <button disabled={busy} onClick={() => void open(() => openText(DEMO_APRIL_STATEMENT, 'Made-up April statement'))}>Bank statement</button>
            <button disabled={busy} onClick={() => void open(() => openText(DEMO_APRIL_WIRE, 'Made-up XE confirmation'))}>XE confirmation</button>
            <button disabled={busy} onClick={() => void open(() => openText(DEMO_APRIL_GIFTS, 'Made-up April gifts'))}>Keela totals</button>
          </div>
        </section>
      )}
      <p class="muted">{demo ? 'Files are read on this device. Nothing is sent anywhere.'
        : 'Files go only to your own Google Drive. Google reads Word files there, and the copy it makes is deleted straight after.'}</p>
    </>
  );
}
