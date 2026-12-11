*[English](../REQUIREMENTS.md) · Français*

# Ce dont G-Risk a besoin, et toutes les connexions qu'il établit

Cette page s'adresse aux personnes qui valident les logiciels : informatique, sécurité, protection des données et achats.

## Logiciel

| Composant | Version | Raison |
|---|---|---|
| Node.js | 22.13 ou ultérieure (LTS recommandée) | Exécute G-Risk. Son module SQLite intégré stocke les données : il n'y a donc aucune base de données distincte à installer. |
| Paquets tiers | **Aucun** | G-Risk n'utilise que des modules intégrés à Node.js. Il n'y a pas de dossier `node_modules` : vous n'avez donc aucune chaîne d'approvisionnement de dépendances à auditer. |
| Navigateur web | Edge, Chrome, Firefox, Safari récents | L'interface. Elle ne charge aucune police, aucun script ni aucune image depuis Internet. |

## Matériel

| Usage | CPU | Mémoire | Disque |
|---|---|---|---|
| Une personne | Quelconque | 256 Mo | 100 Mo + données |
| Usage partagé, jusqu'à ~200 personnes | 2 cœurs | 1 Go | 1 Go + données |

Les simulations FAIR exécutent 5 000 itérations par appréciation et prennent quelques millisecondes.

## Fichiers écrits par G-Risk

Uniquement dans son dossier de données (`./data` par défaut, défini avec `GRISK_DATA`) :

- `g-risk.db`, ainsi que ses fichiers compagnons `-wal` et `-shm` : la base de données.

Sauvegardez le dossier entier lorsque G-Risk est arrêté, ou utilisez *Administration → Système et prérequis → Télécharger une sauvegarde* pendant son exécution.

## Réseau : entrant

| Port | Par défaut | Qui se connecte |
|---|---|---|
| TCP 4380 (`GRISK_PORT`) | Écoute sur 127.0.0.1 uniquement | Les navigateurs. Définissez `GRISK_HOST=0.0.0.0` pour autoriser la connexion d'autres ordinateurs. |

## Réseau : sortant

**Par défaut, G-Risk n'établit aucune connexion sortante.** Il n'a ni télémétrie, ni vérification de mise à jour, ni vérification de licence, ni CDN.

Des connexions ne sont établies que lorsqu'un administrateur active l'une de ces fonctionnalités :

| Fonctionnalité | Destination | Quand | Ce qui est envoyé |
|---|---|---|---|
| Assistant IA | Le point de terminaison configuré par l'administrateur (par ex. `http://localhost:11434/v1` pour Ollama, `https://api.anthropic.com`) | Uniquement lorsqu'une personne clique sur une action IA | Voir « IA » ci-dessous. |
| Connexion LDAP / Active Directory | L'URL d'annuaire configurée (par ex. `ldaps://dc01.corp.local:636`) | À chaque connexion via l'annuaire, et lors d'un clic sur *Tester* | Liaison (bind) avec le compte de service, recherche de l'utilisateur, puis liaison avec le mot de passe de l'utilisateur pour le vérifier. |
| Connexion OpenID Connect | L'émetteur configuré (par ex. `https://adfs.corp.local/adfs`, `https://login.microsoftonline.com/<tenant>/v2.0`) | À chaque connexion SSO | Document de découverte et clés de signature (mis en cache 1 heure), puis échange du code d'autorisation. Le navigateur de l'utilisateur est redirigé vers le fournisseur d'identité pour se connecter. |

La page *Système et prérequis* de G-Risk liste les connexions sortantes de votre configuration actuelle.

## Conception de la sécurité

- **Mots de passe :** hachés avec scrypt (N=32768, r=8, p=1, sel aléatoire). La politique exige 12 caractères ou plus avec trois classes de caractères, ou une phrase secrète de 20 caractères ou plus.
- **Authentification à deux facteurs (2FA) :** TOTP (RFC 6238), compatible avec Microsoft Authenticator, Google Authenticator, FreeOTP et les gestionnaires de mots de passe. Peut être exigée pour tous les comptes locaux.
- **Sessions :**
  - L'identifiant de session est un aléa de 256 bits conservé dans un cookie HttpOnly, SameSite=Lax, marqué Secure sous HTTPS.
  - Seule son empreinte SHA-256 est stockée.
  - Les sessions prennent fin après une période d'inactivité et après une durée de vie absolue. Les deux sont configurables.
- **Protection contre la force brute :** verrouillage temporaire d'un identifiant depuis une adresse source après des échecs répétés (seuils configurables).
- **Protections web :**
  - Les requêtes d'écriture doivent porter un en-tête personnalisé, ce qui bloque la falsification de requête inter-sites (CSRF).
  - Les en-têtes `Host` inattendus sont refusés, ce qui bloque le DNS rebinding.
  - Une Content-Security-Policy stricte est appliquée, et chaque valeur affichée dans l'interface est échappée.
  - Les exports vers tableur neutralisent l'injection de formules.
- **LDAP :**
  - Les connexions peuvent utiliser LDAPS ou StartTLS, avec vérification du certificat et une autorité de certification interne facultative.
  - Les saisies utilisateur dans les filtres de recherche sont échappées (RFC 4515).
  - Les mots de passe vides sont rejetés, de sorte qu'une liaison anonyme ne peut jamais être comptée comme une connexion réussie.
- **OpenID Connect :**
  - Utilise le flux avec code d'autorisation et PKCE (S256), ainsi que state et nonce.
  - Les signatures des jetons d'identité (RS/PS/ES 256–512) sont vérifiées avec les clés publiées par le fournisseur d'identité.
  - L'émetteur, l'audience, l'expiration et le nonce sont contrôlés.
- **Autorisation :** vérifiée côté serveur pour chaque requête. Les personnes ne voient que les registres partagés avec elles, directement ou via un groupe.
- **Audit :** les connexions, les échecs, les modifications, les partages, les exports, les rapports et les appels IA sont enregistrés avec qui, quoi et quand.
- **Secrets :** la clé de l'IA et les secrets de l'annuaire et du SSO sont stockés dans la base de données. Ils ne sont jamais renvoyés au navigateur, et sont masqués dans les aperçus et les journaux.

## IA : ce qui est envoyé

Uniquement lorsqu'une personne clique sur une action IA, et uniquement les données dont cette action a besoin :

| Action | Données envoyées |
|---|---|
| Suggérer des risques | Nom, description et périmètre du registre ; champs et options de la méthodologie ; titres des risques existants ; texte d'orientation facultatif. |
| Améliorer un risque | Nom et description du registre ; champs de la méthodologie et options de traitement ; titre et valeurs des champs du risque. |
| Synthèse pour la direction | Nom et périmètre du registre ; nom de la méthodologie ; nombre de risques par niveau ; référence, titre, niveau et option de traitement des 8 principaux risques. |
| Tester la connexion | Une phrase fixe. |

G-Risk n'envoie jamais de noms d'utilisateur, de commentaires, de mots de passe ni de données d'autres registres. Les administrateurs peuvent prévisualiser la requête exacte (clé masquée) avant d'activer l'assistant. Choisissez un modèle local pour que tout reste sur votre réseau.

## Protection des données

G-Risk stocke les noms, identifiants et adresses e-mail de ses utilisateurs, ainsi que tout ce que les personnes écrivent dans les risques et les commentaires. Tout reste dans le dossier de données de votre serveur. La suppression d'un utilisateur supprime son compte ; ses commentaires passés restent, attribués à « ancien utilisateur ».
