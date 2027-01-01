// Prints the address of this installation on this computer, for the start scripts that open the browser.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSettings } from '../src/server/legacy.js';
import { homeOf } from '../src/server/startup.js';

const env = loadSettings(homeOf(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')));
const https = env.CYPHER_RISK_TLS_PFX || (env.CYPHER_RISK_TLS_CERT && env.CYPHER_RISK_TLS_KEY);
console.log(`${https ? 'https' : 'http'}://localhost:${env.CYPHER_RISK_PORT || env.PORT || 4380}`);
