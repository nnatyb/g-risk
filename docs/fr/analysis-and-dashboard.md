*[English](../analysis-and-dashboard.md) · Français*

# Carte d’analyse et tableau de bord

## 1. La carte d’analyse d’un risque

Sur un risque, **Construire la carte d’analyse** ouvre une carte en plein écran qui relie **actifs → vulnérabilités → menaces → conséquences**. Elle liste ce que la base de connaissances sait pour ce risque :

| Colonne | Origine des éléments |
|---|---|
| Actifs | Le registre des actifs relié. Sans registre, les types d’actifs que ce risque touche habituellement. |
| Vulnérabilités | Les vulnérabilités connues des actifs reliés, les faiblesses habituelles de leur type et de leur plateforme, et les causes citées par les scénarios de la bibliothèque. |
| Menaces | Les menaces de sécurité qui exploitent ces faiblesses, et les événements des scénarios de la même catégorie. |
| Conséquences | 29 conséquences réparties en huit domaines d’impact. |

### Étape 1 : Carte

- Cliquez sur un élément pour le sélectionner. **✦ Suggérer un chemin** sélectionne ce qui accompagne habituellement le risque ; corrigez selon votre environnement.
- Survolez un élément pour voir à quoi il est relié. **ⓘ** montre son détail, les mesures qui le traitent et les autres risques où il est sélectionné. Vous pouvez noter pourquoi il s’applique.
- Ajoutez vos propres éléments en bas de chaque colonne.
- Le panneau de droite indique ce qui manque pour un chemin complet.

### Étape 2 : Apprécier

Des cotations sont proposées d’après la sélection, avec leurs raisons. La vraisemblance vient de la gravité et du nombre de vulnérabilités ; elle est maximale si l’une est déjà exploitée par des attaquants. L’impact vient des conséquences et de la valeur des actifs. Une étoile marque la proposition, et vous décidez. Les estimations par fourchette (FAIR) et les facteurs autres que la vraisemblance et l’impact vous sont laissés.

### Étape 3 : Traiter

- Les options de traitement de votre méthode sont comparées côte à côte, avec le risque estimé après traitement et l’option la plus adaptée.
- Les mesures sont proposées en sélections prêtes à l’emploi, que vous pouvez modifier :
  - **Gains rapides** : des mesures faciles à lancer dès maintenant ;
  - **Équilibré** : peu de mesures qui, ensemble, couvrent la sélection ;
  - **Renforcé** : chaque élément couvert deux fois quand c’est possible.
- Chaque mesure indique sur quoi elle agit, et si un autre risque la prévoit déjà.
- Le panneau de droite montre l’effet estimé et ce qui n’est pas encore couvert.

**Intégrer et envoyer en traitement** écrit le résultat dans le risque et l’enregistre :

- les actifs, descriptions, cotations et vulnérabilités confirmées ;
- la décision, les actions et, si la case est cochée, le risque résiduel estimé ;
- le statut et l’étape du processus.

Le texte que vous avez écrit est conservé. Vous pouvez rouvrir la carte à tout moment : les lignes qu’elle avait ajoutées sont remplacées, pas répétées.

Les estimations sont un point de départ à vérifier, pas une mesure.

### Travailler ensemble

La sélection est partagée en direct avec toutes les personnes qui peuvent ouvrir le registre.

| Rôle | Peut |
|---|---|
| Personnes qui peuvent modifier le risque | Sélectionner, noter, intégrer au risque |
| Contributeurs | Proposer des éléments, voter |
| Lecteurs | Voter 👍 |

**Demander à des collègues…** prévient les personnes choisies, avec un lien vers la carte.

## 2. Liens entre risques

La page d’un risque liste les **risques liés** : ceux qui partagent des actifs, vulnérabilités, menaces ou mesures. Une mesure prévue pour plusieurs risques porte la mention *Aussi dans R-…*, pour la planifier une seule fois. La carte mentale et le rapport reprennent l’analyse.

## 3. Le tableau de bord

**Personnaliser**, sur la page d’accueil, permet à chacun d’arranger son tableau de bord. Les widgets s’ajoutent, se déplacent en les faisant glisser par leur titre ou avec les flèches, se redimensionnent, se modifient (titre, registre, période, nombre d’éléments) et se suppriment. Les changements sont enregistrés au fur et à mesure.

Il y a 30 widgets : chiffres clés, fournisseurs à examiner, dépendance aux fournisseurs, contrats fournisseurs, constats fournisseurs, incidents fournisseurs, dépendances cachées, matrice des risques, risques par niveau, risques sur l’échelle commune, exposition aux pertes annuelles, tendance, catégories, menaces, risques les plus élevés, mon travail, actions de traitement, revues, charge par propriétaire, actifs exposés, mesures partagées, vulnérabilités à examiner, plateformes d’actifs, événements de sécurité (administrateurs), indicateurs, conformité, registres, activité récente, carte mentale et note.

- **Partir d’un tableau prêt à l’emploi.** *Tableaux de bord prêts à l’emploi…* en propose un général, un pour la direction, un pour les tiers et un pour le travail quotidien.
- **Cliquer pour filtrer.** Un niveau, une catégorie, une menace, un propriétaire, un actif, une mesure, un registre ou une case de la matrice filtre tous les autres widgets. Les filtres se combinent et s’affichent en haut.
- **Comparer les méthodes.** *Risques sur l’échelle commune* place tous les registres sur une même échelle à cinq niveaux. Par défaut, le niveau le plus bas d’une méthode vaut 1, le plus haut 5, et les autres sont répartis régulièrement. Les administrateurs peuvent placer chaque niveau autrement dans *Administration → Devise et comparaison*. L’échelle compare ce que chaque méthode appelle élevé ; elle ne rend pas les méthodes équivalentes.
- **Additionner les montants.** *Exposition aux pertes annuelles* fait la somme des pertes annuelles attendues des risques ouverts évalués en argent, dans la devise de l’organisation, avec les taux de change saisis par les administrateurs. Ce qui n’a pas de taux est listé à part, jamais deviné.
- **Mettre à jour sur place.** Le statut d’une action peut être changé depuis le tableau de bord par son responsable ou les personnes qui peuvent modifier le risque. Le propriétaire du risque est prévenu quand une action est terminée.
- **En direct.** Les changements des collègues apparaissent sans recharger.
- **Tendance.** CYPHER-Risk garde un relevé par jour et par registre, à partir de cette version.
- **Un point de départ commun.** Les administrateurs et gestionnaires des risques peuvent faire de leur disposition celle par défaut des personnes qui n’ont pas la leur. Chacun ne voit toujours que les registres partagés avec lui.

Les sauvegardes contiennent les cartes d’analyse. Elles ne contiennent ni les dispositions des tableaux de bord ni l’historique de la tendance ; une copie du dossier de données, oui.
