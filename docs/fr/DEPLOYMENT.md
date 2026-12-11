*[English](../DEPLOYMENT.md) · Français*

# Installer G-Risk pour votre organisation

Installez G-Risk sur un serveur, et chacun l'utilise depuis son navigateur. Prévoyez environ 30 minutes.

## 1. Choisir le serveur

Tout serveur Windows Server 2019+, serveur Linux ou hôte Docker de votre réseau interne. Il faut :

- Node.js 22.13 ou version ultérieure. Docker l'embarque.
- Un nom DNS interne, par exemple `grisk.corp.local`.

## 2. Configurer

Copiez `g-risk.env.example` vers `g-risk.env` et définissez au minimum :

```ini
GRISK_HOST=0.0.0.0
GRISK_PUBLIC_URL=https://grisk.corp.local
```

`GRISK_PUBLIC_URL` est l'adresse que les utilisateurs saisissent. G-Risk s'en sert pour construire les URI de redirection de l'authentification unique (SSO), et refuse les requêtes adressées à tout autre nom d'hôte. Ajoutez des alias dans `GRISK_ALLOWED_HOSTS` si nécessaire.

## 3. Activer HTTPS

Sur un serveur partagé, utilisez toujours HTTPS afin que les mots de passe et les cookies de session soient chiffrés sur le réseau. Choisissez l'une des options.

**A. G-Risk sert lui-même HTTPS.** Obtenez un certificat pour `grisk.corp.local` auprès de votre autorité de certification interne. Active Directory Certificate Services convient. Enregistrez le certificat (PEM, avec sa chaîne) et la clé privée, puis :

```ini
GRISK_TLS_CERT=./certs/grisk.crt
GRISK_TLS_KEY=./certs/grisk.key
GRISK_PORT=443
```

**B. Derrière votre proxy inverse existant** (IIS ARR, nginx, Apache, F5, Traefik…) :

- Laissez G-Risk sur `GRISK_HOST=127.0.0.1` et faites terminer TLS par le proxy.
- Définissez `GRISK_TRUST_PROXY=1`.
- Faites transmettre `Host`, `X-Forwarded-For` et `X-Forwarded-Proto` par le proxy.
- Désactivez la mise en mémoire tampon des réponses pour `/api/events`, qui transporte les mises à jour en direct, afin qu'elles arrivent immédiatement. Exemple pour nginx :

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

## 4. L'exécuter comme service

**Windows Server.** Dans une session PowerShell élevée, depuis le dossier de G-Risk :

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
```

Ce script enregistre une tâche planifiée qui :

- démarre G-Risk au démarrage de la machine,
- le redémarre s'il s'arrête,
- l'exécute sous le compte NETWORK SERVICE.

Ouvrez le port dans le pare-feu, comme l'explique le script.

**Linux (systemd) :** suivez les instructions en tête du fichier `deploy/g-risk.service`.

**Docker :** modifiez `docker-compose.yml`, puis exécutez :

```sh
docker compose up -d
```

## 5. Première connexion

Ouvrez `GRISK_PUBLIC_URL`. Le premier visiteur crée le compte administrateur : faites-le donc immédiatement après l'installation.

## 6. Connecter votre annuaire

*Administration → Connexion et annuaires.* Chaque connexion dispose d'un modèle, d'un bouton **Tester** et de **règles d'association de groupes**. Une règle transforme l'appartenance à un groupe de l'annuaire en rôle G-Risk, en groupe G-Risk, ou les deux. Par exemple :

- `CN=GRC-Managers,OU=Groups,DC=corp,DC=local` → Gestionnaire de risques + groupe « Risk office »
- `CN=Internal-Audit,…` → Auditeur

Lorsque l'option « Seules les personnes d'un groupe associé peuvent se connecter » est cochée, personne d'autre ne peut entrer.

### Active Directory / LDAP

Cette méthode ne nécessite aucun accès à Internet.

1. Créez dans AD un compte de service en lecture seule, par exemple `svc-grisk`.
2. Choisissez le modèle *Microsoft Active Directory* et renseignez :
   - **URL de l'annuaire :** `ldaps://dc01.corp.local:636`.
   - **DN de base :** `DC=corp,DC=local`.
   - **DN et mot de passe du compte de service.**
   - **Certificat de l'autorité de certification :** si les certificats de vos contrôleurs de domaine sont émis par une autorité de certification interne, collez son certificat racine (PEM).
3. Cochez « Inclure les groupes imbriqués » pour que l'appartenance via des groupes imbriqués soit prise en compte.
4. Cliquez sur **Tester**, d'abord sans identifiants, puis avec l'identifiant et le mot de passe d'un collègue. Le test liste ses groupes, ce qui vous permet de copier les DN exacts dans les règles d'association.

Les utilisateurs se connectent avec `jdoe` ou `jdoe@corp.local` et leur mot de passe Windows habituel.

**Microsoft 365 sans Internet :** si vos comptes Microsoft 365 sont synchronisés depuis l'AD local (Entra Connect), cette connexion LDAP fournit les mêmes comptes et mots de passe, entièrement au sein de votre réseau.

### Microsoft 365 / Entra ID

Cette méthode exige que les navigateurs et le serveur puissent joindre `login.microsoftonline.com`.

1. Dans le centre d'administration Entra, allez dans **App registrations → New registration**.
   - **Redirect URI :** type *Web*, avec la valeur affichée dans G-Risk, de la forme `https://grisk.corp.local/api/auth/oidc/<id>/callback`. G-Risk affiche l'URI exacte après l'enregistrement de la connexion ; ajoutez-la alors à l'enregistrement d'application.
2. Sous **Certificates & secrets**, créez un secret client.
3. Facultatif : sous **Token configuration → Add groups claim**, choisissez les groupes de sécurité. Entra envoie alors les **identifiants d'objet** (Object ID) des groupes : utilisez ces identifiants dans les règles d'association. Les rôles d'application arrivent sous la forme `role:<RoleName>`.
4. Dans G-Risk, choisissez le modèle *Microsoft Entra ID* et renseignez :
   - **Émetteur (Issuer) :** `https://login.microsoftonline.com/<tenant-id>/v2.0`.
   - **ID client (Client ID)** et **secret client**.

### ADFS (sur site)

Créez un *Application Group → Server application* dans AD FS 2016 ou ultérieur, avec l'URI de redirection fournie par G-Risk. Choisissez ensuite le modèle *ADFS* avec l'émetteur `https://adfs.corp.local/adfs`. Cette méthode ne nécessite aucun accès à Internet.

### Keycloak, Okta, Authentik, Ping, Google Workspace…

Utilisez le modèle correspondant ou *Generic OpenID Connect*. Tout fournisseur d'identité conforme aux standards fonctionne.

### Paramètres de sécurité recommandés

Définissez-les dans *Administration → Connexion et annuaires → Politique de sécurité* :

- Exiger l'authentification à deux facteurs (2FA) pour les comptes locaux.
- Une fois que tout le monde se connecte via l'annuaire, envisagez de désactiver les comptes locaux. Conservez un administrateur capable de se connecter.

## 7. Charte graphique et IA

- *Administration → Charte graphique :* logo, couleurs, police des rapports, mention de classification.
- *Administration → Assistant IA :* désactivé par défaut. Pour une IA qui reste sur votre réseau, exécutez [Ollama](https://ollama.com) ou LM Studio sur une machine interne et choisissez *OpenAI-compatible*.

## Sauvegardes

- **Pendant l'exécution :** *Administration → Système et prérequis → Télécharger une sauvegarde* produit une copie JSON des registres, risques, commentaires, méthodologies, groupes, partages et de la charte graphique.
- **Copie complète**, y compris les utilisateurs, les paramètres de connexion et le journal d'audit : arrêtez G-Risk, copiez le dossier de données, puis redémarrez-le. Vous pouvez aussi utiliser un instantané du système de fichiers.

## Mise à niveau

1. Arrêtez G-Risk.
2. Sauvegardez le dossier de données.
3. Remplacez les fichiers du programme par la nouvelle version. Conservez `data/` et `g-risk.env`.
4. Démarrez G-Risk. Les modifications de la base de données sont appliquées automatiquement.
