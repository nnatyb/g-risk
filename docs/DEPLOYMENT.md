# Installing G-Risk for your organization

Install G-Risk on one server, and everyone uses it from their browser. Allow about 30 minutes.

## 1. Choose the server

Any Windows Server 2019+, Linux server or Docker host on your internal network. It needs:

- Node.js 22.13 or newer. Docker brings its own.
- An internal DNS name, for example `grisk.corp.local`.

## 2. Configure

Copy `g-risk.env.example` to `g-risk.env` and set at least:

```ini
GRISK_HOST=0.0.0.0
GRISK_PUBLIC_URL=https://grisk.corp.local
```

`GRISK_PUBLIC_URL` is the address people type. G-Risk uses it to build single sign-on redirect URIs, and refuses requests addressed to any other host name. Add aliases in `GRISK_ALLOWED_HOSTS` if needed.

## 3. Turn on HTTPS

On a shared server, always use HTTPS so passwords and session cookies are encrypted on the network. Choose one option.

**A. G-Risk serves HTTPS itself.** Get a certificate for `grisk.corp.local` from your internal certificate authority. Active Directory Certificate Services is fine. Save the certificate (PEM, with its chain) and the private key, then:

```ini
GRISK_TLS_CERT=./certs/grisk.crt
GRISK_TLS_KEY=./certs/grisk.key
GRISK_PORT=443
```

**B. Behind your existing reverse proxy** (IIS ARR, nginx, Apache, F5, Traefik…):

- Keep G-Risk on `GRISK_HOST=127.0.0.1` and let the proxy terminate TLS.
- Set `GRISK_TRUST_PROXY=1`.
- Make the proxy forward `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`.
- Disable response buffering for `/api/events`, which carries live updates, so they flow immediately. nginx example:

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
  proxy_buffering off;
  proxy_read_timeout 1h;
}
```

## 4. Run it as a service

**Windows Server.** In an elevated PowerShell, from the G-Risk folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
```

This registers a scheduled task that:

- starts G-Risk at boot,
- restarts it if it stops,
- runs it as NETWORK SERVICE.

Open the port in the firewall, as the script explains.

**Linux (systemd):** follow the instructions at the top of `deploy/g-risk.service`.

**Docker:** edit `docker-compose.yml`, then run:

```sh
docker compose up -d
```

## 5. First sign-in

Open `GRISK_PUBLIC_URL`. The first visitor creates the administrator account, so do this immediately after installation.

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

- *Administration → Branding:* logo, colors, report font, classification marking.
- *Administration → AI assistant:* off by default. For AI that stays on your network, run [Ollama](https://ollama.com) or LM Studio on an internal machine and choose *OpenAI-compatible*.

## Backups

- **While running:** *Administration → System & requirements → Download backup* produces a JSON copy of registers, risks, comments, methodologies, groups, sharing and branding.
- **Complete copy**, including users, sign-in settings and the audit log: stop G-Risk, copy the data folder, start it again. Or use a file-system snapshot.

## Upgrading

1. Stop G-Risk.
2. Back up the data folder.
3. Replace the program files with the new version. Keep `data/` and `g-risk.env`.
4. Start G-Risk. Database changes are applied automatically.
