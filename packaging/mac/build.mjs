// The Mac package. "stage" prepares every file on any system; Apple's pkgbuild and productbuild, which exist only on a
// Mac, then make the .pkg.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LIB = 'Library/Application Support/CYPHER-Risk/incoming';
/** The applications, and what each asks of the cypher-risk command. */
const APPS = { 'CYPHER-Risk': 'open', 'CYPHER-Risk Settings': 'settings' };

/** The oldest macOS the bundled Node.js runs on, read from the program itself. */
export function minimumMacOS(node) {
  for (let i = 0, p = 32; i < node.readUInt32LE(16); i++, p += node.readUInt32LE(p + 4)) {
    if (node.readUInt32LE(p) === 0x32) { const v = node.readUInt32LE(p + 12); return `${v >>> 16}.${(v >>> 8) & 255}`; }
  }
  throw new Error('This Node.js does not say which macOS it needs');
}

export function stage(kit, rt, dir) {
  const root = path.join(dir, 'root');
  const put = (file, data, mode = 0o644) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data, { mode }); fs.chmodSync(file, mode); };
  for (const f of kit.appFiles('')) put(path.join(root, LIB, 'app', f.path), f.data);
  put(path.join(root, LIB, 'bin/node'), rt.node, 0o755);
  put(path.join(root, LIB, 'VERSION'), `${kit.VERSION}\n`);
  put(path.join(root, LIB, 'run.sh'), kit.unixText('mac/run.sh').replace('@PERMANENT@', kit.PERMANENT.join(' ')), 0o755);
  put(path.join(root, LIB, 'com.cypher-risk.server.plist'), kit.unixText('mac/com.cypher-risk.server.plist'));
  put(path.join(root, LIB, 'THIRD-PARTY-NOTICES.txt'), kit.notices(rt.license));
  put(path.join(root, 'usr/local/bin/cypher-risk'), kit.unixCommand('mac'), 0o755);
  put(path.join(root, LIB, 'settings.command'), kit.unixText('mac/settings.command'), 0o755);
  const minimum = rt.minimum ?? minimumMacOS(rt.node);
  for (const [name, action] of Object.entries(APPS)) {
    const app = path.join(root, `Applications/${name}.app/Contents`);
    // Replaced by the compiled launcher.c when the package is built on a Mac.
    put(path.join(app, 'MacOS/CYPHER-Risk'), `#!/bin/sh\nexec /usr/local/bin/cypher-risk ${action}\n`, 0o755);
    put(path.join(app, 'Resources/CYPHER-Risk.icns'), fs.readFileSync(path.join(import.meta.dirname, '../assets/cypher-risk.icns')));
    put(path.join(app, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.cypher-risk.${action}</string>
  <key>CFBundleName</key><string>${name}</string>
  <key>CFBundleExecutable</key><string>CYPHER-Risk</string>
  <key>CFBundleIconFile</key><string>CYPHER-Risk</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${kit.VERSION}</string>
  <key>CFBundleVersion</key><string>${kit.VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>${minimum}</string>
  <key>LSUIElement</key><true/>
</dict></plist>
`);
  }
  for (const s of ['preinstall', 'postinstall']) put(path.join(dir, 'scripts', s), kit.unixScript('mac', kit.unixText(`mac/${s}.sh`)), 0o755);
  for (const l of ['en', 'fr']) {
    for (const p of ['welcome', 'conclusion']) put(path.join(dir, 'resources', `${l}.lproj`, `${p}.html`), kit.unixText(`mac/resources/${l}.lproj/${p}.html`));
    put(path.join(dir, 'resources', `${l}.lproj`, 'license.txt'), kit.read('LICENSE'));
  }
  for (const l of ['light', 'dark']) put(path.join(dir, 'resources', `mac-logo-on-${l}.png`), fs.readFileSync(path.join(import.meta.dirname, `../assets/mac-logo-on-${l}.png`)));
  return { root, minimum };
}

export const distribution = (kit, minimum) => `<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
  <title>CYPHER-Risk</title>
  <options customize="never" require-scripts="true" hostArchitectures="arm64,x86_64"/>
  <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
  <volume-check><allowed-os-versions><os-version min="${minimum}"/></allowed-os-versions></volume-check>
  <background file="mac-logo-on-light.png" alignment="bottomleft" scaling="none"/>
  <background-darkAqua file="mac-logo-on-dark.png" alignment="bottomleft" scaling="none"/>
  <welcome file="welcome.html"/>
  <license file="license.txt"/>
  <conclusion file="conclusion.html"/>
  <choices-outline><line choice="all"/></choices-outline>
  <choice id="all" title="CYPHER-Risk"><pkg-ref id="com.cypher-risk.pkg"/></choice>
  <pkg-ref id="com.cypher-risk.pkg" version="${kit.VERSION}">component.pkg</pkg-ref>
</installer-gui-script>
`;

export async function build(kit) {
  if (process.platform !== 'darwin') throw new Error('The .pkg is made with pkgbuild and productbuild, which exist only on a Mac. Run this on a Mac, or with .github/workflows/installers.yml. The .tar.gz for Mac is made everywhere: node packaging/build.mjs mac-portable');
  // Signing: without these names the package is not signed.
  const { CYPHER_RISK_MAC_APP_IDENTITY: app, CYPHER_RISK_MAC_INSTALLER_IDENTITY: installer, CYPHER_RISK_MAC_NOTARY_PROFILE: notary } = process.env;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-pkg-'));
  try {
    // One package for every Mac: the two builds of Node.js, each with the signature of its makers, become one file.
    const builds = [await kit.runtime('darwin-arm64'), await kit.runtime('darwin-x64')];
    const thin = builds.map((b, n) => { const f = path.join(dir, `node-${n}`); fs.writeFileSync(f, b.node); return f; });
    kit.run('lipo', ['-create', ...thin, '-output', path.join(dir, 'node')]);
    const minimum = builds.map((b) => minimumMacOS(b.node)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
    const { root } = stage(kit, { node: fs.readFileSync(path.join(dir, 'node')), license: builds[0].license, minimum }, dir);
    const apps = Object.entries(APPS).map(([name, action]) => ({ at: path.join(root, `Applications/${name}.app`), action }));
    for (const a of apps) kit.run('clang', ['-Os', '-Wall', '-Werror', '-arch', 'arm64', '-arch', 'x86_64', `-mmacosx-version-min=${minimum}`, `-DACTION="${a.action}"`, '-o', path.join(a.at, 'Contents/MacOS/CYPHER-Risk'), path.join(import.meta.dirname, 'launcher.c')]);
    kit.run('plutil', ['-lint', path.join(root, LIB, 'com.cypher-risk.server.plist'), ...apps.map((a) => path.join(a.at, 'Contents/Info.plist'))]);
    kit.run('codesign', ['--verify', '--strict', '--all-architectures', path.join(root, LIB, 'bin/node')]);
    // Without an identity the applications get a signature without a name ("-"): it proves nothing, but they are then complete.
    for (const a of apps) kit.run('codesign', ['--force', ...(app ? ['--options', 'runtime', '--timestamp'] : []), '--sign', app || '-', a.at]);
    // The applications go to /Applications even if someone keeps a copy elsewhere.
    const parts = path.join(dir, 'components.plist');
    kit.run('pkgbuild', ['--analyze', '--root', root, parts]);
    apps.forEach((a, n) => kit.run('plutil', ['-replace', `${n}.BundleIsRelocatable`, '-bool', 'NO', parts]));
    kit.run('pkgbuild', ['--root', root, '--component-plist', parts, '--scripts', path.join(dir, 'scripts'), '--identifier', 'com.cypher-risk.pkg', '--version', kit.VERSION, '--ownership', 'recommended', '--install-location', '/', path.join(dir, 'component.pkg')]);
    fs.writeFileSync(path.join(dir, 'distribution.xml'), distribution(kit, minimum));
    const out = path.join(dir, 'out.pkg');
    kit.run('productbuild', ['--distribution', path.join(dir, 'distribution.xml'), '--resources', path.join(dir, 'resources'), '--package-path', dir, ...(installer ? ['--sign', installer, '--timestamp'] : []), out]);
    if (notary) {
      kit.run('xcrun', ['notarytool', 'submit', out, '--keychain-profile', notary, '--wait']);
      kit.run('xcrun', ['stapler', 'staple', out]);
      kit.run('spctl', ['--assess', '--type', 'install', '--verbose', out]);
    }
    kit.write(`CYPHER-Risk-${kit.VERSION}-mac.pkg`, fs.readFileSync(out));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
