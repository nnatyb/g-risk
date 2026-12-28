// Reads the library packs: those that come with CYPHER-Risk (libraries/) and the organization's own (libraries folder
// of the data folder). A pack with a mistake is left out, with the reason in the log and on the System page.
import fs from 'node:fs';
import path from 'node:path';
import { useLibrary, validateLibrary } from '../core/libraries.js';

const MAX_SIZE = 10_000_000;

export function loadLibraries(root, dataDir) {
  const problems = [];
  const docs = [];
  for (const [dir, own] of [[path.join(root, 'libraries'), false], [path.join(dataDir, 'libraries'), true]]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const file = path.join(dir, f);
      const say = (msg) => {
        problems.push({ file: f, msg });
        console.warn(`  ! Library ${f}: ${msg}`);
      };
      try {
        if (fs.statSync(file).size > MAX_SIZE) {
          say('larger than 10 MB, not loaded');
          continue;
        }
        const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
        const errors = validateLibrary(doc);
        if (errors.length) {
          say(errors.slice(0, 3).map((e) => `${e.path}: ${e.msg}`).join('; ') + (errors.length > 3 ? ` (+${errors.length - 3})` : ''));
          continue;
        }
        const skipped = useLibrary(doc, { own });
        if (skipped.length) say(`already used, left out: ${skipped.slice(0, 5).join(', ')}`);
        docs.push({ own, doc });
      } catch (e) {
        say(e.message);
      }
    }
  }
  // The browser needs the packs that add knowledge; frameworks travel with the registers that use them.
  const knowledge = docs.map((d) => d.doc).filter((d) => d.scenarios?.length || d.controls?.length || d.weaknesses?.length).map(({ frameworks, ...d }) => d);
  return { problems, knowledge };
}
