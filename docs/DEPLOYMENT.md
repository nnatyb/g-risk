# Installing G-Risk for your organization

Install G-Risk once on a server, and everyone uses it from their browser. Allow about 30 minutes. Each step says exactly what to type, and every script checks its own work and explains what to fix.

*Using G-Risk alone on your own computer? You don't need this guide: see "Start in 3 steps" in the [README](../README.md).*

## What you need

- **A server on your internal network**: Windows Server 2019 or later, a Linux server with systemd, or any machine running Docker.
- **Administrator rights** on that server.
- **Node.js 22.13 or newer**, installed for all users with the LTS installer from [nodejs.org](https://nodejs.org). Not needed with Docker.
- **A name for the server** that people will type, for example `grisk.corp.local`. Ask your IT team to create it in DNS, pointing to the server. Until then, the server's own name or IP address works.
- **Optional: an HTTPS certificate** for that name from your organization. If you don't have one yet, the setup makes a temporary certificate.

## 1. Copy G-Risk to the server

Download the [latest release](https://github.com/nnatyb/g-risk/releases/latest) (`.zip` for Windows, `.tar.gz` for Linux) and unpack it to a permanent folder:

- **Windows:** `C:\G-Risk`
- **Linux:** `/opt/g-risk`, for example `sudo mkdir -p /opt/g-risk && sudo tar -xzf g-risk-0.1.0.tar.gz -C /opt/g-risk --strip-components=1`. Avoid home folders: the service account cannot read them.
- **Docker:** any folder.

## 2. Run the guided setup

In the G-Risk folder:

- **Windows:** double-click `setup.bat`.
- **Linux or Docker:** run `node scripts/setup.mjs` (with Docker and no Node.js on the server, see [Settings by hand](#settings-by-hand)).

The setup asks four questions. Press Enter to accept the suggested answer.

| Question | What to answer |
|---|---|
| How will G-Risk be used? | **Shared**. |
| Server name people will type | The DNS name from IT, such as `grisk.corp.local`. |
| How will it run on this server? | Windows service, Linux service or Docker. |
| Which certificate? | **Temporary certificate** to get started; **PEM files** or **.pfx file** if your organization gave you one; **existing web server** if IIS, nginx or Apache on this machine already handles HTTPS. |

It then writes the settings file `g-risk.env`, creates the certificate if you chose one, checks everything, and prints the next step. Run it again whenever you want to change your answers: the previous settings are kept as `g-risk.env.bak`.

To check the settings later, for example after editing `g-risk.env` by hand:

```sh
node scripts/setup.mjs --check
```

## 3. Start G-Risk in the background

Choose the section for your server. Each script starts G-Risk at boot, restarts it if it stops, checks that it answers, and prints the address to open. Run the same script again after changing the settings: it restarts G-Risk with them.

### Windows Server

Right-click **PowerShell**, choose **Run as administrator**, then:

```powershell
cd C:\G-Risk
powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
```

The script:

- checks the settings with `setup.mjs --check` and stops if something needs fixing,
- registers the scheduled task **G-Risk**, which runs as the low-privilege NETWORK SERVICE account,
- lets that account read the G-Risk folder and write only its `data` folder,
- opens the port in Windows Defender Firewall for domain and private networks (add `-NoFirewall` to skip this),
- waits for G-Risk to answer and prints the one-time setup code.

Messages are written to `data\g-risk.log`. To stop or start G-Risk: `Stop-ScheduledTask G-Risk`, `Start-ScheduledTask G-Risk`.

### Linux (systemd)

```sh
cd /opt/g-risk
sudo sh deploy/install-linux.sh
```

The script:

- checks the settings and stops if something needs fixing,
- creates the system account `g-risk`, which can read the program and write only its `data` folder,
- installs the `g-risk` systemd service with hardening (read-only system, private temporary folder, no privilege escalation),
- allows port 443 or any port below 1024 when you chose one,
- opens the port in `ufw` or `firewalld` if one is active,
- waits for G-Risk to answer and prints the one-time setup code.

Messages: `journalctl -u g-risk -f`. Restart: `sudo systemctl restart g-risk`.

If `sudo` cannot find Node.js (for example when it was installed with nvm), install Node.js for all users instead, or run `sudo NODE=$(command -v node) sh deploy/install-linux.sh`.

### Docker

```sh
docker compose up -d --build
docker compose logs g-risk
```

The first command builds the image and starts G-Risk, which then restarts with Docker. The second shows its messages, including the one-time setup code. Your data stays in the `g-risk-data` volume when the container is replaced. The container reads `g-risk.env`, and the setup writes the published port to `.env`.

## 4. Create the administrator

Open the address the script printed, such as `https://grisk.corp.local`. The first page creates the administrator account and asks for the **one-time setup code**, so that nobody else on the network can take over a new installation. The code is:

- printed by the install script and when G-Risk starts,
- in `data/setup-code.txt` and the log file (`data\g-risk.log` on Windows, `journalctl -u g-risk` on Linux, `docker compose logs g-risk` with Docker).

It stays the same across restarts and is deleted once the administrator exists. When G-Risk only answers on its own computer, no code is asked.

With a temporary certificate, the browser first warns that the connection is not private: see [Trust the temporary certificate](#trust-the-temporary-certificate).

## 5. HTTPS

On a shared server, always use HTTPS so passwords and session cookies are encrypted on the network.

### Trust the temporary certificate

The temporary certificate lets you start immediately. Browsers warn about it until each computer trusts it, so it is best replaced with a certificate from your organization (next section). To trust it meanwhile, copy `certs/grisk.crt` from the server, then:

- **Many Windows computers:** in Group Policy Management, edit a policy linked to the computers, go to *Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities*, and import `grisk.crt`.
- **One Windows computer:** double-click `grisk.crt` → **Install Certificate** → **Local Machine** → **Place all certificates in the following store** → **Trusted Root Certification Authorities**.
- **Mac:** double-click `grisk.crt`, add it to the **System** keychain, open it and set **When using this certificate** to **Always Trust**.

The temporary certificate is valid for 13 months. `setup.mjs --check` warns 30 days before it expires; run the setup again to make a new one.

### Use your organization's certificate

Ask your IT team for a certificate for the server name. With Active Directory Certificate Services, the *Web Server* template is the usual choice. You receive either:

- **PEM files**: a certificate (`.crt` or `.pem`, with its chain) and a private key (`.key`), or
- **one `.pfx` or `.p12` file** and its password, as Windows exports it.

Copy them into the `certs` folder, run the setup again, choose the matching certificate option, then run the install script again.

### Behind an existing web server (reverse proxy)

If IIS (with Application Request Routing), nginx, Apache, F5 or Traefik on the same server already handles HTTPS, choose **existing web server** in the setup. G-Risk then only answers on `127.0.0.1`, trusts the proxy's `X-Forwarded-For` and `X-Forwarded-Proto` headers, and needs no firewall rule. Make the proxy:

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

*Administration → Sign-in & directories.* Each connection has a template, a **Test** button and **group mapping rules**. A rule turns membership of a directory group into a G-Risk role, a G-Risk group, or both. For example:

- `CN=GRC-Managers,OU=Groups,DC=corp,DC=local` → Risk manager + group "Risk office"
- `CN=Internal-Audit,…` → Auditor

When **Only people in a mapped group may sign in** is ticked, nobody else can enter.

### Active Directory / LDAP

This method needs no internet access.

1. Create a read-only service account in AD, for example `svc-grisk`.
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
   - **Redirect URI:** type *Web*, value shown in G-Risk, of the form `https://grisk.corp.local/api/auth/oidc/<id>/callback`. G-Risk shows the exact URI after you save the connection; add it to the app registration then.
2. Under **Certificates & secrets**, create a client secret.
3. Optionally, under **Token configuration → Add groups claim**, choose security groups. Entra then sends group **Object IDs**: use those IDs in mapping rules. App roles arrive as `role:<RoleName>`.
4. In G-Risk, choose the *Microsoft Entra ID* template and set:
   - **Issuer:** `https://login.microsoftonline.com/<tenant-id>/v2.0`.
   - **Client ID** and **client secret**.

### ADFS (on-premises)

Create an *Application Group → Server application* in AD FS 2016 or later, with the redirect URI from G-Risk. Then choose the *ADFS* template with issuer `https://adfs.corp.local/adfs`. This method needs no internet access.

### Keycloak, Okta, Authentik, Ping, Google Workspace…

Use the matching template or *Generic OpenID Connect*. Any standards-compliant provider works.

### Recommended security settings

Set these in *Administration → Sign-in & directories → Security policy*:

- Require two-factor authentication for local accounts.
- Once everyone signs in through the directory, consider turning off local accounts. Keep one administrator able to sign in.

## 7. Branding and AI

- *Administration → Branding:* logo, colors, report font, classification marking, and the default language (English or French) for people who haven't chosen one.
- *Administration → AI assistant:* off by default. For AI that stays on your network, run [Ollama](https://ollama.com) or LM Studio on an internal machine and choose *OpenAI-compatible*.

## Backups

- **While running:** *Administration → System & requirements → Download backup* produces a JSON copy of registers, risks, comments, methodologies, groups, sharing and branding.
- **Complete copy**, including users, sign-in settings and the audit log: stop G-Risk, copy the data folder, start it again. Or use a file-system snapshot.
  - **Windows:** `Stop-ScheduledTask G-Risk`, copy `C:\G-Risk\data`, `Start-ScheduledTask G-Risk`.
  - **Linux:** `sudo systemctl stop g-risk`, copy `/opt/g-risk/data`, `sudo systemctl start g-risk`.
  - **Docker:** `docker compose stop`, `docker compose cp g-risk:/data ./g-risk-backup`, `docker compose start`.

Also keep a copy of `g-risk.env` and the `certs` folder.

## Upgrading

1. Back up as above.
2. Unpack the new version over the program files, as in step 1. Keep `data`, `certs` and `g-risk.env`: the release files do not contain them. The [changelog](../CHANGELOG.md) says what changed.
3. Start G-Risk again:
   - **Windows:** run `install-windows-service.ps1` again.
   - **Linux:** run `sudo sh deploy/install-linux.sh` again.
   - **Docker:** `docker compose up -d --build`.

Database changes are applied automatically.

## Troubleshooting

Start with `node scripts/setup.mjs --check` in the G-Risk folder: it checks Node.js, the settings, the certificate, the data folder and the port, and says what to fix.

| What you see | What to do |
|---|---|
| The install script says G-Risk did not answer | Read the messages it prints. On Windows, the full log is `data\g-risk.log`; on Linux, `journalctl -u g-risk -n 50`. |
| "Port … is already in use" | Another program, often IIS or another copy of G-Risk, uses that port. Stop it, or run the setup again with another port. |
| "This account may not use port …" | On Linux, run `install-linux.sh`, which allows ports below 1024. When starting G-Risk by hand, use a port above 1023. |
| Colleagues cannot reach the page | Check the firewall (the install scripts open the port; network firewalls between offices may also block it) and that the DNS name points to the server: `ping grisk.corp.local`. |
| "This server does not answer to …" | People used a name or address that isn't in the settings. Run the setup again with that name, or add it to `GRISK_ALLOWED_HOSTS` in `g-risk.env`, then restart. |
| The browser warns that the connection is not private | Expected with the temporary certificate: [trust it](#trust-the-temporary-certificate) or use your organization's certificate. With your own certificate, check that it was issued for the exact name people type. |
| "The setup code is not correct" | Copy it again from `data/setup-code.txt`. Letter case and dashes don't matter. |
| Single sign-on returns an error about the redirect URI | `GRISK_PUBLIC_URL` must be exactly the address people type, and the identity provider must list the redirect URI that G-Risk shows. |
| Live updates are slow behind a proxy | Turn off response buffering for `/api/events` (see the nginx example). |

## Forgotten administrator password

Passwords are stored only in a form that cannot be read back, so a forgotten password is replaced, not recovered. Every register, risk, asset and setting is kept. Another administrator can do it in **People & groups**. If nobody can sign in, run this on the server, in the G-Risk folder:

| Installed with | Command |
|---|---|
| Linux service | `cd /opt/g-risk && sudo -u g-risk node scripts/reset-password.mjs` |
| Windows service, or started by hand | `node scripts/reset-password.mjs` (in an administrator PowerShell, in the G-Risk folder) |
| Docker | `docker compose exec g-risk node scripts/reset-password.mjs` |

1. Without a username, the command lists the local accounts, so you can find yours.
2. Run it again with the username, for example `... reset-password.mjs admin`, and type the new password twice. Nothing is shown while you type.
3. Sign in with the new password. G-Risk can keep running.

Add `--no-mfa` if you also lost the authenticator app for two-step sign-in. A disabled account is enabled again. If sign-in then says there were too many failed attempts, wait 15 minutes or restart G-Risk. Only someone who may write to the data folder on the server can run the command. Accounts from a directory (LDAP, Microsoft 365…) change their password there.

## Removing G-Risk

The data folder is kept in every case; delete it yourself once you no longer need it.

- **Windows:** `powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1 -Uninstall` as administrator. It removes the scheduled task and the firewall rule.
- **Linux:** `sudo sh deploy/install-linux.sh --uninstall`. It removes the service and the firewall rule. Remove the account with `sudo userdel g-risk`.
- **Docker:** `docker compose down`. To also delete the data, add `-v`.

## Settings by hand

The setup writes `g-risk.env` for you. To write it yourself, for example with Docker on a server without Node.js, copy `g-risk.env.example` to `g-risk.env`; every setting is explained there. A shared server needs at least:

```ini
GRISK_HOST=0.0.0.0
GRISK_PUBLIC_URL=https://grisk.corp.local
GRISK_TLS_CERT=./certs/grisk.crt
GRISK_TLS_KEY=./certs/grisk.key
```

`GRISK_PUBLIC_URL` is the address people type. G-Risk uses it to build single sign-on redirect URIs, and refuses requests addressed to any other host name. Add other names and addresses in `GRISK_ALLOWED_HOSTS`.

With Docker, also create `.env` with `GRISK_PUBLISHED_PORT=443` (or the port people use). Docker always runs G-Risk on port 4380 inside the container and forwards that port to it.
