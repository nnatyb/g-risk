// What happens when CYPHER-Risk cannot start: each cause has a code, an exit code for the service that runs it, and
// a message in English and French that says what happened, whether the data is safe, and what to do.
// The last problem is also kept in "last-problem.json" next to the settings, for the "Open CYPHER-Risk" shortcut and
// the support file, because nobody sees the console of a service.
import fs from 'node:fs';
import path from 'node:path';

/** The folder of the settings, data and certificates: the program's own, or CYPHER_RISK_HOME in an installed copy. */
export const homeOf = (root, env = process.env) => (env.CYPHER_RISK_HOME ? path.resolve(env.CYPHER_RISK_HOME) : root);

const SAFE = { en: 'Your data is safe: nothing was changed.', fr: 'Vos données sont intactes : rien n’a été modifié.' };

// exit: the exit code. again: true when trying again later can help (the service restarts it a few times).
export const PROBLEMS = {
  unexpected: {
    code: 'CR-901', exit: 70, again: true,
    en: ['CYPHER-Risk stopped because of an unexpected error: {detail}', SAFE.en, 'It is started again by itself. If this comes back, create a support file and report the problem.'],
    fr: ['CYPHER-Risk s’est arrêté à cause d’une erreur inattendue : {detail}', SAFE.fr, 'Il redémarre de lui-même. Si l’erreur revient, créez un fichier d’assistance et signalez le problème.'],
  },
  portUsed: {
    code: 'CR-101', exit: 71, again: true,
    en: ['Port {port} is already in use, perhaps by another copy of CYPHER-Risk or a web server.', SAFE.en, 'Stop the other program, or set CYPHER_RISK_PORT to another number in {settings}, then start CYPHER-Risk again.'],
    fr: ['Le port {port} est déjà utilisé, peut-être par une autre copie de CYPHER-Risk ou un serveur web.', SAFE.fr, 'Arrêtez l’autre programme, ou donnez un autre numéro à CYPHER_RISK_PORT dans {settings}, puis redémarrez CYPHER-Risk.'],
  },
  portDenied: {
    code: 'CR-102', exit: 72,
    en: ['This account may not use port {port}.', SAFE.en, 'Ports below 1024 need extra rights on Linux and macOS: see "Troubleshooting" in docs/DEPLOYMENT.md, or use a port such as 4380.'],
    fr: ['Ce compte n’a pas le droit d’utiliser le port {port}.', SAFE.fr, 'Sous Linux et macOS, les ports inférieurs à 1024 demandent des droits particuliers : voir « Dépannage » dans docs/fr/DEPLOYMENT.md, ou prenez un port comme 4380.'],
  },
  address: {
    code: 'CR-103', exit: 73, again: true,
    en: ['This computer has no network address {host}.', SAFE.en, 'Set CYPHER_RISK_HOST to 0.0.0.0 (all addresses) or 127.0.0.1 (this computer only) in {settings}.'],
    fr: ['Cet ordinateur n’a pas l’adresse réseau {host}.', SAFE.fr, 'Dans {settings}, donnez à CYPHER_RISK_HOST la valeur 0.0.0.0 (toutes les adresses) ou 127.0.0.1 (cet ordinateur seulement).'],
  },
  dataDenied: {
    code: 'CR-201', exit: 74,
    en: ['CYPHER-Risk may not write in its data folder {dataDir}.', SAFE.en, 'Give the account that runs CYPHER-Risk the right to change this folder, or run the installer again and choose Repair.'],
    fr: ['CYPHER-Risk n’a pas le droit d’écrire dans son dossier de données {dataDir}.', SAFE.fr, 'Donnez au compte qui exécute CYPHER-Risk le droit de modifier ce dossier, ou relancez l’installation et choisissez Réparer.'],
  },
  dataDamaged: {
    code: 'CR-202', exit: 75,
    en: ['The database {database} is damaged and cannot be opened: {detail}', 'Nothing was deleted, and the daily copies are in {backups}.', 'Go back to a daily copy: see "Backups" in docs/DEPLOYMENT.md. Keep the damaged file until everything works again.'],
    fr: ['La base de données {database} est endommagée et ne peut pas être ouverte : {detail}', 'Rien n’a été supprimé, et les copies quotidiennes sont dans {backups}.', 'Revenez à une copie quotidienne : voir « Sauvegardes » dans docs/fr/DEPLOYMENT.md. Gardez le fichier endommagé jusqu’à ce que tout fonctionne.'],
  },
  dataLocked: {
    code: 'CR-203', exit: 76, again: true,
    en: ['Another program is using the database {database}: {detail}', SAFE.en, 'Stop the other copy of CYPHER-Risk, or the backup or antivirus program that holds the file, then start CYPHER-Risk again.'],
    fr: ['Un autre programme utilise la base de données {database} : {detail}', SAFE.fr, 'Arrêtez l’autre copie de CYPHER-Risk, ou le logiciel de sauvegarde ou l’antivirus qui retient le fichier, puis redémarrez CYPHER-Risk.'],
  },
  diskFull: {
    code: 'CR-204', exit: 77, again: true, // space comes back without anyone touching CYPHER-Risk
    en: ['The disk of the data folder {dataDir} is full.', 'What was already saved is safe.', 'Free at least 200 MB on this disk, then start CYPHER-Risk again.'],
    fr: ['Le disque du dossier de données {dataDir} est plein.', 'Ce qui était déjà enregistré est intact.', 'Libérez au moins 200 Mo sur ce disque, puis redémarrez CYPHER-Risk.'],
  },
  dataNewer: {
    code: 'CR-205', exit: 78,
    en: ['The data was last used by a newer version of CYPHER-Risk (data format {found}; this version reads up to {known}).', SAFE.en, 'Install the newer version again. To stay on this version, go back to the backup made before the update.'],
    fr: ['Les données ont été utilisées par une version plus récente de CYPHER-Risk (format {found} ; cette version lit jusqu’au format {known}).', SAFE.fr, 'Réinstallez la version la plus récente. Pour rester sur cette version, revenez à la sauvegarde faite avant la mise à jour.'],
  },
  certMissing: {
    code: 'CR-301', exit: 81,
    en: ['CYPHER-Risk cannot read the HTTPS certificate or key {file}: {detail}', SAFE.en, 'Check CYPHER_RISK_TLS_CERT and CYPHER_RISK_TLS_KEY (or CYPHER_RISK_TLS_PFX) in {settings}, or run the setup again.'],
    fr: ['CYPHER-Risk ne peut pas lire le certificat ou la clé HTTPS {file} : {detail}', SAFE.fr, 'Vérifiez CYPHER_RISK_TLS_CERT et CYPHER_RISK_TLS_KEY (ou CYPHER_RISK_TLS_PFX) dans {settings}, ou relancez la configuration.'],
  },
  certInvalid: {
    code: 'CR-302', exit: 82,
    en: ['The HTTPS certificate and private key cannot be used together: {detail}', SAFE.en, 'Use the key that was made with this certificate, in PEM format, or correct the password of the .pfx file in {settings}.'],
    fr: ['Le certificat HTTPS et la clé privée ne peuvent pas être utilisés ensemble : {detail}', SAFE.fr, 'Utilisez la clé créée avec ce certificat, au format PEM, ou corrigez le mot de passe du fichier .pfx dans {settings}.'],
  },
  certExpired: {
    code: 'CR-303', exit: 0,
    en: ['The HTTPS certificate expired on {date}: browsers warn people before they can open CYPHER-Risk.', 'CYPHER-Risk keeps running, and your data is safe.', 'Replace the certificate, or run the setup again to make a new temporary one.'],
    fr: ['Le certificat HTTPS a expiré le {date} : les navigateurs affichent un avertissement avant d’ouvrir CYPHER-Risk.', 'CYPHER-Risk continue de fonctionner, et vos données sont intactes.', 'Remplacez le certificat, ou relancez la configuration pour en créer un nouveau, temporaire.'],
  },
  runtime: {
    code: 'CR-401', exit: 83,
    en: ['CYPHER-Risk needs Node.js 22.13 or newer (this computer has {found}).', SAFE.en, 'Use the CYPHER-Risk installer, which contains the right version, or install the "LTS" version from https://nodejs.org.'],
    fr: ['CYPHER-Risk a besoin de Node.js 22.13 ou plus récent (cet ordinateur a la version {found}).', SAFE.fr, 'Utilisez l’installateur de CYPHER-Risk, qui contient la bonne version, ou installez la version « LTS » depuis https://nodejs.org.'],
  },
  settings: {
    code: 'CR-402', exit: 84,
    en: ['A setting is not valid: {detail}', SAFE.en, 'Correct it in {settings}, then start CYPHER-Risk again.'],
    fr: ['Un paramètre n’est pas valide : {detail}', SAFE.fr, 'Corrigez-le dans {settings}, puis redémarrez CYPHER-Risk.'],
  },
};

/** An error that already knows which problem it is. */
export class StartProblem extends Error {
  constructor(id, values = {}) {
    super(PROBLEMS[id].en[0].replace(/\{(\w+)\}/g, (_, k) => values[k] ?? ''));
    this.problem = id;
    this.values = values;
  }
}

/** The problem behind an error of the file system or of SQLite. */
export function problemOf(e) {
  if (e.problem) return e.problem;
  const text = `${e.code ?? ''} ${e.errstr ?? ''} ${e.message}`;
  if (/ENOSPC|EDQUOT|database or disk is full/i.test(text)) return 'diskFull';
  if (/EACCES|EPERM|EROFS|readonly database|unable to open database/i.test(text)) return 'dataDenied';
  if (/malformed|not a database|disk image|disk I\/O/i.test(text)) return 'dataDamaged';
  if (/locked|busy|still using|EBUSY/i.test(text)) return 'dataLocked';
  return 'unexpected';
}

/** Language of the computer: what the person reads outside the application. */
export function systemLang(env = process.env) {
  const asked = env.CYPHER_RISK_LANG || env.LC_ALL || env.LC_MESSAGES || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale;
  return /^fr/i.test(asked) ? 'fr' : 'en';
}

/** @returns {{ code, what, data, fix }} the message of a problem in one language */
export function explain(id, values = {}, lang = 'en') {
  const [what, data, fix] = PROBLEMS[id][lang].map((s) => s.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? '?')));
  return { code: PROBLEMS[id].code, what, data, fix };
}

const problemFile = (home) => path.join(home, 'last-problem.json');

export function report(id, values, { home, print = console.error, env } = {}) {
  const m = explain(id, values, systemLang(env));
  print(`\n  ${m.what}\n  ${m.data}\n  ${m.fix}\n  (${m.code})\n`);
  // The data folder too: in an installed copy the service may only write there.
  for (const dir of [values.dataDir, home].filter(Boolean)) {
    try {
      fs.writeFileSync(problemFile(dir), JSON.stringify({ at: new Date().toISOString(), id, code: m.code, en: explain(id, values, 'en'), fr: explain(id, values, 'fr') }, null, 1));
      return m;
    } catch {
      /* a full or protected disk: the message was printed */
    }
  }
  return m;
}

/** Forgets the last problem, once the server runs. */
export function clearProblem(...dirs) {
  for (const d of dirs) {
    try {
      fs.rmSync(problemFile(d), { force: true });
    } catch {
      /* not ours to delete */
    }
  }
}

export function lastProblem(...dirs) {
  const found = [];
  for (const d of dirs) {
    try {
      found.push(JSON.parse(fs.readFileSync(problemFile(d), 'utf8')));
    } catch {
      /* none */
    }
  }
  return found.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}
