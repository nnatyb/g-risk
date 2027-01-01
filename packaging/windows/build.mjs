// The Windows setup program. It needs only the C# compiler that is part of Windows (.NET Framework 4.x).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zip } from '../lib/archives.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRAMEWORK = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');

export async function build(kit) {
  const csc = path.join(FRAMEWORK, 'csc.exe');
  if (process.platform !== 'win32' || !fs.existsSync(csc)) throw new Error('The Windows setup is built on Windows, with the C# compiler of the .NET Framework 4.x that is part of it.');
  const icon = path.join(HERE, '..', 'assets', 'cypher-risk.ico');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-build-'));
  const test = Boolean(kit.options.test);
  const source = (f) => fs.readFileSync(path.join(HERE, f), 'utf8').replace('@PERMANENT_LIST@', kit.PERMANENT.join(', '));
  const version = `${kit.VERSION.split('-')[0]}.0`;

  /** Signs with the command in CYPHER_RISK_SIGN_COMMAND, where {file} is the file. Nothing is signed without it. */
  const sign = (file) => {
    const command = process.env.CYPHER_RISK_SIGN_COMMAND;
    if (!command) return;
    if (!command.includes('{file}')) throw new Error('CYPHER_RISK_SIGN_COMMAND must contain {file}');
    kit.run(command.replaceAll('{file}', `"${file}"`), [], { shell: true });
    kit.run('powershell.exe', ['-NoProfile', '-Command', `if ((Get-AuthenticodeSignature -LiteralPath $env:CR_FILE).Status -ne 'Valid') { throw 'The signature is not valid' }`], { env: { ...process.env, PSModulePath: undefined, CR_FILE: file } });
  };

  const compile = (out, files, { about, arch = '', level = 'asInvoker', target = 'winexe', resources = [] }) => {
    const tmp = fs.mkdtempSync(path.join(work, 'c-'));
    const info = `using System.Reflection;
[assembly: AssemblyTitle("${about}")]
[assembly: AssemblyDescription("${about}")]
[assembly: AssemblyProduct("CYPHER-Risk")]
[assembly: AssemblyCompany("CYPHER-Risk project")]
[assembly: AssemblyCopyright("GPL-3.0-or-later")]
[assembly: AssemblyVersion("${version}")]
[assembly: AssemblyFileVersion("${version}")]
[assembly: AssemblyInformationalVersion("${kit.VERSION}")]
[assembly: AssemblyMetadata("Version", "${kit.VERSION}")]
[assembly: AssemblyMetadata("Arch", "${arch}")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.6.2")]
`;
    fs.writeFileSync(path.join(tmp, 'Info.cs'), info);
    fs.writeFileSync(path.join(tmp, 'app.manifest'), source('app.manifest').replace('@LEVEL@', test ? 'asInvoker' : level));
    for (const f of files) fs.writeFileSync(path.join(tmp, f), source(f));
    // The compiler reads its options from a file: no trouble with quotes.
    const lines = ['/nologo', '/optimize+', '/platform:anycpu', '/warn:3', '/warnaserror+', '/codepage:65001', `/target:${target}`, `/out:"${out}"`, `/win32icon:"${icon}"`, `/win32manifest:"${path.join(tmp, 'app.manifest')}"`,
      ...['System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll', 'System.ServiceProcess.dll', 'System.IO.Compression.dll', 'System.IO.Compression.FileSystem.dll', 'System.Xml.dll', 'Microsoft.CSharp.dll'].map((r) => `/reference:${r}`),
      ...(test ? ['/define:TESTHOOKS'] : []), ...resources.map(([file, name]) => `/resource:"${file}",${name}`), `"${path.join(tmp, 'Info.cs')}"`, ...files.map((f) => `"${path.join(tmp, f)}"`)];
    fs.writeFileSync(path.join(tmp, 'options.rsp'), `\ufeff${lines.join('\r\n')}`);
    kit.run(csc, ['/noconfig', `@${path.join(tmp, 'options.rsp')}`]);
    sign(out);
  };

  try {
    const launcher = path.join(work, 'CYPHER-Risk.exe');
    const service = path.join(work, 'cypher-risk-service.exe');
    compile(launcher, ['Common.cs', 'Launcher.cs'], { about: 'CYPHER-Risk' });
    compile(service, ['Common.cs', 'Service.cs'], { about: 'CYPHER-Risk service' });
    const app = kit.appFiles('app/').map((f) => ({ ...f, path: f.path.replace(/(^|\/)LICENSE$/, '$1LICENSE.txt') }));
    for (const arch of kit.archs) {
      const rt = await kit.runtime(`win-${arch}`);
      const file = (p, data) => ({ path: p, type: 'file', data: Buffer.from(data) });
      const files = [...app, file('runtime/node.exe', rt.node), file('CYPHER-Risk.exe', fs.readFileSync(launcher)), file('cypher-risk-service.exe', fs.readFileSync(service)), file('LICENSE.txt', kit.read('LICENSE', '\r\n')), file('THIRD-PARTY-NOTICES.txt', kit.notices(rt.license).toString().replaceAll('\n', '\r\n'))];
      const manifest = files.map((f) => `${crypto.createHash('sha256').update(f.data).digest('hex')}  ${f.path}\r\n`).join('');
      const payload = path.join(work, `payload-${arch}.zip`);
      fs.writeFileSync(payload, zip([...files, file('manifest.txt', manifest)], { mtime: kit.mtime }));
      const out = path.join(work, `setup-${arch}.exe`);
      compile(out, ['Common.cs', 'System.cs', 'Engine.cs', 'Setup.cs'], { about: 'CYPHER-Risk setup', arch, level: 'requireAdministrator', resources: [[payload, 'payload.zip'], [path.join(HERE, '..', '..', 'LICENSE'), 'LICENSE']] });
      kit.write(`${test ? 'TEST-' : ''}CYPHER-Risk-${kit.VERSION}-windows-${arch}-setup.exe`, fs.readFileSync(out));
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
