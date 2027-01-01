*[English](../third-parties.md) · Français*

# Fournisseurs et autres tiers

**Fournisseurs**, dans le menu, est un répertoire unique pour toute l’organisation. Chaque fournisseur est lié aux actifs qu’il fournit et à ses risques : il apparaît donc dans vos registres, votre tableau de bord et vos rapports sans être saisi deux fois.

## Commencer

- **Vous avez déjà des registres d’actifs :** les actifs de type *Fournisseur* sont proposés en haut de la page. Choisissez-les et ils rejoignent le répertoire avec leurs liens.
- **Vous partez de zéro :** *+ Ajouter un fournisseur*, puis **Choisir les actifs…** sur sa page pour dire ce qu’il fournit.

Les gestionnaires de risques et les administrateurs ajoutent et suppriment les fournisseurs. La personne en charge d’un fournisseur peut le modifier. Tous les autres peuvent demander un fournisseur : voir plus bas.

## Le niveau

CYPHER-Risk calcule l’un des quatre niveaux et montre pourquoi. La ligne la plus haute qui s’applique compte.

| Ce qu’il sait | Niveau |
|---|---|
| Des actifs de la plus haute valeur en dépendent, ou vous avez déclaré sa fonction critique | Critique |
| Des actifs de grande valeur en dépendent, ou il détient des données confidentielles ou sensibles, ou il a un accès administrateur ou permanent | Important |
| Des actifs de valeur moyenne en dépendent, ou il détient des informations internes, ou il a un accès limité | Modéré |
| Rien de tout cela | Mineur |

- **Relevé à Critique :** des actifs de grande valeur en dépendent et il est très difficile à remplacer, ou il détient des données sensibles et a un accès administrateur.
- **Abaissé à Important :** il serait Critique, mais peut être remplacé en quelques semaines. Cela ne s’applique jamais à une fonction que vous avez déclarée critique.

*Fixer un autre niveau…* remplace le niveau calculé, avec une raison. La page l’indique alors, et vous avertit si le calcul change plus tard.

Ces règles sont propres à CYPHER-Risk. Elles ne viennent pas d’une réglementation : vérifiez-les avec celles qui s’appliquent à vous.

## S’il fait défaut

La carte sur la page d’un fournisseur suit les dépendances entre vos actifs. Elle montre les services et les données qui s’arrêteraient, les risques liés au fournisseur, et si vous êtes prêts : plan de sortie, solution de remplacement, délai pour le remplacer, personne en charge. Quand ses risques sont évalués en argent, elle ajoute leur perte annuelle attendue.

## De la demande à l’approbation

La première carte sur la page d’un fournisseur montre les quatre étapes et ce qui vient ensuite.

1. **Demande.** Tout membre utilise *Demander un fournisseur…* et répond à quelques questions. Le fournisseur entre dans le répertoire *À l’étude*, et les gestionnaires de risques sont prévenus.
2. **Questionnaire.** Voir la section suivante.
3. **Constats.** Chacun a une gravité, une personne en charge et une échéance.
4. **Décision.** Un gestionnaire de risques ou un administrateur approuve, approuve sous conditions ou refuse, avec une raison. Une approbation a une date de fin, trois ans plus tard au plus. Chaque condition devient un constat. Le fournisseur devient *Actif*, et le demandeur est prévenu.

La personne qui a demandé ne décide pas, sauf s’il n’y a pas d’autre gestionnaire de risques ou administrateur. La personne en charge d’un candidat ne peut pas le rendre actif sans décision. Les gestionnaires de risques peuvent toujours ajouter directement un fournisseur actif : s’il est critique ou important, il affiche alors *Jamais approuvé*.

## Le questionnaire

CYPHER-Risk a 34 questions en neuf thèmes, dans ses propres mots. Le niveau fixe leur nombre : une version courte pour les fournisseurs mineurs, standard pour les modérés, complète pour les critiques et importants. Les questions sur les données sont laissées de côté quand le fournisseur n’en détient aucune des vôtres. Vous pouvez ajouter les vôtres.

**Le fournisseur n’a pas besoin de compte, et votre serveur reste fermé à Internet :**

1. Enregistrez le questionnaire en page web ou en fichier Excel, dans la langue du fournisseur.
2. Envoyez-le vous-même, par e-mail par exemple. La page fonctionne sans connexion et n’envoie rien. Elle contient votre nom, votre logo, votre message et les questions, pas le niveau ni vos notes.
3. Le fournisseur enregistre ses réponses et vous envoie le petit fichier. *Charger les réponses…* le lit. Un fichier fait pour un autre questionnaire est refusé.

Certaines messageries bloquent les pages web : envoyez alors le fichier Excel. Vous pouvez aussi saisir vous-même les réponses pendant un appel.

**L’examen.** Vous pouvez remplacer une réponse par votre propre avis et dire pourquoi. Le score donne à chaque question un poids de 1 à 3 : oui compte entièrement, en partie pour moitié, non et une réponse vide pour rien. *Non applicable* est laissé de côté. Quand vous terminez l’examen, les réponses faibles sont proposées comme constats et vous choisissez lesquelles garder.

**Les certificats.** Notez-les sur la page du fournisseur, avec leur date de fin et leur fichier. Un document ISO/IEC 27001, ISO 22301, SOC 2 ou d’assurance valable répond aux questions correspondantes, qui ne sont alors pas posées. Vérifiez son périmètre : CYPHER-Risk ne le lit pas.

Ces questions et ces poids sont un point de départ, pas une norme reconnue.

## Ce que les constats changent dans vos risques

Chaque question est liée à des mesures de la bibliothèque. Quand un risque lié au fournisseur compte sur une mesure que le fournisseur n’a pas, la page montre le risque et son niveau sans cette mesure. *Mettre à jour le risque…* peut fixer ce niveau résiduel et ajouter une action au plan de traitement. Rien ne change avant votre confirmation, et le propriétaire du risque est prévenu à la fin de l’examen.

Un constat qu’aucun risque ne couvre peut devenir un risque : ouvrez-le et utilisez *En faire un risque*.

Clore un constat ne fait pas redescendre le risque tout seul : revoyez son niveau résiduel.

## Contrats

Notez les dates, le préavis, le coût et sept clauses à vérifier. Pour un contrat à tacite reconduction, la date qui compte est le dernier jour pour donner le préavis. La personne en charge reçoit un rappel avant cette date, et avant chaque revue, la fin d’une approbation ou d’un certificat, et l’échéance d’un constat. Les réponses en retard sont aussi rappelées.

Les revues suivent le niveau : tous les 12 mois pour les fournisseurs critiques et importants, 24 pour les modérés et 36 pour les mineurs.

## Suivre un fournisseur

**Incidents.** Notez ce qui s’est passé, la gravité, quand cela a commencé et quand le fournisseur vous a prévenu. Un incident grave est annoncé à la personne en charge et aux propriétaires des risques liés au fournisseur. Ce que le fournisseur doit corriger devient un constat, lié aux mesures que ce type d’incident met en doute : son effet sur vos risques apparaît comme décrit plus haut.

**Niveaux de service.** Saisissez ce que le contrat promet, *au moins 99,9 %* par exemple, puis les valeurs au fur et à mesure. Un outil de supervision peut les envoyer par l’[interface de programmation](api.md).

**Quand évaluer de nouveau.** La date annuelle n’est pas la seule raison. La page d’un fournisseur affiche *Il est temps de réexaminer ce fournisseur*, et la personne en charge reçoit un rappel, quand l’un de ces faits est survenu depuis le dernier questionnaire terminé, la dernière revue ou la dernière décision :

- un incident grave, ou moyen chez un fournisseur critique ou important ;
- un certificat qui a expiré ;
- un niveau devenu plus critique ;
- un niveau de service manqué deux fois de suite ;
- un nouveau sous-traitant dont le fournisseur ne peut pas se passer ;
- une vulnérabilité utilisée par des attaquants, trouvée sur un de ses actifs lié à un risque.

Terminer un questionnaire, une revue ou une décision efface le message.

## Dépendances cachées

Notez les sous-traitants de chaque fournisseur, et cochez ceux dont il ne peut pas se passer. **Ce qu’ils ont en commun**, sur la page des fournisseurs, montre alors :

- **Entreprises derrière plusieurs fournisseurs :** un sous-traitant ou une maison mère partagés, ou l’un de vos fournisseurs qui travaille aussi pour un autre, avec les services et les risques concernés. La carte montre ce qui tomberait ensemble.
- **Pays concernés :** où plusieurs fournisseurs ont leur siège, assurent le service ou conservent des données.

*Example Hosting Ltd* et *EXAMPLE HOSTING* comptent pour une seule entreprise. Deux noms d’un même pays, non : écrivez les pays partout de la même façon. La page ne compte que les fournisseurs que vous voyez.

## Quitter un fournisseur

- **Avant :** *Noter un test…* garde la date et le résultat de chaque test du plan de sortie. Le plan ne compte comme testé que si le dernier a fonctionné. Après deux ans, CYPHER-Risk en demande un nouveau pour un fournisseur critique.
- **Quand vous décidez de partir :** *Quitter ce fournisseur…* demande le dernier jour et prépare jusqu’à 11 étapes avec leurs dates, du préavis à la preuve écrite que vos données ont été supprimées. Les étapes sur les données ou les accès sont laissées de côté quand le fournisseur n’en a pas. Chaque étape peut avoir une personne en charge, qui reçoit des rappels et peut en rendre compte.
- **À la fin :** un fournisseur en cours de remplacement ne peut pas être terminé tant qu’une étape reste à faire. Marquez une étape comme *Inutile* si elle ne s’applique pas.

## Où apparaissent les fournisseurs

- **Sur un risque :** les fournisseurs de ses actifs, et ceux que vous ajoutez avec *Choisir les fournisseurs…*.
- **Sur un actif :** le fournisseur qui le fournit.
- **Sur le tableau de bord :** six widgets, sept chiffres clés et le tableau prêt à l’emploi *Tiers*. Cliquez sur un fournisseur dans *Dépendance aux fournisseurs* pour filtrer tout le reste.
- **Dans les rapports :** un chapitre *Tiers* et une phrase dans la synthèse, dès qu’un registre a un fournisseur. Il couvre les approbations, les scores, les constats ouverts, les incidents des 12 derniers mois, les dépendances cachées et les fournisseurs en cours de remplacement. Le rapport Excel a des feuilles pour les fournisseurs, les incidents, les sous-traitants, les dépendances cachées et les constats. Une version figée garde les fournisseurs tels qu’ils étaient.
- **Ailleurs :** le journal des événements, l’export CSV, la sauvegarde et l’[interface de programmation](api.md).

## Qui voit quoi

Vous voyez un fournisseur si vous en avez la charge, ou celle d’un de ses constats ou d’une étape de sortie, si vous l’avez ajouté ou demandé, ou si vous pouvez ouvrir un registre auquel il est lié. Les gestionnaires de risques voient aussi ceux qui ont une demande ou une décision. Sur sa page, vous ne voyez que les actifs et les risques des registres partagés avec vous. Si d’autres comptent dans son niveau, la page le dit sans les nommer. Les administrateurs et les auditeurs voient tout.

Les contrats, les questionnaires, les constats, les incidents, les sous-traitants, les certificats, les notes et les contacts sont visibles par tous ceux qui voient le fournisseur.

## Pas encore disponible

Un registre d’informations au format DORA. CYPHER-Risk ne recherche pas les fournisseurs sur internet.
