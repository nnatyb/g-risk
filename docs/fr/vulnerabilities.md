*[English](../vulnerabilities.md) · Français*

# Faiblesses et vulnérabilités des actifs

CYPHER-Risk relie ce qui peut mal tourner sur un actif aux risques qui en dépendent :

- **Faiblesses habituelles.** Un catalogue intégré des faiblesses que présentent habituellement les actifs courants : système d’exploitation en fin de support, mots de passe par défaut sur une imprimante, boîtier VPN exposé, site alimenté par une seule arrivée électrique, fournisseur sans plan de réversibilité… Chaque faiblesse indique les menaces qui l’exploitent et les mesures qui la traitent.
- **Vulnérabilités connues.** Les CVE et avis que vous importez depuis des bases publiques (CISA KEV, NVD, OSV) ou depuis votre scanner. CYPHER-Risk les rapproche de vos actifs par produit et par version.

Tout reste sur votre serveur. CYPHER-Risk ne télécharge jamais rien lui-même : vous téléchargez les flux, puis vous les importez.

## 1. Indiquer de quoi chaque actif est fait

Dans le registre des actifs, ouvrez un actif et renseignez **Technologie** :

| Champ | Exemple | Sert à |
|---|---|---|
| Plateforme | Windows Server, Apache HTTP Server, FortiOS, SAP… | Les faiblesses habituelles, et le rapprochement par famille de produits |
| Éditeur et produit | `apache` / `http_server` | Un rapprochement exact, écrit comme dans le dictionnaire CPE du NVD |
| Version | `2.4.58` | Vérifier si la version utilisée est concernée |
| Nom CPE | `cpe:2.3:a:apache:http_server:2.4.58:*:*:*:*:*:*:*` | Le rapprochement le plus précis |

La plateforme suffit pour les faiblesses habituelles. Si rien n’est renseigné, CYPHER-Risk tente de deviner la plateforme à partir du nom de l’actif (« Serveur de fichiers (Windows Server 2019) ») et signale ce qu’il trouve comme *deviné*.

À l’import d’un inventaire, les colonnes *Plateforme*, *Éditeur*, *Produit*, *Version* et *CPE* sont reconnues. Les exports les contiennent.

## 2. Relier les actifs aux risques

Sur un risque, **Actifs concernés → Choisir…** liste les actifs du registre. Pour un risque créé à partir d’un scénario de la bibliothèque, les actifs des types que le scénario touche habituellement apparaissent en premier, marqués *Suggéré*. L’assistant rappelle de les relier.

Sous les actifs, **Faiblesses et vulnérabilités** liste, pour chaque actif relié :

- les **vulnérabilités connues** qui le concernent : gravité, score CVSS, *Exploitée* quand la CISA la signale comme exploitée, et le degré de certitude du rapprochement :
  - *version* : la version utilisée est concernée ;
  - *produit* : le produit correspond mais la version n’a pas pu être vérifiée ;
  - *deviné* : la plateforme a été déduite du nom de l’actif.
- les **faiblesses habituelles** de son type et de sa plateforme.

Pour chaque élément :

| Bouton | Effet |
|---|---|
| **S’applique** | Le confirme. Il est ajouté au champ « vulnérabilité » de la méthode quand il existe. |
| **Traiter** | Le confirme et ajoute des actions de traitement. Pour une faiblesse, ce sont ses mesures proposées. Pour une vulnérabilité, c’est une action d’application du correctif, avec l’échéance de la CISA si elle n’est pas dépassée. |
| **Non applicable** | Le masque pour ce risque. |
| **Corrigée** | Indique qu’elle a été corrigée. |
| **Réinitialiser** | Le remet *à examiner*. |

Les décisions sont conservées par risque et par actif, et sont incluses dans les sauvegardes.

## 3. Tenir la base de vulnérabilités à jour

Ouvrez **Bibliothèque de risques → Base de vulnérabilités**. Les administrateurs et les gestionnaires des risques peuvent importer :

| Source | Que télécharger | Remarques |
|---|---|---|
| CISA KEV | `known_exploited_vulnerabilities.json` ou `.csv` sur cisa.gov | Petit fichier, mis à jour les jours ouvrés. Commencez par lui : ce sont les failles que les attaquants utilisent aujourd’hui. |
| NVD | Les flux JSON annuels ou « recent/modified » sur nvd.nist.gov, ou une réponse enregistrée de l’API CVE 2.0 | Indique les produits et plages de versions concernés. Importez le fichier `.json.gz` tel quel. |
| OSV / avis GitHub | Avis JSON, ou archive ZIP par écosystème sur osv.dev | Bibliothèques open source. |
| Votre scanner | Un export CSV ou Excel avec des colonnes CVE, éditeur, produit, version, gravité… | Les colonnes sont reconnues d’après leur nom (anglais ou français). |

Les gros fichiers peuvent être importés compressés (`.gz` ou `.zip`, jusqu’à 140 Mo environ). Un nouvel import met à jour les entrées existantes. Ce que sait une source est combiné avec une autre : une entrée NVD également listée par la CISA garde ses versions concernées et son indicateur *Exploitée*.

### Après un import

1. Chaque risque ouvert relié à un actif est comparé aux vulnérabilités du fichier.
2. Les nouveaux rapprochements suffisamment solides sont enregistrés sur le risque comme **Nouveaux** :
   - la version utilisée est concernée ;
   - ou le produit est renseigné et la vulnérabilité est élevée, critique ou exploitée ;
   - ou la plateforme n’est que devinée mais la vulnérabilité est exploitée.
3. Les personnes concernées sont alertées, dans CYPHER-Risk et par e-mail s’il est configuré :
   - le propriétaire du risque ;
   - le responsable du traitement ;
   - les responsables des actions de traitement ;
   - les propriétaires des actifs touchés ;
   - les propriétaires du registre.

   Seules les personnes qui peuvent ouvrir le registre sont informées du risque. Un propriétaire d’actif sans accès est informé pour l’actif uniquement.
4. L’assistant du risque affiche les nouvelles vulnérabilités jusqu’à ce que quelqu’un décide.

Les rapprochements déjà connus ne sont pas annoncés à nouveau. **Vérifier les risques maintenant** relance la même vérification à la demande, par exemple après avoir renseigné les produits et versions de nombreux actifs. Les autres rapprochements restent visibles sur le risque, *à examiner*.

## 4. Notifications par e-mail

Les administrateurs configurent le serveur de messagerie dans **Administration → Notifications par e-mail** :

- le serveur, le port et la sécurité de connexion : STARTTLS, TLS ou aucune ;
- un nom d’utilisateur et un mot de passe facultatifs ;
- l’adresse d’expéditeur ;
- l’adresse de CYPHER-Risk utilisée dans les liens.

**Envoyer un e-mail de test** vérifie les paramètres avant de les enregistrer. Le mot de passe est stocké uniquement sur le serveur et n’est plus jamais affiché.

Une fois activé, chaque notification est aussi envoyée par e-mail aux personnes dont le profil comporte une adresse : affectations, mentions, commentaires, registres partagés et nouvelles vulnérabilités. Les e-mails sont rédigés dans la langue de chacun, avec un lien vers l’élément. Chacun peut désactiver les e-mails dans **Mon compte**. Le serveur de messagerie apparaît alors dans les *Connexions sortantes* de **Système et prérequis**.
