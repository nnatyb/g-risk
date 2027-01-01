# Building the installers

The packages are written by the scripts in this folder, with Node.js only and no other tool, except where a system requires its own.

| Command | Makes | Runs on |
|---|---|---|
| `node packaging/build.mjs windows` | `-setup.exe`, x64 and arm64 | Windows (C# compiler of the .NET Framework, included) |
| `node packaging/build.mjs linux` | `.deb`, `.rpm`, `.tar.gz`, x64 and arm64 | any system |
| `node packaging/build.mjs mac` | `.pkg`, one for Apple silicon and Intel | a Mac with Apple's command line tools (`xcode-select --install`) |
| `node packaging/build.mjs mac-portable` | `.tar.gz` for Mac | any system |

Files go to `dist/installers`, with `SHA256SUMS.txt`. The first build downloads Node.js from nodejs.org to `build/downloads` and checks it against the SHA-256 values in `runtime.json`. To take a newer Node.js, change the version and the values there, from the `SHASUMS256.txt` of that version.

## Tests

- `node packaging/build.mjs windows --test --out build/t`, the same with `CYPHER_RISK_BUILD_VERSION=90.0.0 --out build/t/next`, and with `CYPHER_RISK_BUILD_VERSION=91.0.0 CYPHER_RISK_BUILD_BROKEN=1 --out build/t/broken`, then `node packaging/test/windows.mjs build/t`. This runs the setup logic in temporary folders: nothing is installed. The test copies do listen on the network for a moment, so Windows Firewall may ask, and keep a rule for each.
- `packaging/test/real.mjs` really installs, updates and removes CYPHER-Risk. It refuses to run outside a test computer.
- `.github/workflows/installers.yml` does both halves of this on real Windows, Linux and Mac computers, x64 and Arm.

Never publish a file whose name starts with `TEST-`.

## Signing

Without the settings below nothing is signed, and people see a warning. Keep keys and passwords in the secrets of the build system, never in the project.

**Windows.** Set `CYPHER_RISK_SIGN_COMMAND` to the command of your signing service, with `{file}` where the file goes. It is used for each program and for the setup itself, and the build stops if a signature is not valid.

```powershell
$env:CYPHER_RISK_SIGN_COMMAND = 'signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /sha1 THUMBPRINT {file}'
```

A new certificate, even an EV one, starts without reputation: SmartScreen may still warn until enough people have downloaded the file.

**Mac.** Needs the Apple Developer Program, with its *Developer ID Application* and *Developer ID Installer* certificates in the keychain.

```sh
xcrun notarytool store-credentials cypher-risk       # once
export CYPHER_RISK_MAC_APP_IDENTITY="Developer ID Application: NAME (TEAM)"
export CYPHER_RISK_MAC_INSTALLER_IDENTITY="Developer ID Installer: NAME (TEAM)"
export CYPHER_RISK_MAC_NOTARY_PROFILE=cypher-risk
node packaging/build.mjs mac
```

**Linux.** `rpmsign --addsign FILE.rpm` signs an `.rpm`. A `.deb` is signed through the repository that offers it. For files to download, sign the list: `gpg --detach-sign --armor SHA256SUMS.txt`. Remake `SHA256SUMS.txt` after signing an `.rpm`.
