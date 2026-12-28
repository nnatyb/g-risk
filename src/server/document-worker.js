// Makes one long document outside the thread that answers the browsers. See documents.js.
import { parentPort, workerData } from 'node:worker_threads';
import { useLibrary } from '../core/libraries.js';
import { makeDocument } from './documents.js';

try {
  for (const doc of workerData.knowledge) useLibrary(doc);
  parentPort.postMessage(await makeDocument(workerData.job));
} catch (e) {
  parentPort.postMessage({ error: e.message });
}
