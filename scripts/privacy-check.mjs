// Fails if private files, or real figures and names, could reach the public site.
//   Everywhere:  no private-type files in any commit, outside tests/fixtures/synthetic/.
//   Locally:     also searches every commit, the working files and dist/ for figures found in
//                private/TEST-DATA.md and words listed in private/denylist.txt (one per line).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30 });
const problems = new Set();

const isPrivateFile = (path) =>
  !path.startsWith('tests/fixtures/synthetic/') &&
  (/(^|\/)private\//.test(path) || /\.(pdf|docx?|csv|xlsx?)$/i.test(path) || /(^|\/)\.env[^/]*$/.test(path));

const working = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter((f) => f && existsSync(f));
const everCommitted = git('log', '--all', '-z', '--name-only', '--format=').split('\0').map((f) => f.trim()).filter(Boolean);
for (const path of new Set([...working, ...everCommitted])) {
  if (isPrivateFile(path)) problems.add(`private-type file: ${path}`);
}

// Figures the public design already needs.
const PUBLIC_FIGURES = new Set(['1740', '4500']);

const terms = [];
if (existsSync('private/TEST-DATA.md')) {
  const text = readFileSync('private/TEST-DATA.md', 'utf8');
  const figures = new Set(
    (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
      .map((n) => n.replaceAll(',', '').replace(/\.00$/, ''))
      .filter((n) => !PUBLIC_FIGURES.has(n))
      // Short or very round numbers turn up by chance and identify nothing.
      .filter((n) => n.replace('.', '').replace(/0+$/, '').length >= 4 && !/^(19|20)\d\d$/.test(n)),
  );
  for (const n of figures) {
    const [whole, fraction] = n.split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+$)/g, '[,_]?');
    terms.push(new RegExp(`(?<![\\d.])${grouped}${fraction ? `\\.?${fraction}` : ''}(?!\\d)`));
  }
}
if (existsSync('private/denylist.txt')) {
  for (const line of readFileSync('private/denylist.txt', 'utf8').split('\n')) {
    const word = line.trim();
    if (word && !word.startsWith('#')) terms.push(new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
  }
}

const search = (where, text) => {
  for (const term of terms) {
    const hit = term.exec(text);
    if (hit) problems.add(`private value "${hit[0]}" in ${where}`);
  }
};
// Lock files are full of hashes and hold nothing we wrote.
const LOCK = 'package-lock.json';
if (terms.length) {
  for (const path of working) if (path !== LOCK) search(path, readFileSync(path, 'utf8'));
  for (const commit of git('rev-list', '--all').split('\n').filter(Boolean)) {
    const added = git('show', '--format=%B', '--unified=0', '--no-color', commit, '--', '.', `:!${LOCK}`);
    const text = added.split('\n').filter((line) => !/^(index |@@ )/.test(line)).join('\n');
    search(`commit ${commit.slice(0, 8)}`, text);
  }
  // The PDF library is full of number tables. Skip it only if it is exactly the published file.
  const library = 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs';
  const published = existsSync(library) ? readFileSync(library, 'utf8') : null;
  if (existsSync('dist')) {
    for (const entry of readdirSync('dist', { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) {
        const path = `${entry.parentPath}/${entry.name}`;
        const text = readFileSync(path, 'utf8');
        if (text !== published) search(path, text);
      }
    }
  }
}

if (problems.size) {
  console.error('Privacy check FAILED:\n' + [...problems].map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}
console.log(
  terms.length
    ? `Privacy check passed: no private files, and none of ${terms.length} private values found.`
    : 'Privacy check passed: no private files. (private/ is not here, so values were not searched.)',
);
