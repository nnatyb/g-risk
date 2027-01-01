*[English](../risk-library.md) · Français*

# Bibliothèque de risques et assistance guidée

CYPHER-Risk intègre une base de connaissances de **178 scénarios de risque** répartis en **18 catégories** et **137 mesures de traitement**. Elle s’appuie sur les pratiques décrites par des normes et méthodes reconnues : ISO 31000, ISO/IEC 27001, 27002 et 27005, NIST SP 800-30 et le Cybersecurity Framework, EBIOS Risk Manager, MEHARI, OCTAVE, FAIR, COSO ERM, ISO 22301, ISO 45001, ISO 14001 et ISO 9001, entre autres. Les textes sont rédigés par CYPHER-Risk ; les normes ne sont citées que par leur référence. Tout fonctionne hors ligne, sans IA.

La bibliothèque aide à chaque étape : identifier les risques, les rédiger, les coter, choisir les mesures, suivre les actions et surveiller le registre.

## 1. La bibliothèque

Ouvrez **Bibliothèque de risques** dans le menu. Les longues listes sont affichées par pages : choisissez le nombre d’éléments par page (10, 25, 50 ou 100), puis utilisez les boutons, ou saisissez un numéro de page.

- **Scénarios de risque.** Filtrez par texte, catégorie, secteur et méthode. Chaque scénario comporte :
  - une description, une cause, une conséquence et la vulnérabilité exploitée ;
  - le type de source de risque ;
  - une vraisemblance et un impact typiques ;
  - un indicateur à suivre ;
  - 3 à 7 mesures proposées.

  Sélectionnez des scénarios, puis **Ajouter la sélection à un registre…** pour créer des risques en brouillon.
- **Mesures.** Filtrez par famille, type (préventive, détective, corrective, de rétablissement, directive, dissuasive, compensatoire), effet (réduit la vraisemblance, limite l’impact, transfère le risque, l’évite) et référentiel. Chaque mesure indique comment commencer et quelles preuves un auditeur demanderait.
- **Guide d’identification.** Les étapes d’un bon atelier d’identification, les questions à poser pour chaque catégorie, ainsi que les catégories clés et les normes habituelles de chaque secteur.

Chaque page de méthode a aussi une carte **Exemples de risques** : les exemples classiques de la méthode et d’autres scénarios des catégories qu’elle couvre.

### Secteurs

Toute organisation, banque et assurance, santé et sciences de la vie, industrie, énergie et services publics, secteur public, commerce et e-commerce, technologies et logiciels, enseignement et recherche, transport et logistique.

Le secteur d’un registre se choisit dans **Paramètres** (jusqu’à cinq). Il détermine les scénarios et mesures proposés en premier et les catégories jugées clés pour la couverture.

## 2. Identifier les risques : l’atelier

Dans un registre, **✦ Identifier des risques** ouvre un atelier :

1. Choisissez le secteur.
2. **Suggérés pour vous** liste les scénarios les plus pertinents pour votre secteur, votre méthode et vos types d’actifs, avec la raison de chacun.
3. Avancez catégorie par catégorie. Les catégories clés de votre secteur portent un ★. Chaque catégorie affiche les questions à poser, puis les scénarios correspondants. Les scénarios déjà présents dans le registre sont signalés.
4. Cochez les scénarios qui s’appliquent. Ajoutez sous **Vos propres risques dans cette catégorie** les risques soulevés par le groupe, avec ses propres mots.
5. Laissez cochée l’option **Partir des cotations typiques** pour coter chaque nouveau risque d’après le scénario, ou décochez-la pour les coter vous-mêmes.
6. **Créer les risques sélectionnés.** Ils sont créés à l’étape d’identification et liés au scénario. Les champs de la méthode sont remplis depuis le scénario (menace, source, critères, cause, conséquence, origine…). Les doublons sont ignorés : même scénario, ou titre très proche.

## 3. Sur la fiche risque

- **Catégorie** et **📚 Depuis la bibliothèque de risques…** : trouvez un scénario qui correspond au titre et reprenez ses détails. Seuls les champs vides sont remplis.
- **Prochaines étapes** (à droite) : les prochaines étapes pour ce risque, de l’identification à la surveillance, par priorité. La plupart ont un bouton qui fait l’étape. Par exemple :
  - titre vague, ou proche d’un scénario de la bibliothèque ;
  - pas de propriétaire, de catégorie, de causes ou de conséquences ;
  - risque non coté, ou au-dessus de l’appétence sans décision ;
  - risque accepté au-dessus de l’appétence sans justification ;
  - actions sans responsable ou échéance, ou en retard ;
  - risque résiduel non coté, au-dessus de l’appétence ou plus élevé que le risque initial ;
  - doublon probable dans le registre ;
  - date de revue absente ou dépassée, avec l’intervalle de revue pour ce niveau ;
  - indicateur à suivre.
- **Traitement.**
  - Les **Mesures proposées** sont classées pour ce risque, dans cet ordre :
    - les mesures du scénario ;
    - celles utilisées contre des risques semblables ;
    - celles courantes dans la catégorie ;
    - celles cohérentes avec la décision ;
    - celles propres à votre secteur.

    Chacune indique pourquoi elle est proposée.
  - **Ajouter** transforme une mesure en action de traitement. Si aucune décision n’a encore été prise, elle est déduite de l’effet des mesures.
  - Chaque **action de traitement** a un intitulé, un responsable, une échéance et un statut (prévue, en cours, terminée, annulée). **+ Action personnalisée** ajoute une action hors bibliothèque.
- **Risque résiduel.** **Estimer d’après les actions** abaisse les cotations initiales comme si les actions prévues étaient en place et efficaces. Chaque action compte une seule fois :
  - la vraisemblance (ou la vulnérabilité, ou la solidité des mesures, quand la méthode les cote) pour les mesures préventives et dissuasives ;
  - la détection, quand elle est cotée, pour les mesures détectives ;
  - l’impact pour les mesures correctives et de rétablissement ;
  - les pertes financières seulement pour les assurances et autres transferts.

  Les politiques, la formation et la détection comptent pour moitié. Les actions annulées ne comptent pas. C’est un point de départ : vérifiez chaque cotation.

## 4. Suivre le registre

La vue d’ensemble du registre a trois cartes :

- **Santé du registre** : la part des risques ouverts qui ont un propriétaire, sont appréciés, ont une décision lorsqu’ils dépassent l’appétence, et n’ont ni action ni revue en retard. La carte liste aussi les points qui demandent votre attention. Cliquez sur l’un d’eux pour voir les risques concernés.
- **Couverture par catégorie** : le nombre de risques de chaque catégorie, les catégories clés de votre secteur et les manques.
- **Risques à envisager** : des scénarios des catégories non couvertes, ou courants dans votre secteur, à ajouter en un clic.

La liste des risques peut être filtrée par catégorie. Elle affiche la catégorie de chaque risque et le nombre de ses actions terminées. La carte mentale signale les actions en retard.

## 5. Rapports, exports et sauvegardes

- Le plan de traitement du rapport liste les actions de chaque risque.
- Une nouvelle section, **4.4 Couverture et suivi**, présente :
  - le secteur ;
  - la santé du registre ;
  - la couverture par catégorie ;
  - les points d’attention.
- L’export CSV a une colonne Catégorie et une colonne Actions de traitement.
- Les sauvegardes conservent les secteurs, les catégories, les liens vers les scénarios et les actions.

## 6. Pour les administrateurs

La base de connaissances est du JavaScript simple, dans `src/core/kb/` :

| Fichier | Contenu |
| --- | --- |
| `taxonomy.js` | Catégories et leurs questions, secteurs, sources de risque, types de mesures et stratégies de traitement |
| `controls.js` | Les mesures |
| `scenarios-it.js`, `scenarios-enterprise.js`, `scenarios-operations.js` | Les scénarios |
| `index.js` | Recherche, classement, remplissage d’un risque depuis un scénario, propositions de mesures, conseils et indicateurs du registre |

Les textes français sont dans `src/core/locales/fr/kb-*.js`. `node --test test/kb.test.js` vérifie que chaque référence est valide et que chaque texte est traduit.
