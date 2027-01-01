*[English](../follow-up.md) · Français*

# Conformité, suivi et rapports

Tout ce qui suit se trouve dans les onglets d’un registre des risques.

## Conformité

1. Ouvrez **Conformité → Référentiels…** et cochez ceux que vous suivez : ISO/IEC 27001 Annexe A, NIST CSF 2.0, CIS Controls v8 ou le guide d’hygiène de l’ANSSI. Vous pouvez ajouter les vôtres : voir [libraries.md](libraries.md).
2. CYPHER-Risk déduit l’état de chaque élément des actions de traitement et des tests de mesures du registre :

| État | Quand |
|---|---|
| En place | Les actions qui appliquent ses mesures sont terminées |
| Partiellement en place | Certaines sont terminées ou en cours |
| Planifié | Des actions existent, aucune n’a commencé |
| Rien de prévu | Aucune action n’applique l’une de ses mesures |
| Inefficace | Une mesure a échoué à son dernier test |
| Non applicable | Vous l’avez indiqué, avec une justification |

3. Ouvrez un élément pour dire s’il s’applique et pourquoi, fixer vous-même son état ou joindre des preuves. Sélectionnez-en plusieurs pour répondre en une fois.
4. **Déclaration d’applicabilité (Excel)** produit le document que demande un auditeur ISO/IEC 27001.

Une mesure compte dans tous les référentiels qui l’utilisent : vous la testez et la prouvez une seule fois. L’état aide à préparer un audit, ce n’est pas une certification.

## Preuves

Joignez des fichiers à un risque, une action, une mesure ou un élément de conformité, jusqu’à 10 Mo chacun. CYPHER-Risk garde une empreinte de chaque fichier et refuse de fournir celui qui a été modifié sur le disque.

Une sauvegarde téléchargée depuis *Système et prérequis* ne contient pas les fichiers. Copiez le dossier de données pour les conserver.

## Actions : coût et vérification

- **Coût :** donnez un montant à chaque action, dans la devise du registre ou de l’organisation.
- **Vérification :** une autre personne que le responsable confirme qu’une action terminée fonctionne, ou la renvoie en précisant ce qui manque.

## Simulation

Cochez des actions pour voir quels niveaux elles changeraient et ce qu’elles coûtent. Indiquez un budget, et **Meilleur choix pour ce budget** retient les actions qui réduisent le plus le risque. Les actions sans coût sont laissées de côté. Le résultat est une estimation fondée sur la nature de chaque mesure, pas une mesure réelle.

## Indicateurs

Suivez un chiffre, comme les connexions échouées ou les tests de restauration, avec un seuil de *surveillance* et un seuil d’*alerte*, un responsable et une fréquence. Ce responsable peut saisir des valeurs quel que soit son rôle dans le registre. Le passage d’un seuil l’avertit, ainsi que les propriétaires des risques liés. Des scripts peuvent envoyer des valeurs par l’[interface de programmation](api.md).

## Rappels

Une fois par jour, chacun reçoit un seul message sur ses actions, revues de risques, acceptations et indicateurs bientôt dus ou en retard, dans l’application et par e-mail si un serveur de messagerie est réglé. Les administrateurs choisissent l’avance dans *Administration → Notifications par e-mail*.

## Versions figées

**Versions → Conserver une version maintenant** enregistre tout le registre tel qu’il est, avec une empreinte. Ensuite :

- comparez-la à aujourd’hui ou à une autre version : risques ajoutés, clos, en hausse ou en baisse ;
- produisez le rapport tel qu’il était ce jour-là ;
- gardez-en une automatiquement chaque mois ou trimestre.

Dans *Paramètres*, **Motifs des changements** peut demander, ou exiger, le motif de chaque changement de niveau, de décision ou de statut. Le motif reste dans le journal d’activité.

## Tableau et atelier

- **Tableau :** modifiez les risques ligne par ligne, comme dans un tableur, avec copier-coller depuis Excel. Une modification faite entre-temps par quelqu’un d’autre n’est jamais écrasée.
- **Feuille HAZOP :** les registres HAZOP combinent paramètres et mots-guides pour lister les dérives à étudier.
- **Atelier :** affichez un risque sur l’écran de chacun. Chaque personne vote sans voir les autres, puis l’animateur montre les votes et retient une cotation.

## Deux langues

Sur un risque, **Langues** contient ses textes en anglais et en français. Chaque lecteur voit sa langue, et un rapport utilise la langue dans laquelle vous le produisez. Si un assistant IA est réglé, il peut proposer la traduction.

## Nouvelle version d’une méthodologie

Quand la méthodologie d’un registre a une version plus récente, *Paramètres* montre ce qu’elle change. Le passage conserve d’abord une version figée, puis recalcule les niveaux.

## Rapports

**Rapport** donne une page web (imprimez-la pour un PDF), un document Word ou un classeur Excel, avec la feuille qu’attendent ceux qui connaissent la méthode : feuille AMDEC, dérives HAZOP, scénarios EBIOS RM, etc. Les référentiels suivis sont résumés, avec la déclaration d’applicabilité complète en annexe.
