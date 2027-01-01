*[English](../grc-hub.md) · Français*

# GRC Hub : montrer vos risques dans CYPHER GRC-Hub

CYPHER GRC-Hub est une application distincte et payante pour les audits, les incidents, les mesures et les documents. Une fois la connexion faite, CYPHER-Risk reste le seul endroit où les risques sont modifiés, et le GRC Hub en montre la liste, les visuels et les rapports.

CYPHER-Risk reste gratuit et fonctionne entièrement sans GRC Hub. Rien n’est connecté par défaut.

## Avant de commencer

- Vous êtes administrateur de CYPHER-Risk, et une personne qui gère le GRC Hub peut créer une clé de connexion.
- **CYPHER-Risk utilise HTTPS**, avec un certificat reconnu par les navigateurs. Sinon, les visuels restent vides. Voir [Installer pour votre organisation](DEPLOYMENT.md).
- **CYPHER-Risk est partagé sur le réseau**, si le GRC Hub est consulté depuis d’autres ordinateurs. Installé pour un seul ordinateur, ses visuels ne s’affichent que sur celui-ci.
- Le serveur de CYPHER-Risk peut joindre l’adresse du GRC Hub. Le GRC Hub n’appelle jamais CYPHER-Risk.

## 1. Connecter

1. Dans CYPHER-Risk, ouvrez *Administration → GRC Hub*. **Adresse de CYPHER-Risk** est celle que demande le GRC Hub : choisissez **Copier l’adresse**.
2. Dans le GRC Hub, ouvrez la connexion CYPHER-Risk, saisissez cette adresse et créez une clé. Elle n’est affichée qu’une fois.
3. De retour dans CYPHER-Risk, sur la même page, saisissez l’adresse du GRC Hub, collez la clé et choisissez **Connecter**.
4. Si le GRC Hub a créé son propre certificat, CYPHER-Risk en montre l’empreinte. Ne l’acceptez que si le GRC Hub affiche la même. Quand ce certificat est renouvelé, acceptez le nouveau au même endroit.
5. Cochez les registres que le GRC Hub peut recevoir.

### Quelle adresse ?

| La page indique | Ce que cela veut dire |
|---|---|
| Rien de plus que l’adresse | Elle fonctionne depuis les autres ordinateurs. Utilisez-la. |
| *Cette adresse ne fonctionne que sur l’ordinateur où CYPHER-Risk est installé* | Elle commence par `https://localhost`. Utilisez-la seulement si le GRC Hub est ouvert sur ce même ordinateur. |
| *CYPHER-Risk n’a pas encore d’adresse pour le GRC Hub* | Elle n’est pas en HTTPS, ou contient quelque chose après le nom, et le GRC Hub la refuse. |

Dans les deux derniers cas, **Obtenir une adresse qui fonctionne sur tous les ordinateurs** donne les étapes, sous forme de message à suivre ou à envoyer à la personne qui gère cet ordinateur.

**Vous n’êtes pas administrateur de CYPHER-Risk ?** La page n’est pas dans votre menu. Demandez à un administrateur de CYPHER-Risk l’adresse qui y est affichée.

## 2. Envoyer un registre

Dans le registre, ouvrez **Versions** et choisissez **Envoyer au GRC Hub**. CYPHER-Risk garde une version figée, ou vous en choisissez une plus ancienne, puis l’envoie. Il faut pouvoir modifier le registre.

Le GRC Hub montre cette version jusqu’au prochain envoi. Ce que vous modifiez entre-temps reste dans CYPHER-Risk, et l’onglet Versions indique la version montrée par le GRC Hub. Elle ne peut pas être supprimée tant qu’elle est montrée.

Si le GRC Hub ne répond pas, la version attend et part d’elle-même plus tard, même après un redémarrage. La page de connexion indique ce qui attend et pourquoi.

## 3. Ce que reçoit le GRC Hub

- Pour chaque risque : référence, titre, statut, niveau avant et après traitement, décision de traitement, acceptation, propriétaire avec son adresse e-mail, date de revue, et un lien vers CYPHER-Risk.
- Si le GRC Hub les demande : les actions de traitement, avec leur responsable, leurs dates et les mesures auxquelles elles contribuent.
- Pour le registre : son nom, sa méthode, ses niveaux et le nom de la version.

Les visuels et les rapports ne sont pas copiés. Le navigateur les lit dans CYPHER-Risk, dans un cadre que seul votre GRC Hub peut afficher, avec un laissez-passer créé par le GRC Hub pour chaque personne et valable 5 minutes. **C’est le GRC Hub qui décide qui les voit** : une personne qui y a accès aux risques peut lire le rapport complet d’un registre envoyé, même sans compte dans CYPHER-Risk.

## 4. Se connecter depuis le GRC Hub

Sur la page de connexion, choisissez ce qui se passe quand une personne ouvre CYPHER-Risk depuis le GRC Hub :

| Choix | Convient |
|---|---|
| Elle se connecte à CYPHER-Risk comme d’habitude | Pour commencer simplement |
| Elle se connecte avec votre service d’authentification, comme Microsoft Entra ID | Aux entreprises où les deux applications utilisent le même service. Configurez-le d’abord dans la page des connexions et annuaires |
| Le GRC Hub la connecte | Aux entreprises sans ce type de service, quand le GRC Hub le propose |

Avec le dernier choix, un compte est créé à la première visite, comme gestionnaire des risques, membre ou auditeur, jamais comme administrateur. Les registres doivent encore être partagés avec la personne. Un auditeur lit tous les registres, brouillons compris.

## 5. Arrêter

- **Décocher un registre** : le GRC Hub marque ses risques comme clos et ne montre plus ses visuels.
- **Déconnecter** : CYPHER-Risk n’envoie plus rien et ses visuels ne s’affichent plus. Ce que le GRC Hub a déjà reçu y reste.

Dans les deux cas, rien n’est supprimé dans CYPHER-Risk.

## Si quelque chose ne fonctionne pas

| Ce que vous voyez | Que faire |
|---|---|
| Les visuels restent vides | Ouvrez l’adresse de CYPHER-Risk dans le même navigateur. S’il signale le certificat, ou si la page ne s’ouvre pas, réglez d’abord ce point. |
| Les visuels s’affichent chez vous mais pas chez les autres | CYPHER-Risk ne répond que sur son propre ordinateur. Partagez-le sur le réseau. |
| La connexion est indiquée comme arrêtée | Le GRC Hub a refusé la clé, ou les horloges des deux serveurs ont plus de 5 minutes d’écart. Corrigez, puis réessayez depuis cette page. |
| Le GRC Hub ne répond pas | Rien n’est perdu. CYPHER-Risk réessaie après 1, 5, 15 et 60 minutes, puis toutes les heures. |
| La clé appartient à une autre installation | Une clé sert à une seule installation. Créez-en une nouvelle dans le GRC Hub. |

Pour les développeurs, le format est décrit dans [CYPHER Connect](../cypher-connect.md) (en anglais).
