*[English](README.md) · Français*

# CYPHER-Risk

**Une gestion des risques open source, qui s'exécute sur votre propre ordinateur ou serveur.** Utilisez telle quelle une méthodologie reconnue, ou composez la vôtre à partir d'éléments de plusieurs méthodologies. Travaillez sur les risques avec vos collègues, connectez-vous avec l'annuaire de votre organisation et produisez des rapports à votre charte graphique.

![Le tableau de bord de CYPHER-Risk avec une entreprise de démonstration](docs/images/dashboard.fr.png)

- **18 méthodologies intégrées**, du cyber à la finance, à la vie privée et à l’IA : FAIR, EBIOS Risk Manager, ISO/IEC 27005, OCTAVE-S, OCTAVE Allegro, MEHARI, MONARC, NIST SP 800-30, STRIDE / PASTA, PIA de la CNIL (RGPD), NIST AI RMF / ISO/IEC 42001, risque opérationnel Bâle, ISO 31000, COSO ERM, AMDEC (FMEA), HAZOP, Bow-tie et une grille 3×3 simplifiée. Voir [docs/fr/frameworks.md](docs/fr/frameworks.md).
- **Listes guidées :** une question simple par menace STRIDE, événement redouté sur les données personnelles, type de perte Bâle ou caractéristique de fiabilité de l’IA, avec des exemples de risques à cocher. Les risques sont créés déjà classés.
- **Composez la vôtre :** prenez le processus d'une méthodologie, les facteurs d'une autre, et la cotation et les niveaux de risque d'une troisième. CYPHER-Risk vérifie que les éléments sont compatibles entre eux et consigne l'origine de chacun.
- **Registres des actifs et approche par les actifs :** créez l'inventaire de ce qui a de la valeur pour vous, ou importez-le depuis un tableur (CSV ou Excel) ou connectez votre CMDB ou votre plateforme ITSM. Valorisez chaque actif en confidentialité, intégrité et disponibilité (ou selon vos propres critères) ; les actifs supports héritent de la valeur des processus et informations qui en dépendent. Sélectionnez ensuite des actifs et des menaces pour créer des brouillons de risques dont les champs de la méthodologie et l'impact sont déjà remplis, et voyez quels actifs critiques ne sont encore couverts par aucun risque. Voir [docs/fr/assets.md](docs/fr/assets.md).
- **Carte d’analyse, des actifs au traitement :** pour chaque risque, une carte en plein écran relie tous les actifs, vulnérabilités, menaces et conséquences possibles. Choisissez avec vos collègues, en direct, ce qui s’applique ; CYPHER-Risk propose les cotations avec leurs raisons, compare les options de traitement et suggère des ensembles de mesures, puis écrit le tout dans le risque. Voir [docs/fr/analysis-and-dashboard.md](docs/fr/analysis-and-dashboard.md).
- **Un tableau de bord que vous arrangez :** 30 widgets à ajouter, déplacer, redimensionner, modifier et supprimer. Cliquez sur une valeur pour filtrer les autres, mettez à jour les actions sur place et voyez en direct les changements des collègues.
- **Bibliothèque de risques et assistance guidée :** 178 scénarios de risque types en 18 catégories et 137 mesures de traitement, issus de normes reconnues (ISO 31000, ISO/IEC 27005, NIST SP 800-30, EBIOS RM, MEHARI, OCTAVE, FAIR, COSO, ISO 22301, ISO 45001…) et adaptés à dix secteurs. Un atelier d’identification avec des questions par catégorie, des mesures proposées pour chaque risque avec leur raison, des actions de traitement avec responsables et échéances, une estimation du risque résiduel, un assistant qui indique la prochaine étape pour chaque risque, et des contrôles de santé et de couverture du registre. Fonctionne hors ligne, sans IA. Voir [docs/fr/risk-library.md](docs/fr/risk-library.md).
- **Faiblesses et vulnérabilités des actifs :** indiquez ce que fait tourner chaque actif (plateforme, produit, version) et CYPHER-Risk propose les faiblesses habituelles de 92 plateformes courantes et types d’actifs, avec les menaces et mesures associées. Importez les flux de vulnérabilités que vous téléchargez (CISA KEV, NVD, OSV, ou le CSV de votre scanner) : CYPHER-Risk les rapproche de vos actifs par produit et version, actualise les risques sur ces actifs et alerte leurs propriétaires. Les notifications peuvent aussi partir par e-mail via votre propre serveur de messagerie. Voir [docs/fr/vulnerabilities.md](docs/fr/vulnerabilities.md).
- **Relié à vos plateformes d’actifs :** GLPI, ServiceNow, BMC Helix / Remedy, OpenText (HP) UCMDB, ServiceDesk Plus, iTop, Jira Assets, Freshservice, Snipe-IT, NetBox, Device42, ou tout système qui renvoie du JSON. Les actifs arrivent selon la fréquence choisie et restent à jour, sans toucher à vos valeurs ni à vos décisions. Voir [docs/fr/integrations.md](docs/fr/integrations.md).
- **Un journal des événements pour votre SIEM :** chaque action est enregistrée avec les valeurs avant et après, et avec une empreinte qui révèle les falsifications. Envoyez-le à Wazuh, Splunk, Elasticsearch, CrowdStrike, LogRhythm, ManageEngine, Microsoft Sentinel, QRadar, ArcSight, tout serveur syslog ou un webhook signé.
- **Les fournisseurs au cœur de la gestion des risques :** un répertoire lié à vos actifs et à vos risques. CYPHER-Risk calcule à quel point chaque fournisseur est critique, montre ce qui s’arrête s’il fait défaut, lui prépare un questionnaire à remplir sans compte, suit les constats, les incidents et les contrats, révèle les entreprises dont dépendent plusieurs fournisseurs, prépare la sortie, et donne aux tiers un chapitre dans chaque rapport. Voir [docs/fr/third-parties.md](docs/fr/third-parties.md).
- **Une conformité tirée du travail réel :** suivez ISO/IEC 27001, NIST CSF 2.0, CIS Controls v8, le guide d’hygiène de l’ANSSI ou votre propre référentiel. L’état de chaque élément vient des actions de traitement et des tests de mesures, et la déclaration d’applicabilité est prête dans Excel. Voir [docs/fr/follow-up.md](docs/fr/follow-up.md).
- **Un suivi qui boucle la boucle :** des preuves sur les risques, actions et mesures, des actions terminées vérifiées par une autre personne, des indicateurs avec seuils, des rappels quotidiens et une simulation qui choisit les meilleures actions pour un budget.
- **Versions figées :** gardez le registre tel qu’il était le jour d’un comité, comparez-le à aujourd’hui et produisez-en le rapport.
- **Coter ensemble :** un atelier où chacun vote avant de voir les autres, et un tableau pour modifier les risques comme dans un tableur.
- **Bibliothèques ouvertes :** ajoutez référentiels, scénarios et mesures avec un fichier JSON. Voir [docs/fr/libraries.md](docs/fr/libraries.md).
- **Une acceptation maîtrisée :** un risque au-dessus de votre appétence n’est accepté qu’avec une raison, une date de fin et une approbation, et revient quand la date passe ou que son niveau monte.
- **Chaque niveau expliqué, chaque registre comparable :** un clic montre comment un niveau a été calculé. Une échelle commune et une perte annuelle totale, dans votre devise, couvrent des registres aux méthodes différentes.
- **Interface de programmation :** des jetons d’accès pour les scripts et les autres outils. Voir [docs/fr/api.md](docs/fr/api.md).
- **Apprendre :** 17 leçons courtes et illustrées, dans l’application. Chacune ouvre l’écran dont elle parle et retient votre progression.
- **Recherche rapide :** Ctrl+K ouvre n’importe quelle page, n’importe quel registre, risque, actif ou leçon.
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
  - Authentification unique SAML 2.0 pour les fournisseurs sans OpenID Connect.
  - Les groupes de l'annuaire peuvent attribuer automatiquement des rôles et des groupes.
  - Verrouillage contre les attaques par force brute, limites de sessions et journal des événements complet.
- **Apportez votre propre IA (facultatif, désactivée par défaut) :**
  - Fonctionne avec un modèle local (Ollama, LM Studio, vLLM) ou un fournisseur cloud (Anthropic Claude, OpenAI, Azure, Mistral…).
  - Rédige des propositions de risques, de traitements et de synthèses pour la direction.
  - Vous voyez exactement ce qui est envoyé, et chaque appel est journalisé.
- **Rapports professionnels :**
  - Un rapport d'appréciation des risques à votre charte graphique, avec votre logo, vos couleurs, votre police et votre mention de classification.
  - Il comprend des matrices de risques (cartes de chaleur), des cartes mentales, les principaux risques, le plan de traitement, le registre complet, la conformité et une page d'approbation.
  - Les annexes suivent la méthode : feuille AMDEC, dérives HAZOP, scénarios EBIOS RM…
  - Documents Word et Excel, PDF (par impression), HTML, CSV ou JSON.
- **Transparent et autonome :**
  - Aucun paquet tiers, aucune télémétrie, aucune vérification de mise à jour, rien n'est chargé depuis Internet.
  - La page *Système et prérequis* liste toutes les connexions sortantes que votre configuration établit.

## Ce qui le distingue

- **Choisir ou combiner les méthodes.** Dix-huit méthodologies, et votre propre assemblage de leurs éléments, dans une seule application.
- **Toute la boucle.** De l’actif et de sa faiblesse au risque, à l’action, à la preuve qu’elle fonctionne et au document d’audit.
- **Rien ne quitte votre ordinateur.** Aucun compte à créer, aucune télémétrie, aucun paquet à auditer.
- **Expliqué.** Chaque niveau montre son calcul, et chaque échelle dit d’où elle vient.
- **Deux langues partout,** jusque dans les rapports.

Ce qu’il ne fait pas encore figure dans [ROADMAP.md](ROADMAP.md).

## Démarrer en 3 étapes (un seul ordinateur)

1. Téléchargez le programme d’installation de votre ordinateur dans la [dernière version](https://github.com/nnatyb/g-risk/releases/latest) : `-setup.exe` pour Windows, `.pkg` pour Mac, `.deb` ou `.rpm` pour Linux. Il contient tout : il n’y a rien d’autre à installer.
2. Ouvrez-le et suivez les pages. Si Windows ou macOS affiche d’abord un avertissement, [voici ce qu’il signifie](docs/fr/INSTALL.md#choisir-votre-fichier).
3. CYPHER-Risk s’ouvre dans votre navigateur. Sous Linux, lancez `cypher-risk open`.

[docs/fr/INSTALL.md](docs/fr/INSTALL.md) explique les mises à jour, la réparation, la désinstallation, les codes d’erreur et l’installation sans fenêtre.

Votre navigateur ouvre `http://localhost:4380`. Créez le compte administrateur, et c'est prêt. Pour d'abord découvrir l'outil, choisissez l'une des quatre entreprises de démonstration : une boutique en ligne, un hôpital, une banque ou un éditeur de logiciels. CYPHER-Risk ne répond que sur cet ordinateur tant que vous n'avez pas décidé de le partager.

CYPHER-Risk démarre avec l’ordinateur. Le mettre à jour ou le désinstaller garde vos données.

**Sans le programme d’installation :** installez [Node.js](https://nodejs.org) 22.13 ou ultérieur, décompressez le fichier `.zip` de la version, puis double-cliquez sur `start.bat` (Windows) ou `start.command` ([Mac](docs/fr/DEPLOYMENT.md#un-mac-bloque-startcommand)), ou lancez `./start.sh` (Linux). Pour l’arrêter, fermez la fenêtre. Vos données restent dans le dossier `data`.

## Le partager avec votre organisation

Installez CYPHER-Risk une seule fois sur un serveur et laissez chacun l'utiliser depuis son navigateur. Le [programme d’installation](docs/fr/INSTALL.md#le-partager-avec-vos-collègues) demande qui l’utilisera, sous quel nom et avec quel certificat. Pour le faire à la main ou avec Docker, en 30 minutes environ :

1. **Installation guidée :** double-cliquez sur `setup.bat` sous Windows, ou exécutez `node scripts/setup.mjs`. Elle demande le nom du serveur et la façon de gérer HTTPS, écrit les paramètres et les vérifie.
2. **Script d'installation :** une seule commande exécute CYPHER-Risk en arrière-plan comme service Windows, service systemd Linux ou conteneur Docker. Il ouvre le port dans le pare-feu et vérifie que CYPHER-Risk répond.
3. **Première connexion :** ouvrez l'adresse et créez l'administrateur avec le code d'installation à usage unique affiché par le script, afin que personne d'autre sur le réseau ne puisse s'approprier une nouvelle installation.

Le document [docs/fr/DEPLOYMENT.md](docs/fr/DEPLOYMENT.md) donne les détails :

- HTTPS avec un certificat temporaire créé par l'installation, le certificat de votre organisation (PEM ou .pfx), ou votre proxy inverse existant.
- La connexion à **Active Directory / LDAP**, **Microsoft 365 (Entra ID)**, **ADFS** ou **Keycloak**.
- Les sauvegardes, les mises à niveau, le dépannage et la désinstallation.

CYPHER-Risk fonctionne entièrement hors ligne sur votre réseau interne. Une exception : la connexion Microsoft 365 / Entra ID exige que les navigateurs et le serveur puissent joindre `login.microsoftonline.com`. Si vos comptes Microsoft 365 sont synchronisés depuis un Active Directory local, connectez plutôt cet annuaire en LDAP : les utilisateurs gardent le même identifiant et le même mot de passe, et aucun accès à Internet n'est nécessaire.

## Prérequis

| Quoi | Requis | Remarques |
|---|---|---|
| Node.js | Dans le programme d’installation | Sans lui : 22.13 ou ultérieur. Inclut la base de données (SQLite). |
| Système d'exploitation | Windows 10/11 ou Server 2019+, macOS 13.5+, toute distribution Linux récente | Ou Docker. |
| Mémoire / disque | 256 Mo de RAM, 500 Mo de disque plus vos données | Un registre de 1 000 risques occupe quelques Mo. |
| Navigateur | Edge, Chrome, Firefox ou Safari récents | |
| Réseau | Aucun pour un usage personnel | Usage partagé : un port TCP (4380 par défaut). |

La liste complète, avec chaque connexion que CYPHER-Risk peut établir et sa raison d'être, figure dans [docs/fr/REQUIREMENTS.md](docs/fr/REQUIREMENTS.md).

## Rôles

| Rôle global | Peut |
|---|---|
| Administrateur | Tout : personnes, groupes, connexion, charte graphique, IA, sauvegardes, tous les registres. |
| Gestionnaire de risques | Créer des registres et des méthodologies ; travailler dans les registres partagés avec lui. |
| Membre | Travailler dans les registres partagés avec lui, avec le rôle qui lui y est attribué. |
| Auditeur | Lire tous les registres, rapports et journaux d'activité. |

Au sein d'un registre, les personnes et les groupes sont **lecteurs** (lire et commenter), **approbateurs** (décider de l'acceptation des risques élevés et vérifier les actions terminées, sans modifier), **contributeurs** (ajouter des risques et modifier les leurs), **éditeurs** (modifier tous les risques) ou **propriétaires** (également partager et supprimer).

## Pour les développeurs

```sh
npm test        # tests du moteur, de l'identité (LDAP, OIDC, SAML, TOTP) et de l'API de bout en bout
npm start       # identique à start.sh, sans ouvrir le navigateur
```

Organisation du projet :

- `src/core/` : moteur de cotation, composition et code des cartes mentales partagés entre le serveur et le navigateur.
- `src/server/` : serveur HTTP, base de données, fournisseurs d'identité, routes.
- `public/` : l'interface web. Modules ES simples, sans étape de compilation.
- `methodologies/` : les méthodologies intégrées au format JSON. [docs/fr/methodology-spec.md](docs/fr/methodology-spec.md) décrit le format.
- `libraries/` : les référentiels de conformité et autres extensions au format JSON. [docs/fr/libraries.md](docs/fr/libraries.md) décrit le format.

Voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

GPL-3.0-or-later. Voir [LICENSE](LICENSE). Les fichiers de méthodologie décrivent des méthodes publiques ; les noms FAIR, EBIOS, OCTAVE, MEHARI, COSO, ISO et NIST appartiennent à leurs propriétaires respectifs, et CYPHER-Risk n'est pas approuvé par ceux-ci.
