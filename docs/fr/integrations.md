*[English](../integrations.md) · Français*

# Intégrations : plateformes d’actifs, journal des événements et serveurs de journaux

CYPHER-Risk peut lire vos actifs dans la plateforme qui les contient déjà, et envoyer ses événements à celle que surveille votre équipe de sécurité. Tout se règle dans **Administration**, rien n’est activé par défaut, et chaque connexion va directement de votre serveur CYPHER-Risk à l’adresse que vous indiquez.

## 1. Remplir les registres d’actifs depuis une CMDB ou une plateforme ITSM

Ouvrez *Administration → Intégrations*, ou **Connecter une plateforme** dans un registre d’actifs.

| Plateforme | Ce qui peut être importé | Condition |
|---|---|---|
| GLPI | Ordinateurs, équipements réseau, applicatifs, logiciels, clusters, téléphones, imprimantes, périphériques, fournisseurs | |
| ServiceNow | Serveurs, ordinateurs, équipements réseau, applications métier, applications installées, bases de données, services, machines virtuelles | Requête encodée |
| BMC Helix ITSM / Remedy | Systèmes informatiques, services métier, applications, serveurs logiciels, produits logiciels | Qualification AR System |
| OpenText / HP (Micro Focus) UCMDB | Nœuds, applications métier, services métier, logiciels en exécution, clusters | |
| ManageEngine ServiceDesk Plus | Actifs | |
| iTop | Serveurs, machines virtuelles, équipements réseau, applications, processus métier, ordinateurs, bases de données, applications web | OQL |
| Jira Service Management Assets | Ce que trouve votre requête | AQL |
| Freshservice | Actifs | |
| Snipe-IT | Équipements, licences | |
| NetBox | Équipements, machines virtuelles, fournisseurs de liaisons | Filtre de la barre d’adresse |
| Device42 | Équipements | |
| Autre plateforme (REST / JSON) | Toute liste en JSON, avec vos propres noms de champs | |

Pour une autre plateforme, un export vers tableur convient aussi : voir [Importer](assets.md#importer).

### En connecter une

1. Choisissez la plateforme. La fenêtre indique quoi préparer de l’autre côté. **Utilisez un compte qui peut seulement lire.**
2. Indiquez l’adresse et le compte, choisissez les types d’éléments, puis **Tester et voir un échantillon**. Rien n’est enregistré.
3. Choisissez le registre d’actifs à remplir, la fréquence (toutes les heures, toutes les 6 heures, chaque jour, chaque semaine, ou seulement sur demande) et ce qu’il faut faire quand les deux côtés ont changé.
4. **Enregistrer et synchroniser.** La progression s’affiche en direct.

### Ce que fait une synchronisation

- **Nouvel élément :** un actif est créé, avec son type, son propriétaire, sa localisation, son produit et sa version. Un propriétaire dont le nom ou l’e-mail correspond à un compte CYPHER-Risk devient le propriétaire de l’actif.
- **Même nom qu’un actif déjà dans le registre :** les deux sont reliés et l’actif est complété.
- **Élément modifié :** l’actif suit la plateforme. Ce qu’une personne a modifié dans CYPHER-Risk est gardé, sauf si vous choisissez *Le remplacer par ce que dit la plateforme*.
- **Élément disparu de la plateforme :** l’actif est signalé *Disparu de la plateforme*, ou passé à *Retiré* si vous préférez. Il n’est jamais supprimé. Si la plupart des actifs disparaissent d’un coup, CYPHER-Risk ne change rien et vous avertit : c’est en général un droit qui a été retiré.
- **Dépendances :** quel actif dépend de quel autre, si la plateforme le sait.
- **Vulnérabilités :** les produits et versions sont comparés à la [base de vulnérabilités](vulnerabilities.md), et les propriétaires des risques sont prévenus des nouvelles.

Les valeurs, les risques et les décisions ne sont jamais touchés. Un actif supprimé dans CYPHER-Risk alors qu’il est encore sur la plateforme revient à la synchronisation suivante : passez-le plutôt à *Retiré*.

Jusqu’à 20 000 éléments par plateforme. Pour un inventaire plus grand, choisissez moins de types ou ajoutez une condition.

### Une autre plateforme, en JSON

Indiquez l’adresse complète qui renvoie la liste. CYPHER-Risk reconnaît les noms de champs habituels (`name`, `hostname`, `type`, `owner`, `location`, `serial`, `os`, `version`…). Pour les autres, écrivez une ligne par champ :

```
name = asset_tag
owner = responsible.email
relies_on = depends_on
```

Champs de CYPHER-Risk : `key`, `name`, `type`, `description`, `owner`, `custodian`, `location`, `status`, `tags`, `vendor`, `product`, `version`, `platform`, `cpe`, `classification`, `serial`, `ip`, `relies_on`.

## 2. Le journal des événements

*Administration → Journal des événements* enregistre les connexions et leurs échecs, les changements de personnes et d’accès, les risques, les actifs, les exports, les sauvegardes, les paramètres et les intégrations : qui, quand, depuis quelle adresse, et les valeurs avant et après.

- Cliquez sur une colonne du graphique, une catégorie ou un événement pour réduire la liste. Les nouveaux événements apparaissent tout seuls tant que **En direct** est activé.
- **Exporter** donne les événements filtrés en CSV, en JSON (un par ligne) ou en CEF.
- **Conservation :** les événements sont gardés pour toujours par défaut. Vous pouvez choisir de 90 jours à 10 ans.
- **Vérifier l’intégrité :** chaque événement porte une empreinte calculée à partir de son contenu et de l’événement précédent. Une modification ou une suppression faite directement dans la base rompt la chaîne, et CYPHER-Risk dit où.

**Ce que ce contrôle ne prouve pas.** Une personne qui peut écrire dans la base et sait comment sont faites les empreintes pourrait recalculer toute la chaîne. La preuve contre cela est une copie hors de sa portée : envoyez les événements à un serveur de journaux.

## 3. Envoyer les événements à un serveur de journaux (SIEM)

Ouvrez *Administration → Serveurs de journaux (SIEM)* et choisissez le vôtre.

| Plateforme | Comment voyagent les événements | Format |
|---|---|---|
| Wazuh | Syslog, avec des règles prêtes à télécharger | JSON |
| Splunk | HTTP Event Collector | JSON |
| Elasticsearch / OpenSearch | API Bulk | Elastic Common Schema |
| CrowdStrike Falcon Next-Gen SIEM | HTTP Event Connector | JSON |
| LogRhythm, ManageEngine Log360 / EventLog Analyzer, Microsoft Sentinel, ArcSight | Syslog | CEF |
| IBM QRadar | Syslog | LEEF |
| Autre serveur syslog | Syslog en UDP, TCP ou TLS | JSON, CEF, LEEF ou texte |
| Webhook | Appel HTTPS, signé si vous définissez un secret | JSON |
| Fichier sur ce serveur | Un événement par ligne, pour un agent que vous avez déjà | JSON |

- **Envoyez un événement de test** avant d’enregistrer.
- Choisissez la gravité minimale et les catégories à envoyer, et s’il faut envoyer les événements déjà enregistrés.
- Si le serveur de journaux ne répond pas, les événements attendent dans CYPHER-Risk, survivent à un redémarrage et partent dans l’ordre à son retour. Les administrateurs sont prévenus.
- Préférez TCP avec TLS, ou HTTPS. UDP ne donne aucune confirmation : un événement peut se perdre sans que personne ne le sache.

**Webhooks signés.** Chaque appel porte `X-Cypher-Risk-Signature: sha256=…`, le HMAC-SHA256 du contenu avec votre secret. Répondez avec un statut 2xx ; sinon CYPHER-Risk renvoie les événements. L’`id` de chaque événement permet d’ignorer les doublons.

## 4. Sécurité

- Les mots de passe et les jetons sont stockés dans la base, jamais renvoyés au navigateur, jamais journalisés, et absents de la sauvegarde téléchargée. Si vous changez l’adresse d’une connexion, saisissez-les de nouveau.
- Seuls les administrateurs créent les connexions. Les éditeurs d’un registre d’actifs peuvent lancer une synchronisation.
- Les certificats des serveurs sont vérifiés. Vous pouvez désactiver cette vérification pour un serveur interne ; la connexion reste chiffrée, mais elle ne prouve plus qui répond.
- *Administration → Système et prérequis* liste chaque adresse à laquelle CYPHER-Risk se connecte.
- Après la restauration d’une sauvegarde sur un autre ordinateur, les connexions reviennent en pause : saisissez leur mot de passe ou leur jeton, puis reprenez-les.

## 5. Ce qui a été testé

Chaque connecteur et chaque serveur de journaux est testé avec une plateforme simulée qui répond comme le décrit sa documentation publiée, pas avec une vraie installation de chaque produit. L’échantillon de l’étape 2 montre tout de suite si la vôtre répond autrement. Dans ce cas, [ouvrez un ticket](https://github.com/nnatyb/g-risk/issues) avec la version de la plateforme et le message affiché, sans aucune donnée réelle.
