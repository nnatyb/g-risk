*[English](../assistant.md) · Français*

# L'assistant et ses agents

L'assistant est un volet à droite de chaque page. Ouvrez-le et fermez-le avec le bouton **Assistant** en haut ou Ctrl+J. Faites glisser son bord pour changer sa largeur.

## Sans IA

Le volet liste ce qui demande votre attention sur la page ouverte : actions en retard, risques au-delà de votre appétence sans décision, évaluations manquantes, fournisseurs à réévaluer. CYPHER-Risk le calcule lui-même ; rien n'est envoyé.

## Avec une IA

Un administrateur connecte une IA dans **Administration → Assistant IA**. Elle peut fonctionner sur votre ordinateur ou votre réseau, avec Ollama, LM Studio ou vLLM, ou être un fournisseur extérieur. Le volet indique toujours laquelle répond et si des données quittent votre réseau. *Voir ce qui est envoyé* montre la requête.

### Deux IA

Vous pouvez connecter une seconde IA sur la même page, par exemple Claude à côté d'une IA sur votre propre ordinateur. L'assistant affiche alors un choix, *IA locale* ou *Claude*, pour les questions et les agents.

- L'IA de votre réseau répond, sauf si vous choisissez l'autre. Les boutons d'IA des pages l'utilisent toujours.
- Quand vous choisissez celle de l'extérieur, le volet l'indique, et la conversation déjà tenue part avec votre question suivante. *Nouvelle conversation* revient à l'IA locale.
- Si l'IA locale ne répond pas, vous recevez une erreur. Votre question n'est jamais envoyée à l'extérieur à la place.

Vous pouvez alors poser une question sur la page ou lancer un agent :

| Agent | Où | Ce qu'il fait |
|---|---|---|
| Agent intervieweur | Registre | Vous pose des questions simples, une à la fois, puis prépare la description, le périmètre et les premiers risques. |
| Éclaireur de risques | Registre | Cherche les risques qui manquent au registre et les prépare. |
| Tri des vulnérabilités | Registre, risque | Trie les vulnérabilités connues de vos actifs et prépare une décision pour chacune : à traiter ou non applicable. |
| Leçons d'un incident | Registre, fournisseur | Part de ce qui s'est passé et prépare d'autres évaluations, un risque manquant et des actions, ou ce qu'un fournisseur doit corriger. |
| Relecteur qualité | Risque | Vérifie la rédaction du risque et propose une formulation plus claire. |
| Planificateur de traitement | Risque | Choisit des mesures qui agissent sur les causes et prépare les actions. |
| Agent de suivi | Accueil, registre | Trie ce qui est en retard ou bientôt dû et indique par quoi commencer. |
| Rédacteur de rapport | Registre | Rédige la synthèse à partir des chiffres. |
| Analyste fournisseurs | Fournisseur | Liste ce qu'il faut régler avec un fournisseur et ce qu'il faut lui demander. |

### L'entretien

Lancez-le sur un nouveau registre avec *Répondre à quelques questions*. Il pose au plus huit questions, et *Préparer le résultat maintenant* l'arrête plus tôt. Vos réponses restent quand vous ouvrez d'autres pages ou rechargez, jusqu'à la fermeture de l'onglet ou la déconnexion. Seul un éditeur peut utiliser le périmètre préparé ; un contributeur reçoit les risques.

### Les vulnérabilités

CYPHER-Risk calcule l'ordre lui-même, sans IA : la gravité de la faille, son usage dans de vraies attaques, la certitude de la correspondance avec votre actif et l'importance de l'actif. L'agent prépare ensuite les décisions. *Traiter* confirme la vulnérabilité sur tous les risques liés à l'actif que vous pouvez modifier, et ajoute une action au plus grave d'entre eux. Un actif qu'aucun risque ne mentionne reçoit plutôt un nouveau risque. Il faut une [liste de vulnérabilités](vulnerabilities.md) et un registre des actifs lié au registre.

### Les incidents

Écrivez ce qui s'est passé, ou cliquez sur *En tirer les leçons* à côté d'un incident d'un fournisseur. Sur un fournisseur, l'agent prépare des constats et nomme les risques à revoir ; il ne prépare leurs nouvelles évaluations que s'il peut lire tous les registres que la personne peut ouvrir (voir *Réglages*). Il vous laisse les chiffres des registres FAIR et Bâle.

**Les agents ne modifient rien d'eux-mêmes.** Ils affichent des propositions avec une case à cocher chacune. Ce que vous gardez est enregistré en votre nom et avec vos droits, et figure dans le journal des événements comme toute autre modification. Les personnes qui peuvent seulement lire un registre obtiennent des réponses, pas de propositions.

## Réglages

- **Ce que l'assistant peut lire :** uniquement la page ouverte (le choix habituel), ou tous les registres et fournisseurs que la personne qui demande peut ouvrir.
- **Agents que l'on peut lancer :** décochez ceux dont vous ne voulez pas.

Les données exactes envoyées sont listées dans [REQUIREMENTS.md](REQUIREMENTS.md#ia--ce-qui-est-envoyé).

## Quel modèle

Les propositions demandent un modèle capable d'appeler des outils. Un petit modèle local qui ne le peut pas répond tout de même à partir de ce que montre la page, et le volet le signale. Une IA peut se tromper : lisez ce qu'elle propose avant de le garder.
