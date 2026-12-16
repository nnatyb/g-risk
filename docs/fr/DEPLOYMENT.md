*[English](../DEPLOYMENT.md) · Français*

# Installer G-Risk pour votre organisation

Installez G-Risk une seule fois sur un serveur, et chacun l'utilise depuis son navigateur. Prévoyez environ 30 minutes. Chaque étape indique exactement quoi saisir, et chaque script vérifie son propre travail et explique ce qu'il faut corriger.

*Vous utilisez G-Risk seul sur votre ordinateur ? Ce guide ne vous concerne pas : consultez « Démarrer en 3 étapes » dans le [README](../../README.fr.md).*

## Ce qu'il vous faut

- **Un serveur sur votre réseau interne** : Windows Server 2019 ou ultérieur, un serveur Linux avec systemd, ou toute machine exécutant Docker.
- **Des droits d'administrateur** sur ce serveur.
- **Node.js 22.13 ou version ultérieure**, installé pour tous les utilisateurs avec le programme d'installation LTS de [nodejs.org](https://nodejs.org). Inutile avec Docker.
- **Un nom pour le serveur**, que les utilisateurs saisiront, par exemple `grisk.corp.local`. Demandez à votre équipe informatique de le créer dans le DNS, en le faisant pointer vers le serveur. En attendant, le nom propre du serveur ou son adresse IP fonctionnent.
- **Facultatif : un certificat HTTPS** pour ce nom, fourni par votre organisation. Si vous n'en avez pas encore, l'installation crée un certificat temporaire.

## 1. Copier G-Risk sur le serveur

Téléchargez la [dernière version](https://github.com/nnatyb/g-risk/releases/latest) (`.zip` pour Windows, `.tar.gz` pour Linux) et décompressez-la dans un dossier permanent :

- **Windows :** `C:\G-Risk`
- **Linux :** `/opt/g-risk`, par exemple `sudo mkdir -p /opt/g-risk && sudo tar -xzf g-risk-0.1.0.tar.gz -C /opt/g-risk --strip-components=1`. Évitez les dossiers personnels : le compte de service ne peut pas les lire.
- **Docker :** n'importe quel dossier.

## 2. Lancer l'installation guidée

Dans le dossier de G-Risk :

- **Windows :** double-cliquez sur `setup.bat`.
- **Linux ou Docker :** exécutez `node scripts/setup.mjs` (avec Docker et sans Node.js sur le serveur, consultez [Paramètres à la main](#paramètres-à-la-main)).

L'installation pose quatre questions, affichées en anglais. Appuyez sur Entrée pour accepter la réponse proposée.

| Question | Quoi répondre |
|---|---|
| How will G-Risk be used? (Comment G-Risk sera-t-il utilisé ?) | **Shared** (partagé). |
| Server name people will type (Nom du serveur que les utilisateurs saisiront) | Le nom DNS fourni par l'équipe informatique, par exemple `grisk.corp.local`. |
| How will it run on this server? (Comment s'exécutera-t-il sur ce serveur ?) | Service Windows, service Linux ou Docker. |
| Which certificate? (Quel certificat ?) | **Certificat temporaire** pour commencer ; **fichiers PEM** ou **fichier .pfx** si votre organisation vous en a fourni un ; **serveur web existant** si IIS, nginx ou Apache gère déjà HTTPS sur cette machine. |

Elle écrit ensuite le fichier de paramètres `g-risk.env`, crée le certificat si vous en avez choisi un, vérifie l'ensemble et affiche l'étape suivante. Relancez-la chaque fois que vous voulez modifier vos réponses : les paramètres précédents sont conservés dans `g-risk.env.bak`.

Pour vérifier les paramètres plus tard, par exemple après avoir modifié `g-risk.env` à la main :

```sh
node scripts/setup.mjs --check
```

## 3. Démarrer G-Risk en arrière-plan

Choisissez la section correspondant à votre serveur. Chaque script démarre G-Risk au démarrage de la machine, le redémarre s'il s'arrête, vérifie qu'il répond et affiche l'adresse à ouvrir. Relancez le même script après avoir modifié les paramètres : il redémarre G-Risk avec ceux-ci.

### Windows Server

Cliquez avec le bouton droit sur **PowerShell**, choisissez **Exécuter en tant qu'administrateur**, puis :

```powershell
cd C:\G-Risk
powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
```

Le script :

- vérifie les paramètres avec `setup.mjs --check` et s'arrête si quelque chose doit être corrigé,
- enregistre la tâche planifiée **G-Risk**, qui s'exécute sous le compte à privilèges réduits NETWORK SERVICE,
- autorise ce compte à lire le dossier de G-Risk et à écrire uniquement dans son dossier `data`,
- ouvre le port dans le Pare-feu Windows Defender pour les réseaux de domaine et privés (ajoutez `-NoFirewall` pour ignorer cette étape),
- attend que G-Risk réponde et affiche le code d'installation à usage unique.

Les messages sont écrits dans `data\g-risk.log`. Pour arrêter ou démarrer G-Risk : `Stop-ScheduledTask G-Risk`, `Start-ScheduledTask G-Risk`.

### Linux (systemd)

```sh
cd /opt/g-risk
sudo sh deploy/install-linux.sh
```

Le script :

- vérifie les paramètres et s'arrête si quelque chose doit être corrigé,
- crée le compte système `g-risk`, qui peut lire le programme et écrire uniquement dans son dossier `data`,
- installe le service systemd `g-risk` avec un durcissement (système en lecture seule, dossier temporaire privé, aucune élévation de privilèges),
- autorise le port 443, ou tout port inférieur à 1024, si vous en avez choisi un,
- ouvre le port dans `ufw` ou `firewalld` si l'un d'eux est actif,
- attend que G-Risk réponde et affiche le code d'installation à usage unique.

Messages : `journalctl -u g-risk -f`. Redémarrage : `sudo systemctl restart g-risk`.

Si `sudo` ne trouve pas Node.js (par exemple lorsqu'il a été installé avec nvm), installez plutôt Node.js pour tous les utilisateurs, ou exécutez `sudo NODE=$(command -v node) sh deploy/install-linux.sh`.

### Docker

```sh
docker compose up -d --build
docker compose logs g-risk
```

La première commande construit l'image et démarre G-Risk, qui redémarre ensuite avec Docker. La seconde affiche ses messages, dont le code d'installation à usage unique. Vos données restent dans le volume `g-risk-data` lorsque le conteneur est remplacé. Le conteneur lit `g-risk.env`, et l'installation écrit le port publié dans `.env`.

## 4. Créer l'administrateur

Ouvrez l'adresse affichée par le script, par exemple `https://grisk.corp.local`. La première page crée le compte administrateur et demande le **code d'installation à usage unique**, afin que personne d'autre sur le réseau ne puisse s'approprier une nouvelle installation. Le code est :

- affiché par le script d'installation et au démarrage de G-Risk,
- présent dans `data/setup-code.txt` et dans le fichier journal (`data\g-risk.log` sous Windows, `journalctl -u g-risk` sous Linux, `docker compose logs g-risk` avec Docker).

Il reste le même d'un redémarrage à l'autre et est supprimé dès que l'administrateur existe. Lorsque G-Risk ne répond que sur son propre ordinateur, aucun code n'est demandé.

Avec un certificat temporaire, le navigateur avertit d'abord que la connexion n'est pas privée : consultez [Faire confiance au certificat temporaire](#faire-confiance-au-certificat-temporaire).

## 5. HTTPS

Sur un serveur partagé, utilisez toujours HTTPS afin que les mots de passe et les cookies de session soient chiffrés sur le réseau.

### Faire confiance au certificat temporaire

Le certificat temporaire vous permet de commencer immédiatement. Les navigateurs affichent un avertissement tant que chaque ordinateur ne lui fait pas confiance ; il est donc préférable de le remplacer par un certificat de votre organisation (section suivante). Pour lui faire confiance en attendant, copiez `certs/grisk.crt` depuis le serveur, puis :

- **Nombreux ordinateurs Windows :** dans la Gestion des stratégies de groupe, modifiez une stratégie liée aux ordinateurs, allez dans *Configuration ordinateur → Stratégies → Paramètres Windows → Paramètres de sécurité → Stratégies de clé publique → Autorités de certification racines de confiance*, et importez `grisk.crt`.
- **Un seul ordinateur Windows :** double-cliquez sur `grisk.crt` → **Installer le certificat** → **Ordinateur local** → **Placer tous les certificats dans le magasin suivant** → **Autorités de certification racines de confiance**.
- **Mac :** double-cliquez sur `grisk.crt`, ajoutez-le au trousseau **Système** dans **Trousseaux d'accès**, ouvrez-le et réglez **Lors de l'utilisation de ce certificat** sur **Toujours approuver**.

Le certificat temporaire est valable 13 mois. `setup.mjs --check` vous avertit 30 jours avant son expiration ; relancez l'installation pour en créer un nouveau.

### Utiliser le certificat de votre organisation

Demandez à votre équipe informatique un certificat pour le nom du serveur. Avec les services de certificats Active Directory, le modèle *Serveur Web* est le choix habituel. Vous recevez soit :

- **des fichiers PEM** : un certificat (`.crt` ou `.pem`, avec sa chaîne) et une clé privée (`.key`), soit
- **un fichier `.pfx` ou `.p12`** et son mot de passe, tel que Windows l'exporte.

Copiez-les dans le dossier `certs`, relancez l'installation, choisissez l'option de certificat correspondante, puis relancez le script d'installation.

### Derrière un serveur web existant (proxy inverse)

Si IIS (avec Application Request Routing), nginx, Apache, F5 ou Traefik gère déjà HTTPS sur le même serveur, choisissez **serveur web existant** dans l'installation. G-Risk ne répond alors que sur `127.0.0.1`, fait confiance aux en-têtes `X-Forwarded-For` et `X-Forwarded-Proto` du proxy, et n'a besoin d'aucune règle de pare-feu. Configurez le proxy pour qu'il :

- transfère vers `http://127.0.0.1:4380` (ou le port que vous avez choisi),
- transmette les en-têtes `Host`, `X-Forwarded-For` et `X-Forwarded-Proto`,
- ne mette pas en mémoire tampon `/api/events`, qui transporte les mises à jour en direct.

Exemple pour nginx :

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

## 6. Connecter votre annuaire

*Administration → Connexion et annuaires.* Chaque connexion dispose d'un modèle, d'un bouton **Tester** et de **règles de correspondance de groupes**. Une règle transforme l'appartenance à un groupe de l'annuaire en rôle G-Risk, en groupe G-Risk, ou les deux. Par exemple :

- `CN=GRC-Managers,OU=Groups,DC=corp,DC=local` → Gestionnaire des risques + groupe « Risk office »
- `CN=Internal-Audit,…` → Auditeur

Lorsque **Seules les personnes appartenant à un groupe associé peuvent se connecter** est cochée, personne d'autre ne peut entrer.

### Active Directory / LDAP

Cette méthode ne nécessite aucun accès à Internet.

1. Créez dans AD un compte de service en lecture seule, par exemple `svc-grisk`.
2. Choisissez le modèle *Microsoft Active Directory* et renseignez :
   - **URL de l'annuaire :** `ldaps://dc01.corp.local:636`.
   - **DN de base :** `DC=corp,DC=local`.
   - **DN et mot de passe du compte de service.**
   - **Certificat d'autorité :** si les certificats de vos contrôleurs de domaine sont émis par une autorité de certification interne, collez son certificat racine (PEM).
3. Cochez **Inclure les groupes imbriqués** pour que l'appartenance via des groupes imbriqués soit prise en compte.
4. Cliquez sur **Tester**, d'abord sans identifiants, puis avec le nom d'utilisateur et le mot de passe d'un collègue. Le test liste ses groupes, ce qui vous permet de copier les DN exacts dans les règles de correspondance.

Les utilisateurs se connectent avec `jdoe` ou `jdoe@corp.local` et leur mot de passe Windows habituel.

**Microsoft 365 sans Internet :** si vos comptes Microsoft 365 sont synchronisés depuis l'AD local (Entra Connect), cette connexion LDAP fournit les mêmes comptes et mots de passe, entièrement au sein de votre réseau.

### Microsoft 365 / Entra ID

Cette méthode exige que les navigateurs et le serveur puissent joindre `login.microsoftonline.com`.

1. Dans le centre d'administration Microsoft Entra, allez dans **Inscriptions d'applications → Nouvelle inscription**.
   - **URI de redirection :** type *Web*, avec la valeur affichée dans G-Risk, de la forme `https://grisk.corp.local/api/auth/oidc/<id>/callback`. G-Risk affiche l'URI exacte après l'enregistrement de la connexion ; ajoutez-la alors à l'inscription d'application.
2. Sous **Certificats et secrets**, créez un secret client.
3. Facultatif : sous **Configuration du jeton → Ajouter une revendication de groupes**, choisissez les groupes de sécurité. Entra envoie alors les **ID d'objet** des groupes : utilisez ces ID dans les règles de correspondance. Les rôles d'application arrivent sous la forme `role:<RoleName>`.
4. Dans G-Risk, choisissez le modèle *Microsoft Entra ID* et renseignez :
   - **URL de l'émetteur (issuer) :** `https://login.microsoftonline.com/<tenant-id>/v2.0`.
   - **ID client (application)** et **secret client**.

### ADFS (sur site)

Créez un *Groupe d'applications → Application serveur* dans AD FS 2016 ou ultérieur, avec l'URI de redirection fournie par G-Risk. Choisissez ensuite le modèle *Active Directory Federation Services (sur site)* avec l'émetteur `https://adfs.corp.local/adfs`. Cette méthode ne nécessite aucun accès à Internet.

### Keycloak, Okta, Authentik, Ping, Google Workspace…

Utilisez le modèle correspondant ou *Autre fournisseur OpenID Connect*. Tout fournisseur conforme aux standards fonctionne.

### Paramètres de sécurité recommandés

Définissez-les dans *Administration → Connexion et annuaires → Politique de sécurité* :

- Exiger l'authentification à deux facteurs pour les comptes locaux.
- Une fois que tout le monde se connecte via l'annuaire, envisagez de désactiver les comptes locaux. Conservez un administrateur capable de se connecter.

## 7. Charte graphique et IA

- *Administration → Charte graphique :* logo, couleurs, police des rapports, mention de classification, et langue par défaut (anglais ou français) pour les personnes qui n'en ont pas choisi.
- *Administration → Assistant IA :* désactivé par défaut. Pour une IA qui reste sur votre réseau, exécutez [Ollama](https://ollama.com) ou LM Studio sur une machine interne et choisissez *Compatible OpenAI*.

## Sauvegardes

- **Pendant l'exécution :** *Administration → Système et prérequis → Télécharger une sauvegarde* produit une copie JSON des registres, risques, commentaires, méthodologies, groupes, partages et de la charte graphique.
- **Copie complète**, y compris les utilisateurs, les paramètres de connexion et le journal d'audit : arrêtez G-Risk, copiez le dossier de données, puis redémarrez-le. Vous pouvez aussi utiliser un instantané du système de fichiers.
  - **Windows :** `Stop-ScheduledTask G-Risk`, copiez `C:\G-Risk\data`, `Start-ScheduledTask G-Risk`.
  - **Linux :** `sudo systemctl stop g-risk`, copiez `/opt/g-risk/data`, `sudo systemctl start g-risk`.
  - **Docker :** `docker compose stop`, `docker compose cp g-risk:/data ./g-risk-backup`, `docker compose start`.

Conservez aussi une copie de `g-risk.env` et du dossier `certs`.

## Mise à niveau

1. Sauvegardez comme indiqué ci-dessus.
2. Décompressez la nouvelle version par-dessus les fichiers du programme, comme à l’étape 1. Conservez `data`, `certs` et `g-risk.env` : les fichiers de la version ne les contiennent pas. Le [journal des versions](../../CHANGELOG.md) (en anglais) indique ce qui a changé.
3. Redémarrez G-Risk :
   - **Windows :** relancez `install-windows-service.ps1`.
   - **Linux :** relancez `sudo sh deploy/install-linux.sh`.
   - **Docker :** `docker compose up -d --build`.

Les modifications de la base de données sont appliquées automatiquement.

## Dépannage

Commencez par `node scripts/setup.mjs --check` dans le dossier de G-Risk : la commande vérifie Node.js, les paramètres, le certificat, le dossier de données et le port, et indique ce qu'il faut corriger.

| Ce que vous voyez | Que faire |
|---|---|
| Le script d'installation indique que G-Risk n'a pas répondu | Lisez les messages qu'il affiche. Sous Windows, le journal complet est `data\g-risk.log` ; sous Linux, `journalctl -u g-risk -n 50`. |
| « Port … is already in use » (port déjà utilisé) | Un autre programme, souvent IIS ou une autre copie de G-Risk, utilise ce port. Arrêtez-le, ou relancez l'installation avec un autre port. |
| « This account may not use port … » (ce compte ne peut pas utiliser le port) | Sous Linux, exécutez `install-linux.sh`, qui autorise les ports inférieurs à 1024. Si vous démarrez G-Risk à la main, utilisez un port supérieur à 1023. |
| Les collègues ne peuvent pas atteindre la page | Vérifiez le pare-feu (les scripts d'installation ouvrent le port ; des pare-feu réseau entre sites peuvent aussi le bloquer) et que le nom DNS pointe vers le serveur : `ping grisk.corp.local`. |
| « Ce serveur ne répond pas au nom … » | Les utilisateurs ont saisi un nom ou une adresse absent des paramètres. Relancez l'installation avec ce nom, ou ajoutez-le à `GRISK_ALLOWED_HOSTS` dans `g-risk.env`, puis redémarrez. |
| Le navigateur avertit que la connexion n'est pas privée | Normal avec le certificat temporaire : [faites-lui confiance](#faire-confiance-au-certificat-temporaire) ou utilisez le certificat de votre organisation. Avec votre propre certificat, vérifiez qu'il a été émis pour le nom exact que les utilisateurs saisissent. |
| « Le code d'installation est incorrect » | Copiez-le à nouveau depuis `data/setup-code.txt`. Les majuscules et les tirets n'ont pas d'importance. |
| L'authentification unique renvoie une erreur sur l'URI de redirection | `GRISK_PUBLIC_URL` doit être exactement l'adresse que les utilisateurs saisissent, et le fournisseur d'identité doit enregistrer l'URI de redirection affichée par G-Risk. |
| Les mises à jour en direct sont lentes derrière un proxy | Désactivez la mise en mémoire tampon des réponses pour `/api/events` (voir l'exemple nginx). |

## Mot de passe administrateur oublié

Les mots de passe sont stockés sous une forme qui ne peut pas être relue : un mot de passe oublié est remplacé, pas récupéré. Registres, risques, actifs et paramètres sont conservés. Un autre administrateur peut le faire dans **Personnes et groupes**. Si plus personne ne peut se connecter, lancez ceci sur le serveur, dans le dossier de G-Risk :

| Installé comme | Commande |
|---|---|
| Service Linux | `cd /opt/g-risk && sudo -u g-risk node scripts/reset-password.mjs` |
| Service Windows, ou démarré à la main | `node scripts/reset-password.mjs` (dans un PowerShell administrateur, dans le dossier de G-Risk) |
| Docker | `docker compose exec g-risk node scripts/reset-password.mjs` |

1. Sans nom d'utilisateur, la commande liste les comptes locaux, pour retrouver le vôtre.
2. Relancez-la avec le nom d'utilisateur, par exemple `... reset-password.mjs admin`, et saisissez deux fois le nouveau mot de passe. Rien ne s'affiche pendant la saisie.
3. Connectez-vous avec le nouveau mot de passe. G-Risk peut rester démarré.

Ajoutez `--no-mfa` si vous avez aussi perdu l'application d'authentification de la connexion en deux étapes. Un compte désactivé est réactivé. Si la connexion indique ensuite trop de tentatives échouées, attendez 15 minutes ou redémarrez G-Risk. Seule une personne autorisée à écrire dans le dossier de données du serveur peut lancer la commande. Les comptes d'un annuaire (LDAP, Microsoft 365…) changent leur mot de passe dans l'annuaire.

## Désinstaller G-Risk

Le dossier de données est conservé dans tous les cas ; supprimez-le vous-même lorsque vous n'en avez plus besoin.

- **Windows :** `powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1 -Uninstall` en tant qu'administrateur. La commande supprime la tâche planifiée et la règle de pare-feu.
- **Linux :** `sudo sh deploy/install-linux.sh --uninstall`. La commande supprime le service et la règle de pare-feu. Supprimez le compte avec `sudo userdel g-risk`.
- **Docker :** `docker compose down`. Pour supprimer aussi les données, ajoutez `-v`.

## Paramètres à la main

L'installation écrit `g-risk.env` pour vous. Pour l'écrire vous-même, par exemple avec Docker sur un serveur sans Node.js, copiez `g-risk.env.example` vers `g-risk.env` ; chaque paramètre y est expliqué. Un serveur partagé nécessite au minimum :

```ini
GRISK_HOST=0.0.0.0
GRISK_PUBLIC_URL=https://grisk.corp.local
GRISK_TLS_CERT=./certs/grisk.crt
GRISK_TLS_KEY=./certs/grisk.key
```

`GRISK_PUBLIC_URL` est l'adresse que les utilisateurs saisissent. G-Risk s'en sert pour construire les URI de redirection de l'authentification unique, et refuse les requêtes adressées à tout autre nom d'hôte. Ajoutez les autres noms et adresses dans `GRISK_ALLOWED_HOSTS`.

Avec Docker, créez aussi `.env` contenant `GRISK_PUBLISHED_PORT=443` (ou le port utilisé par les utilisateurs). Docker exécute toujours G-Risk sur le port 4380 à l'intérieur du conteneur et redirige ce port vers celui-ci.
