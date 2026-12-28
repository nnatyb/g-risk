*[English](../assets.md) · Français*

# Registres des actifs et approche par les actifs

De nombreuses méthodes partent de ce qui a de la valeur pour l'organisation : ISO/IEC 27005, EBIOS Risk Manager (valeurs métier et biens supports), MEHARI, OCTAVE Allegro et OCTAVE-S (actifs critiques), NIST SP 800-30. CYPHER-Risk le permet avec des **registres des actifs**, distincts des registres des risques, pour qu'un même inventaire serve à plusieurs registres des risques.

## 1. Créer ou importer l'inventaire

Ouvrez **Registres des actifs** dans la barre latérale, puis **+ Nouveau registre des actifs** (gestionnaires des risques et administrateurs). Partez d'un registre vide, d'un import ou d'un exemple (une petite boutique en ligne).

Chaque actif comporte :

| Propriété | Remarques |
| --- | --- |
| Référence | `A-001`, `A-002`… attribuée automatiquement, ou la vôtre (identifiant CMDB, numéro d'inventaire). Unique dans le registre. |
| Nom, description | |
| Type | Information, processus métier, application, matériel, réseau, service cloud, site, personnes, fournisseur. Modifiable dans les paramètres. |
| Primaire ou support | Les actifs **primaires** sont ce qui doit être protégé (informations, processus). Les actifs **supports** sont ce dont ils dépendent. Le type suggère la catégorie. |
| Propriétaire, dépositaire, localisation, classification, statut, étiquettes | Statut : en service, prévu ou retiré (les actifs retirés sont exclus des indicateurs de couverture). |
| Valeur | Une valeur par critère, sur l'échelle du registre : par défaut Confidentialité, Intégrité et Disponibilité, cotées Faible, Modéré, Élevé ou Très élevé. |
| Dépend de | Les actifs supports dont il a besoin : l'application derrière un processus, le serveur derrière l'application. |
| Informations complémentaires | Vos propres colonnes (numéro de série, hébergement, fin de contrat…). |

### Depuis votre CMDB ou votre plateforme ITSM

**Connecter une plateforme** (administrateurs) remplit le registre depuis GLPI, ServiceNow, BMC Remedy, UCMDB et d’autres, et le garde à jour. Voir [integrations.md](integrations.md).

### Importer

**Importer…** accepte :

- le **CSV**, séparé par des virgules, des points-virgules ou des tabulations, en UTF-8 ou dans l'encodage Windows utilisé par Excel ;
- les **classeurs Excel (.xlsx)**, première feuille ;
- le **JSON** exporté par CYPHER-Risk, ou une simple liste d'objets.

La première ligne contient les noms des colonnes. CYPHER-Risk propose ce que contient chaque colonne (il reconnaît les noms usuels en français et en anglais, comme *Propriétaire*, *Asset ID*, *Hostname*, *C / I / D* ou *A*), et vous pouvez modifier chaque choix. Les colonnes non associées peuvent devenir des champs d'information complémentaire.

- Les types sont reconnus par leur nom ; les types inconnus sont ajoutés aux paramètres du registre.
- Les valeurs peuvent être des nombres (`1` à `4`) ou des mots (`élevé`, `High`, `critique`…).
- *Dépend de* liste des références ou des noms séparés par `;` ou `,`.
- Avec **Mettre à jour**, une ligne dont la référence ou le nom correspond à un actif existant le met à jour : seules les colonnes du fichier changent. Les autres lignes sont ajoutées.
- Jusqu'à 5 000 lignes et 20 Mo par fichier. Rien n'est enregistré avant votre confirmation, et un récapitulatif liste chaque ligne à vérifier.

**Exporter…** produit un CSV (qui s'ouvre dans Excel et peut être réimporté) ou un fichier JSON. **Téléchargez un modèle**, dans la fenêtre d'import, donne un CSV vide avec les colonnes attendues.

## 2. Valoriser les actifs : l'héritage

Valorisez les actifs primaires. Un actif support vaut au moins autant que tout ce qui dépend de lui, directement ou par une chaîne : si les *Données clients* sont Très élevé en confidentialité et dépendent du *CRM*, qui dépend de l'*Hébergement cloud*, le CRM et l'hébergement sont tous deux Très élevé en confidentialité. Le tableau affiche les valeurs héritées en italique, et la page de l'actif indique leur origine. Les dépendances circulaires sont ignorées.

La **criticité** est la valeur la plus élevée parmi les critères.

## 3. Relier un registre des risques

Un registre des risques s'appuie sur un registre des actifs (plusieurs registres des risques peuvent partager le même) :

- à la création du registre des risques, choisissez **Registre des actifs (facultatif)** ; ou
- dans les **Paramètres** du registre des risques, choisissez le **Registre des actifs** ; ou
- depuis l'onglet **Analyse des risques** du registre des actifs, **+ Nouveau registre des risques pour ces actifs**.

Changer ce lien par la suite retire les liens existants entre les risques de ce registre et les actifs.

## 4. Apprécier les risques actif par actif

Dans le registre des actifs, cochez les actifs et choisissez **Apprécier les risques…** :

1. choisissez le registre des risques ;
2. choisissez les menaces : CYPHER-Risk présélectionne celles habituellement pertinentes pour les types d'actifs sélectionnés, à partir d'un catalogue de 18 menaces génériques inspiré d'ISO/IEC 27005, d'EBIOS RM et de MEHARI. Ajoutez les vôtres, une par ligne ;
3. choisissez **un risque par actif et par menace** (l'approche détaillée) ou **un risque par menace** pour un groupe d'actifs similaires ;
4. gardez **Pré-remplir l'impact inhérent** pour coter l'impact à partir de la valeur des actifs.

CYPHER-Risk crée des brouillons de risques :

- le titre est *menace – actifs*, et le risque est relié aux actifs ;
- les champs de la méthodologie sont remplis : l'actif, la menace et, pour EBIOS RM, la valeur métier et les biens supports, retrouvés par les dépendances ;
- l'impact inhérent est proposé à partir de la valeur la plus élevée des critères atteints par la menace (une fuite de données atteint la confidentialité, une interruption la disponibilité). Lorsque la méthodologie cote l'impact par critère (ISO/IEC 27005, MEHARI…), chaque critère est coté séparément ; l'échelle des actifs est transposée sur celle de la méthodologie. Les facteurs quantitatifs (montants de pertes FAIR) vous sont laissés ;
- la vraisemblance, le traitement et le risque résiduel vous sont laissés. Un couple déjà apprécié est ignoré : vous pouvez relancer l'opération sans risque.

Dans un risque, la liste **Actifs concernés** relie le risque à des actifs à la main, et **Remplir depuis les actifs** remplit de la même façon les champs et l'impact encore vides.

## 5. Suivre la couverture

- Onglet **Analyse des risques** : part des actifs appréciés, actifs critiques sans aucun risque, actifs ayant un risque au-delà de l'appétence, actifs non valorisés, et un tableau criticité × niveau de risque.
- Onglet **Carte mentale** : actifs primaires et supports par type, avec leurs risques. Rouge : un risque au-delà de l'appétence. Orange : un actif critique sans aucun risque.
- Dans le registre des risques : une colonne et un filtre **Actifs**, et une carte **Actifs** dans la vue d'ensemble.
- Les rapports comportent une section **Actifs** et les actifs de chaque risque ; l'export CSV a une colonne **Actifs**.

Les risques ne sont montrés qu'aux personnes qui peuvent ouvrir le registre des risques auquel ils appartiennent.

## Accès

Les registres des actifs se partagent comme les registres des risques, depuis leur onglet **Personnes** :

| Rôle | Peut |
| --- | --- |
| Lecteur | consulter les actifs, commenter |
| Contributeur | ajouter des actifs, modifier ceux dont il est propriétaire ou qu'il a ajoutés, créer des brouillons de risques dans les registres des risques où il est au moins contributeur |
| Éditeur | modifier et supprimer tous les actifs, importer, changer les paramètres |
| Propriétaire | partager et supprimer le registre des actifs |

Les sauvegardes faites depuis **Administration → Sauvegarde** incluent les registres des actifs, les actifs, les dépendances et les liens depuis les risques.

## Pour les auteurs de méthodologies

Un champ de méthodologie peut indiquer comment le remplir, avec `fill` : voir [methodology-spec.md](methodology-spec.md).
