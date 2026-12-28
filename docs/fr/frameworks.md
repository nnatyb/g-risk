*[English](../frameworks.md) · Français*

# Choisir parmi les 18 méthodologies

| Ce que vous devez couvrir | Méthodologies |
|---|---|
| Cybersécurité et sécurité de l’information | ISO/IEC 27005, EBIOS RM, MEHARI, NIST SP 800-30, OCTAVE Allegro, OCTAVE-S, MONARC |
| Conception d’applications et de systèmes | STRIDE / PASTA |
| Vie privée et RGPD | PIA de la CNIL / AIPD |
| Intelligence artificielle | NIST AI RMF / ISO/IEC 42001 |
| Risque chiffré en argent | FAIR, risque opérationnel Bâle |
| Entreprise et stratégie | ISO 31000, COSO ERM |
| Sécurité au travail, qualité et ingénierie | Bow-tie, AMDEC, HAZOP |
| Démarrage rapide | Grille 3×3 simplifiée |

Vous hésitez ? Ouvrez le **Guide de sélection** et répondez à six questions. Vous pouvez aussi combiner des éléments de plusieurs méthodes en composant la vôtre.

La suite présente les six méthodes ajoutées en version 0.2 et l’origine de chaque règle.

## Liste guidée

Quatre de ces méthodes classent les risques par catégorie. Leurs registres ont un bouton **☑ Liste guidée** : une question simple par catégorie, des exemples à cocher et de la place pour vos propres risques. Les risques sont créés déjà classés, et chaque catégorie indique combien elle en compte : vous voyez ce que personne n’a encore examiné.

| Méthode | Catégories |
|---|---|
| PIA de la CNIL | Accès illégitime, modification non désirée, disparition de données personnelles |
| STRIDE / PASTA | Les six menaces STRIDE |
| Risque opérationnel Bâle | Les sept types d’événements de perte |
| NIST AI RMF | Les sept caractéristiques de fiabilité |

## PIA de la CNIL / AIPD (RGPD)

- **Score :** gravité pour les personnes et vraisemblance, quatre niveaux chacune, lues dans une grille.
- **Issu de la source :** les quatre étapes, les trois événements redoutés et les deux échelles.
- **Choix de CYPHER-Risk :** la grille. La CNIL demande une cartographie mais vous laisse fixer la ligne d’acceptation.
- **À savoir :** la méthode ne dit pas si une analyse est obligatoire (article 35 du RGPD) ni s’il faut consulter l’autorité (article 36).

## STRIDE / PASTA

- **Score :** exploitabilité × impact × solidité des mesures (de ×0,5 pour des mesures éprouvées à ×1,25 sans mesure).
- **Issu de la source :** les sept étapes de PASTA et les catégories STRIDE.
- **Choix de CYPHER-Risk :** les échelles et les coefficients. Aucun des deux cadres n’impose de score.

## MONARC

- **Score :** impact (0–4) × menace (0–4) × vulnérabilité (0–5). Jusqu’à 8, acceptable ; au-dessus de 27, élevé.
- **Issu de la source :** les quatre étapes, la formule, les échelles et les seuils du modèle vierge de MONARC.
- **Carte de chaleur :** les produits menace × vulnérabilité forment un seul axe, comme dans MONARC.
- **Non inclus :** les risques opérationnels de MONARC (impact × probabilité), traités à part.

## Risque opérationnel Bâle

- **Score :** une simulation de 20 000 années. Le nombre de pertes suit une loi de Poisson et chaque perte une loi log-normale ajustée à votre fourchette : 5 % des pertes sont sous votre minimum et 5 % au-dessus de votre maximum. Les indicateurs clés de risque multiplient la fréquence (×0,8 à ×1,5).
- **Résultats :** perte annuelle attendue, perte à 99,9 % (une année sur 1 000) et perte inattendue entre les deux.
- **Issu de la source :** les sept types d’événements du dispositif de Bâle, et les huit lignes de métier de Bâle II.
- **Choix de CYPHER-Risk :** les coefficients des indicateurs et les seuils des niveaux de risque.
- **Pas pour les fonds propres réglementaires :** l’approche standard de Bâle III y a remplacé les modèles internes. À utiliser pour le pilotage interne et l’analyse de scénarios.

## HAZOP

- **Score :** vraisemblance × gravité, cinq niveaux chacune. Les conséquences les plus graves ne sont jamais classées sous Moyen.
- **Feuille de travail :** pour chaque partie du procédé, combinez un paramètre (débit, pression, température…) et un mot-guide (pas de, plus de, moins de, inverse…) pour lister les dérives à étudier.
- **Vient de la source :** la démarche et les mots-guides de l’IEC 61882.
- **Choix de CYPHER-Risk :** les échelles et les seuils. La norme les laisse à l’équipe.

## NIST AI RMF / ISO/IEC 42001

- **Score :** vraisemblance × préjudice le plus élevé (personnes, organisation, écosystème) × profil de fiabilité (×0,8 à ×1,5). La caractéristique la plus faible compte.
- **Issu de la source :** les quatre fonctions, les sept caractéristiques et les trois groupes pouvant subir un préjudice.
- **Choix de CYPHER-Risk :** les échelles, les coefficients et les niveaux. Le cadre est volontaire et ne fixe aucun score.

## Ajuster une méthode

Ouvrez une méthodologie et choisissez d’en personnaliser une copie pour modifier les niveaux de risque et l’appétence. Les échelles et coefficients font partie du fichier de la méthodologie : voir [methodology-spec.md](methodology-spec.md).

## Sources

- CNIL : [méthode PIA](https://www.cnil.fr/sites/cnil/files/atoms/files/cnil-pia-1-en-methodology.pdf) et [bases de connaissances](https://www.cnil.fr/sites/cnil/files/atoms/files/cnil-pia-3-en-knowledgebases.pdf), février 2018
- NC3 Luxembourg : [guide de la méthode MONARC](https://monarc.lu/documentation/method-guide)
- Comité de Bâle : [finalisation des réformes d’après-crise](https://www.bis.org/bcbs/publ/d424.pdf) et [cadre de Bâle, chapitre OPE25](https://www.bis.org/basel_framework/chapter/OPE/25.htm)
- NIST : [AI Risk Management Framework 1.0](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf)
- PASTA : [les sept étapes](https://versprite.com/resources/blog/understanding-7-stages-pasta-threat-modeling/)

Les textes de CYPHER-Risk sont rédigés par ses auteurs. Ces organismes ne les ont ni relus ni approuvés.
