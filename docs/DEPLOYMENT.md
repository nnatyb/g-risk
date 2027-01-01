# Installing CYPHER-Risk for your organization

Install CYPHER-Risk once on a server, and everyone uses it from their browser. Allow about 30 minutes. Each step says exactly what to type, and every script checks its own work and explains what to fix.

*Using CYPHER-Risk alone on your own computer? You don't need this guide: see "Start in 3 steps" in the [README](../README.md).*

> **The shortest way is the [installer](INSTALL.md)** for Windows, Mac or Linux: it does steps 1 to 3 of this guide, needs no Node.js, and puts the earlier version back if an update fails. This guide is for Docker, Kubernetes and installations by hand. With the installer, the data, settings and commands are in [other places](INSTALL.md#where-things-are). Steps 4 to 7 are the same for everyone.

## What you need

- **A server on your internal network**: Windows Server 2019 or later, a Linux server with systemd, or any machine running Docker.
- **Administrator rights** on that server.
- **Node.js 22.13 or newer**, installed for all users with the LTS installer from [nodejs.org](https://nodejs.org). Not needed with Docker.
- **A name for the server** that people will type, for example `cypher-risk.corp.local`. Ask your IT team to create it in DNS, pointing to the server. Until then, the server's own name or IP address works.
- **Optional: an HTTPS certificate** for that name from your organization. If you don't have one yet, the setup makes a temporary certificate.

## 1. Copy CYPHER-Risk to the server

Download the [latest release](https://github.com/nnatyb/g-risk/releases/latest) (`.zip` for Windows, `.tar.gz` for Linux) and unpack it to a permanent folder:

- **Windows:** `C:\CYPHER-Risk`
- **Linux:** `/opt/cypher-risk`, for example `sudo mkdir -p /opt/cypher-risk && sudo tar -xzf cypher-risk-*.tar.gz -C /opt/cypher-risk --strip-components=1`. Avoid home folders: the service account cannot read them.
- **Docker:** any folder.

## 2. Run the guided setup

In the CYPHER-Risk folder:

- **Windows:** double-click `setup.bat`.
- **Linux or Docker:** run `node scripts/setup.mjs` (with Docker and no Node.js on the server, see [Settings by hand](#settings-by-hand)).

The setup asks four questions. Press Enter to accept the suggested answer.

| Question | What to answer |
|---|---|
| How will CYPHER-Risk be used? | **Shared**. |
| Server name people will type | The DNS name from IT, such as `cypher-risk.corp.local`. |
| How will it run on this server? | Windows service, Linux service or Docker. |
| Which certificate? | **Temporary certificate** to get started; **PEM files** or **.pfx file** if your organization gave you one; **existing web server** if IIS, nginx or Apache on this machine already handles HTTPS. |

It then writes the settings file `cypher-risk.env`, creates the certificate if you chose one, checks everything, and prints the next step. Run it again whenever you want to change your answers: the previous settings are kept as `cypher-risk.env.bak`.

To check the settings later, for example after editing `cypher-risk.env` by hand:

```sh
node scripts/setup.mjs --check
```

## 3. Start CYPHER-Risk in the background

Choose the section for your server. Each script starts CYPHER-Risk at boot, restarts it if it stops, checks that it answers, and prints the address to open. Run the same script again after changing the settings: it restarts CYPHER-Risk with them.

### Windows Server

Right-click **PowerShell**, choose **Run as administrator**, then:

```powershell
cd C:\CYPHER-Risk
powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
```

The script:

- checks the settings with `setup.mjs --check` and stops if something needs fixing,
- registers the scheduled task **CYPHER-Risk**, which runs as the low-privilege NETWORK SERVICE account,
- lets that account read the CYPHER-Risk folder and write only its `data` folder,
- opens the port in Windows Defender Firewall for domain and private networks (add `-NoFirewall` to skip this),
- waits for CYPHER-Risk to answer and prints the one-time setup code.

Messages are written to `data\cypher-risk.log`. To stop or start CYPHER-Risk: `Stop-ScheduledTask CYPHER-Risk`, `Start-ScheduledTask CYPHER-Risk`.

### Linux (systemd)

```sh
cd /opt/cypher-risk
sudo sh deploy/install-linux.sh
```

The script:

- checks the settings and stops if something needs fixing,
- creates the system account `cypher-risk`, which can read the program and write only its `data` folder,
- installs the `cypher-risk` systemd service with hardening (read-only system, private temporary folder, no privilege escalation),
- allows port 443 or any port below 1024 when you chose one,
- opens the port in `ufw` or `firewalld` if one is active,
- waits for CYPHER-Risk to answer and prints the one-time setup code.

Messages: `journalctl -u cypher-risk -f`. Restart: `sudo systemctl restart cypher-risk`.

If `sudo` cannot find Node.js (for example when it was installed with nvm), install Node.js for all users instead, or run `sudo NODE=$(command -v node) sh deploy/install-linux.sh`.

### Docker

```sh
docker compose up -d --build
docker compose logs cypher-risk
```

The first command builds the image and starts CYPHER-Risk, which then restarts with Docker. The second shows its messages, including the one-time setup code. Your data stays in the `g-risk-data` volume (the name it has had since the first version) when the container is replaced. The container reads `cypher-risk.env`, and the setup writes the published port to `.env`.

Once a version is released, its image is also published as `ghcr.io/nnatyb/cypher-risk`, for PC and ARM servers. To use it instead of building, replace `build: .` with that name and the version in `docker-compose.yml`.

### Kubernetes

```sh
helm install cypher-risk deploy/helm/cypher-risk --set publicUrl=https://cypher-risk.corp.local --set ingress.enabled=true --set ingress.host=cypher-risk.corp.local
kubectl logs deployment/cypher-risk
```

The second command shows the one-time setup code. `values.yaml` explains every setting.

- **One copy only:** the database is a single file, so do not raise the number of replicas.
- **Your data** is on a volume that stays when you uninstall the chart.
- This chart is new in 0.2 and has not been tried on many clusters yet: please report what does not work on yours.

## 4. Create the administrator

Open the address the script printed, such as `https://cypher-risk.corp.local`. The first page creates the administrator account and asks for the **one-time setup code**, so that nobody else on the network can take over a new installation. The code is:

- printed by the install script and when CYPHER-Risk starts,
- in `data/setup-code.txt` and the log file (`data\cypher-risk.log` on Windows, `journalctl -u cypher-risk` on Linux, `docker compose logs cypher-risk` with Docker).

It stays the same across restarts and is deleted once the administrator exists. When CYPHER-Risk only answers on its own computer, no code is asked.

With a temporary certificate, the browser first warns that the connection is not private: see [Trust the temporary certificate](#trust-the-temporary-certificate).

## 5. HTTPS

On a shared server, always use HTTPS so passwords and session cookies are encrypted on the network.

### Trust the temporary certificate

The temporary certificate lets you start immediately. Browsers warn about it until each computer trusts it, so it is best replaced with a certificate from your organization (next section). To trust it meanwhile, copy `certs/cypher-risk.crt` from the server, then:

- **The Windows computer CYPHER-Risk runs on, when its setup file installed it:** nothing to copy. Open *CYPHER-Risk settings and repair* in the Start menu, choose **Repair**, and leave **Trust its certificate on this computer** ticked on the last page.
- **Many Windows computers:** in Group Policy Management, edit a policy linked to the computers, go to *Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities*, and import `cypher-risk.crt`.
- **One Windows computer:** double-click `cypher-risk.crt` → **Install Certificate** → **Local Machine** → **Place all certificates in the following store** → **Trusted Root Certification Authorities**.
- **Mac:** double-click `cypher-risk.crt`, add it to the **System** keychain, open it and set **When using this certificate** to **Always Trust**.

The temporary certificate is valid for 13 months. `setup.mjs --check` warns 30 days before it expires; run the setup again to make a new one.

### Use your organization's certificate

Ask your IT team for a certificate for the server name. With Active Directory Certificate Services, the *Web Server* template is the usual choice. You receive either:

- **PEM files**: a certificate (`.crt` or `.pem`, with its chain) and a private key (`.key`), or
- **one `.pfx` or `.p12` file** and its password, as Windows exports it.

Copy them into the `certs` folder, run the setup again, choose the matching certificate option, then run the install script again.

### Behind an existing web server (reverse proxy)

If IIS (with Application Request Routing), nginx, Apache, F5 or Traefik on the same server already handles HTTPS, choose **existing web server** in the setup. CYPHER-Risk then only answers on `127.0.0.1`, trusts the proxy's `X-Forwarded-For` and `X-Forwarded-Proto` headers, and needs no firewall rule. Make the proxy:

- forward to `http://127.0.0.1:4380` (or the port you chose),
- forward the `Host`, `X-Forwarded-For` and `X-Forwarded-Proto` headers,
- not buffer `/api/events`, which carries live updates.

nginx example:

```nginx
location / {
  proxy_pass http://127.0.0.1:4380;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
location /api/events {
  proxy_pass http://127.0.0.1:4380;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_buffering off;
  proxy_read_timeout 1h;
}
```

## 6. Connect your directory

*Administration → Sign-in & directories.* Each connection has a template, a **Test** button and **group mapping rules**. A rule turns membership of a directory group into a CYPHER-Risk role, a CYPHER-Risk group, or both. For example:

- `CN=GRC-Managers,OU=Groups,DC=corp,DC=local` → Risk manager + group "Risk office"
- `CN=Internal-Audit,…` → Auditor

When **Only people in a mapped group may sign in** is ticked, nobody else can enter.

### Active Directory / LDAP

This method needs no internet access.

1. Create a read-only service account in AD, for example `svc-cypher-risk`.
2. Choose the *Microsoft Active Directory* template and set:
   - **Directory URL:** `ldaps://dc01.corp.local:636`.
   - **Base DN:** `DC=corp,DC=local`.
   - **Service account DN and password.**
   - **CA certificate:** if your domain controllers' certificates come from an internal CA, paste its root certificate (PEM).
3. Tick **Include nested groups** so membership through nested groups counts.
4. Click **Test**, first without credentials, then with a colleague's username and password. The test lists their groups so you can copy the exact DNs into mapping rules.

People sign in with `jdoe` or `jdoe@corp.local` and their usual Windows password.

**Microsoft 365 without the internet:** if your Microsoft 365 accounts are synchronized from on-premises AD (Entra Connect), this LDAP connection gives the same accounts and passwords, entirely on your network.

### Microsoft 365 / Entra ID

This method requires browsers and the server to reach `login.microsoftonline.com`.

1. In the Entra admin center, go to **App registrations → New registration**.
   - **Redirect URI:** type *Web*, value shown in CYPHER-Risk, of the form `https://cypher-risk.corp.local/api/auth/oidc/<id>/callback`. CYPHER-Risk shows the exact URI after you save the connection; add it to the app registration then.
2. Under **Certificates & secrets**, create a client secret.
3. Optionally, under **Token configuration → Add groups claim**, choose security groups. Entra then sends group **Object IDs**: use those IDs in mapping rules. App roles arrive as `role:<RoleName>`.
4. In CYPHER-Risk, choose the *Microsoft Entra ID* template and set:
   - **Issuer:** `https://login.microsoftonline.com/<tenant-id>/v2.0`.
   - **Client ID** and **client secret**.

### ADFS (on-premises)

Create an *Application Group → Server application* in AD FS 2016 or later, with the redirect URI from CYPHER-Risk. Then choose the *ADFS* template with issuer `https://adfs.corp.local/adfs`. This method needs no internet access.

### SAML 2.0

For a provider that does not offer OpenID Connect. The server itself never contacts the provider.

1. In *Sign-in & directories*, choose **+ SAML 2.0** and paste the provider's metadata file (XML). It fills in the address, the identifier and the certificate.
2. Save. CYPHER-Risk shows its identifier and reply address: enter them at the provider, or import the metadata file offered there.
3. At the provider, sign the assertion with RSA and SHA-256, leave it unencrypted, and send a lasting identifier with the name, email address and groups.

`CYPHER_RISK_PUBLIC_URL` must be the address people type, and the clocks of both servers must agree within two minutes. When the provider renews its certificate, paste its metadata again. Sign-in always starts from CYPHER-Risk, not from the provider's portal.

### Keycloak, Okta, Authentik, Ping, Google Workspace…

Use the matching template or *Generic OpenID Connect*. Any standards-compliant provider works.

### Recommended security settings

Set these in *Administration → Sign-in & directories → Security policy*:

- Require two-factor authentication for local accounts.
- **Who finds whom:** keep the first choice when several clients or departments share the installation, with one group for each.
- **Who may create access tokens:** choose *Nobody* if no other tool needs CYPHER-Risk.
- Once everyone signs in through the directory, consider turning off local accounts. Keep one administrator able to sign in.

## 7. Branding and AI

- *Administration → Branding:* logo, colors, report font, classification marking, and the default language (English or French) for people who haven't chosen one.
- *Administration → AI assistant:* off by default. For AI that stays on your network, run [Ollama](https://ollama.com) or LM Studio on an internal machine and choose *OpenAI-compatible*.

## Backups

- **Every day, by itself:** CYPHER-Risk copies its whole database to `data/backups` and keeps the last 7 copies. Set another number with `CYPHER_RISK_BACKUP_KEEP` in `cypher-risk.env`; 0 turns the copies off. They contain everything, accounts and secrets included. **Copy them regularly to another computer or disk:** they are lost with this one.
- **To move to another computer:** *Administration → System & requirements → Download backup* produces a JSON file of registers, risks, comments, methodologies, people, groups, sharing, branding and settings. It has no passwords or keys, no vulnerability database and no event log. *Restore from file* on the new computer brings everyone's risks and access back, then says what to finish by hand: set passwords, enter the keys again, and turn sign-in sources, email, AI, asset platforms and log servers back on. Former administrators come back as risk managers.
- **Complete copy of the folder:** stop CYPHER-Risk, copy the data folder, start it again. Or use a file-system snapshot.
  - **Windows:** `Stop-ScheduledTask CYPHER-Risk`, copy `C:\CYPHER-Risk\data`, `Start-ScheduledTask CYPHER-Risk`.
  - **Linux:** `sudo systemctl stop cypher-risk`, copy `/opt/cypher-risk/data`, `sudo systemctl start cypher-risk`.
  - **Docker:** `docker compose stop`, `docker compose cp cypher-risk:/data ./cypher-risk-backup`, `docker compose start`.

Also keep a copy of `cypher-risk.env` and the `certs` folder.

**To go back to a daily copy**, when the database is damaged: stop CYPHER-Risk, run `node scripts/manage.mjs recover` in its folder, and start it. It takes the latest copy that is complete and keeps the damaged file. To choose the copy yourself:

1. Stop CYPHER-Risk.
2. In the data folder, move `cypher-risk.db` elsewhere, together with `cypher-risk.db-wal` and `cypher-risk.db-shm` if they exist. These two belong to the old database: leaving them can damage the restored one.
3. Copy the file you want from `backups` to the data folder and name it `cypher-risk.db`. On Linux, give it back to the service: `sudo chown cypher-risk: /opt/cypher-risk/data/cypher-risk.db`.
4. Start CYPHER-Risk.

## Upgrading

*Installed with the installer? Run the new one: see [Update](INSTALL.md#update). It can also take over an installation made by hand.*

1. Back up as above.
2. Unpack the new version over the program files, as in step 1. Keep `data`, `certs` and `cypher-risk.env`: the release files do not contain them. The [changelog](../CHANGELOG.md) says what changed.
3. Start CYPHER-Risk again:
   - **Windows:** run `install-windows-service.ps1` again. From version 0.2 it also closes the CYPHER-Risk folder to the other accounts of the computer.
   - **Linux:** run `sudo sh deploy/install-linux.sh` again.
   - **Docker:** `docker compose up -d --build --remove-orphans`.

Database changes are applied automatically.

**From version 0.1, when the application was called G-Risk:** the same three steps bring everything over. Nothing has to be entered again.

- **Keep your folder**, for example `C:\G-Risk` or `/opt/g-risk`, and unpack the new version over it. Read that folder wherever this guide says `C:\CYPHER-Risk` or `/opt/cypher-risk`.
- **Taken over by the first start:** the database `g-risk.db` becomes `cypher-risk.db`. Accounts, sessions, access tokens and daily copies keep working.
- **Taken over by the install script:** the settings of `g-risk.env` go to `cypher-risk.env`, and the old file stays as `g-risk.env.old`. The `G-Risk` task (Windows) or the `g-risk` service (Linux) is replaced by one with the new name. On Linux it runs as a new `cypher-risk` account, which receives the data folder: remove the old one with `sudo userdel g-risk`.
- **Docker:** `--remove-orphans` removes the container with the old name. Your data stays in the `g-risk-data` volume, which keeps its name on purpose.
- **Scripts of your own:** settings that start with `GRISK_`, the `X-GRisk` header and tokens that start with `grisk_` are still accepted. Use the new names when you next change them.
- **Log servers (SIEM):** download the ready-made rules again. Fields that started with `grisk.` now start with `cypher_risk.`, and the source is named CYPHER-Risk: update your own searches and alerts. Webhooks carry their signature under both names.
- **To go back to version 0.1:** stop CYPHER-Risk, put back the copy you made in step 1, then install the earlier version.

**From version 0.2:**

- **Single sign-on:** a sign-in must finish in the browser that started it. An account is linked by email only if the provider says that the address is verified, and if the account is not linked already.
- **Saved passwords and keys:** when you change the address of a directory, mail server or AI provider, enter its password or key again. CYPHER-Risk never sends a saved one to a new server.

## Troubleshooting

Start with `node scripts/setup.mjs --check` in the CYPHER-Risk folder: it checks Node.js, the settings, the certificate, the data folder and the port, and says what to fix.

| What you see | What to do |
|---|---|
| The install script says CYPHER-Risk did not answer | Read the messages it prints. On Windows, the full log is `data\cypher-risk.log`; on Linux, `journalctl -u cypher-risk -n 50`. |
| "Port … is already in use" | Another program, often IIS or another copy of CYPHER-Risk, uses that port. Stop it, or run the setup again with another port. |
| "This account may not use port …" | On Linux, run `install-linux.sh`, which allows ports below 1024. When starting CYPHER-Risk by hand, use a port above 1023. |
| Colleagues cannot reach the page | Check the firewall (the install scripts open the port; network firewalls between offices may also block it) and that the DNS name points to the server: `ping cypher-risk.corp.local`. |
| "This server does not answer to …" | People used a name or address that isn't in the settings. Run the setup again with that name, or add it to `CYPHER_RISK_ALLOWED_HOSTS` in `cypher-risk.env`, then restart. |
| The browser warns that the connection is not private | Expected with the temporary certificate: [trust it](#trust-the-temporary-certificate) or use your organization's certificate. With your own certificate, check that it was issued for the exact name people type. |
| "The setup code is not correct" | Copy it again from `data/setup-code.txt`. Letter case and dashes don't matter. |
| Single sign-on returns an error about the redirect URI | `CYPHER_RISK_PUBLIC_URL` must be exactly the address people type, and the identity provider must list the redirect URI that CYPHER-Risk shows. |
| <a id="a-mac-blocks-startcommand"></a>A Mac blocks `start.command` | Close the message, open *System Settings → Privacy & Security*, scroll down and click **Open Anyway**. Or open Terminal, type `sh ` (with a space), drag `start.command` into the window and press Enter. |
| Live updates are slow behind a proxy | Turn off response buffering for `/api/events` (see the nginx example). |

## Forgotten administrator password

Passwords are stored only in a form that cannot be read back, so a forgotten password is replaced, not recovered. Every register, risk, asset and setting is kept. Another administrator can do it in **People & groups**. If nobody can sign in, run this on the server, in the CYPHER-Risk folder:

| Installed with | Command |
|---|---|
| Linux service | `cd /opt/cypher-risk && sudo -u cypher-risk node scripts/reset-password.mjs` |
| Windows service, or started by hand | `node scripts/reset-password.mjs` (in an administrator PowerShell, in the CYPHER-Risk folder) |
| Docker | `docker compose exec cypher-risk node scripts/reset-password.mjs` |

1. Without a username, the command lists the local accounts, so you can find yours.
2. Run it again with the username, for example `... reset-password.mjs admin`, and type the new password twice. Nothing is shown while you type.
3. Sign in with the new password. CYPHER-Risk can keep running.

Add `--no-mfa` if you also lost the authenticator app for two-step sign-in. A disabled account is enabled again. If sign-in then says there were too many failed attempts, wait 15 minutes or restart CYPHER-Risk. Only someone who may write to the data folder on the server can run the command. Accounts from a directory (LDAP, Microsoft 365…) change their password there.

## Removing CYPHER-Risk

The data folder is kept in every case; delete it yourself once you no longer need it.

- **Windows:** `powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1 -Uninstall` as administrator. It removes the scheduled task and the firewall rule.
- **Linux:** `sudo sh deploy/install-linux.sh --uninstall`. It removes the service and the firewall rule. Remove the account with `sudo userdel cypher-risk`.
- **Docker:** `docker compose down`. To also delete the data, add `-v`.

## Settings by hand

The setup writes `cypher-risk.env` for you. To write it yourself, for example with Docker on a server without Node.js, copy `cypher-risk.env.example` to `cypher-risk.env`; every setting is explained there. A shared server needs at least:

```ini
CYPHER_RISK_HOST=0.0.0.0
CYPHER_RISK_PUBLIC_URL=https://cypher-risk.corp.local
CYPHER_RISK_TLS_CERT=./certs/cypher-risk.crt
CYPHER_RISK_TLS_KEY=./certs/cypher-risk.key
```

`CYPHER_RISK_PUBLIC_URL` is the address people type. CYPHER-Risk uses it to build single sign-on redirect URIs, and refuses requests addressed to any other host name. Add other names and addresses in `CYPHER_RISK_ALLOWED_HOSTS`.

With Docker, also create `.env` with `CYPHER_RISK_PUBLISHED_PORT=443` (or the port people use). Docker always runs CYPHER-Risk on port 4380 inside the container and forwards that port to it.
