# Interface de programmation (API)

Des scripts, des tableurs, des tableaux de bord et d’autres outils peuvent lire et modifier vos registres avec un jeton d’accès. CYPHER-Risk affiche cette même page sous *Comment ça marche* sur la page de votre compte, avec l’adresse de votre serveur.

## 1. Créer un jeton

1. Les administrateurs choisissent qui peut créer des jetons dans *Administration → Connexion et annuaires → Politique de sécurité* : personne, les administrateurs et les gestionnaires des risques (par défaut), ou tout le monde.
2. Dans *Mon compte*, choisissez **Nouveau jeton**. Indiquez ce qui l’utilise, s’il peut seulement lire ou aussi écrire, et sa durée de validité (30 à 365 jours).
3. Copiez le jeton. Il n’est affiché qu’une fois : CYPHER-Risk en garde une empreinte, jamais le jeton.

Conservez-le comme un mot de passe : dans une variable d’environnement ou un coffre de secrets, pas dans un script que vous partagez.

## 2. L’utiliser

Envoyez-le dans l’en-tête `Authorization` :

```sh
curl -H "Authorization: Bearer $CYPHER_RISK_TOKEN" https://cypher-risk.example.com/api/registers
```

```powershell
Invoke-RestMethod https://cypher-risk.example.com/api/registers -Headers @{ Authorization = "Bearer $env:CYPHER_RISK_TOKEN" }
```

Ajouter un risque :

```sh
curl -X POST https://cypher-risk.example.com/api/registers/ID_DU_REGISTRE/risks \
  -H "Authorization: Bearer $CYPHER_RISK_TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Portail fournisseurs indisponible","inherent":{"likelihood":3,"impact":{"availability":4}}}'
```

Les noms dans `inherent` et `residual` sont les identifiants des facteurs de la méthodologie du registre : lisez-les dans `methodology.components.factors` de `GET /api/registers/:id`. Un facteur avec des `dimensions` prend une valeur par domaine. Le serveur calcule le niveau.

- Les réponses sont en JSON. Une erreur a un statut de 400 ou plus et un texte dans `error`. Ajoutez `X-Cypher-Risk-Lang: fr` pour le français.
- Quand vous modifiez un risque ou un actif, envoyez la `version` que vous avez lue. Si quelqu’un l’a modifié entre-temps, la réponse est 409 avec le contenu actuel, et rien n’est écrasé.
- `GET /api/openapi.json` donne la liste ci-dessous au format OpenAPI 3.1, pour Postman et les générateurs de code.

## 3. Ce qu’un jeton peut faire

- Il voit ce que voit son propriétaire. Ses droits sont ceux de la personne, ou moins s’il est en lecture seule.
- Il n’accède qu’aux opérations ci-dessous. Il ne peut ni supprimer, ni approuver l’acceptation d’un risque, ni partager, ni accéder aux comptes, aux réglages et aux sauvegardes.
- Il s’arrête aussitôt quand il est révoqué, quand le compte est désactivé, quand un administrateur réinitialise le mot de passe ou quand les administrateurs ferment l’interface.
- Le jeton d’un compte d’annuaire (LDAP, Microsoft 365…) s’arrête aussi 30 jours après la dernière connexion de son propriétaire, pour que les personnes qui partent ne gardent pas d’accès.
- Chaque jeton peut envoyer 300 requêtes par minute.
- La création et la révocation des jetons figurent dans le journal des événements. Les modifications faites avec un jeton sont enregistrées au nom de son propriétaire. Les administrateurs voient tous les jetons, avec leur dernière utilisation, et peuvent les révoquer.

## 4. Opérations

### Pour commencer

- `GET /api/me` — Le compte derrière le jeton : utile pour vérifier que la connexion fonctionne.
- `GET /api/openapi.json` — Cette liste au format OpenAPI 3.1, pour des outils comme Postman ou les générateurs de code.
- `GET /api/directory` — Les personnes et les groupes que vous pouvez désigner comme propriétaires, avec leurs identifiants.
- `GET /api/settings/comparison` — Devise de l’organisation, taux de change et échelle commune.

### Méthodologies

- `GET /api/methodologies` — Les méthodologies que vous pouvez utiliser.
- `GET /api/methodologies/:id` — Une méthodologie : ses facteurs, échelles, matrice et niveaux.

### Registres des risques

- `GET /api/registers` — Les registres des risques partagés avec vous, avec leurs chiffres.
- `POST /api/registers` — Créez un registre de risques.
- `GET /api/registers/:id` — Un registre avec sa méthodologie et tous ses risques.
- `GET /api/registers/:id/export` — Le registre sous forme de fichier. `?format=` `json` / `csv` / `xlsx`, `?lang=` `en` / `fr`
- `GET /api/registers/:id/report` — Le rapport, pour un navigateur, Word ou Excel. Ajoutez ?version= et l’identifiant d’une version figée pour un rapport à cette date. `?format=` `html` / `docx` / `xlsx`, `?lang=` `en` / `fr`
- `GET /api/portfolio` — Tous les registres et risques que vous pouvez voir, en une réponse, pour les tableaux de bord.

### Risques

- `POST /api/registers/:id/risks` — Ajouter un risque. Les évaluations utilisent les identifiants des facteurs de la méthodologie ; le serveur calcule le niveau.
- `GET /api/risks/:id` — Un risque avec ses évaluations, résultats, traitement et historique.
- `PUT /api/risks/:id` — Modifier un risque. Envoyez la version que vous avez lue : le serveur refuse d’écraser une version plus récente.
- `PUT /api/risks/:id/actions/:action` — Changer le statut d’une action de traitement : planned, in progress, done ou cancelled.
- `GET /api/risks/:id/weaknesses` — Faiblesses et vulnérabilités des actifs liés à un risque.
- `GET /api/registers/:id/comments` — La discussion d’un registre.
- `POST /api/registers/:id/comments` — Ajouter un commentaire.

### Suivi et conformité

- `GET /api/registers/:id/compliance` — Les référentiels suivis par un registre, avec l’état de chaque élément.
- `GET /api/registers/:id/compliance/export` — La déclaration d’applicabilité, en classeur Excel. `?lang=` `en` / `fr`
- `GET /api/registers/:id/indicators` — Les indicateurs d’un registre avec leurs dernières valeurs.
- `POST /api/indicators/:id/values` — Ajouter une valeur à un indicateur, par exemple chaque nuit depuis un outil de supervision.
- `GET /api/registers/:id/evidence` — Les preuves jointes aux risques, actions et mesures : noms, dates et empreintes.
- `GET /api/registers/:id/versions` — Les versions figées d’un registre.
- `GET /api/versions/:id/compare` — Ce qui a changé entre une version figée et aujourd’hui, ou une autre version indiquée par ?with=.

### Fournisseurs

- `GET /api/suppliers` — Les fournisseurs que vous pouvez voir, avec leur niveau, leurs contrats et ce qui est en retard ou manque.
- `GET /api/suppliers/:id` — Un fournisseur.
- `POST /api/suppliers` — Ajouter un fournisseur.
- `PUT /api/suppliers/:id` — Modifier un fournisseur. Envoyez la version que vous avez lue.
- `POST /api/suppliers/:id/contracts` — Ajouter un contrat.
- `GET /api/suppliers/:id/failure` — Ce qui s’arrête quand le fournisseur fait défaut.
- `POST /api/supplier-requests` — Demander un nouveau fournisseur. Un gestionnaire de risques décide.
- `POST /api/suppliers/:id/assessments` — Préparer un questionnaire.
- `GET /api/supplier-assessments/:id` — Un questionnaire avec ses réponses, son score et les constats proposés.
- `GET /api/supplier-assessments/:id/file` — Le questionnaire en fichier pour le fournisseur. `?format=` `html` / `xlsx`
- `POST /api/supplier-assessments/:id/answers` — Charger le fichier renvoyé par le fournisseur, en base64.
- `POST /api/suppliers/:id/findings` — Ajouter un constat.
- `PUT /api/supplier-findings/:id` — Modifier un constat ou son état : open, doing, done, accepted.
- `GET /api/suppliers/:id/effects` — Les risques qui comptent sur ce qui manque au fournisseur, avec leur niveau sans cela.
- `GET /api/suppliers/shared` — Ce que les fournisseurs que vous voyez ont en commun : entreprises et pays.
- `POST /api/suppliers/:id/incidents` — Noter un incident. PUT et DELETE sur /incidents/:item le modifient et le suppriment, et il en va de même pour les trois listes ci-dessous.
- `POST /api/suppliers/:id/subcontractors` — Ajouter un sous-traitant du fournisseur.
- `POST /api/suppliers/:id/levels` — Ajouter un niveau de service.
- `POST /api/suppliers/:id/exit-steps` — Ajouter une étape.
- `POST /api/suppliers/:id/levels/:item/values` — Noter la valeur d’un niveau de service, depuis votre outil de supervision par exemple.
- `POST /api/suppliers/:id/exit` — Commencer à quitter un fournisseur : prépare les étapes avec leurs dates.
- `POST /api/suppliers/:id/exit-tests` — Noter un test du plan de sortie : ok, partial ou failed.
- `GET /api/suppliers/export` — La liste en fichier CSV. `?lang=` `en` / `fr`

### Actifs et vulnérabilités

- `GET /api/asset-registers` — Les registres des actifs partagés avec vous.
- `GET /api/asset-registers/:id` — Un registre des actifs avec tous ses actifs et les risques qui les concernent.
- `POST /api/asset-registers/:id/assets` — Ajouter un actif.
- `GET /api/assets/:id` — Un actif.
- `PUT /api/assets/:id` — Modifier un actif. Envoyez la version que vous avez lue.
- `GET /api/assets/:id/weaknesses` — Faiblesses et vulnérabilités connues d’un actif.
- `GET /api/vulns` — Chercher dans la base des vulnérabilités.
