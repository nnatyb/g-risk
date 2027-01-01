*[English](../assistant.md) · Français*

# L'assistant et ses agents

L'assistant est un volet à droite de chaque page. Ouvrez-le et fermez-le avec le bouton **Assistant** en haut ou Ctrl+J. Faites glisser son bord pour changer sa largeur.

## Sans IA

Le volet liste ce qui demande votre attention sur la page ouverte : actions en retard, risques au-delà de votre appétence sans décision, évaluations manquantes, fournisseurs à réévaluer. CYPHER-Risk le calcule lui-même ; rien n'est envoyé.

## Avec une IA

Un administrateur connecte une IA dans **Administration → Assistant IA**. Elle peut fonctionner sur votre ordinateur ou votre réseau, avec Ollama, LM Studio ou vLLM, ou être un fournisseur extérieur. Le volet indique toujours laquelle répond et si des données quittent votre réseau. *Voir ce qui est envoyé* montre la requête.

Vous pouvez alors poser une question sur la page ou lancer un agent :

| Agent | Où | Ce qu'il fait |
|---|---|---|
| Éclaireur de risques | Registre | Cherche les risques qui manquent au registre et les prépare. |
| Relecteur qualité | Risque | Vérifie la rédaction du risque et propose une formulation plus claire. |
| Planificateur de traitement | Risque | Choisit des mesures qui agissent sur les causes et prépare les actions. |
| Agent de suivi | Accueil, registre | Trie ce qui est en retard ou bientôt dû et indique par quoi commencer. |
| Rédacteur de rapport | Registre | Rédige la synthèse à partir des chiffres. |
| Analyste fournisseurs | Fournisseur | Liste ce qu'il faut régler avec un fournisseur et ce qu'il faut lui demander. |

**Les agents ne modifient rien d'eux-mêmes.** Ils affichent des propositions avec une case à cocher chacune. Ce que vous gardez est enregistré en votre nom et avec vos droits, et figure dans le journal des événements comme toute autre modification. Les personnes qui peuvent seulement lire un registre obtiennent des réponses, pas de propositions.

## Réglages

- **Ce que l'assistant peut lire :** uniquement la page ouverte (le choix habituel), ou tous les registres et fournisseurs que la personne qui demande peut ouvrir.
- **Agents que l'on peut lancer :** décochez ceux dont vous ne voulez pas.

Les données exactes envoyées sont listées dans [REQUIREMENTS.md](REQUIREMENTS.md#ia--ce-qui-est-envoyé).

## Quel modèle

Les propositions demandent un modèle capable d'appeler des outils. Un petit modèle local qui ne le peut pas répond tout de même à partir de ce que montre la page, et le volet le signale. Une IA peut se tromper : lisez ce qu'elle propose avant de le garder.
