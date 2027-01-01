import { useState } from 'preact/hooks';
import { DEMO_MARCH } from '../demo/fieldReports';
import { FileProblem, openFile, openText, type OpenedFile } from '../import/openFile';

export function Upload({ onOpen }: { onOpen: (file: OpenedFile) => void }) {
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
      if (!(error instanceof FileProblem)) console.error(error);
      setProblem(error instanceof FileProblem ? error.message : 'Something went wrong while reading this file. Nothing was saved.');
      setBusy(false);
    }
  };

  return (
    <>
      <p>The app reads field reports from Kenya so far. Statements, XE and Keela come later.</p>
      {problem && <p class="notice" role="alert">{problem}</p>}
      <label
        class={over ? 'card drop over' : 'card drop'}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer?.files[0];
          if (file) void open(() => openFile(file));
        }}
      >
        <strong>{busy ? 'Reading…' : 'Choose a PDF, or drop it here'}</strong>
        <input
          type="file" accept=".pdf,.txt,.doc,.docx" disabled={busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (file) void open(() => openFile(file));
          }}
        />
      </label>
      <section class="card">
        <h2><label for="paste">Or paste the report’s text</label></h2>
        <p class="muted">From a Word file: select everything, copy, then paste here.</p>
        <textarea id="paste" rows={8} value={pasted} onInput={(e) => setPasted(e.currentTarget.value)} />
        <div class="actions">
          <button class="primary" disabled={busy || !pasted.trim()} onClick={() => void open(() => openText(pasted))}>Read it</button>
          <button disabled={busy} onClick={() => void open(() => openText(DEMO_MARCH, 'Made-up March report'))}>Try a made-up report</button>
        </div>
      </section>
      <p class="muted">Files are read on this device. Nothing is sent anywhere.</p>
    </>
  );
}
