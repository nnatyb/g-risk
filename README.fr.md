*[English](README.md) · Français*

# G-Risk

**Une gestion des risques open source, qui s'exécute sur votre propre ordinateur ou serveur.** Utilisez telle quelle une méthodologie reconnue, ou composez la vôtre à partir d'éléments de plusieurs méthodologies. Travaillez sur les risques avec vos collègues, connectez-vous avec l'annuaire de votre organisation et produisez des rapports à votre charte graphique.

- **12 méthodologies intégrées :** FAIR, EBIOS Risk Manager, ISO/IEC 27005, OCTAVE-S, OCTAVE Allegro, MEHARI, ISO 31000, NIST SP 800-30, COSO ERM, AMDEC (FMEA), Bow-tie et une grille 3×3 simplifiée.
- **Composez la vôtre :** prenez le processus d'une méthodologie, les facteurs d'une autre, et la cotation et les niveaux de risque d'une troisième. G-Risk vérifie que les éléments sont compatibles entre eux et consigne l'origine de chacun.
- **Registres des actifs et approche par les actifs :** créez l'inventaire de ce qui a de la valeur pour vous, ou importez-le depuis un tableur (CSV ou Excel) ou un export de votre CMDB. Valorisez chaque actif en confidentialité, intégrité et disponibilité (ou selon vos propres critères) ; les actifs supports héritent de la valeur des processus et informations qui en dépendent. Sélectionnez ensuite des actifs et des menaces pour créer des brouillons de risques dont les champs de la méthodologie et l'impact sont déjà remplis, et voyez quels actifs critiques ne sont encore couverts par aucun risque. Voir [docs/fr/assets.md](docs/fr/assets.md).
- **Carte d’analyse, des actifs au traitement :** pour chaque risque, une carte en plein écran relie tous les actifs, vulnérabilités, menaces et conséquences possibles. Choisissez avec vos collègues, en direct, ce qui s’applique ; G-Risk propose les cotations avec leurs raisons, compare les options de traitement et suggère des ensembles de mesures, puis écrit le tout dans le risque. Voir [docs/fr/analysis-and-dashboard.md](docs/fr/analysis-and-dashboard.md).
- **Un tableau de bord que vous arrangez :** 18 widgets à ajouter, déplacer, redimensionner, modifier et supprimer. Cliquez sur une valeur pour filtrer les autres, mettez à jour les actions sur place et voyez en direct les changements des collègues.
- **Bibliothèque de risques et assistance guidée :** 162 scénarios de risque types en 18 catégories et 129 mesures de traitement, issus de normes reconnues (ISO 31000, ISO/IEC 27005, NIST SP 800-30, EBIOS RM, MEHARI, OCTAVE, FAIR, COSO, ISO 22301, ISO 45001…) et adaptés à dix secteurs. Un atelier d’identification avec des questions par catégorie, des mesures proposées pour chaque risque avec leur raison, des actions de traitement avec responsables et échéances, une estimation du risque résiduel, un assistant qui indique la prochaine étape pour chaque risque, et des contrôles de santé et de couverture du registre. Fonctionne hors ligne, sans IA. Voir [docs/fr/risk-library.md](docs/fr/risk-library.md).
- **Faiblesses et vulnérabilités des actifs :** indiquez ce que fait tourner chaque actif (plateforme, produit, version) et G-Risk propose les faiblesses habituelles de 92 plateformes courantes et types d’actifs, avec les menaces et mesures associées. Importez les flux de vulnérabilités que vous téléchargez (CISA KEV, NVD, OSV, ou le CSV de votre scanner) : G-Risk les rapproche de vos actifs par produit et version, actualise les risques sur ces actifs et alerte leurs propriétaires. Les notifications peuvent aussi partir par e-mail via votre propre serveur de messagerie. Voir [docs/fr/vulnerabilities.md](docs/fr/vulnerabilities.md).
- **Guide de sélection :** répondez à six questions pour obtenir une recommandation classée et des hybrides suggérés, par exemple des scénarios EBIOS RM avec une quantification FAIR.
- **Des cartes mentales partout :** chaque méthodologie, chaque registre, chaque risque et l'ensemble du portefeuille disposent d'une carte mentale interactive présentant chaque activité et son statut (terminée, à faire, à surveiller, urgente). Cliquez sur une branche pour y accéder, ou exportez la carte en SVG ou en PNG.
- **Collaboration :**
  - Partagez des registres avec des personnes ou des groupes en tant que lecteur, contributeur, éditeur ou propriétaire.
  - Échangez sur les risques grâce aux @mentions.
  - Recevez des notifications.
  - Voyez qui consulte ou modifie une page en même temps que vous.
  - Les modifications apparaissent en direct, et les modifications simultanées sont détectées au lieu d'être écrasées sans avertissement.
- **Interface, méthodologies et rapports en anglais et en français :**
  - L'interface, les méthodologies et les rapports sont disponibles en anglais et en français.
  - Chacun change de langue en un clic, avec le bouton EN/FR de la barre supérieure ou de la page de connexion.
  - La page change de langue sur place, et le choix de chaque personne la suit sur tous ses ordinateurs.
  - Les rapports peuvent être produits dans l'une ou l'autre langue, quelle que soit la langue de travail.
  - Les administrateurs choisissent la langue par défaut des nouveaux visiteurs dans *Administration → Charte graphique*.
- **Identité et accès :**
  - Comptes locaux avec authentification à deux facteurs (2FA).
  - LDAP / Active Directory, y compris les groupes imbriqués.
  - Authentification unique (SSO) OpenID Connect : Microsoft 365 / Entra ID, ADFS, Keycloak, Okta et d'autres.
  - Les groupes de l'annuaire peuvent attribuer automatiquement des rôles et des groupes.
  - Verrouillage contre les attaques par force brute, limites de sessions et journal d'audit complet.
- **Apportez votre propre IA (facultatif, désactivée par défaut) :**
  - Fonctionne avec un modèle local (Ollama, LM Studio, vLLM) ou un fournisseur cloud (Anthropic Claude, OpenAI, Azure, Mistral…).
  - Rédige des propositions de risques, de traitements et de synthèses pour la direction.
  - Vous voyez exactement ce qui est envoyé, et chaque appel est journalisé.
- **Rapports professionnels :**
  - Un rapport d'appréciation des risques à votre charte graphique, avec votre logo, vos couleurs, votre police et votre mention de classification.
  - Il comprend des matrices de risques (cartes de chaleur), des cartes mentales, les principaux risques, le plan de traitement, le registre complet et une page d'approbation.
  - Export en PDF (par impression), Word, HTML, CSV ou JSON.
- **Transparent et autonome :**
  - Aucun paquet tiers, aucune télémétrie, aucune vérification de mise à jour, rien n'est chargé depuis Internet.
  - La page *Système et prérequis* liste toutes les connexions sortantes que votre configuration établit.

## Démarrer en 3 étapes (un seul ordinateur)

1. Installez **Node.js 22.13 ou version ultérieure** : téléchargez la version LTS sur [nodejs.org](https://nodejs.org) et installez-la avec les options par défaut.
2. Téléchargez le fichier `.zip` de la [dernière version](https://github.com/nnatyb/g-risk/releases/latest) et décompressez-le.
3. Démarrez G-Risk :
   - **Windows :** double-cliquez sur `start.bat`.
   - **Mac :** double-cliquez sur `start.command`.
   - **Linux :** exécutez `./start.sh`.

Votre navigateur ouvre `http://localhost:4380`. Créez le compte administrateur, et c'est prêt. G-Risk ne répond que sur cet ordinateur tant que vous n'avez pas décidé de le partager.

Pour arrêter G-Risk, fermez la fenêtre ou appuyez sur Ctrl+C. Vos données restent dans le dossier `data`.

## Le partager avec votre organisation

Installez G-Risk une seule fois sur un serveur et laissez chacun l'utiliser depuis son navigateur, en 30 minutes environ :

1. **Installation guidée :** double-cliquez sur `setup.bat` sous Windows, ou exécutez `node scripts/setup.mjs`. Elle demande le nom du serveur et la façon de gérer HTTPS, écrit les paramètres et les vérifie.
2. **Script d'installation :** une seule commande exécute G-Risk en arrière-plan comme service Windows, service systemd Linux ou conteneur Docker. Il ouvre le port dans le pare-feu et vérifie que G-Risk répond.
3. **Première connexion :** ouvrez l'adresse et créez l'administrateur avec le code d'installation à usage unique affiché par le script, afin que personne d'autre sur le réseau ne puisse s'approprier une nouvelle installation.

Le document [docs/fr/DEPLOYMENT.md](docs/fr/DEPLOYMENT.md) donne les détails :

- HTTPS avec un certificat temporaire créé par l'installation, le certificat de votre organisation (PEM ou .pfx), ou votre proxy inverse existant.
- La connexion à **Active Directory / LDAP**, **Microsoft 365 (Entra ID)**, **ADFS** ou **Keycloak**.
- Les sauvegardes, les mises à niveau, le dépannage et la désinstallation.

G-Risk fonctionne entièrement hors ligne sur votre réseau interne. Une exception : la connexion Microsoft 365 / Entra ID exige que les navigateurs et le serveur puissent joindre `login.microsoftonline.com`. Si vos comptes Microsoft 365 sont synchronisés depuis un Active Directory local, connectez plutôt cet annuaire en LDAP : les utilisateurs gardent le même identifiant et le même mot de passe, et aucun accès à Internet n'est nécessaire.

## Prérequis

| Quoi | Requis | Remarques |
|---|---|---|
| Node.js | 22.13 ou ultérieur | Le seul logiciel à installer. Inclut la base de données (SQLite). |
| Système d'exploitation | Windows 10/11 ou Server 2019+, macOS 13+, toute distribution Linux récente | Ou Docker. |
| Mémoire / disque | 256 Mo de RAM, 100 Mo de disque plus vos données | Un registre de 1 000 risques occupe quelques Mo. |
| Navigateur | Edge, Chrome, Firefox ou Safari récents | |
| Réseau | Aucun pour un usage personnel | Usage partagé : un port TCP (4380 par défaut). |

La liste complète, avec chaque connexion que G-Risk peut établir et sa raison d'être, figure dans [docs/fr/REQUIREMENTS.md](docs/fr/REQUIREMENTS.md).

## Rôles

| Rôle global | Peut |
|---|---|
| Administrateur | Tout : personnes, groupes, connexion, charte graphique, IA, sauvegardes, tous les registres. |
| Gestionnaire de risques | Créer des registres et des méthodologies ; travailler dans les registres partagés avec lui. |
| Membre | Travailler dans les registres partagés avec lui, avec le rôle qui lui y est attribué. |
| Auditeur | Lire tous les registres, rapports et journaux d'activité. |

Au sein d'un registre, les personnes et les groupes sont **lecteurs** (lire et commenter), **contributeurs** (ajouter des risques et modifier les leurs), **éditeurs** (modifier tous les risques) ou **propriétaires** (également partager et supprimer).

## Pour les développeurs

```sh
npm test        # tests du moteur, de l'identité (LDAP, OIDC, TOTP) et de l'API de bout en bout
npm start       # identique à start.sh, sans ouvrir le navigateur
```

Organisation du projet :

- `src/core/` : moteur de cotation, composition et code des cartes mentales partagés entre le serveur et le navigateur.
- `src/server/` : serveur HTTP, base de données, fournisseurs d'identité, routes.
- `public/` : l'interface web. Modules ES simples, sans étape de compilation.
- `methodologies/` : les méthodologies intégrées au format JSON. [docs/fr/methodology-spec.md](docs/fr/methodology-spec.md) décrit le format.

Voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

GPL-3.0-or-later. Voir [LICENSE](LICENSE). Les fichiers de méthodologie décrivent des méthodes publiques ; les noms FAIR, EBIOS, OCTAVE, MEHARI, COSO, ISO et NIST appartiennent à leurs propriétaires respectifs, et G-Risk n'est pas approuvé par ceux-ci.
