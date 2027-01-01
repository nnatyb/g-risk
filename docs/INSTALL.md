*English · [Français](fr/INSTALL.md)*

# Installing CYPHER-Risk with the installer

One file to download, nothing else to install: the installer contains everything CYPHER-Risk needs. It starts by itself with the computer, and an update keeps your data. *For Docker, Kubernetes or an installation by hand, see [DEPLOYMENT.md](DEPLOYMENT.md).*

## Choose your file

Take it from the [latest release](https://github.com/nnatyb/g-risk/releases/latest).

| Your computer | File |
|---|---|
| Windows 10, 11, or Server 2019 and later | `CYPHER-Risk-…-windows-x64-setup.exe` |
| Windows 11 on an Arm processor | `CYPHER-Risk-…-windows-arm64-setup.exe` |
| Any Mac, Apple chip or Intel, macOS 13.5 or later | `CYPHER-Risk-…-mac.pkg` |
| Ubuntu 20.04, Debian 10 and later | `cypher-risk_…_amd64.deb` (Arm: `_arm64.deb`) |
| Fedora, Red Hat, Rocky, AlmaLinux 8 and later | `cypher-risk-…x86_64.rpm` (Arm: `.aarch64.rpm`) |
| Another Linux, or no administrator rights | `cypher-risk-…-linux-x64.tar.gz` |

**Is the file intact?** Compare its fingerprint with the line of `SHA256SUMS.txt` in the release. Windows: `Get-FileHash FILE`. Mac: `shasum -a 256 FILE`. Linux: `sha256sum FILE`.

## Windows

1. Double-click the file. If Windows shows *Windows protected your PC*, the file is not signed or not well known yet. Check its fingerprint, then choose **More info → Run anyway**.
2. Accept the request for administrator rights, then follow the pages: licence, use, folder.
3. Choose **Only this computer**, or **Colleagues, through the network** on a server. If a port is taken, the setup offers another.
4. CYPHER-Risk opens in your browser. Create the administrator account.

CYPHER-Risk is then in the Start menu, with its settings and repair, and a support file.

### Move it from Ubuntu (WSL) to Windows

CYPHER-Risk in a Linux inside Windows stops when that Linux closes. Installed in Windows, it starts with the computer, before anyone signs in, and no window has to stay open.

1. Run the setup. It looks for CYPHER-Risk in your Linux for a few seconds, then proposes **Move it here from Linux**. If CYPHER-Risk is already installed in Windows, choose **Move my data here from Ubuntu**: what is there is set aside.
2. The setup stops CYPHER-Risk in Linux, copies the database, settings, files and certificate, and compares every table and every file. This takes about a minute or two.
3. Only once CYPHER-Risk answers in Windows is the one in Linux switched off. Its files stay there. If anything fails, the one in Linux starts again.

The address stays the same, for example `https://localhost:4380`, with the same accounts and passwords. After the move only this computer can open it: choose **Change** to share it again. Sign in to Windows with the account that uses the Linux.

**To go back:** Start menu, *CYPHER-Risk settings and repair*, **Go back to Ubuntu**. CYPHER-Risk runs there with the data it had before the move. What you changed in Windows since then stays in `C:\ProgramData\CYPHER-Risk`. You can move again later with the same page.

## Mac

1. Double-click the `.pkg` file. If macOS blocks it, check its fingerprint, then open *System Settings → Privacy & Security* and choose **Open Anyway**.
2. Follow the pages and enter your Mac password when asked.
3. CYPHER-Risk opens in your browser. Create the administrator account. Later, open **CYPHER-Risk** in Applications.

It starts with the Mac, before anyone signs in. **CYPHER-Risk Settings**, also in Applications, restarts it, shares it, makes a support file or removes it.

## Linux

```sh
sudo apt install ./cypher-risk_*_amd64.deb      # Ubuntu, Debian
sudo dnf install ./cypher-risk-*.x86_64.rpm     # Fedora, Red Hat, Rocky, AlmaLinux
cypher-risk open
```

The package adds the service `cypher-risk`, which runs under its own account. Two system libraries may be downloaded from your distribution (`libatomic`, `libstdc++`).

**Portable version:** unpack the `.tar.gz` in a folder of your own and run `./start.sh`. There is no service, and data stays in that folder.

## Share it with colleagues

- **Windows:** Start menu, *CYPHER-Risk settings and repair*, **Change**.
- **Mac:** *CYPHER-Risk Settings* in Applications, **Change who uses it**. It asks its questions in Terminal.
- **Linux:** `sudo cypher-risk setup`

Choose *shared*, the name people will type, and the certificate. The first page then asks for a one-time code, shown at the end of the setup. On Mac and Linux, open the port in the firewall yourself if there is one. [DEPLOYMENT.md](DEPLOYMENT.md#5-https) explains certificates and directories.

With the temporary certificate, the last page of the Windows setup offers to **trust its certificate on this computer**. Leave it ticked: otherwise browsers may refuse the page, with no way to continue when another program on the same computer, such as CYPHER GRC-Hub, asks for strict HTTPS. Colleagues' computers [must trust it too](DEPLOYMENT.md#trust-the-temporary-certificate), or use a certificate of your organization. Removing CYPHER-Risk takes the trust away again.

## Update

Install the new file over the old one. The installer:

1. checks the computer before it changes anything,
2. makes a complete backup of the data, settings and program,
3. replaces the program and waits until CYPHER-Risk answers,
4. if it does not answer, puts the earlier version back with its data and says so.

An older version than the one installed is refused, because it could damage data it does not know. The last five backups are kept.

**From an earlier folder** (version 0.1 when it was called G-Risk, or an installation by hand):

- **Windows:** the setup finds it and offers to take it over.
- **Linux:** the package takes over the folder of the service that runs. The old folder is not changed, and it is used again if the new version does not start.
- **Mac:** install, then run `sudo cypher-risk import FOLDER` before you create an account.

## It looks after itself

- **Starts with the computer**, and again after a crash or when it no longer answers. If it cannot start, it tries again every ten minutes (every minute or less on Linux), or at once when you open it from the Windows Start menu.
- **Copies the database once a day**, opens each copy and compares it. Seven copies are kept, and none is made when it would fill the disk.
- **Renews the HTTPS certificate** made by its setup 30 days before it ends. The browser may then ask you to accept it once more; on Windows, *CYPHER-Risk settings and repair → Repair* trusts the new one. A certificate of your organization is not touched: you get a warning.
- **Keeps its logs small** and catches up after the computer slept.
- **Tells the administrators** when something needs them: free space, a copy, a certificate. *Administration → System & requirements* shows the state.

It never connects to the internet for this, not even to look for updates.

## Repair

Windows: Start menu, *CYPHER-Risk settings and repair*, **Repair**. Mac: open the `.pkg` again. Linux: `sudo apt install --reinstall ./FILE.deb` or `sudo dnf reinstall ./FILE.rpm`. Your data stays.

## Remove

| | The data stays | Also delete the data, for good |
|---|---|---|
| Windows | *Settings → Apps → Installed apps → CYPHER-Risk → Uninstall* | Tick the box on that page |
| Debian, Ubuntu | `sudo apt remove cypher-risk` | `sudo apt purge cypher-risk` |
| Fedora, Red Hat | `sudo dnf remove cypher-risk` | First `sudo cypher-risk delete-data` |
| Mac | *CYPHER-Risk Settings* in Applications → **Remove CYPHER-Risk** | First, in Terminal: `sudo cypher-risk delete-data` |

## Where things are

| | Windows | Linux | Mac |
|---|---|---|---|
| Program | `C:\Program Files\CYPHER-Risk` | `/usr/lib/cypher-risk` | `/Library/Application Support/CYPHER-Risk/program` |
| Settings | `C:\ProgramData\CYPHER-Risk` | `/etc/cypher-risk` | `…/CYPHER-Risk/settings` |
| Data | `…\data` | `/var/lib/cypher-risk` | `…/CYPHER-Risk/data` |
| Backups before updates | `…\backups` | `/var/backups/cypher-risk` | `…/CYPHER-Risk/backups` |
| Installation log | `…\logs\install.log` | `/var/log/cypher-risk/install.log` | `/Library/Logs/CYPHER-Risk/install.log` |

If the Windows setup stops before it can write there, its log is `%TEMP%\CYPHER-Risk-setup.log`. The logs contain no password and no risk.

## If something goes wrong

Every message says what happened, whether your data is safe and what to do, with a code. To ask for help, **make a support file**: Start menu on Windows, *CYPHER-Risk Settings* on a Mac, `cypher-risk support` on Linux. It contains versions, settings and messages, but no password, key, name or risk. Read it before you send it.

| Code | Meaning | What to do |
|---|---|---|
| CR-101 | The port is used by another program | Stop it, or choose another port in the settings |
| CR-102, CR-103 | The port or network address is not allowed or does not exist | Correct it in the settings |
| CR-201 | CYPHER-Risk may not write in its data folder | Repair |
| CR-202 | The database is damaged | Windows: open CYPHER-Risk and choose *Go back to a daily copy*. Elsewhere: `sudo cypher-risk recover` |
| CR-203 | Another program holds the database | Stop it, then start CYPHER-Risk again |
| CR-204 | The disk is full | Free 200 MB: CYPHER-Risk then starts by itself |
| CR-205 | The data comes from a newer version | Install that version again |
| CR-301, CR-302, CR-303 | The certificate cannot be read, does not match its key, or has expired | Choose another one in the settings |
| CR-401, CR-402 | Node.js is too old, or a setting is not valid | Follow the message |
| CR-501 | No administrator rights | Start again and accept the request |
| CR-502, CR-503 | The system or processor is not supported | See *Choose your file* |
| CR-504 | Not enough free space | Free the space shown |
| CR-505 | The port is taken | Accept the port offered |
| CR-506 | The running version cannot be stopped | Restart the computer, then install again |
| CR-507 | A newer version is installed | Keep it |
| CR-508 | The installer is damaged | Download it again and check its fingerprint |
| CR-509 | The backup before the update failed; the update did not start | See the log |
| CR-510 | Files could not be copied | Close other programs, look at the antivirus, try again |
| CR-511, CR-512 | The service cannot be created, or CYPHER-Risk does not answer | See the log, make a support file |
| CR-513 | The earlier folder could not be taken over; it is unchanged | See the log |
| CR-514 | Another setup is open | Finish it first |
| CR-515 | You cancelled; everything is as before | |
| CR-516 | An option or setting is not valid | `/help` lists the options |
| CR-517, CR-518 | The folder cannot be used, or the data folder is a link | Choose another folder |
| CR-519 | CYPHER-Risk is not installed | |
| CR-520 | Going back did not work by itself | [Going back by hand](#going-back-by-hand) |
| CR-521 | There is no CYPHER-Risk to move, or none to go back to, in this Linux | Open that Linux once, check that CYPHER-Risk works there, then try again |
| CR-522 | The move from Linux, or the return, failed; what ran before runs again | See the log |
| CR-523 | You went back to Linux, so nothing starts in Windows | Move it again to use it in Windows |
| CR-524 | CYPHER-Risk works, but Windows did not accept its temporary certificate | Repair, or [trust it by hand](DEPLOYMENT.md#trust-the-temporary-certificate) |
| CR-901 | Unexpected error; CYPHER-Risk starts again by itself | If it comes back, make a support file |

CYPHER-Risk stays stopped for causes that trying again cannot cure, such as a damaged database, a wrong setting or a missing certificate. For the others it keeps trying, for a day on Windows.

### Going back by hand

Your data is in the latest folder of *Backups before updates*, named after the version and the date. Do not delete it.

1. Install the earlier version again: remove the program (the data stays), then run the installer of that version.
2. Stop CYPHER-Risk and put the backup back.
   - **Linux and Mac:** `sudo cypher-risk restore FOLDER`
   - **Windows**, in PowerShell as administrator:

     ```powershell
     Stop-Service CYPHER-Risk
     $env:CYPHER_RISK_HOME = "C:\ProgramData\CYPHER-Risk"
     & "C:\Program Files\CYPHER-Risk\runtime\node.exe" "C:\Program Files\CYPHER-Risk\app\scripts\manage.mjs" restore --from "FOLDER"
     Start-Service CYPHER-Risk
     ```

**Forgotten administrator password:** `sudo cypher-risk reset-password` on Linux and Mac. On Windows, use the second and third lines above with `scripts\reset-password.mjs` in place of `scripts\manage.mjs restore --from "FOLDER"`.

## Install on many computers (without windows)

**Windows**, as administrator:

```powershell
.\CYPHER-Risk-0.3.0-windows-x64-setup.exe /silent /mode=shared /name=risk.corp.local /https=pfx /pfx=C:\cert.pfx /pfxpasswordfile=C:\password.txt
```

| Option | |
|---|---|
| `/silent` | No window |
| `/mode=personal` or `shared` | Default: personal |
| `/name=` `/port=` `/https=selfsigned` or `pfx` | For shared use |
| `/trust` | With `selfsigned`: browsers on this computer trust the temporary certificate |
| `/dir=` | Program folder |
| `/import=` | Take over the data of an earlier folder |
| `/from-linux=Ubuntu` | Move from a Linux inside Windows (WSL) |
| `/back-to-linux` | Return to it |
| `/desktop` `/noopen` | Desktop shortcut; do not open the browser at the end |
| `/uninstall` `/deletedata` | Remove; with the data |
| `/log=` `/lang=en` or `fr` | |

The exit code is 0, or the number of the error in the table above (507 for CR-507).

**Linux:** `apt install` and `dnf install` ask nothing. Set `CYPHER_RISK_INSTALL_PORT` for another port, then `sudo cypher-risk setup --mode shared --name risk.corp.local --https selfsigned --port 443 --yes`. If CYPHER-Risk did not start, `apt` and `dpkg` return an error; `rpm` and `dnf` only show a warning, so check with `cypher-risk status`.

**Mac:** `sudo installer -pkg FILE.pkg -target /` asks nothing, opens no window, and returns an error if CYPHER-Risk did not start.

To install it on many Macs, add the same `.pkg` to your management tool (Jamf, Intune, Kandji…):

| | |
|---|---|
| Is it installed, and which version? | Receipt `com.cypher-risk.pkg` |
| Update | Send the newer `.pkg`: data, accounts and settings stay |
| Shared use, as a script after the installation | `/usr/local/bin/cypher-risk setup --mode shared --name risk.corp.local --https selfsigned --port 443 --yes` |
| Remove, as a script | `/usr/local/bin/cypher-risk uninstall` |
| Allow it under *Login Items* (managed background items) | Label `com.cypher-risk.server` |

Many of these tools only accept a signed package. [How to sign it](../packaging/README.md#signing).
