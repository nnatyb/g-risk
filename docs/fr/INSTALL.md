*[English](../INSTALL.md) · Français*

# Installer CYPHER-Risk avec le programme d’installation

Un seul fichier à télécharger, rien d’autre à installer : le programme contient tout ce dont CYPHER-Risk a besoin. CYPHER-Risk démarre tout seul avec l’ordinateur, et une mise à jour garde vos données. *Pour Docker, Kubernetes ou une installation à la main, voir [DEPLOYMENT.md](DEPLOYMENT.md).*

## Choisir votre fichier

Prenez-le dans la [dernière version](https://github.com/nnatyb/g-risk/releases/latest).

| Votre ordinateur | Fichier |
|---|---|
| Windows 10, 11, ou Server 2019 et ultérieur | `CYPHER-Risk-…-windows-x64-setup.exe` |
| Windows 11 avec un processeur Arm | `CYPHER-Risk-…-windows-arm64-setup.exe` |
| Tout Mac, puce Apple ou Intel, macOS 13.5 ou ultérieur | `CYPHER-Risk-…-mac.pkg` |
| Ubuntu 20.04, Debian 10 et ultérieurs | `cypher-risk_…_amd64.deb` (Arm : `_arm64.deb`) |
| Fedora, Red Hat, Rocky, AlmaLinux 8 et ultérieurs | `cypher-risk-…x86_64.rpm` (Arm : `.aarch64.rpm`) |
| Un autre Linux, ou sans droits d’administrateur | `cypher-risk-…-linux-x64.tar.gz` |

**Le fichier est-il intact ?** Comparez son empreinte avec la ligne de `SHA256SUMS.txt` de la même version. Windows : `Get-FileHash FICHIER`. Mac : `shasum -a 256 FICHIER`. Linux : `sha256sum FICHIER`.

## Windows

1. Double-cliquez sur le fichier. Si Windows affiche *Windows a protégé votre ordinateur*, le fichier n’est pas signé ou pas encore bien connu. Vérifiez son empreinte, puis choisissez **Informations complémentaires → Exécuter quand même**.
2. Acceptez la demande de droits d’administrateur, puis suivez les pages : licence, usage, dossier.
3. Choisissez **Cet ordinateur seulement**, ou **Des collègues, par le réseau** sur un serveur. Si un port est pris, le programme en propose un autre.
4. CYPHER-Risk s’ouvre dans votre navigateur. Créez le compte administrateur.

CYPHER-Risk est ensuite dans le menu Démarrer, avec ses réglages et sa réparation, et un fichier d’assistance.

### Le déplacer d’Ubuntu (WSL) vers Windows

CYPHER-Risk installé dans un Linux à l’intérieur de Windows s’arrête quand ce Linux se ferme. Installé dans Windows, il démarre avec l’ordinateur, avant toute ouverture de session, sans fenêtre à garder ouverte.

1. Lancez l’installation. Elle cherche CYPHER-Risk dans votre Linux pendant quelques secondes, puis propose **Le déplacer ici depuis Linux**. Si CYPHER-Risk est déjà installé dans Windows, choisissez **Déplacer mes données ici depuis Ubuntu** : ce qui s’y trouve est mis de côté.
2. Elle arrête CYPHER-Risk dans Linux, copie la base de données, les paramètres, les fichiers et le certificat, puis compare chaque table et chaque fichier. Cela prend une à deux minutes.
3. Celui de Linux n’est désactivé qu’une fois que CYPHER-Risk répond dans Windows. Ses fichiers y restent. En cas d’échec, celui de Linux redémarre.

L’adresse ne change pas, par exemple `https://localhost:4380`, ni les comptes et les mots de passe. Après le déplacement, seul cet ordinateur peut l’ouvrir : choisissez **Modifier** pour le partager de nouveau. Ouvrez la session Windows du compte qui utilise ce Linux.

**Pour revenir en arrière :** menu Démarrer, *Réglages et réparation de CYPHER-Risk*, **Revenir à Ubuntu**. CYPHER-Risk y fonctionne avec ses données d’avant le déplacement. Ce que vous avez changé depuis dans Windows reste dans `C:\ProgramData\CYPHER-Risk`. La même page permet de le déplacer de nouveau plus tard.

## Mac

1. Double-cliquez sur le fichier `.pkg`. Si macOS le bloque, vérifiez son empreinte, puis ouvrez *Réglages Système → Confidentialité et sécurité* et choisissez **Ouvrir quand même**.
2. Suivez les pages et saisissez le mot de passe de votre Mac quand il est demandé.
3. CYPHER-Risk s’ouvre dans votre navigateur. Créez le compte administrateur. Ensuite, ouvrez **CYPHER-Risk** dans Applications.

Il démarre avec le Mac, avant toute ouverture de session. **CYPHER-Risk Settings**, aussi dans Applications, permet de le redémarrer, de le partager, de créer un fichier d’assistance ou de le désinstaller.

## Linux

```sh
sudo apt install ./cypher-risk_*_amd64.deb      # Ubuntu, Debian
sudo dnf install ./cypher-risk-*.x86_64.rpm     # Fedora, Red Hat, Rocky, AlmaLinux
cypher-risk open
```

Le paquet ajoute le service `cypher-risk`, qui fonctionne sous son propre compte. Deux bibliothèques du système peuvent être téléchargées depuis votre distribution (`libatomic`, `libstdc++`).

**Version portable :** décompressez le `.tar.gz` dans un dossier à vous et lancez `./start.sh`. Il n’y a pas de service, et les données restent dans ce dossier.

## Le partager avec vos collègues

- **Windows :** menu Démarrer, *Réglages et réparation de CYPHER-Risk*, **Changer**.
- **Mac :** *CYPHER-Risk Settings* dans Applications, **Changer l’usage**. Les questions sont posées dans Terminal.
- **Linux :** `sudo cypher-risk setup`

Choisissez l’usage *partagé*, le nom que chacun saisira et le certificat. La première page demande ensuite un code à usage unique, affiché à la fin. Sur Mac et Linux, ouvrez vous-même le port dans le pare-feu s’il y en a un. [DEPLOYMENT.md](DEPLOYMENT.md#5-https) explique les certificats et les annuaires.

Avec le certificat provisoire, la dernière page de l’installation Windows propose de **faire confiance à son certificat sur cet ordinateur**. Gardez la case cochée : sinon, les navigateurs peuvent refuser la page, sans possibilité de continuer si un autre programme du même ordinateur, comme CYPHER GRC-Hub, impose un HTTPS strict. Les ordinateurs de vos collègues doivent [l’approuver aussi](DEPLOYMENT.md#faire-confiance-au-certificat-temporaire), ou utilisez un certificat de votre organisation. La désinstallation retire cette confiance.

## Mettre à jour

Installez le nouveau fichier par-dessus l’ancien. Le programme :

1. vérifie l’ordinateur avant toute modification,
2. fait une sauvegarde complète des données, des paramètres et du programme,
3. remplace le programme et attend que CYPHER-Risk réponde,
4. s’il ne répond pas, remet la version précédente avec ses données, et le dit.

Une version plus ancienne que celle installée est refusée : elle pourrait endommager des données qu’elle ne connaît pas. Les cinq dernières sauvegardes sont gardées.

**Depuis un ancien dossier** (version 0.1, quand l’application s’appelait G-Risk, ou installation à la main) :

- **Windows :** le programme le trouve et propose de le reprendre.
- **Linux :** le paquet reprend le dossier du service en marche. L’ancien dossier n’est pas modifié, et il sert de nouveau si la nouvelle version ne démarre pas.
- **Mac :** installez, puis lancez `sudo cypher-risk import DOSSIER` avant de créer un compte.

## Il veille sur lui-même

- **Il démarre avec l’ordinateur**, et de nouveau après une panne ou s’il ne répond plus. S’il ne peut pas démarrer, il réessaie toutes les dix minutes (toutes les minutes ou moins sous Linux), ou aussitôt quand vous l’ouvrez depuis le menu Démarrer de Windows.
- **Il copie la base de données une fois par jour**, ouvre chaque copie et la compare. Sept copies sont gardées, et aucune n’est faite si elle risque de remplir le disque.
- **Il renouvelle le certificat HTTPS** créé par son installation 30 jours avant la fin. Le navigateur peut alors vous demander de l’accepter de nouveau ; sous Windows, *Réglages et réparation de CYPHER-Risk → Réparer* fait confiance au nouveau. Il ne touche pas au certificat de votre organisation : vous recevez un avertissement.
- **Il limite la taille de ses journaux** et rattrape son retard après une mise en veille.
- **Il prévient les administrateurs** quand quelque chose a besoin d’eux : place libre, copie, certificat. *Administration → Système et prérequis* montre l’état.

Il ne se connecte jamais à Internet pour cela, pas même pour chercher des mises à jour.

## Réparer

Windows : menu Démarrer, *Réglages et réparation de CYPHER-Risk*, **Réparer**. Mac : ouvrez de nouveau le `.pkg`. Linux : `sudo apt install --reinstall ./FICHIER.deb` ou `sudo dnf reinstall ./FICHIER.rpm`. Vos données restent.

## Désinstaller

| | Les données restent | Effacer aussi les données, définitivement |
|---|---|---|
| Windows | *Paramètres → Applications → Applications installées → CYPHER-Risk → Désinstaller* | Cochez la case de cette page |
| Debian, Ubuntu | `sudo apt remove cypher-risk` | `sudo apt purge cypher-risk` |
| Fedora, Red Hat | `sudo dnf remove cypher-risk` | D’abord `sudo cypher-risk delete-data` |
| Mac | *CYPHER-Risk Settings* dans Applications → **Désinstaller CYPHER-Risk** | D’abord, dans Terminal : `sudo cypher-risk delete-data` |

## Où se trouvent les choses

| | Windows | Linux | Mac |
|---|---|---|---|
| Programme | `C:\Program Files\CYPHER-Risk` | `/usr/lib/cypher-risk` | `/Library/Application Support/CYPHER-Risk/program` |
| Paramètres | `C:\ProgramData\CYPHER-Risk` | `/etc/cypher-risk` | `…/CYPHER-Risk/settings` |
| Données | `…\data` | `/var/lib/cypher-risk` | `…/CYPHER-Risk/data` |
| Sauvegardes avant mise à jour | `…\backups` | `/var/backups/cypher-risk` | `…/CYPHER-Risk/backups` |
| Journal d’installation | `…\logs\install.log` | `/var/log/cypher-risk/install.log` | `/Library/Logs/CYPHER-Risk/install.log` |

Si le programme Windows s’arrête avant de pouvoir y écrire, son journal est `%TEMP%\CYPHER-Risk-setup.log`. Les journaux ne contiennent ni mot de passe ni risque.

## En cas de problème

Chaque message dit ce qui s’est passé, si vos données sont intactes et quoi faire, avec un code. Pour demander de l’aide, **créez un fichier d’assistance** : menu Démarrer sous Windows, *CYPHER-Risk Settings* sur un Mac, `cypher-risk support` sous Linux. Il contient les versions, les paramètres et les messages, mais ni mot de passe, ni clé, ni nom, ni risque. Relisez-le avant de l’envoyer.

| Code | Signification | Que faire |
|---|---|---|
| CR-101 | Le port est utilisé par un autre programme | Arrêtez-le, ou choisissez un autre port dans les réglages |
| CR-102, CR-103 | Le port ou l’adresse réseau n’est pas autorisé ou n’existe pas | Corrigez-le dans les réglages |
| CR-201 | CYPHER-Risk ne peut pas écrire dans son dossier de données | Réparez |
| CR-202 | La base de données est endommagée | Windows : ouvrez CYPHER-Risk et choisissez *Revenir à une copie*. Ailleurs : `sudo cypher-risk recover` |
| CR-203 | Un autre programme tient la base de données | Arrêtez-le, puis redémarrez CYPHER-Risk |
| CR-204 | Le disque est plein | Libérez 200 Mo, puis redémarrez |
| CR-205 | Les données viennent d’une version plus récente | Réinstallez cette version |
| CR-301, CR-302, CR-303 | Le certificat est illisible, ne va pas avec sa clé ou a expiré | Choisissez-en un autre dans les réglages |
| CR-401, CR-402 | Node.js est trop ancien, ou un paramètre n’est pas valide | Suivez le message |
| CR-501 | Pas de droits d’administrateur | Recommencez et acceptez la demande |
| CR-502, CR-503 | Le système ou le processeur n’est pas pris en charge | Voir *Choisir votre fichier* |
| CR-504 | Pas assez de place | Libérez la place indiquée |
| CR-505 | Le port est pris | Acceptez le port proposé |
| CR-506 | La version en marche ne s’arrête pas | Redémarrez l’ordinateur, puis relancez l’installation |
| CR-507 | Une version plus récente est installée | Gardez-la |
| CR-508 | Le programme d’installation est endommagé | Téléchargez-le de nouveau et vérifiez son empreinte |
| CR-509 | La sauvegarde avant la mise à jour a échoué ; la mise à jour n’a pas commencé | Voir le journal |
| CR-510 | Des fichiers n’ont pas pu être copiés | Fermez les autres programmes, regardez l’antivirus, réessayez |
| CR-511, CR-512 | Le service ne peut pas être créé, ou CYPHER-Risk ne répond pas | Voir le journal, créez un fichier d’assistance |
| CR-513 | L’ancien dossier n’a pas pu être repris ; il est inchangé | Voir le journal |
| CR-514 | Une autre installation est ouverte | Terminez-la d’abord |
| CR-515 | Vous avez annulé ; tout est comme avant | |
| CR-516 | Une option ou un paramètre n’est pas valide | `/help` donne la liste des options |
| CR-517, CR-518 | Le dossier est inutilisable, ou le dossier de données est un lien | Choisissez un autre dossier |
| CR-519 | CYPHER-Risk n’est pas installé | |
| CR-520 | Le retour automatique n’a pas abouti | [Revenir en arrière à la main](#revenir-en-arrière-à-la-main) |
| CR-521 | Il n’y a pas de CYPHER-Risk à déplacer, ou auquel revenir, dans ce Linux | Ouvrez ce Linux une fois, vérifiez que CYPHER-Risk y fonctionne, puis réessayez |
| CR-522 | Le déplacement depuis Linux, ou le retour, a échoué ; ce qui fonctionnait avant fonctionne de nouveau | Voir le journal |
| CR-523 | Vous êtes revenu à Linux : rien ne démarre dans Windows | Déplacez-le de nouveau pour l’utiliser dans Windows |
| CR-524 | CYPHER-Risk fonctionne, mais Windows n’a pas accepté son certificat provisoire | Réparez, ou [approuvez-le à la main](DEPLOYMENT.md#faire-confiance-au-certificat-temporaire) |
| CR-901 | Erreur inattendue ; CYPHER-Risk redémarre tout seul | Si elle revient, créez un fichier d’assistance |

CYPHER-Risk reste arrêté pour les causes qu’un nouvel essai ne peut pas corriger : base de données endommagée, paramètre incorrect, certificat absent. Pour les autres, il continue d’essayer, pendant une journée sous Windows.

### Revenir en arrière à la main

Vos données sont dans le dernier dossier des *Sauvegardes avant mise à jour*, nommé d’après la version et la date. Ne le supprimez pas.

1. Réinstallez la version précédente : désinstallez le programme (les données restent), puis lancez le programme d’installation de cette version.
2. Arrêtez CYPHER-Risk et remettez la sauvegarde.
   - **Linux et Mac :** `sudo cypher-risk restore DOSSIER`
   - **Windows**, dans PowerShell en administrateur :

     ```powershell
     Stop-Service CYPHER-Risk
     $env:CYPHER_RISK_HOME = "C:\ProgramData\CYPHER-Risk"
     & "C:\Program Files\CYPHER-Risk\runtime\node.exe" "C:\Program Files\CYPHER-Risk\app\scripts\manage.mjs" restore --from "DOSSIER"
     Start-Service CYPHER-Risk
     ```

**Mot de passe administrateur oublié :** `sudo cypher-risk reset-password` sous Linux et Mac. Sous Windows, reprenez les deuxième et troisième lignes ci-dessus avec `scripts\reset-password.mjs` à la place de `scripts\manage.mjs restore --from "DOSSIER"`.

## Installer sur plusieurs ordinateurs (sans fenêtre)

**Windows**, en administrateur :

```powershell
.\CYPHER-Risk-0.3.0-windows-x64-setup.exe /silent /mode=shared /name=risk.corp.local /https=pfx /pfx=C:\cert.pfx /pfxpasswordfile=C:\password.txt
```

| Option | |
|---|---|
| `/silent` | Sans fenêtre |
| `/mode=personal` ou `shared` | Par défaut : personal (seul) |
| `/name=` `/port=` `/https=selfsigned` ou `pfx` | Pour un usage partagé |
| `/trust` | Avec `selfsigned` : les navigateurs de cet ordinateur font confiance au certificat provisoire |
| `/dir=` | Dossier du programme |
| `/import=` | Reprendre les données d’un ancien dossier |
| `/from-linux=Ubuntu` | Déplacer depuis un Linux dans Windows (WSL) |
| `/back-to-linux` | Y revenir |
| `/desktop` `/noopen` | Raccourci sur le bureau ; ne pas ouvrir le navigateur à la fin |
| `/uninstall` `/deletedata` | Désinstaller ; avec les données |
| `/log=` `/lang=en` ou `fr` | |

Le code de sortie est 0, ou le numéro de l’erreur du tableau ci-dessus (507 pour CR-507).

**Linux :** `apt install` et `dnf install` ne posent pas de question. Définissez `CYPHER_RISK_INSTALL_PORT` pour un autre port, puis `sudo cypher-risk setup --mode shared --name risk.corp.local --https selfsigned --port 443 --yes`. Si CYPHER-Risk n’a pas démarré, `apt` et `dpkg` renvoient une erreur ; `rpm` et `dnf` n’affichent qu’un avertissement : vérifiez avec `cypher-risk status`.

**Mac :** `sudo installer -pkg FICHIER.pkg -target /` ne pose pas de question, n’ouvre aucune fenêtre et renvoie une erreur si CYPHER-Risk n’a pas démarré.

Pour l’installer sur de nombreux Mac, ajoutez le même `.pkg` à votre outil de gestion (Jamf, Intune, Kandji…) :

| | |
|---|---|
| Est-il installé, et en quelle version ? | Reçu `com.cypher-risk.pkg` |
| Mettre à jour | Envoyez le `.pkg` plus récent : données, comptes et paramètres restent |
| Usage partagé, par un script après l’installation | `/usr/local/bin/cypher-risk setup --mode shared --name risk.corp.local --https selfsigned --port 443 --yes` |
| Désinstaller, par un script | `/usr/local/bin/cypher-risk uninstall` |
| L’autoriser dans *Ouverture* (éléments en arrière-plan gérés) | Étiquette `com.cypher-risk.server` |

Beaucoup de ces outils n’acceptent qu’un paquet signé. [Comment le signer](../../packaging/README.md#signing).
