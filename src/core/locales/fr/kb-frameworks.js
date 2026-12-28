// French translations: scenarios and controls for privacy, threat modeling, operational losses and AI.
export default {
  'Transparency notices and explanations for AI results':
    'Information et explications sur les résultats de l’IA',
  'People are told when they deal with AI, and can get an understandable reason for a result that concerns them, with a way to contest it. Hidden or unexplained decisions become rarer.':
    'Les personnes savent quand elles ont affaire à une IA et peuvent obtenir une raison compréhensible pour un résultat qui les concerne, avec un moyen de le contester. Les décisions cachées ou inexpliquées se raréfient.',
  'Label AI interactions and generated content, write a plain-language explanation for each use that affects people, and name the person who handles objections.':
    'Signalez les interactions avec l’IA et les contenus générés, rédigez une explication claire pour chaque usage touchant des personnes, et désignez qui traite les contestations.',
  'Notices shown to users, explanation templates and the log of objections handled.':
    'Mentions affichées aux utilisateurs, modèles d’explication et suivi des contestations traitées.',
  'Adversarial testing of AI systems':
    'Tests adverses des systèmes d’IA',
  'Testers try to make the system fail: hidden instructions, poisoned data, harmful requests, unusual inputs. Weaknesses are found before attackers or the public find them.':
    'Des testeurs cherchent à mettre le système en échec : instructions cachées, données empoisonnées, demandes nuisibles, entrées inhabituelles. Les faiblesses sont trouvées avant les attaquants ou le public.',
  'Write test cases from your own threat model, run them before each release and after each model change, and keep the failures as permanent tests.':
    'Rédigez des cas de test à partir de votre modèle de menaces, exécutez-les avant chaque version et après chaque changement de modèle, et conservez les échecs comme tests permanents.',
  'Test plan, results per release and fixes made.':
    'Plan de test, résultats par version et corrections apportées.',
  'Manual fallback and switch-off for AI systems':
    'Solution de repli manuelle et arrêt des systèmes d’IA',
  'The system can be overridden or switched off at once, and people know how to do the work without it. A failing model causes less harm.':
    'Le système peut être contredit ou arrêté immédiatement, et les équipes savent travailler sans lui. Un modèle défaillant cause moins de dommages.',
  'Decide who may switch it off and on which signal, keep the manual procedure up to date, and rehearse the switch-over twice a year.':
    'Décidez qui peut l’arrêter et sur quel signal, tenez à jour la procédure manuelle et répétez la bascule deux fois par an.',
  'Switch-off procedure, named people and rehearsal reports.':
    'Procédure d’arrêt, personnes désignées et comptes rendus d’exercices.',
  'Data protection by design and data minimization':
    'Protection des données dès la conception et minimisation',
  'Each new form, feature or file collects only what the purpose needs, and privacy-friendly settings are the default. There is less to lose, misuse or explain.':
    'Chaque nouveau formulaire, fonction ou fichier ne collecte que le nécessaire, et les réglages les plus protecteurs sont actifs par défaut. Il y a moins à perdre, à détourner ou à justifier.',
  'Add three questions to every project kick-off: which data, why each one, and how long. Remove fields nobody can justify.':
    'Ajoutez trois questions au lancement de chaque projet : quelles données, pourquoi chacune, et combien de temps. Supprimez les champs que personne ne sait justifier.',
  'Project checklists, list of fields with their purpose, default settings.':
    'Listes de contrôle des projets, liste des champs avec leur finalité, réglages par défaut.',
  'Pseudonymization and separation of identifying data':
    'Pseudonymisation et séparation des données identifiantes',
  'Names and direct identifiers are replaced by codes, and the key is kept apart. Someone who sees the data cannot tell whom they concern.':
    'Les noms et identifiants directs sont remplacés par des codes, et la clé est conservée à part. Celui qui voit les données ne sait pas qui elles concernent.',
  'Start with analytics, test and research copies: replace identifiers on export, keep the key in another system and restrict who can use it.':
    'Commencez par les copies d’analyse, de test et de recherche : remplacez les identifiants à l’export, gardez la clé dans un autre système et limitez qui peut l’utiliser.',
  'Description of the method, location of the key and its access list.':
    'Description de la méthode, emplacement de la clé et liste des accès.',
  'Threat modeling at design time':
    'Modélisation des menaces dès la conception',
  'Each significant design is reviewed for spoofing, tampering, repudiation, disclosure, denial of service and privilege abuse before it is built. Flaws are fixed while they are cheap.':
    'Chaque conception importante est examinée sous l’angle de l’usurpation, l’altération, la répudiation, la divulgation, le déni de service et l’abus de privilèges avant d’être réalisée. Les défauts sont corrigés tant que cela coûte peu.',
  'Draw the data flows on one page, walk through the six questions with the team in an hour, and turn the answers into backlog items.':
    'Dessinez les flux de données sur une page, parcourez les six questions avec l’équipe en une heure et transformez les réponses en tâches.',
  'Data flow diagrams, list of threats and linked backlog items.':
    'Schémas de flux, liste des menaces et tâches associées.',
  'Loss event and near-miss register':
    'Registre des pertes et quasi-incidents',
  'Every operational loss and near miss is recorded with its date, cause, amount and recovery. Estimates rest on facts, and repeated small losses become visible.':
    'Chaque perte opérationnelle et quasi-incident est enregistré avec sa date, sa cause, son montant et les récupérations. Les estimations reposent sur des faits et les petites pertes répétées deviennent visibles.',
  'Set a collection threshold, give each business line a simple form, and reconcile the register with the accounts every quarter.':
    'Fixez un seuil de collecte, donnez un formulaire simple à chaque ligne de métier et rapprochez le registre de la comptabilité chaque trimestre.',
  'The register, its threshold and the quarterly reconciliation.':
    'Le registre, son seuil et le rapprochement trimestriel.',
  'Daily reconciliation and independent checks':
    'Rapprochements quotidiens et contrôles indépendants',
  'Positions, payments and balances are compared every day with an independent source, by someone who did not enter them. Errors and concealment surface within hours instead of months.':
    'Positions, paiements et soldes sont comparés chaque jour à une source indépendante, par une personne qui ne les a pas saisis. Erreurs et dissimulations apparaissent en quelques heures au lieu de quelques mois.',
  'Begin with the accounts that move the most money, set an age limit for unexplained differences, and escalate those that pass it.':
    'Commencez par les comptes où circule le plus d’argent, fixez un délai maximal pour les écarts inexpliqués et remontez ceux qui le dépassent.',
  'Signed reconciliations and the ageing of open differences.':
    'Rapprochements signés et ancienneté des écarts ouverts.',
  'Two people’s records are merged and one is treated or billed on the other’s data':
    'Les dossiers de deux personnes sont confondus et l’une est traitée ou facturée d’après les données de l’autre',
  'Two people with the same name end up in one file. Decisions about care, credit or benefits are then taken on information that belongs to someone else.':
    'Deux homonymes se retrouvent dans un même dossier. Des décisions sur des soins, un crédit ou des prestations sont alors prises sur des informations qui concernent quelqu’un d’autre.',
  'Matching on name and date of birth only, with no check before merging':
    'Rapprochement sur le nom et la date de naissance seulement, sans vérification avant fusion',
  'Wrong decision about a person, distress, complaint and correction work':
    'Décision erronée sur une personne, préjudice moral, plainte et travail de correction',
  'No unique identifier and no review of merged records':
    'Pas d’identifiant unique ni de revue des dossiers fusionnés',
  'Number of records corrected after a wrong merge':
    'Nombre de dossiers corrigés après une fusion erronée',
  'Personal data needed for people’s rights are lost with no usable copy':
    'Des données personnelles nécessaires aux droits des personnes sont perdues sans copie exploitable',
  'Files that prove entitlements, qualifications or medical history disappear after a failure or deletion, and the people concerned can no longer assert their rights.':
    'Des fichiers prouvant des droits, des diplômes ou un historique médical disparaissent après une panne ou une suppression, et les personnes concernées ne peuvent plus faire valoir leurs droits.',
  'Deletion, storage failure or malicious encryption without a tested backup':
    'Suppression, panne de stockage ou chiffrement malveillant sans sauvegarde testée',
  'People lose a benefit, a treatment or a proof they cannot rebuild':
    'Les personnes perdent une prestation, un traitement ou une preuve impossible à reconstituer',
  'Backups never restored in a test':
    'Sauvegardes jamais restaurées à titre de test',
  'Share of personal data stores with a restore test in the last year':
    'Part des bases de données personnelles ayant fait l’objet d’un test de restauration dans l’année',
  'People are identified again in a data set thought to be anonymous':
    'Des personnes sont réidentifiées dans un jeu de données réputé anonyme',
  'A data set published or shared without names is combined with other sources, and individuals are recognized along with sensitive details about them.':
    'Un jeu de données publié ou partagé sans les noms est croisé avec d’autres sources, et des personnes sont reconnues avec des informations sensibles les concernant.',
  'Names removed but rare combinations of age, place and dates left in':
    'Noms supprimés mais combinaisons rares d’âge, de lieu et de dates conservées',
  'Exposure of health, location or habits; loss of trust in the publisher':
    'Exposition de la santé, des déplacements ou des habitudes ; perte de confiance envers l’éditeur',
  'No re-identification test before release':
    'Aucun test de réidentification avant diffusion',
  'Share of data releases with a documented re-identification test':
    'Part des diffusions de données avec un test de réidentification documenté',
  'Biometric templates are stolen and cannot be changed like a password':
    'Des gabarits biométriques sont volés et ne peuvent pas être changés comme un mot de passe',
  'Fingerprint or face data used for access control are stored centrally and copied by an intruder. The people concerned stay exposed for life.':
    'Des empreintes digitales ou faciales servant au contrôle d’accès sont stockées de façon centralisée et copiées par un intrus. Les personnes concernées restent exposées à vie.',
  'Central storage of biometric data where a badge would have been enough':
    'Stockage centralisé de données biométriques là où un badge aurait suffi',
  'Lasting risk of impersonation for staff or customers':
    'Risque durable d’usurpation d’identité pour le personnel ou les clients',
  'Templates stored without strong encryption or isolation':
    'Gabarits stockés sans chiffrement robuste ni isolement',
  'Number of systems holding biometric data centrally':
    'Nombre de systèmes conservant des données biométriques de façon centralisée',
  'A stolen session token lets an attacker act as a logged-in user':
    'Un jeton de session volé permet à un attaquant d’agir comme un utilisateur connecté',
  'A session or access token leaks through a script, a log or an infected computer, and is replayed from elsewhere. Multi-factor login is bypassed because the session is already open.':
    'Un jeton de session ou d’accès fuit par un script, un journal ou un poste infecté, puis est rejoué depuis un autre endroit. L’authentification multifacteur est contournée car la session est déjà ouverte.',
  'Long-lived tokens not bound to a device':
    'Jetons à longue durée de vie, non liés à un appareil',
  'Account takeover, fraudulent actions and data exposure':
    'Prise de contrôle de comptes, actions frauduleuses et exposition de données',
  'Tokens reachable by scripts or written to logs':
    'Jetons accessibles aux scripts ou écrits dans les journaux',
  'Longest validity of a session token, in hours':
    'Durée de validité maximale d’un jeton de session, en heures',
  'A user denies a sensitive action and no log can prove it':
    'Un utilisateur nie une action sensible et aucun journal ne peut la prouver',
  'A payment, approval or deletion is disputed. Logs are missing, editable by administrators or not tied to one person, so nobody can establish what happened.':
    'Un paiement, une validation ou une suppression est contesté. Les journaux manquent, sont modifiables par les administrateurs ou ne désignent pas une personne : impossible d’établir les faits.',
  'Shared accounts and logs kept on the system they describe':
    'Comptes partagés et journaux conservés sur le système qu’ils décrivent',
  'Lost dispute, undetected fraud and failed audit':
    'Litige perdu, fraude non détectée et audit en échec',
  'Sensitive actions not logged in a protected place':
    'Actions sensibles non journalisées dans un espace protégé',
  'Share of sensitive actions recorded in a tamper-proof log':
    'Part des actions sensibles enregistrées dans un journal inaltérable',
  'Changing an identifier in a request opens another customer’s data':
    'Modifier un identifiant dans une requête ouvre les données d’un autre client',
  'The application checks that a user is logged in but not that the record belongs to them. By changing a number, anyone can read or edit other customers’ records.':
    'L’application vérifie que l’utilisateur est connecté, mais pas que la fiche lui appartient. En changeant un numéro, n’importe qui lit ou modifie les fiches d’autres clients.',
  'Access checks left to the screen instead of the server':
    'Contrôles d’accès laissés à l’écran au lieu du serveur',
  'Mass disclosure, breach notification and loss of customers':
    'Divulgation massive, notification de violation et perte de clients',
  'No authorization check on each object':
    'Pas de contrôle d’autorisation sur chaque objet',
  'Share of interfaces covered by automated authorization tests':
    'Part des interfaces couvertes par des tests d’autorisation automatisés',
  'A few costly requests exhaust the service or its cloud budget':
    'Quelques requêtes coûteuses épuisent le service ou son budget cloud',
  'An attacker, or a faulty client, repeats a search, export or file conversion that is expensive to run. The service slows for everyone, or automatic scaling runs up the bill.':
    'Un attaquant ou un client défaillant répète une recherche, un export ou une conversion coûteuse. Le service ralentit pour tous, ou la montée en charge automatique fait exploser la facture.',
  'No limit on size, frequency or cost of requests':
    'Aucune limite de taille, de fréquence ou de coût des requêtes',
  'Outage and unplanned cloud spending':
    'Interruption et dépenses cloud imprévues',
  'Public functions without rate limits or quotas':
    'Fonctions publiques sans limitation de débit ni quota',
  'Share of public functions with a rate limit':
    'Part des fonctions publiques dotées d’une limitation de débit',
  'A trader hides unauthorized positions until losses become very large':
    'Un opérateur dissimule des positions non autorisées jusqu’à des pertes très importantes',
  'Positions beyond the authorized limits are covered by fictitious or cancelled trades. Nobody challenges unusual confirmations, and the loss surfaces only when the market turns.':
    'Des positions dépassant les limites autorisées sont couvertes par des opérations fictives ou annulées. Personne ne conteste les confirmations inhabituelles, et la perte n’apparaît qu’au retournement du marché.',
  'Front and back office duties not truly separated':
    'Séparation insuffisante entre front-office et back-office',
  'Extreme loss, sanctions and threat to the institution':
    'Perte extrême, sanctions et menace pour l’établissement',
  'Cancelled trades and limit breaches not investigated':
    'Opérations annulées et dépassements de limites non examinés',
  'Number of cancelled or amended trades per trader':
    'Nombre d’opérations annulées ou modifiées par opérateur',
  'A batch of payments is executed twice':
    'Un lot de paiements est exécuté deux fois',
  'After an interruption the payment file is sent again without checking what already left. Part of the money is never recovered.':
    'Après une interruption, le fichier de paiements est renvoyé sans vérifier ce qui est déjà parti. Une partie de l’argent n’est jamais récupérée.',
  'Restart by hand with no check for duplicates':
    'Reprise manuelle sans contrôle des doublons',
  'Direct loss, recovery work and customer complaints':
    'Perte directe, travail de récupération et réclamations de clients',
  'No unique reference checked before sending':
    'Pas de référence unique vérifiée avant l’envoi',
  'Number of payments rejected as duplicates each month':
    'Nombre de paiements rejetés comme doublons chaque mois',
  'Products are sold to customers they do not suit, leading to mass compensation':
    'Des produits sont vendus à des clients auxquels ils ne conviennent pas, entraînant une indemnisation massive',
  'Sales targets push advisers to place complex or costly products with customers who do not understand them. Complaints add up until the regulator orders a refund programme.':
    'Les objectifs commerciaux poussent les conseillers à placer des produits complexes ou coûteux auprès de clients qui ne les comprennent pas. Les réclamations s’accumulent jusqu’à ce que le régulateur impose un remboursement.',
  'Pay tied to volumes, with a formal suitability check only':
    'Rémunération liée aux volumes, avec un contrôle d’adéquation purement formel',
  'Compensation, penalties and years of claims handling':
    'Indemnisations, sanctions et années de traitement des dossiers',
  'Complaints not analysed by product and seller':
    'Réclamations non analysées par produit et par vendeur',
  'Complaints per thousand sales, by product':
    'Réclamations pour mille ventes, par produit',
  'Tampered training data plant a hidden behaviour in a model':
    'Des données d’entraînement altérées implantent un comportement caché dans un modèle',
  'Someone slips crafted examples into data collected from the web, users or a supplier. The model works normally in tests but misbehaves on chosen inputs.':
    'Quelqu’un glisse des exemples fabriqués dans des données collectées sur le web, auprès des utilisateurs ou d’un fournisseur. Le modèle fonctionne normalement en test, mais se comporte mal sur des entrées choisies.',
  'Data taken from open sources without control of origin':
    'Données issues de sources ouvertes sans contrôle de leur origine',
  'Wrong or manipulated decisions that are very hard to trace':
    'Décisions erronées ou manipulées, très difficiles à retracer',
  'No record of where training data came from':
    'Aucune trace de l’origine des données d’entraînement',
  'Share of training data with a known source':
    'Part des données d’entraînement dont l’origine est connue',
  'Nobody can explain an automated decision to the person it affects':
    'Personne ne peut expliquer une décision automatisée à la personne concernée',
  'A score refuses a loan, a claim or an application. The customer asks why, and neither staff nor supplier can give a meaningful reason.':
    'Un score refuse un prêt, un dossier ou une candidature. La personne demande pourquoi, et ni le personnel ni le fournisseur ne peuvent donner une raison utile.',
  'Opaque model chosen for accuracy alone, with no explanation planned':
    'Modèle opaque choisi pour sa seule précision, sans explication prévue',
  'Breach of people’s rights, complaints and forced withdrawal of the system':
    'Atteinte aux droits des personnes, réclamations et retrait forcé du système',
  'No explanation or appeal procedure':
    'Pas de procédure d’explication ni de recours',
  'Share of contested decisions explained within the deadline':
    'Part des décisions contestées expliquées dans le délai',
  'An AI assistant gives advice that puts someone’s health or safety at risk':
    'Un assistant IA donne un conseil qui met en danger la santé ou la sécurité d’une personne',
  'A chatbot answers a medical, chemical, technical or crisis question with confident but dangerous instructions, and a user follows them.':
    'Un agent conversationnel répond à une question médicale, chimique, technique ou de détresse par des instructions assurées mais dangereuses, et un utilisateur les suit.',
  'Assistant opened to the public without limits on sensitive subjects':
    'Assistant ouvert au public sans limites sur les sujets sensibles',
  'Injury, liability and public outcry':
    'Blessure, responsabilité engagée et indignation publique',
  'No test on dangerous requests and no hand-over to a person':
    'Aucun test sur les demandes dangereuses et aucun relais vers une personne',
  'Rate of unsafe answers in the standing test set':
    'Taux de réponses dangereuses dans le jeu de test permanent',
  'Staff approve AI outputs without checking, so errors go straight through':
    'Le personnel valide les résultats de l’IA sans vérifier, et les erreurs passent',
  'Human review exists on paper, but reviewers have seconds per case and trust the system. Wrong results reach customers with a human signature.':
    'Une revue humaine existe sur le papier, mais les relecteurs n’ont que quelques secondes par cas et font confiance au système. Des résultats erronés parviennent aux clients avec une signature humaine.',
  'Workload and screens that make approval the easy path':
    'Charge de travail et écrans qui font de la validation la voie facile',
  'Undetected errors at scale and oversight that fails an audit':
    'Erreurs non détectées à grande échelle et contrôle humain invalidé à l’audit',
  'Reviewers’ disagreement rate never measured':
    'Taux de désaccord des relecteurs jamais mesuré',
  'Share of AI outputs changed by reviewers':
    'Part des résultats de l’IA modifiés par les relecteurs',
  'A model provider changes or withdraws a model your service depends on':
    'Un fournisseur modifie ou retire un modèle dont dépend votre service',
  'An update changes the tone, accuracy or limits of the model overnight, or the version in use is retired. Functions built on it fail or behave differently without warning.':
    'Une mise à jour change du jour au lendemain le ton, la précision ou les limites du modèle, ou la version utilisée est retirée. Les fonctions qui en dépendent échouent ou se comportent autrement sans prévenir.',
  'Single provider, no fixed version and no regression tests':
    'Fournisseur unique, version non figée et absence de tests de non-régression',
  'Service disruption, rework and unvalidated results in production':
    'Interruption de service, reprise des travaux et résultats non validés en production',
  'No alternative model tested':
    'Aucun modèle de remplacement testé',
  'Time needed to switch to an alternative model, in days':
    'Temps nécessaire pour passer à un modèle de remplacement, en jours',
};
