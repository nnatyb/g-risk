// French translations: knowledge base conventional weaknesses of common assets. Keys are the exact English texts used in the code.
export default {
  'Operating system': 'Système d’exploitation',
  'Desktop operating system': 'Système d’exploitation de poste de travail',
  'Mobile device': 'Terminal mobile',
  'Directory and identity service': 'Annuaire et service d’identité',
  'Email server': 'Serveur de messagerie',
  'Collaboration and productivity suite': 'Suite collaborative et bureautique en ligne',
  'Desktop application (office, browser, reader)':
    'Application de poste de travail (bureautique, navigateur, lecteur)',
  'Database': 'Base de données',
  'Web and application server': 'Serveur web et serveur d’applications',
  'Runtime and software library': 'Environnement d’exécution et bibliothèque logicielle',
  'Virtualization': 'Virtualisation',
  'Containers and orchestration': 'Conteneurs et orchestration',
  'Network equipment': 'Équipement réseau',
  'Firewall and security appliance': 'Pare-feu et équipement de sécurité',
  'Remote access and VPN': 'Accès à distance et VPN',
  'Storage and NAS': 'Stockage et NAS',
  'Backup software': 'Logiciel de sauvegarde',
  'ERP and business application': 'ERP et application métier',
  'Software as a service (SaaS)': 'Logiciel en tant que service (SaaS)',
  'Website content management system': 'Système de gestion de contenu de site web',
  'Development and CI/CD tools': 'Outils de développement et de CI/CD',
  'Industrial control system (OT/ICS)': 'Système de contrôle industriel (OT/ICS)',
  'Connected device (IoT)': 'Objet connecté (IoT)',
  'Printer and multifunction device': 'Imprimante et copieur multifonction',
  'Cloud infrastructure (IaaS/PaaS)': 'Infrastructure cloud (IaaS/PaaS)',
  'Operating system past end of support': 'Système d’exploitation en fin de support',
  'The operating system no longer receives security updates from its vendor, so every newly discovered flaw stays open for good. Attackers actively look for such systems because public exploits keep working.':
    'Le système d’exploitation ne reçoit plus de correctifs de sécurité de son éditeur : chaque nouvelle faille découverte reste ouverte définitivement. Les attaquants recherchent activement ces systèmes, car les codes d’exploitation publics continuent de fonctionner.',
  'Compare the installed versions in your inventory with the vendor lifecycle dates and list the systems already or soon out of support.':
    'Comparez les versions installées dans votre inventaire avec les dates de fin de support de l’éditeur et listez les systèmes déjà ou bientôt hors support.',
  'Software or appliance past end of support': 'Logiciel ou équipement en fin de support',
  'A product version that the vendor has stopped maintaining remains in production, often because a migration was postponed. Known vulnerabilities will never be fixed and support is unavailable during an incident.':
    'Une version de produit que l’éditeur ne maintient plus reste en production, souvent parce qu’une migration a été repoussée. Les vulnérabilités connues ne seront jamais corrigées et aucun support n’est disponible en cas d’incident.',
  'List product versions with their end-of-support dates and flag those without a funded replacement plan.':
    'Listez les versions de produits avec leur date de fin de support et signalez celles qui n’ont pas de plan de remplacement financé.',
  'Security updates applied late or not at all': 'Correctifs de sécurité appliqués tardivement ou jamais',
  'There is no reliable cycle for installing security updates, so known vulnerabilities stay exploitable for weeks or months. Internet-facing systems are typically attacked within days of a fix being published.':
    'Il n’existe pas de cycle fiable d’installation des correctifs de sécurité : les vulnérabilités connues restent exploitables pendant des semaines ou des mois. Les systèmes exposés sur internet sont généralement attaqués dans les jours qui suivent la publication d’un correctif.',
  'Run an authenticated vulnerability scan and measure how many critical updates are older than your target patch delay.':
    'Lancez un scan de vulnérabilités authentifié et mesurez combien de correctifs critiques dépassent votre délai cible d’application.',
  'Firmware never updated': 'Micrologiciel jamais mis à jour',
  'Device firmware is left at the factory or installation version because nobody owns its updates. Firmware flaws give attackers deep and persistent control that ordinary security tools do not see.':
    'Le micrologiciel (firmware) des équipements reste à la version d’usine ou d’installation, faute de responsable de ses mises à jour. Les failles de micrologiciel donnent aux attaquants un contrôle profond et persistant que les outils de sécurité habituels ne voient pas.',
  'Collect the firmware version of each device and compare it with the latest version published by the manufacturer.':
    'Relevez la version du micrologiciel de chaque équipement et comparez-la avec la dernière version publiée par le fabricant.',
  'Outdated third-party libraries in applications': 'Bibliothèques tierces obsolètes dans les applications',
  'Applications embed open-source components whose versions are not tracked, so vulnerable libraries stay in production long after fixes exist. A single flawed component can expose every application that uses it.':
    'Les applications embarquent des composants open source dont les versions ne sont pas suivies : des bibliothèques vulnérables restent en production longtemps après la disponibilité des correctifs. Un seul composant défaillant peut exposer toutes les applications qui l’utilisent.',
  'Generate a software bill of materials for key applications and scan it for components with known vulnerabilities.':
    'Produisez une nomenclature logicielle (SBOM) des applications clés et analysez-la pour repérer les composants porteurs de vulnérabilités connues.',
  'Incomplete inventory of assets and software': 'Inventaire incomplet des actifs et des logiciels',
  'Systems, applications and versions in use are not fully known, so some escape patching, monitoring and backup. Unknown assets are often the first ones compromised.':
    'Les systèmes, applications et versions en service ne sont pas tous connus : certains échappent aux correctifs, à la supervision et à la sauvegarde. Les actifs inconnus sont souvent les premiers compromis.',
  'Compare the inventory with network discovery and endpoint agent data and count the assets found in only one source.':
    'Comparez l’inventaire avec les données de découverte réseau et des agents des postes, et comptez les actifs présents dans une seule source.',
  'Default or vendor-supplied credentials left unchanged':
    'Identifiants par défaut du fabricant non modifiés',
  'Accounts keep the user name and password set by the manufacturer, which are published in manuals and attack tools. Anyone reaching the interface can log in with administrator rights.':
    'Des comptes conservent l’identifiant et le mot de passe définis par le fabricant, publiés dans les manuels et les outils d’attaque. Quiconque atteint l’interface peut se connecter avec des droits d’administrateur.',
  'Test administrative interfaces against the vendor default passwords and review the account list for built-in accounts still enabled.':
    'Testez les interfaces d’administration avec les mots de passe par défaut du fabricant et vérifiez la liste des comptes intégrés encore actifs.',
  'Shared or generic accounts': 'Comptes partagés ou génériques',
  'Several people use the same account and password, so actions cannot be traced to an individual and the password is rarely changed when someone leaves.':
    'Plusieurs personnes utilisent le même compte et le même mot de passe : les actions ne sont pas imputables à un individu et le mot de passe est rarement changé lors d’un départ.',
  'List accounts used by more than one person, including generic administrator accounts, and check when their passwords were last changed.':
    'Listez les comptes utilisés par plus d’une personne, y compris les comptes d’administration génériques, et vérifiez la date du dernier changement de leur mot de passe.',
  'Administrator access without multi-factor authentication':
    'Accès administrateur sans authentification multifacteur',
  'Privileged accounts sign in with a password only, so a single phished, guessed or reused password gives full control of the system or tenant.':
    'Les comptes à privilèges se connectent avec un simple mot de passe : un seul mot de passe hameçonné, deviné ou réutilisé donne le contrôle total du système ou du tenant.',
  'Export the list of privileged accounts and confirm that each one is forced to use a second factor on every sign-in path.':
    'Exportez la liste des comptes à privilèges et vérifiez que chacun est contraint d’utiliser un second facteur sur tous les chemins de connexion.',
  'User accounts reachable from the internet without MFA':
    'Comptes utilisateurs accessibles depuis internet sans MFA',
  'Email, collaboration and remote access accounts can be used from anywhere with a password alone. Password spraying and phishing then lead directly to account takeover.':
    'Les comptes de messagerie, de collaboration et d’accès à distance sont utilisables de n’importe où avec un simple mot de passe. La pulvérisation de mots de passe et l’hameçonnage mènent alors directement à la prise de contrôle du compte.',
  'Review sign-in policies and reports to find accounts and legacy protocols that can authenticate without a second factor.':
    'Examinez les politiques et rapports de connexion pour repérer les comptes et protocoles hérités qui s’authentifient sans second facteur.',
  'Excessive access rights': 'Droits d’accès excessifs',
  'Users and service accounts hold more rights than their tasks need, often accumulated over job changes. A single compromised or careless account can then read, change or delete far more than necessary.':
    'Les utilisateurs et comptes de service disposent de plus de droits que leurs tâches ne l’exigent, souvent accumulés au fil des changements de poste. Un seul compte compromis ou négligent peut alors lire, modifier ou supprimer bien plus que nécessaire.',
  'Compare current rights with role definitions for a sample of users and service accounts, focusing on administrative and broad data access.':
    'Comparez les droits actuels avec les définitions de rôles pour un échantillon d’utilisateurs et de comptes de service, en ciblant les accès d’administration et les accès larges aux données.',
  'Accounts of former staff and contractors still active':
    'Comptes d’anciens salariés et prestataires encore actifs',
  'Access is not removed promptly when people leave or contracts end, leaving working credentials outside the control of the organization.':
    'Les accès ne sont pas retirés rapidement lors des départs ou à la fin des contrats, ce qui laisse des identifiants valides hors du contrôle de l’organisation.',
  'Reconcile active accounts against the HR and contractor lists and count accounts without a current owner.':
    'Rapprochez les comptes actifs des listes RH et prestataires et comptez les comptes sans titulaire actuel.',
  'Weak password rules and no lockout': 'Règles de mot de passe faibles et absence de verrouillage',
  'Short or common passwords are accepted and repeated failed logins are not limited, which makes guessing and password spraying effective.':
    'Des mots de passe courts ou courants sont acceptés et les échecs de connexion répétés ne sont pas limités, ce qui rend efficaces la devinette et la pulvérisation de mots de passe.',
  'Review the password and lockout settings and test a sample of password hashes or sign-in logs for common passwords.':
    'Examinez les paramètres de mot de passe et de verrouillage et testez un échantillon d’empreintes de mots de passe ou de journaux de connexion contre les mots de passe courants.',
  'Same local administrator password on many machines':
    'Même mot de passe administrateur local sur de nombreuses machines',
  'Workstations and servers share an identical local administrator password, so compromising one machine lets an attacker move to all others.':
    'Postes et serveurs partagent un mot de passe administrateur local identique : la compromission d’une machine permet à l’attaquant de rebondir sur toutes les autres.',
  'Check whether local administrator passwords are randomised and rotated per machine by a dedicated tool.':
    'Vérifiez que les mots de passe administrateur locaux sont générés aléatoirement et renouvelés par machine au moyen d’un outil dédié.',
  'Users are administrators of their own computers': 'Utilisateurs administrateurs de leur propre poste',
  'Everyday user accounts have local administrator rights, so malware launched by a user can disable protections and install itself deeply.':
    'Les comptes utilisateurs ordinaires disposent des droits d’administrateur local : un logiciel malveillant lancé par l’utilisateur peut désactiver les protections et s’installer en profondeur.',
  'Query the membership of the local administrators group across endpoints.':
    'Interrogez la composition du groupe des administrateurs locaux sur l’ensemble des postes.',
  'Access rights never reviewed': 'Droits d’accès jamais revus',
  'Nobody periodically confirms who has access to the asset, so excessive and outdated rights accumulate unnoticed.':
    'Personne ne vérifie périodiquement qui a accès à l’actif : les droits excessifs ou obsolètes s’accumulent sans être remarqués.',
  'Ask for evidence of the last access review, who signed it off and which rights were removed as a result.':
    'Demandez la preuve de la dernière revue des accès, qui l’a validée et quels droits ont été retirés à la suite.',
  'Administration interface exposed to the internet or user network':
    'Interface d’administration exposée sur internet ou sur le réseau utilisateurs',
  'Management consoles, web admin pages or SSH are reachable from the internet or from ordinary user networks. These interfaces are a prime target for credential attacks and exploits.':
    'Consoles de gestion, pages web d’administration ou SSH sont accessibles depuis internet ou depuis les réseaux utilisateurs ordinaires. Ces interfaces sont une cible de choix pour les attaques sur les identifiants et les codes d’exploitation.',
  'Scan your public IP ranges and user subnets for management ports and admin web pages.':
    'Scannez vos plages d’adresses IP publiques et vos sous-réseaux utilisateurs à la recherche de ports de gestion et de pages d’administration.',
  'No secure configuration baseline': 'Absence de configuration de référence sécurisée',
  'Systems are installed with default settings and unnecessary services, and configuration drifts over time. Each system ends up with its own gaps that are hard to spot.':
    'Les systèmes sont installés avec les paramètres par défaut et des services inutiles, et leur configuration dérive avec le temps. Chaque système finit par avoir ses propres failles, difficiles à repérer.',
  'Compare a sample of systems with a recognised hardening benchmark and record the deviations.':
    'Comparez un échantillon de systèmes avec un référentiel de durcissement reconnu et consignez les écarts.',
  'Weak or outdated encryption protocols': 'Protocoles de chiffrement faibles ou obsolètes',
  'Services still accept old protocol versions or weak cipher suites, or use expired and self-signed certificates. Traffic can be intercepted or altered and users learn to ignore warnings.':
    'Des services acceptent encore d’anciennes versions de protocole ou des suites de chiffrement faibles, ou utilisent des certificats expirés ou auto-signés. Le trafic peut être intercepté ou modifié et les utilisateurs apprennent à ignorer les alertes.',
  'Run a TLS configuration scan on exposed services and check certificate validity and expiry tracking.':
    'Lancez une analyse de configuration TLS sur les services exposés et vérifiez la validité des certificats et le suivi de leurs échéances.',
  'Cleartext management and file transfer protocols in use':
    'Protocoles d’administration et de transfert de fichiers en clair',
  'Telnet, FTP, SNMPv1/v2c, HTTP or LDAP without encryption carry passwords and data in clear text across the network, where they can be captured.':
    'Telnet, FTP, SNMPv1/v2c, HTTP ou LDAP non chiffré font circuler mots de passe et données en clair sur le réseau, où ils peuvent être capturés.',
  'Review device configurations and network flows for Telnet, FTP, SNMPv1/v2c and unencrypted LDAP or HTTP admin traffic.':
    'Examinez les configurations des équipements et les flux réseau à la recherche de Telnet, FTP, SNMPv1/v2c et de trafic d’administration LDAP ou HTTP non chiffré.',
  'Legacy Windows protocols enabled (SMBv1, NTLMv1, LLMNR)':
    'Protocoles Windows hérités activés (SMBv1, NTLMv1, LLMNR)',
  'Old authentication and file sharing protocols remain enabled for compatibility. They allow credential relay and capture and have been abused by self-spreading ransomware.':
    'D’anciens protocoles d’authentification et de partage de fichiers restent activés pour des raisons de compatibilité. Ils permettent le relais et la capture d’identifiants et ont été exploités par des rançongiciels à propagation automatique.',
  'Audit SMBv1, NTLMv1, LLMNR and NetBIOS settings through group policy reports and domain controller logs.':
    'Auditez les paramètres SMBv1, NTLMv1, LLMNR et NetBIOS au moyen des rapports de stratégies de groupe et des journaux des contrôleurs de domaine.',
  'Remote root login or password-only SSH allowed':
    'Connexion root à distance ou SSH par mot de passe seul autorisés',
  'The SSH service accepts direct root logins or password authentication from wide address ranges, which invites brute force and hides who acted.':
    'Le service SSH accepte les connexions root directes ou l’authentification par mot de passe depuis de larges plages d’adresses, ce qui favorise la force brute et masque l’auteur des actions.',
  'Inspect the SSH server configuration for root login and password authentication settings and review failed login logs.':
    'Inspectez la configuration du serveur SSH (connexion root, authentification par mot de passe) et examinez les journaux d’échecs de connexion.',
  'No endpoint detection or anti-malware on the system':
    'Pas de détection sur le poste ni d’anti-malware sur le système',
  'Servers or workstations run without an endpoint detection and response agent, or with one in report-only mode. Malicious activity is neither blocked nor seen in time.':
    'Des serveurs ou postes fonctionnent sans agent de détection et de réponse (EDR), ou avec un agent en simple mode observation. L’activité malveillante n’est ni bloquée ni vue à temps.',
  'Compare the endpoint security console with the asset inventory and list machines without an active, up-to-date agent.':
    'Comparez la console de sécurité des postes avec l’inventaire des actifs et listez les machines sans agent actif et à jour.',
  'Security events not logged or not reviewed': 'Événements de sécurité non journalisés ou non analysés',
  'Authentication, administrative and access events are not recorded, kept too briefly or never looked at. Intrusions go unnoticed and investigations lack evidence.':
    'Les événements d’authentification, d’administration et d’accès ne sont pas enregistrés, sont conservés trop peu de temps ou ne sont jamais consultés. Les intrusions passent inaperçues et les enquêtes manquent de preuves.',
  'Verify which event sources feed the central log platform, how long logs are kept and which alerts are actually reviewed.':
    'Vérifiez quelles sources alimentent la plateforme centrale de journaux, la durée de conservation et les alertes réellement traitées.',
  'Unrestricted outbound internet access from servers':
    'Accès sortant illimité à internet depuis les serveurs',
  'Servers and devices can connect to any internet address, which lets malware reach its command servers and data be sent out unnoticed.':
    'Serveurs et équipements peuvent se connecter à n’importe quelle adresse internet, ce qui permet aux logiciels malveillants de joindre leurs serveurs de commande et aux données de sortir sans être vues.',
  'Review firewall egress rules for server and device networks and look for allow-all outbound policies.':
    'Examinez les règles de filtrage sortant des réseaux de serveurs et d’équipements et recherchez les politiques sortantes « tout autorisé ».',
  'Flat network without segmentation': 'Réseau à plat sans cloisonnement',
  'Users, servers, administration and devices share the same network zone, so one compromised machine can reach everything else directly.':
    'Utilisateurs, serveurs, administration et équipements partagent la même zone réseau : une seule machine compromise peut atteindre directement tout le reste.',
  'Map network zones and firewall rules and test whether a user workstation can reach server, admin and device subnets.':
    'Cartographiez les zones réseau et les règles de pare-feu et testez si un poste utilisateur peut joindre les sous-réseaux de serveurs, d’administration et d’équipements.',
  'Unmanaged personal or unknown devices on the network':
    'Appareils personnels ou inconnus non gérés sur le réseau',
  'Personal laptops, phones and unapproved devices connect to internal networks or data without management, so their security state is unknown.':
    'Des ordinateurs personnels, téléphones et appareils non approuvés se connectent aux réseaux ou aux données internes sans être gérés : leur état de sécurité est inconnu.',
  'Compare devices seen on the network and in sign-in logs with the list of managed devices.':
    'Comparez les appareils vus sur le réseau et dans les journaux de connexion avec la liste des appareils gérés.',
  'Wi-Fi protected by a shared key known to many': 'Wi-Fi protégé par une clé partagée connue de beaucoup',
  'Wireless access uses a single pre-shared key that is rarely changed, and guest traffic is not isolated from internal resources.':
    'L’accès sans fil repose sur une clé prépartagée unique, rarement changée, et le trafic invité n’est pas isolé des ressources internes.',
  'Review the wireless authentication mode, the age of the shared key and the separation between guest and internal networks.':
    'Vérifiez le mode d’authentification sans fil, l’ancienneté de la clé partagée et la séparation entre réseau invité et réseau interne.',
  'Insecure or undocumented APIs': 'API non sécurisées ou non documentées',
  'Application programming interfaces lack strong authentication, authorization per object or rate limits, and some are unknown to the security team. They can expose large volumes of data.':
    'Les interfaces de programmation n’ont pas d’authentification forte, de contrôle d’autorisation par objet ni de limitation de débit, et certaines sont inconnues de l’équipe sécurité. Elles peuvent exposer de grands volumes de données.',
  'Inventory exposed APIs and test their authentication, authorization and rate limiting.':
    'Inventoriez les API exposées et testez leur authentification, leur contrôle d’autorisation et leur limitation de débit.',
  'Web application vulnerable to injection': 'Application web vulnérable aux injections',
  'Input is not validated or queries are built from user data, allowing SQL injection, cross-site scripting or command injection. These flaws can lead to data theft or full server takeover.':
    'Les entrées ne sont pas validées ou les requêtes sont construites à partir des données utilisateur, ce qui permet l’injection SQL, le cross-site scripting ou l’injection de commandes. Ces failles peuvent conduire au vol de données ou à la prise de contrôle complète du serveur.',
  'Run dynamic and static application security tests and review the last penetration test findings.':
    'Réalisez des tests de sécurité applicatifs dynamiques et statiques et examinez les constats du dernier test d’intrusion.',
  'Passwords and keys stored in code or scripts':
    'Mots de passe et clés stockés dans le code ou les scripts',
  'Credentials, tokens and private keys are written in source code, configuration files or scripts, from where they leak through repositories, backups or logs.':
    'Identifiants, jetons et clés privées sont écrits dans le code source, les fichiers de configuration ou les scripts, d’où ils fuient via les dépôts, les sauvegardes ou les journaux.',
  'Scan repositories, scripts and configuration files for secrets and check how long found secrets have been valid.':
    'Analysez dépôts, scripts et fichiers de configuration à la recherche de secrets et vérifiez depuis combien de temps les secrets trouvés sont valides.',
  'Changes made without control or rollback plan':
    'Changements effectués sans contrôle ni plan de retour arrière',
  'Configuration and software changes go directly into production without review, testing or a way back. Errors cause outages and unauthorised changes go unseen.':
    'Les modifications de configuration et de logiciel passent directement en production sans revue, test ni retour arrière possible. Les erreurs provoquent des interruptions et les changements non autorisés passent inaperçus.',
  'Compare recent production changes with the change records and check for approval, testing evidence and rollback steps.':
    'Comparez les changements récents en production avec les enregistrements de changement et vérifiez l’approbation, les preuves de test et les étapes de retour arrière.',
  'Capacity and availability not monitored': 'Capacité et disponibilité non surveillées',
  'Disk, memory, licence and bandwidth usage are not watched, so saturation or failure is discovered by users.':
    'L’utilisation des disques, de la mémoire, des licences et de la bande passante n’est pas suivie : la saturation ou la panne est découverte par les utilisateurs.',
  'Check which availability and capacity indicators are monitored, with thresholds and alert recipients.':
    'Vérifiez quels indicateurs de disponibilité et de capacité sont surveillés, avec quels seuils et quels destinataires d’alertes.',
  'Sensitive data stored unencrypted': 'Données sensibles stockées sans chiffrement',
  'Databases, file shares, disks or exports holding sensitive data are not encrypted, so a stolen disk, backup or copy is directly readable.':
    'Bases de données, partages de fichiers, disques ou exports contenant des données sensibles ne sont pas chiffrés : un disque volé, une sauvegarde ou une copie est directement lisible.',
  'List where sensitive data is stored and verify encryption at rest and who holds the keys.':
    'Listez les emplacements de stockage des données sensibles et vérifiez le chiffrement au repos et qui détient les clés.',
  'Laptops and mobile devices without disk encryption':
    'Ordinateurs portables et terminaux mobiles sans chiffrement de disque',
  'Portable devices store business data on unencrypted disks, so a lost or stolen device becomes a data breach.':
    'Les appareils portables stockent des données professionnelles sur des disques non chiffrés : un appareil perdu ou volé devient une violation de données.',
  'Report the encryption status of all laptops and mobile devices from the management console.':
    'Extrayez de la console de gestion l’état de chiffrement de tous les ordinateurs portables et terminaux mobiles.',
  'No reliable backup of the data': 'Absence de sauvegarde fiable des données',
  'Data is not backed up, or backups are partial, irregular or held only on the same system. A failure, error or attack can lead to permanent loss.':
    'Les données ne sont pas sauvegardées, ou les sauvegardes sont partielles, irrégulières ou conservées uniquement sur le même système. Une panne, une erreur ou une attaque peut entraîner une perte définitive.',
  'Verify which data sets are covered by backup, how often and where copies are stored, against the expected recovery point.':
    'Vérifiez quels jeux de données sont couverts par la sauvegarde, à quelle fréquence et où sont stockées les copies, au regard de la perte de données maximale admissible.',
  'Backups online and deletable by an attacker': 'Sauvegardes en ligne et supprimables par un attaquant',
  'All backup copies are reachable with the same administrator accounts as production, with no offline or immutable copy. Ransomware operators delete or encrypt them before striking.':
    'Toutes les copies de sauvegarde sont accessibles avec les mêmes comptes d’administration que la production, sans copie hors ligne ni immuable. Les opérateurs de rançongiciels les suppriment ou les chiffrent avant de frapper.',
  'Check whether at least one backup copy is offline or immutable and whether backup administration uses separate accounts.':
    'Vérifiez qu’au moins une copie de sauvegarde est hors ligne ou immuable et que l’administration des sauvegardes utilise des comptes distincts.',
  'Restores never tested': 'Restaurations jamais testées',
  'Backups run but nobody has proven that a full restore works within the required time. Missing data, unknown passwords or slow restores appear only during a crisis.':
    'Les sauvegardes s’exécutent, mais personne n’a démontré qu’une restauration complète fonctionne dans le délai requis. Données manquantes, mots de passe inconnus ou restaurations trop lentes n’apparaissent qu’en pleine crise.',
  'Ask for the latest restore test report covering a full system and compare the measured time with the recovery objective.':
    'Demandez le dernier rapport de test de restauration d’un système complet et comparez la durée mesurée avec l’objectif de reprise.',
  'Backup copies not encrypted': 'Copies de sauvegarde non chiffrées',
  'Backup files and tapes are stored or shipped without encryption, so anyone obtaining a copy can read the full data set.':
    'Les fichiers et bandes de sauvegarde sont stockés ou transportés sans chiffrement : quiconque obtient une copie peut lire l’ensemble des données.',
  'Verify the encryption settings of backup jobs and of copies sent off-site or to the cloud.':
    'Vérifiez les paramètres de chiffrement des tâches de sauvegarde et des copies envoyées hors site ou dans le cloud.',
  'Backup server joined to the production domain': 'Serveur de sauvegarde intégré au domaine de production',
  'The backup server and its console trust the same directory as production, so an attacker with domain administrator rights also controls the backups.':
    'Le serveur de sauvegarde et sa console font confiance au même annuaire que la production : un attaquant disposant des droits d’administrateur du domaine contrôle aussi les sauvegardes.',
  'Check the domain membership of backup servers and whether their console is reachable from user networks.':
    'Vérifiez l’appartenance au domaine des serveurs de sauvegarde et si leur console est accessible depuis les réseaux utilisateurs.',
  'SaaS data not backed up independently': 'Données SaaS non sauvegardées de manière indépendante',
  'The organization relies on the provider for data protection, although most SaaS contracts do not cover deletion by users, sync errors or ransomware in the tenant.':
    'L’organisation compte sur le fournisseur pour protéger ses données, alors que la plupart des contrats SaaS ne couvrent ni les suppressions par les utilisateurs, ni les erreurs de synchronisation, ni un rançongiciel dans le tenant.',
  'Read the provider terms on data recovery and check whether a separate backup of mailboxes, files and records exists.':
    'Lisez les conditions du fournisseur sur la restauration des données et vérifiez qu’une sauvegarde distincte des boîtes aux lettres, fichiers et enregistrements existe.',
  'Information not classified': 'Informations non classifiées',
  'There is no labelling of how sensitive information is, so staff cannot tell what needs protection and controls are applied inconsistently.':
    'Aucun marquage n’indique le niveau de sensibilité des informations : le personnel ne sait pas ce qui doit être protégé et les mesures sont appliquées de façon inégale.',
  'Check whether a classification scheme exists and whether key documents and data stores carry a classification.':
    'Vérifiez qu’un schéma de classification existe et que les documents et entrepôts de données clés portent une classification.',
  'Uncontrolled copies of the information': 'Copies non maîtrisées de l’information',
  'Extracts, spreadsheets and attachments multiply across mailboxes, personal drives and USB keys, outside the protection and retention of the source system.':
    'Extractions, tableurs et pièces jointes se multiplient dans les boîtes aux lettres, les espaces personnels et les clés USB, hors de la protection et des règles de conservation du système source.',
  'Search file shares, cloud drives and mailboxes for exports of the data set and check who can access them.':
    'Recherchez des exports du jeu de données sur les partages de fichiers, les espaces cloud et les messageries et vérifiez qui peut y accéder.',
  'No retention period or deletion rule': 'Aucune durée de conservation ni règle de suppression',
  'Information is kept indefinitely because no retention period is set, which increases breach impact, storage costs and the risk of breaching data protection law.':
    'L’information est conservée indéfiniment faute de durée de conservation définie, ce qui accroît l’impact d’une fuite, les coûts de stockage et le risque d’enfreindre la réglementation sur la protection des données.',
  'Check the retention schedule for this information type and look for data older than the defined period.':
    'Consultez le calendrier de conservation pour ce type d’information et recherchez les données plus anciennes que la durée définie.',
  'Personal data processed without a documented legal basis':
    'Données personnelles traitées sans base légale documentée',
  'Personal data is collected or reused without being recorded in the record of processing or assessed for risk to individuals.':
    'Des données personnelles sont collectées ou réutilisées sans être inscrites au registre des traitements ni évaluées au regard des risques pour les personnes.',
  'Compare the data held in the asset with the record of processing activities and any impact assessment.':
    'Comparez les données détenues dans l’actif avec le registre des activités de traitement et l’éventuelle analyse d’impact.',
  'Real data used in test and development': 'Données réelles utilisées en test et en développement',
  'Copies of production data, including personal data, are used in test environments with weaker access control and monitoring.':
    'Des copies des données de production, y compris des données personnelles, sont utilisées dans des environnements de test où le contrôle d’accès et la surveillance sont plus faibles.',
  'List non-production environments and check whether they contain unmasked production data.':
    'Listez les environnements hors production et vérifiez s’ils contiennent des données de production non masquées.',
  'Paper documents left unsecured': 'Documents papier laissés sans protection',
  'Printed files, contracts or records are left on desks, in unlocked cabinets or in ordinary bins, where visitors, cleaners or anyone passing can read or take them.':
    'Dossiers imprimés, contrats ou registres sont laissés sur les bureaux, dans des armoires non fermées ou dans des poubelles ordinaires, où visiteurs, personnel d’entretien ou passants peuvent les lire ou les emporter.',
  'Walk the offices after hours and check desks, printers, cabinets and waste bins for sensitive paper.':
    'Faites le tour des bureaux en dehors des heures de travail et contrôlez bureaux, imprimantes, armoires et corbeilles à la recherche de papiers sensibles.',
  'No integrity check on important data': 'Aucun contrôle d’intégrité sur les données importantes',
  'Critical data such as prices, payroll or master data can be changed without validation, reconciliation or audit trail, so errors and tampering spread unnoticed.':
    'Des données critiques comme les prix, la paie ou les données de référence peuvent être modifiées sans validation, rapprochement ni piste d’audit : erreurs et falsifications se propagent sans être détectées.',
  'Identify the controls that detect unexpected changes to the data, such as reconciliations, checksums or change logs.':
    'Identifiez les contrôles qui détectent les modifications inattendues des données, tels que rapprochements, sommes de contrôle ou journaux de modification.',
  'Nothing prevents data from leaving by email, web or USB':
    'Rien n’empêche les données de sortir par messagerie, web ou USB',
  'Sensitive files can be sent to personal mailboxes, uploaded to public services or copied to removable media without detection.':
    'Des fichiers sensibles peuvent être envoyés vers des messageries personnelles, déposés sur des services publics ou copiés sur des supports amovibles sans détection.',
  'Test sending a labelled test file to a personal address and to a USB key and see whether anything blocks or records it.':
    'Essayez d’envoyer un fichier de test marqué vers une adresse personnelle et sur une clé USB, et observez si quelque chose le bloque ou l’enregistre.',
  'Single point of failure in the process': 'Point unique de défaillance dans le processus',
  'The process depends on one system, site, supplier or person with no fallback, so any disruption of that element stops it completely.':
    'Le processus dépend d’un seul système, site, fournisseur ou d’une seule personne sans solution de repli : toute perturbation de cet élément l’arrête complètement.',
  'Map the resources the process needs and mark those without an alternative or workaround.':
    'Cartographiez les ressources nécessaires au processus et repérez celles qui n’ont ni alternative ni solution de contournement.',
  'Procedure not documented': 'Procédure non documentée',
  'The steps exist only in the heads of the people doing them, so practice varies, errors repeat and nobody else can step in.':
    'Les étapes n’existent que dans la tête des personnes qui les exécutent : les pratiques varient, les erreurs se répètent et personne d’autre ne peut prendre le relais.',
  'Ask for the written procedure and compare it with how the task is actually performed.':
    'Demandez la procédure écrite et comparez-la avec la manière dont la tâche est réellement exécutée.',
  'No segregation of duties': 'Absence de séparation des tâches',
  'One person can initiate, approve and record the same transaction, so errors and fraud are not caught by a second pair of eyes.':
    'Une même personne peut initier, approuver et enregistrer une même opération : erreurs et fraudes ne sont pas détectées par un second regard.',
  'Review who can create, approve and post transactions in the process and list conflicting combinations.':
    'Examinez qui peut créer, approuver et comptabiliser les opérations du processus et listez les combinaisons incompatibles.',
  'Manual, error-prone steps': 'Étapes manuelles sujettes à erreur',
  'Data is retyped or copied between systems by hand, often under time pressure, with no automatic check of the result.':
    'Des données sont ressaisies ou copiées à la main d’un système à l’autre, souvent dans l’urgence, sans contrôle automatique du résultat.',
  'Identify manual re-entry steps and check whether their output is verified by a second person or a control total.':
    'Identifiez les étapes de ressaisie manuelle et vérifiez si leur résultat est contrôlé par une deuxième personne ou un total de contrôle.',
  'No continuity plan for the activity': 'Pas de plan de continuité pour l’activité',
  'Nobody has defined how the activity continues if its systems, site or staff are unavailable, nor how long it can be interrupted.':
    'Personne n’a défini comment l’activité se poursuit si ses systèmes, son site ou son personnel sont indisponibles, ni combien de temps elle peut être interrompue.',
  'Look for a business impact analysis and a tested continuity plan covering this activity.':
    'Recherchez un bilan d’impact sur l’activité (BIA) et un plan de continuité testé couvrant cette activité.',
  'Bank detail changes accepted without call-back':
    'Changements de coordonnées bancaires acceptés sans contre-appel',
  'Requests to change a supplier or employee bank account are processed on the basis of an email or letter alone, which is the standard path for payment fraud.':
    'Les demandes de modification du compte bancaire d’un fournisseur ou d’un salarié sont traitées sur la seule base d’un courriel ou d’un courrier, voie classique de la fraude au paiement.',
  'Review recent bank detail changes and check for independent call-back verification and dual approval.':
    'Examinez les changements récents de coordonnées bancaires et vérifiez l’existence d’un contre-appel indépendant et d’une double validation.',
  'Process performance not monitored': 'Performance du processus non suivie',
  'No indicators show backlogs, delays or error rates, so drifts are noticed only when customers complain or deadlines are missed.':
    'Aucun indicateur ne montre les retards, les files d’attente ou les taux d’erreur : les dérives ne sont remarquées que lorsque les clients se plaignent ou que les échéances sont manquées.',
  'Check which indicators are reported for the process, how often and to whom.':
    'Vérifiez quels indicateurs sont produits pour le processus, à quelle fréquence et pour qui.',
  'Password and MFA resets granted without identity proof':
    'Réinitialisations de mot de passe et de MFA accordées sans preuve d’identité',
  'The service desk resets passwords or registers new MFA devices after a simple phone call, which attackers exploit by impersonating employees.':
    'Le support informatique réinitialise les mots de passe ou enregistre de nouveaux appareils MFA après un simple appel, ce que les attaquants exploitent en se faisant passer pour des salariés.',
  'Review the reset procedure and recent tickets to see how callers are identified before resets.':
    'Examinez la procédure de réinitialisation et des tickets récents pour voir comment les appelants sont identifiés avant toute réinitialisation.',
  'No physical access control': 'Absence de contrôle d’accès physique',
  'Entrances, server rooms or sensitive areas can be entered without badge, key management or visitor registration.':
    'Les entrées, salles serveurs ou zones sensibles sont accessibles sans badge, sans gestion des clés ni enregistrement des visiteurs.',
  'Try the entrances, check who holds keys or badges for sensitive rooms and review visitor logs.':
    'Testez les entrées, vérifiez qui détient des clés ou badges pour les locaux sensibles et examinez les registres des visiteurs.',
  'Site located in a flood-prone area': 'Site situé en zone inondable',
  'The building or its equipment rooms lie in a flood zone or below ground level, so heavy rain, rising water or a burst pipe can damage equipment and stop activity.':
    'Le bâtiment ou ses locaux techniques se trouvent en zone inondable ou en sous-sol : de fortes pluies, une crue ou une rupture de canalisation peuvent endommager les équipements et arrêter l’activité.',
  'Consult official flood maps and check the location of equipment rooms relative to ground and water pipes.':
    'Consultez les cartes officielles des zones inondables et vérifiez l’emplacement des locaux techniques par rapport au niveau du sol et aux canalisations.',
  'No fire detection or suppression suited to the equipment':
    'Pas de détection ni d’extinction d’incendie adaptée aux équipements',
  'Rooms holding critical equipment or archives have no automatic detection or suitable extinguishing system, so a small fire can destroy them.':
    'Les locaux abritant des équipements critiques ou des archives n’ont ni détection automatique ni système d’extinction adapté : un départ de feu peut les détruire.',
  'Inspect detection, extinguishing systems and maintenance records for each critical room.':
    'Contrôlez la détection, les systèmes d’extinction et les registres de maintenance de chaque local critique.',
  'Single power feed without backup': 'Alimentation électrique unique sans secours',
  'The site depends on one utility supply with no UPS or generator, or with backup equipment that is not tested, so any outage stops operations.':
    'Le site dépend d’une seule arrivée électrique sans onduleur ni groupe électrogène, ou avec des équipements de secours non testés : toute coupure arrête l’activité.',
  'Review the power supply design, UPS autonomy and the last generator test under load.':
    'Examinez la conception de l’alimentation, l’autonomie des onduleurs et le dernier essai en charge du groupe électrogène.',
  'Equipment room cooling without redundancy or monitoring':
    'Climatisation du local technique sans redondance ni surveillance',
  'A single air-conditioning unit cools the server or equipment room and temperature is not monitored, so a failure leads to overheating and shutdowns.':
    'Une seule unité de climatisation refroidit la salle serveurs ou le local technique et la température n’est pas surveillée : une panne entraîne surchauffe et arrêts.',
  'Check the number of cooling units, temperature alerts and maintenance contracts for the room.':
    'Vérifiez le nombre d’unités de climatisation, les alertes de température et les contrats de maintenance du local.',
  'No intrusion detection or video surveillance': 'Pas de détection d’intrusion ni de vidéosurveillance',
  'Break-ins outside working hours would not be detected or recorded, which delays response and hampers investigation.':
    'Une effraction en dehors des heures de travail ne serait ni détectée ni enregistrée, ce qui retarde la réaction et gêne l’enquête.',
  'Check alarm coverage, CCTV retention and who receives alerts outside working hours.':
    'Vérifiez la couverture de l’alarme, la durée de conservation des images et qui reçoit les alertes en dehors des heures de travail.',
  'Premises shared with other occupants': 'Locaux partagés avec d’autres occupants',
  'Common areas, cabling rooms or reception are shared with other tenants, so their staff and visitors can approach sensitive areas and network points.':
    'Parties communes, locaux de câblage ou accueil sont partagés avec d’autres occupants : leur personnel et leurs visiteurs peuvent approcher les zones sensibles et les prises réseau.',
  'Identify shared spaces and network closets and check how they are locked and who can enter.':
    'Identifiez les espaces partagés et les baies réseau et vérifiez comment ils sont fermés et qui peut y entrer.',
  'Critical knowledge held by a single person': 'Connaissances critiques détenues par une seule personne',
  'Only one person knows how to run, repair or administer the asset, so an absence, departure or error by that person has no fallback.':
    'Une seule personne sait exploiter, réparer ou administrer l’actif : son absence, son départ ou son erreur n’a aucune solution de repli.',
  'For each critical activity, name who can perform it and whether a trained deputy and documentation exist.':
    'Pour chaque activité critique, nommez qui peut l’exécuter et vérifiez l’existence d’un suppléant formé et d’une documentation.',
  'Staff not trained to recognise phishing and fraud':
    'Personnel non formé à reconnaître l’hameçonnage et la fraude',
  'Employees have not received practical security awareness training, so they are more likely to click malicious links, give out credentials or follow fake instructions.':
    'Les salariés n’ont pas reçu de sensibilisation pratique à la sécurité : ils risquent davantage de cliquer sur des liens malveillants, de divulguer des identifiants ou de suivre de fausses instructions.',
  'Review awareness completion rates and the results of the last phishing simulation.':
    'Examinez les taux de suivi de la sensibilisation et les résultats de la dernière simulation d’hameçonnage.',
  'No trained backup for the role': 'Aucun suppléant formé pour le poste',
  'A role has no designated and trained substitute, so holidays, sickness or resignation leave tasks undone or performed by someone unqualified.':
    'Un poste n’a pas de remplaçant désigné et formé : congés, maladie ou démission laissent des tâches non faites ou exécutées par une personne non qualifiée.',
  'Check whether a deputy is named for the role and when they last performed its tasks.':
    'Vérifiez qu’un suppléant est nommé pour le poste et quand il en a exécuté les tâches pour la dernière fois.',
  'No background check for sensitive roles': 'Pas de vérification des antécédents pour les postes sensibles',
  'People are given privileged or financial responsibilities without verification of identity, references or qualifications.':
    'Des responsabilités à privilèges ou financières sont confiées sans vérification de l’identité, des références ou des qualifications.',
  'Check the screening performed for people in privileged, financial and administrator roles.':
    'Vérifiez les contrôles réalisés pour les personnes occupant des postes à privilèges, financiers ou d’administration.',
  'Insufficient skills to operate or secure the asset':
    'Compétences insuffisantes pour exploiter ou sécuriser l’actif',
  'The people in charge lack training on the technology or the procedures, so misconfigurations and slow incident handling are likely.':
    'Les personnes en charge ne sont pas formées à la technologie ou aux procédures : erreurs de configuration et traitement lent des incidents sont probables.',
  'Compare the skills needed for the asset with the training records and certifications of the people in charge.':
    'Comparez les compétences requises pour l’actif avec les formations et certifications des personnes en charge.',
  'Chronic overload of the team': 'Surcharge chronique de l’équipe',
  'Persistent understaffing and overtime raise the error rate, delay maintenance and push people to bypass controls or leave.':
    'Un sous-effectif durable et des heures supplémentaires augmentent le taux d’erreur, retardent la maintenance et poussent à contourner les contrôles ou à partir.',
  'Look at overtime, backlog, absence and turnover figures for the team.':
    'Examinez les heures supplémentaires, le travail en retard, l’absentéisme et le taux de rotation de l’équipe.',
  'Rules of use not known or not accepted': 'Règles d’utilisation non connues ou non acceptées',
  'Staff and contractors have not been given or signed acceptable use rules, so misuse is hard to prevent or sanction.':
    'Salariés et prestataires n’ont pas reçu ni signé de règles d’utilisation acceptable : les abus sont difficiles à prévenir ou à sanctionner.',
  'Check that current staff and contractors have acknowledged the acceptable use rules.':
    'Vérifiez que le personnel et les prestataires actuels ont pris connaissance des règles d’utilisation acceptable.',
  'Single source with no alternative supplier': 'Source unique sans fournisseur alternatif',
  'A critical product or service comes from one supplier that cannot be replaced quickly, so its failure, price rise or dispute directly affects the business.':
    'Un produit ou service critique provient d’un seul fournisseur, impossible à remplacer rapidement : sa défaillance, une hausse de prix ou un litige touche directement l’activité.',
  'List critical suppliers and estimate how long it would take to switch to an alternative.':
    'Listez les fournisseurs critiques et estimez le délai nécessaire pour basculer vers une alternative.',
  'No security or privacy clauses in the contract':
    'Aucune clause de sécurité ni de protection des données dans le contrat',
  'The contract does not set security requirements, breach notification, audit rights or service levels, leaving no lever when problems occur.':
    'Le contrat ne fixe ni exigences de sécurité, ni notification des incidents, ni droit d’audit, ni niveaux de service : aucun levier n’existe en cas de problème.',
  'Review the contract for security, confidentiality, data protection, notification, audit and service level clauses.':
    'Examinez le contrat à la recherche de clauses de sécurité, de confidentialité, de protection des données, de notification, d’audit et de niveau de service.',
  'No exit plan for the supplier': 'Pas de plan de réversibilité pour le fournisseur',
  'There is no plan to retrieve data and transfer the service if the contract ends or the supplier fails, which creates lock-in and long disruption.':
    'Aucun plan ne prévoit la récupération des données et le transfert du service en fin de contrat ou en cas de défaillance du fournisseur, ce qui crée une dépendance et une longue interruption.',
  'Ask for the exit plan, the data return format and the estimated transition time.':
    'Demandez le plan de réversibilité, le format de restitution des données et le délai de transition estimé.',
  'Sub-processors and data locations unknown':
    'Sous-traitants ultérieurs et localisation des données inconnus',
  'The supplier relies on further subcontractors or hosting locations that the organization has not identified or approved.':
    'Le fournisseur s’appuie sur d’autres sous-traitants ou lieux d’hébergement que l’organisation n’a ni identifiés ni approuvés.',
  'Request the list of sub-processors and data locations and check the notification clause for changes.':
    'Demandez la liste des sous-traitants ultérieurs et des lieux d’hébergement des données et vérifiez la clause de notification des changements.',
  'Supplier selected without security due diligence': 'Fournisseur choisi sans évaluation de sa sécurité',
  'The supplier was chosen on price and function only, without assessing its security practices, financial health or certifications.':
    'Le fournisseur a été retenu sur le seul prix et les fonctionnalités, sans évaluer ses pratiques de sécurité, sa santé financière ni ses certifications.',
  'Look for the due diligence questionnaire, certificates or audit reports collected before contract signature.':
    'Recherchez le questionnaire d’évaluation, les certificats ou rapports d’audit recueillis avant la signature du contrat.',
  'Supplier performance and risk not monitored': 'Performance et risques du fournisseur non suivis',
  'Once the contract is signed, service levels, incidents and certifications are not followed, so deterioration is noticed late.':
    'Une fois le contrat signé, niveaux de service, incidents et certifications ne sont plus suivis : la dégradation est remarquée tardivement.',
  'Check the dates and content of the last supplier review meeting and service level report.':
    'Vérifiez la date et le contenu de la dernière revue fournisseur et du dernier rapport de niveau de service.',
  'Permanent, unmonitored remote access for the supplier':
    'Accès à distance permanent et non surveillé du fournisseur',
  'A supplier keeps always-on remote access with broad rights and shared accounts, which turns any compromise of the supplier into a compromise of the organization.':
    'Un fournisseur conserve un accès à distance ouvert en permanence, avec des droits étendus et des comptes partagés : toute compromission du fournisseur devient une compromission de l’organisation.',
  'List supplier remote access paths and check whether they are enabled on demand, individual, protected by MFA and logged.':
    'Listez les accès à distance des fournisseurs et vérifiez qu’ils sont ouverts à la demande, nominatifs, protégés par MFA et journalisés.',
  'Single internet or WAN link': 'Lien internet ou WAN unique',
  'The site or data centre depends on a single connection or operator, so a cable cut or provider incident isolates it.':
    'Le site ou le centre de données dépend d’une seule liaison ou d’un seul opérateur : une coupure de câble ou un incident chez l’opérateur l’isole.',
  'Check the number of links, their physical paths and operators, and whether failover has been tested.':
    'Vérifiez le nombre de liaisons, leurs chemins physiques et leurs opérateurs, et si la bascule a été testée.',
  'Network device configurations not backed up': 'Configurations des équipements réseau non sauvegardées',
  'Router, switch and firewall configurations are not saved centrally, so replacing a failed device takes long and changes cannot be compared.':
    'Les configurations des routeurs, commutateurs et pare-feu ne sont pas sauvegardées de façon centralisée : remplacer un équipement en panne prend du temps et les modifications ne peuvent pas être comparées.',
  'Check that each device configuration is backed up automatically and that a recent copy can be restored.':
    'Vérifiez que la configuration de chaque équipement est sauvegardée automatiquement et qu’une copie récente peut être restaurée.',
  'Network devices administered with local shared accounts':
    'Équipements réseau administrés avec des comptes locaux partagés',
  'Devices are managed with local accounts whose passwords are shared within the team instead of central, individual authentication with logging.':
    'Les équipements sont administrés avec des comptes locaux dont les mots de passe sont partagés au sein de l’équipe, au lieu d’une authentification centrale nominative et journalisée.',
  'Check whether device logins go through central authentication and whether commands are logged per person.':
    'Vérifiez si les connexions aux équipements passent par une authentification centrale et si les commandes sont journalisées par personne.',
  'No detection of unusual network traffic': 'Aucune détection de trafic réseau inhabituel',
  'Network flows are not analysed, so scanning, lateral movement and data exfiltration go unnoticed.':
    'Les flux réseau ne sont pas analysés : balayages, déplacements latéraux et exfiltration de données passent inaperçus.',
  'Check whether network flow or intrusion detection data is collected and alerted on.':
    'Vérifiez si des données de flux réseau ou de détection d’intrusion sont collectées et génèrent des alertes.',
  'Core network equipment without redundancy': 'Équipements réseau de cœur sans redondance',
  'A single core switch, firewall or router carries all traffic, so its failure stops the whole site.':
    'Un seul commutateur de cœur, pare-feu ou routeur porte tout le trafic : sa panne arrête l’ensemble du site.',
  'Identify single devices on critical network paths and check spare availability and support contracts.':
    'Identifiez les équipements uniques sur les chemins réseau critiques et vérifiez la disponibilité de pièces de rechange et les contrats de support.',
  'Internet services without DDoS protection':
    'Services internet sans protection contre le déni de service distribué (DDoS)',
  'Public websites and gateways have no traffic scrubbing, rate limiting or content delivery network in front of them.':
    'Les sites web publics et les passerelles n’ont ni nettoyage du trafic, ni limitation de débit, ni réseau de diffusion de contenu en amont.',
  'Check whether exposed services sit behind DDoS protection and whether the provider offers mitigation.':
    'Vérifiez si les services exposés sont placés derrière une protection anti-DDoS et si l’opérateur propose une atténuation.',
  'No spare parts or replacement equipment': 'Ni pièces de rechange ni matériel de remplacement',
  'Critical equipment has no spare unit or fast replacement contract, so a breakdown causes a long interruption.':
    'Les équipements critiques n’ont ni unité de rechange ni contrat de remplacement rapide : une panne entraîne une longue interruption.',
  'List critical equipment and check spare stock, support level and delivery times.':
    'Listez les équipements critiques et vérifiez le stock de rechange, le niveau de support et les délais de livraison.',
  'Equipment not tracked': 'Équipements non suivis',
  'Devices are not recorded with owner and location, so losses, thefts and unreturned equipment go unnoticed.':
    'Les appareils ne sont pas enregistrés avec leur détenteur et leur emplacement : pertes, vols et matériels non restitués passent inaperçus.',
  'Reconcile the hardware register with a physical count and with leavers who returned equipment.':
    'Rapprochez le registre du matériel d’un inventaire physique et des restitutions de matériel lors des départs.',
  'Hardware beyond its expected life': 'Matériel au-delà de sa durée de vie prévue',
  'Equipment is older than its design life or no longer covered by maintenance, so failures become more frequent and parts are hard to find.':
    'Le matériel dépasse sa durée de vie nominale ou n’est plus couvert par la maintenance : les pannes deviennent plus fréquentes et les pièces difficiles à trouver.',
  'Compare purchase dates and support contract end dates with the manufacturer lifecycle.':
    'Comparez les dates d’achat et de fin de contrat de support avec le cycle de vie du fabricant.',
  'Equipment and media disposed of without wiping': 'Équipements et supports mis au rebut sans effacement',
  'Old disks, laptops, phones and printers are discarded, sold or returned at lease end with data still readable.':
    'Disques, ordinateurs portables, téléphones et imprimantes usagés sont jetés, revendus ou restitués en fin de location avec des données encore lisibles.',
  'Ask for the disposal procedure and certificates of erasure or destruction for recent disposals.':
    'Demandez la procédure de mise au rebut et les certificats d’effacement ou de destruction des derniers équipements éliminés.',
  'Removable media allowed without control': 'Supports amovibles autorisés sans contrôle',
  'USB storage devices can be used freely, which allows data to be copied out and malware to be brought in.':
    'Les clés et disques USB peuvent être utilisés librement, ce qui permet de copier des données vers l’extérieur et d’introduire des logiciels malveillants.',
  'Check device control settings on endpoints and whether USB use is logged.':
    'Vérifiez les paramètres de contrôle des périphériques sur les postes et si l’usage de l’USB est journalisé.',
  'No preventive maintenance': 'Absence de maintenance préventive',
  'Equipment is only repaired after it breaks; batteries, filters and worn parts are not replaced on schedule.':
    'Les équipements ne sont réparés qu’après une panne ; batteries, filtres et pièces d’usure ne sont pas remplacés selon un calendrier.',
  'Review the maintenance plan and records for the equipment over the last year.':
    'Examinez le plan et les registres de maintenance de l’équipement sur la dernière année.',
  'Cloud storage open to the public': 'Stockage cloud ouvert au public',
  'Storage buckets, containers or shared links allow anonymous reading or listing, a frequent cause of large data leaks.':
    'Des compartiments de stockage, conteneurs ou liens de partage permettent la lecture ou le listage anonyme, cause fréquente de fuites de données massives.',
  'Use the provider tools or a posture management service to list storage resources with public access.':
    'Utilisez les outils du fournisseur ou un service de gestion de la posture pour lister les ressources de stockage à accès public.',
  'Over-permissive cloud identities and roles': 'Identités et rôles cloud trop permissifs',
  'Users, workloads and service principals have broad or wildcard permissions, so one stolen key can control the whole account or subscription.':
    'Utilisateurs, charges de travail et principaux de service disposent de permissions larges ou génériques : une seule clé volée peut contrôler tout le compte ou l’abonnement.',
  'Review identities with owner or administrator roles and wildcard policies, and compare granted with used permissions.':
    'Examinez les identités ayant des rôles de propriétaire ou d’administrateur et les politiques génériques, et comparez permissions accordées et permissions utilisées.',
  'Long-lived cloud access keys': 'Clés d’accès cloud à longue durée de vie',
  'Static access keys are created for people and scripts and never rotated, and often end up in code, laptops or logs.':
    'Des clés d’accès statiques sont créées pour des personnes et des scripts et ne sont jamais renouvelées ; elles finissent souvent dans le code, sur des portables ou dans des journaux.',
  'List access keys with their age and last use, and look for keys older than your rotation period.':
    'Listez les clés d’accès avec leur ancienneté et leur dernière utilisation et recherchez celles qui dépassent votre période de renouvellement.',
  'Cloud root or global administrator account used daily':
    'Compte racine ou administrateur global cloud utilisé au quotidien',
  'The all-powerful account of the cloud tenant is used for routine work or lacks strong protection, making its compromise catastrophic.':
    'Le compte tout-puissant du tenant cloud sert aux tâches courantes ou manque de protection forte, ce qui rend sa compromission catastrophique.',
  'Check sign-in history and MFA status of root and global administrator accounts and how many exist.':
    'Vérifiez l’historique de connexion et l’état MFA des comptes racine et administrateurs globaux, et leur nombre.',
  'Cloud firewall rules open to the whole internet': 'Règles de pare-feu cloud ouvertes à tout internet',
  'Security groups or network rules allow remote administration or database ports from any address.':
    'Des groupes de sécurité ou règles réseau autorisent les ports d’administration à distance ou de base de données depuis n’importe quelle adresse.',
  'List network rules allowing inbound traffic from any address and check the ports they open.':
    'Listez les règles réseau autorisant le trafic entrant depuis n’importe quelle adresse et vérifiez les ports qu’elles ouvrent.',
  'Shared responsibility with the cloud provider not understood':
    'Responsabilité partagée avec le fournisseur cloud mal comprise',
  'The organization assumes the provider handles security tasks such as configuration, patching of guest systems, backup or identity, which remain its own responsibility.':
    'L’organisation suppose que le fournisseur prend en charge des tâches de sécurité comme la configuration, les correctifs des systèmes invités, la sauvegarde ou les identités, qui restent pourtant de sa responsabilité.',
  'Map each security task for the service to the provider or the organization and check that each one has an owner.':
    'Associez chaque tâche de sécurité du service au fournisseur ou à l’organisation et vérifiez que chacune a un responsable.',
  'Cloud workload deployed in a single zone or region':
    'Charge de travail cloud déployée dans une seule zone ou région',
  'All resources of the service run in one availability zone or region, so a provider incident there stops it entirely.':
    'Toutes les ressources du service tournent dans une seule zone de disponibilité ou région : un incident du fournisseur à cet endroit l’arrête entièrement.',
  'Review the deployment of critical workloads across zones and regions and the tested failover procedure.':
    'Examinez la répartition des charges de travail critiques entre zones et régions et la procédure de bascule testée.',
  'Cloud services adopted without approval': 'Services cloud adoptés sans approbation',
  'Teams subscribe to online services with company data outside IT and procurement, so data, access and contracts are not controlled.':
    'Des équipes souscrivent à des services en ligne avec des données de l’entreprise en dehors de la DSI et des achats : données, accès et contrats échappent à tout contrôle.',
  'Analyse web proxy, expense and single sign-on data to find cloud services in use but not approved.':
    'Analysez les données du proxy web, des notes de frais et de l’authentification unique pour repérer les services cloud utilisés mais non approuvés.',
  'Cloud configuration not continuously checked': 'Configuration cloud non vérifiée en continu',
  'Nobody checks cloud settings against a baseline, so risky changes made through consoles or scripts stay in place.':
    'Personne ne compare les paramètres cloud à une référence : les changements risqués faits via les consoles ou des scripts restent en place.',
  'Check whether a posture management tool covers all accounts and who handles its findings.':
    'Vérifiez qu’un outil de gestion de la posture couvre tous les comptes et qui traite ses constats.',
  'Instance metadata reachable without session tokens':
    'Métadonnées d’instance accessibles sans jeton de session',
  'Virtual machines still accept the first version of the metadata service, so a server-side request forgery flaw can expose temporary cloud credentials.':
    'Les machines virtuelles acceptent encore la première version du service de métadonnées : une faille de falsification de requête côté serveur (SSRF) peut exposer des identifiants cloud temporaires.',
  'List instances where the metadata service does not require session tokens.':
    'Listez les instances dont le service de métadonnées n’exige pas de jeton de session.',
  'Service accounts with weak passwords exposed to Kerberoasting':
    'Comptes de service à mot de passe faible exposés au Kerberoasting',
  'Service accounts with a service principal name and a human-chosen, rarely changed password can have their password cracked offline by any domain user.':
    'Les comptes de service dotés d’un nom de principal de service et d’un mot de passe choisi par un humain, rarement changé, peuvent voir leur mot de passe cassé hors ligne par n’importe quel utilisateur du domaine.',
  'List accounts with service principal names, their password age and privileges, and test them against weak passwords.':
    'Listez les comptes ayant un nom de principal de service, l’ancienneté de leur mot de passe et leurs privilèges, et testez-les contre des mots de passe faibles.',
  'Too many domain administrators': 'Trop d’administrateurs du domaine',
  'Many people and service accounts belong to the highest privileged groups, often through nested groups, which multiplies paths to full domain control.':
    'De nombreuses personnes et comptes de service appartiennent aux groupes les plus privilégiés, souvent via des groupes imbriqués, ce qui multiplie les chemins vers le contrôle total du domaine.',
  'Count members, including nested ones, of the domain and enterprise administrator groups and justify each.':
    'Comptez les membres, y compris imbriqués, des groupes d’administrateurs du domaine et de l’entreprise et justifiez chacun.',
  'Stale privileged and service accounts in the directory':
    'Comptes à privilèges et de service obsolètes dans l’annuaire',
  'Administrator and service accounts that are no longer used remain enabled with old passwords, giving attackers forgotten entry points.':
    'Des comptes d’administration et de service qui ne servent plus restent actifs avec d’anciens mots de passe, offrant aux attaquants des points d’entrée oubliés.',
  'Report privileged and service accounts without recent logon or with very old passwords.':
    'Extrayez les comptes à privilèges et de service sans connexion récente ou dont le mot de passe est très ancien.',
  'Administrator accounts used on ordinary workstations':
    'Comptes d’administration utilisés sur des postes ordinaires',
  'Highly privileged accounts sign in to user workstations and member servers, where their credentials can be captured from memory.':
    'Des comptes hautement privilégiés se connectent à des postes utilisateurs et des serveurs membres, où leurs identifiants peuvent être extraits de la mémoire.',
  'Review logon events of domain administrator accounts and check whether dedicated admin workstations are enforced.':
    'Examinez les événements de connexion des comptes d’administrateur du domaine et vérifiez si des postes d’administration dédiés sont imposés.',
  'Dangerous delegation or certificate template settings':
    'Paramètres de délégation ou de modèles de certificats dangereux',
  'Unconstrained delegation or loosely configured certificate templates let an attacker impersonate privileged users and take over the domain.':
    'Une délégation non contrainte ou des modèles de certificats mal configurés permettent à un attaquant d’usurper des utilisateurs privilégiés et de prendre le contrôle du domaine.',
  'Audit delegation settings on computer and service accounts and review certificate templates that allow requesters to choose the subject.':
    'Auditez la délégation sur les comptes d’ordinateur et de service et examinez les modèles de certificats qui laissent le demandeur choisir le sujet.',
  'No tested recovery of the directory': 'Aucune restauration testée de l’annuaire',
  'There is no offline backup or rehearsed procedure to rebuild the directory after a ransomware attack, although every other system depends on it.':
    'Il n’existe ni sauvegarde hors ligne ni procédure répétée pour reconstruire l’annuaire après une attaque par rançongiciel, alors que tous les autres systèmes en dépendent.',
  'Check for offline directory backups and the date of the last forest recovery exercise.':
    'Vérifiez l’existence de sauvegardes hors ligne de l’annuaire et la date du dernier exercice de restauration de la forêt.',
  'Legacy authentication protocols allowed in the tenant':
    'Protocoles d’authentification hérités autorisés dans le tenant',
  'Older mail and client protocols that cannot use MFA remain enabled, offering attackers a way around sign-in protections.':
    'D’anciens protocoles de messagerie et clients incapables d’utiliser la MFA restent activés et offrent aux attaquants un moyen de contourner les protections de connexion.',
  'Review sign-in logs for legacy protocol use and the policies that block them.':
    'Examinez les journaux de connexion à la recherche d’usages de protocoles hérités et les politiques qui les bloquent.',
  'Users can grant third-party apps access to company data':
    'Les utilisateurs peuvent ouvrir l’accès aux données de l’entreprise à des applications tierces',
  'Any user can authorise external applications to read mail, files or chats, which consent phishing and risky add-ons abuse.':
    'Tout utilisateur peut autoriser des applications externes à lire courriels, fichiers ou conversations, ce qu’exploitent l’hameçonnage par consentement et les modules complémentaires à risque.',
  'Review consent settings and the list of third-party applications with granted permissions.':
    'Examinez les paramètres de consentement et la liste des applications tierces ayant reçu des autorisations.',
  'Email domain not protected against spoofing': 'Domaine de messagerie non protégé contre l’usurpation',
  'SPF, DKIM and an enforced DMARC policy are missing or incomplete, so anyone can send mail that appears to come from the organization.':
    'SPF, DKIM et une politique DMARC appliquée sont absents ou incomplets : n’importe qui peut envoyer des courriels qui semblent provenir de l’organisation.',
  'Query the DNS records of each sending domain and check the DMARC policy and reports.':
    'Interrogez les enregistrements DNS de chaque domaine d’envoi et vérifiez la politique DMARC et ses rapports.',
  'Automatic forwarding to external addresses allowed':
    'Transfert automatique vers des adresses externes autorisé',
  'Mailbox rules can forward mail to outside addresses, a common way to keep reading a compromised mailbox and to leak data.':
    'Des règles de boîte aux lettres peuvent transférer les courriels vers l’extérieur, moyen courant de continuer à lire une boîte compromise et de faire fuir des données.',
  'List mailbox forwarding rules to external domains and check the outbound forwarding policy.':
    'Listez les règles de transfert des boîtes aux lettres vers des domaines externes et vérifiez la politique de transfert sortant.',
  'Weak filtering of malicious email': 'Filtrage insuffisant des courriels malveillants',
  'Incoming mail is not inspected for malicious attachments and links, or users can release quarantined messages themselves.':
    'Le courrier entrant n’est pas analysé pour détecter les pièces jointes et liens malveillants, ou les utilisateurs peuvent libérer eux-mêmes les messages mis en quarantaine.',
  'Review mail filtering settings, attachment sandboxing and the volume of malicious mail reported by users.':
    'Examinez les paramètres de filtrage, l’analyse des pièces jointes en bac à sable et le volume de courriels malveillants signalés par les utilisateurs.',
  'On-premises mail server web access exposed to the internet':
    'Accès web du serveur de messagerie sur site exposé sur internet',
  'Webmail and administration pages of the on-premises mail server are published directly to the internet, where they have been mass-exploited repeatedly.':
    'Le webmail et les pages d’administration du serveur de messagerie sur site sont publiés directement sur internet, où ils ont été exploités massivement à plusieurs reprises.',
  'Check which mail server paths are reachable from the internet and how fast the last security updates were applied.':
    'Vérifiez quels chemins du serveur de messagerie sont accessibles depuis internet et la rapidité d’application des derniers correctifs de sécurité.',
  'Mail server relaying for unauthenticated senders':
    'Serveur de messagerie relayant pour des expéditeurs non authentifiés',
  'The mail server or a device such as a scanner accepts mail from anyone for any destination, which allows spam and spoofed internal messages.':
    'Le serveur de messagerie ou un appareil comme un scanner accepte des courriels de n’importe qui pour n’importe quelle destination, ce qui permet le spam et les faux messages internes.',
  'Test relaying from an outside and an internal unauthenticated host and review connector settings.':
    'Testez le relais depuis un hôte externe et un hôte interne non authentifiés et examinez les paramètres des connecteurs.',
  'Over-permissive sharing of files and sites': 'Partage trop permissif des fichiers et des sites',
  'Files and sites are shared with "anyone with the link", the whole organization or external guests by default, so sensitive content spreads beyond its audience.':
    'Fichiers et sites sont partagés par défaut avec « toute personne disposant du lien », toute l’organisation ou des invités externes : les contenus sensibles se diffusent au-delà de leur public.',
  'Report anonymous and organization-wide links on sensitive sites and review the default sharing settings.':
    'Extrayez les liens anonymes et à l’échelle de l’organisation sur les sites sensibles et examinez les paramètres de partage par défaut.',
  'External guest accounts not managed': 'Comptes invités externes non gérés',
  'Guests from partners and customers are invited freely and never removed, keeping access to teams, channels and files long after the collaboration ends.':
    'Les invités de partenaires et de clients sont ajoutés librement et jamais supprimés : ils gardent l’accès aux équipes, canaux et fichiers longtemps après la fin de la collaboration.',
  'List guest accounts with their inviter and last sign-in and check whether guest access is reviewed.':
    'Listez les comptes invités avec la personne qui les a invités et leur dernière connexion, et vérifiez si l’accès invité est revu.',
  'Open external chat and federation': 'Messagerie instantanée et fédération externes ouvertes',
  'Users can receive chats and files from any external organization, which attackers use to deliver phishing and pose as the help desk.':
    'Les utilisateurs peuvent recevoir des messages et des fichiers de n’importe quelle organisation externe, ce que les attaquants utilisent pour diffuser de l’hameçonnage et se faire passer pour le support informatique.',
  'Review external access and federation settings and the list of allowed domains.':
    'Examinez les paramètres d’accès externe et de fédération et la liste des domaines autorisés.',
  'Online meetings joinable without control': 'Réunions en ligne accessibles sans contrôle',
  'Meetings have no lobby, passcode or host control, so uninvited people can join, listen or disrupt confidential discussions.':
    'Les réunions n’ont ni salle d’attente, ni code d’accès, ni contrôle par l’organisateur : des personnes non invitées peuvent rejoindre, écouter ou perturber des échanges confidentiels.',
  'Check default meeting settings for lobby, passcodes, recording and who can present.':
    'Vérifiez les paramètres de réunion par défaut : salle d’attente, codes d’accès, enregistrement et droits de présentation.',
  'Office macros from the internet allowed': 'Macros Office provenant d’internet autorisées',
  'Documents downloaded or received by email can run macros, still a common way to deliver malware.':
    'Les documents téléchargés ou reçus par courriel peuvent exécuter des macros, voie toujours courante de diffusion de logiciels malveillants.',
  'Review the macro settings applied by policy, especially for files marked as coming from the internet.':
    'Examinez les paramètres de macros appliqués par stratégie, en particulier pour les fichiers marqués comme provenant d’internet.',
  'Browser extensions installed freely': 'Extensions de navigateur installées librement',
  'Users can add any browser extension, some of which read all visited pages, steal session cookies or are taken over by malicious owners.':
    'Les utilisateurs peuvent ajouter n’importe quelle extension, dont certaines lisent toutes les pages visitées, volent les cookies de session ou passent aux mains de propriétaires malveillants.',
  'Inventory installed extensions and check whether an allow list is enforced by policy.':
    'Inventoriez les extensions installées et vérifiez si une liste d’autorisation est imposée par stratégie.',
  'Browsers and readers not updated automatically': 'Navigateurs et lecteurs non mis à jour automatiquement',
  'Browsers and document readers lag behind the current version, although they process untrusted content all day and are a favourite exploit target.':
    'Navigateurs et lecteurs de documents sont en retard sur la version courante, alors qu’ils traitent toute la journée des contenus non fiables et sont une cible d’exploitation privilégiée.',
  'Report browser and reader versions across endpoints and the share running an outdated release.':
    'Extrayez les versions des navigateurs et lecteurs sur les postes et la proportion utilisant une version obsolète.',
  'Business passwords saved in the browser': 'Mots de passe professionnels enregistrés dans le navigateur',
  'Users store work credentials in the browser password store, which information-stealing malware harvests in seconds.':
    'Les utilisateurs enregistrent leurs identifiants professionnels dans le gestionnaire de mots de passe du navigateur, que les logiciels voleurs d’informations récupèrent en quelques secondes.',
  'Check the browser policy for the password manager and whether an approved password manager is provided.':
    'Vérifiez la stratégie du navigateur concernant l’enregistrement des mots de passe et si un gestionnaire de mots de passe approuvé est fourni.',
  'Mobile devices not managed': 'Terminaux mobiles non gérés',
  'Phones and tablets access company mail and files without device management, so lock rules, encryption and remote wipe cannot be enforced.':
    'Téléphones et tablettes accèdent aux courriels et fichiers de l’entreprise sans gestion des terminaux : règles de verrouillage, chiffrement et effacement à distance ne peuvent pas être imposés.',
  'Compare mobile devices synchronising company data with those enrolled in device management.':
    'Comparez les terminaux mobiles qui synchronisent des données de l’entreprise avec ceux enrôlés dans la gestion des terminaux.',
  'Rooted, jailbroken or outdated mobile devices accepted':
    'Terminaux mobiles rootés, jailbreakés ou obsolètes acceptés',
  'Devices with removed platform protections or old system versions can still reach company data.':
    'Des appareils dont les protections de la plateforme ont été retirées ou dont la version du système est ancienne peuvent toujours accéder aux données de l’entreprise.',
  'Check whether access policies block rooted, jailbroken and outdated devices.':
    'Vérifiez si les politiques d’accès bloquent les appareils rootés, jailbreakés et obsolètes.',
  'Apps installed from outside official stores': 'Applications installées hors des magasins officiels',
  'Users can install applications from unknown sources, which is the main route for mobile malware and spyware.':
    'Les utilisateurs peuvent installer des applications de sources inconnues, principale voie d’entrée des logiciels malveillants et logiciels espions mobiles.',
  'Check device policies for installation from unknown sources and review installed apps on managed devices.':
    'Vérifiez les politiques des appareils concernant les sources inconnues et examinez les applications installées sur les appareils gérés.',
  'Database reachable from the internet or user network':
    'Base de données accessible depuis internet ou le réseau utilisateurs',
  'The database port is open beyond the application servers that need it; some products also accept connections without authentication by default.':
    'Le port de la base de données est ouvert au-delà des serveurs d’application qui en ont besoin ; certains produits acceptent même par défaut des connexions sans authentification.',
  'Scan for database ports from the internet and user subnets and verify authentication is required.':
    'Recherchez les ports de bases de données accessibles depuis internet et les sous-réseaux utilisateurs et vérifiez qu’une authentification est exigée.',
  'Application connects to the database as administrator':
    'Application connectée à la base de données en tant qu’administrateur',
  'The application account has full database administrator rights, so an injection flaw or stolen connection string gives control of all data.':
    'Le compte applicatif dispose de tous les droits d’administrateur de la base : une faille d’injection ou une chaîne de connexion volée donne le contrôle de toutes les données.',
  'Check the rights of the accounts used by applications to connect to the database.':
    'Vérifiez les droits des comptes utilisés par les applications pour se connecter à la base de données.',
  'Database access not audited': 'Accès à la base de données non audités',
  'Reads and changes made by administrators and privileged users on sensitive tables are not recorded.':
    'Les lectures et modifications effectuées par les administrateurs et utilisateurs à privilèges sur les tables sensibles ne sont pas enregistrées.',
  'Check which database audit settings are enabled and where audit records are sent.':
    'Vérifiez quels paramètres d’audit de la base sont activés et où sont envoyés les enregistrements d’audit.',
  'Dangerous database features enabled': 'Fonctions dangereuses de la base de données activées',
  'Features that run operating system commands or reach external resources from the database remain enabled, turning database access into server access.':
    'Des fonctions qui exécutent des commandes système ou atteignent des ressources externes depuis la base restent activées, transformant un accès à la base en accès au serveur.',
  'Review enabled extended procedures, external scripts and linked servers against the hardening baseline.':
    'Comparez les procédures étendues, scripts externes et serveurs liés activés avec la configuration de référence durcie.',
  'Verbose errors, directory listing or default pages':
    'Erreurs détaillées, listage des répertoires ou pages par défaut',
  'The web server reveals versions, stack traces, file listings or sample applications, which help attackers find and exploit weaknesses.':
    'Le serveur web révèle versions, traces d’exécution, listes de fichiers ou applications d’exemple, ce qui aide les attaquants à trouver et exploiter des faiblesses.',
  'Browse the site for error pages, directory listings, default and sample pages and version headers.':
    'Parcourez le site à la recherche de pages d’erreur, de listages de répertoires, de pages par défaut ou d’exemple et d’en-têtes de version.',
  'Application server management console reachable':
    'Console de gestion du serveur d’applications accessible',
  'Manager or administration consoles of the application server are reachable with weak or default credentials and allow deploying code.':
    'Les consoles de gestion ou d’administration du serveur d’applications sont accessibles avec des identifiants faibles ou par défaut et permettent de déployer du code.',
  'Check whether management consoles are deployed, where they are reachable from and how they are authenticated.':
    'Vérifiez si des consoles de gestion sont déployées, d’où elles sont accessibles et comment elles sont authentifiées.',
  'Public web applications without filtering': 'Applications web publiques sans filtrage',
  'Internet-facing applications receive traffic directly, with no web application firewall to block common attacks or virtual-patch new flaws.':
    'Les applications exposées sur internet reçoivent le trafic directement, sans pare-feu applicatif web pour bloquer les attaques courantes ou corriger virtuellement les nouvelles failles.',
  'Check whether public applications sit behind a web application firewall in blocking mode.':
    'Vérifiez si les applications publiques sont placées derrière un pare-feu applicatif web en mode blocage.',
  'Logging library resolving remote lookups':
    'Bibliothèque de journalisation résolvant des recherches distantes',
  'Vulnerable versions of the logging library interpret attacker-controlled text as instructions to load remote code, which leads to remote takeover.':
    'Les versions vulnérables de la bibliothèque de journalisation interprètent un texte contrôlé par l’attaquant comme une instruction de charger du code distant, ce qui mène à la prise de contrôle à distance.',
  'Scan applications and appliances for the library and its version, including copies nested inside archives.':
    'Analysez applications et équipements pour repérer la bibliothèque et sa version, y compris les copies imbriquées dans des archives.',
  'Unsafe deserialization of untrusted data': 'Désérialisation non sécurisée de données non fiables',
  'The application rebuilds objects from data supplied by users, which can be crafted to run code on the server.':
    'L’application reconstruit des objets à partir de données fournies par les utilisateurs, qui peuvent être forgées pour exécuter du code sur le serveur.',
  'Review code and security test results for deserialization of external input.':
    'Examinez le code et les résultats des tests de sécurité à la recherche de désérialisation d’entrées externes.',
  'Dependencies pulled from public registries without verification':
    'Dépendances récupérées sur des registres publics sans vérification',
  'Builds fetch the latest package versions from public registries without pinning or integrity checks, exposing them to malicious or typo-squatted packages.':
    'Les compilations récupèrent les dernières versions des paquets sur des registres publics sans épinglage ni contrôle d’intégrité, ce qui les expose à des paquets malveillants ou au typosquatting.',
  'Check lock files, internal package mirrors and integrity verification in build pipelines.':
    'Vérifiez les fichiers de verrouillage, les miroirs internes de paquets et le contrôle d’intégrité dans les chaînes de compilation.',
  'Cryptographic library embedded without an update path':
    'Bibliothèque cryptographique embarquée sans possibilité de mise à jour',
  'Products and appliances ship their own copy of a cryptographic library, which is often forgotten when a flaw in that library is announced.':
    'Des produits et équipements embarquent leur propre copie d’une bibliothèque cryptographique, souvent oubliée lorsqu’une faille de cette bibliothèque est annoncée.',
  'Use the software bill of materials or vendor advisories to find products embedding the library and their versions.':
    'Utilisez la nomenclature logicielle ou les avis des éditeurs pour trouver les produits qui embarquent la bibliothèque et leurs versions.',
  'Hypervisor management on the user network': 'Administration de l’hyperviseur sur le réseau utilisateurs',
  'Hypervisor hosts and their management server are reachable from user and server networks, so ransomware operators can encrypt all virtual machines at once.':
    'Les hôtes de virtualisation et leur serveur de gestion sont accessibles depuis les réseaux utilisateurs et serveurs : les opérateurs de rançongiciels peuvent chiffrer toutes les machines virtuelles d’un coup.',
  'Test whether hypervisor management interfaces can be reached from user and ordinary server subnets.':
    'Testez si les interfaces de gestion des hyperviseurs sont accessibles depuis les sous-réseaux utilisateurs et serveurs ordinaires.',
  'Hypervisor administration tied to the production directory':
    'Administration de l’hyperviseur liée à l’annuaire de production',
  'Hypervisor access is granted through the production directory, so a domain compromise immediately gives control of the virtual infrastructure.':
    'L’accès aux hyperviseurs est accordé via l’annuaire de production : une compromission du domaine donne immédiatement le contrôle de l’infrastructure virtuelle.',
  'Review identity sources and administrator groups configured on hypervisors and their management server.':
    'Examinez les sources d’identité et les groupes d’administrateurs configurés sur les hyperviseurs et leur serveur de gestion.',
  'Unneeded hypervisor services enabled': 'Services inutiles activés sur l’hyperviseur',
  'Services such as shell access or legacy discovery protocols are left enabled on hypervisor hosts, and have been used in mass ransomware campaigns.':
    'Des services comme l’accès shell ou d’anciens protocoles de découverte restent activés sur les hôtes de virtualisation et ont servi à des campagnes massives de rançongiciels.',
  'Review enabled services and lockdown mode on each host against the hardening guide.':
    'Examinez les services activés et le mode verrouillage de chaque hôte au regard du guide de durcissement.',
  'Virtual machine snapshots used as backups':
    'Instantanés de machines virtuelles utilisés comme sauvegardes',
  'Snapshots stored on the same datastore are treated as backups, but they disappear with the host or datastore and degrade performance.':
    'Des instantanés stockés sur le même espace de stockage sont considérés comme des sauvegardes, mais ils disparaissent avec l’hôte ou le stockage et dégradent les performances.',
  'List long-lived snapshots and check that real backups exist on separate storage.':
    'Listez les instantanés anciens et vérifiez que de véritables sauvegardes existent sur un stockage distinct.',
  'Containers running as root or privileged': 'Conteneurs exécutés en root ou en mode privilégié',
  'Containers run with root user, privileged mode or host mounts, so a compromised container can take over its host.':
    'Les conteneurs tournent avec l’utilisateur root, en mode privilégié ou avec des montages de l’hôte : un conteneur compromis peut prendre le contrôle de son hôte.',
  'Review pod and container security settings and admission policies for root, privileged and host access.':
    'Examinez les paramètres de sécurité des pods et conteneurs et les politiques d’admission concernant root, le mode privilégié et l’accès à l’hôte.',
  'Cluster API or dashboard exposed': 'API ou tableau de bord du cluster exposé',
  'The orchestration API, dashboard or container daemon socket is reachable from the internet or without strong authentication, giving full cluster control.':
    'L’API d’orchestration, le tableau de bord ou le socket du démon de conteneurs est accessible depuis internet ou sans authentification forte, donnant le contrôle total du cluster.',
  'Check the network exposure and authentication of the cluster API, dashboards and daemon sockets.':
    'Vérifiez l’exposition réseau et l’authentification de l’API du cluster, des tableaux de bord et des sockets des démons.',
  'Container images not scanned or from unknown sources':
    'Images de conteneurs non analysées ou de provenance inconnue',
  'Images are pulled from public registries and deployed without vulnerability scanning or signature checks.':
    'Les images sont récupérées sur des registres publics et déployées sans analyse de vulnérabilités ni vérification de signature.',
  'Check the registries allowed in the cluster and whether images are scanned and signed before deployment.':
    'Vérifiez les registres autorisés dans le cluster et si les images sont analysées et signées avant déploiement.',
  'No network policies between workloads': 'Aucune politique réseau entre les charges de travail',
  'All pods can talk to each other and to the cluster control plane, so one compromised workload can reach every service.':
    'Tous les pods peuvent communiquer entre eux et avec le plan de contrôle du cluster : une charge de travail compromise peut atteindre tous les services.',
  'List namespaces without network policies and test traffic between unrelated workloads.':
    'Listez les espaces de noms sans politique réseau et testez le trafic entre charges de travail sans lien.',
  'Internet-facing security appliance frequently targeted':
    'Équipement de sécurité exposé sur internet et fréquemment ciblé',
  'Firewalls, VPN gateways and remote access appliances sit on the internet edge and are a favourite target of mass exploitation, often within hours of a flaw being disclosed.':
    'Pare-feu, passerelles VPN et équipements d’accès à distance sont en bordure d’internet et constituent une cible favorite d’exploitation de masse, souvent quelques heures après la divulgation d’une faille.',
  'Check the appliance version against vendor advisories, the delay to apply emergency fixes and whether integrity checks are run after each alert.':
    'Comparez la version de l’équipement avec les avis de l’éditeur, vérifiez le délai d’application des correctifs d’urgence et la réalisation de contrôles d’intégrité après chaque alerte.',
  'Firewall rule base too permissive and never reviewed':
    'Règles de pare-feu trop permissives et jamais revues',
  'Broad "any" rules, temporary openings and rules for retired systems accumulate, creating paths nobody intended.':
    'Règles larges « any », ouvertures temporaires et règles pour des systèmes retirés s’accumulent et créent des chemins que personne n’a voulus.',
  'Review the rule base for any-to-any rules, unused rules and rules without an owner or expiry.':
    'Examinez la base de règles à la recherche de règles any-to-any, de règles inutilisées et de règles sans responsable ni date d’expiration.',
  'Single firewall without high availability': 'Pare-feu unique sans haute disponibilité',
  'All traffic passes through one appliance, so a failure, bad update or attack on it cuts connectivity.':
    'Tout le trafic passe par un seul équipement : une panne, une mise à jour ratée ou une attaque sur celui-ci coupe la connectivité.',
  'Check the firewall cluster configuration and the last failover test.':
    'Vérifiez la configuration en grappe du pare-feu et le dernier test de bascule.',
  'Legacy switch provisioning feature left enabled':
    'Ancienne fonction de provisionnement des commutateurs laissée active',
  'A zero-touch provisioning feature accepts unauthenticated configuration commands and has been abused to rewrite switch configurations.':
    'Une fonction de provisionnement automatique accepte des commandes de configuration non authentifiées et a été détournée pour réécrire la configuration de commutateurs.',
  'Check whether the provisioning feature is disabled on every switch.':
    'Vérifiez que la fonction de provisionnement est désactivée sur chaque commutateur.',
  'Router management service reachable from the internet':
    'Service de gestion du routeur accessible depuis internet',
  'Proprietary management and web services of small routers stay open on the internet and have been exploited to build botnets.':
    'Les services de gestion propriétaires et web des petits routeurs restent ouverts sur internet et ont été exploités pour constituer des réseaux de machines zombies (botnets).',
  'Scan the public address of each router for management services and check the allowed source addresses.':
    'Scannez l’adresse publique de chaque routeur à la recherche de services de gestion et vérifiez les adresses sources autorisées.',
  'VPN access with password only': 'Accès VPN par mot de passe seul',
  'Remote access accepts a user name and password without a second factor, so stolen or guessed credentials open the internal network.':
    'L’accès à distance accepte un identifiant et un mot de passe sans second facteur : des identifiants volés ou devinés ouvrent le réseau interne.',
  'Check the VPN authentication profile and sign-in logs for connections without a second factor.':
    'Vérifiez le profil d’authentification du VPN et les journaux de connexion à la recherche de connexions sans second facteur.',
  'Remote desktop exposed directly to the internet': 'Bureau à distance exposé directement sur internet',
  'Remote desktop services are published without a gateway or VPN, a leading entry point for ransomware through password guessing.':
    'Les services de bureau à distance sont publiés sans passerelle ni VPN, l’une des principales portes d’entrée des rançongiciels par devinette de mots de passe.',
  'Scan public addresses for remote desktop ports and review failed logon events.':
    'Scannez les adresses publiques à la recherche de ports de bureau à distance et examinez les échecs d’ouverture de session.',
  'Remote support tools installed without control': 'Outils de support à distance installés sans contrôle',
  'Remote control tools are installed by users or suppliers with personal accounts, offering a hidden access path that attackers also use.':
    'Des outils de prise de main à distance sont installés par des utilisateurs ou des fournisseurs avec des comptes personnels, offrant une voie d’accès cachée que les attaquants utilisent aussi.',
  'Inventory remote control software on endpoints and check which accounts and policies govern it.':
    'Inventoriez les logiciels de prise de main à distance sur les postes et vérifiez quels comptes et politiques les encadrent.',
  'VPN users get full network access': 'Les utilisateurs VPN accèdent à tout le réseau',
  'Once connected, every VPN user can reach the entire internal network instead of only the applications they need.':
    'Une fois connecté, chaque utilisateur VPN peut atteindre l’ensemble du réseau interne au lieu des seules applications dont il a besoin.',
  'Review VPN access policies and test what a standard VPN user can reach.':
    'Examinez les politiques d’accès VPN et testez ce qu’un utilisateur VPN standard peut atteindre.',
  'NAS published on the internet': 'NAS publié sur internet',
  'Network storage is reachable from the internet for convenience, and such devices are regularly hit by ransomware campaigns that encrypt them directly.':
    'Le stockage réseau est accessible depuis internet par commodité ; ces équipements sont régulièrement visés par des campagnes de rançongiciels qui les chiffrent directement.',
  'Check router port forwarding, vendor relay services and the NAS firewall settings.':
    'Vérifiez les redirections de ports du routeur, les services de relais de l’éditeur et les paramètres de pare-feu du NAS.',
  'No protected snapshots on file storage': 'Aucun instantané protégé sur le stockage de fichiers',
  'File shares have no read-only or locked snapshots, so encrypted or deleted files cannot be recovered quickly.':
    'Les partages de fichiers n’ont pas d’instantanés en lecture seule ou verrouillés : les fichiers chiffrés ou supprimés ne peuvent pas être récupérés rapidement.',
  'Check snapshot schedules and whether snapshots can be deleted by ordinary administrators.':
    'Vérifiez la planification des instantanés et s’ils peuvent être supprimés par des administrateurs ordinaires.',
  'File shares open to everyone': 'Partages de fichiers ouverts à tous',
  'Network shares grant read or write access to all users, so sensitive files are visible widely and ransomware can encrypt them from any infected workstation.':
    'Des partages réseau accordent la lecture ou l’écriture à tous les utilisateurs : les fichiers sensibles sont largement visibles et un rançongiciel peut les chiffrer depuis n’importe quel poste infecté.',
  'Report shares and folders granting access to all users or authenticated users.':
    'Extrayez les partages et dossiers accordant l’accès à tous les utilisateurs ou aux utilisateurs authentifiés.',
  'Conflicting roles in the business application': 'Rôles incompatibles dans l’application métier',
  'Users combine roles such as creating suppliers and approving payments, so they could commit and conceal fraud.':
    'Des utilisateurs cumulent des rôles comme la création de fournisseurs et l’approbation des paiements : ils pourraient commettre et dissimuler une fraude.',
  'Run a segregation of duties analysis on application roles and list users with conflicts.':
    'Réalisez une analyse de séparation des tâches sur les rôles applicatifs et listez les utilisateurs en conflit.',
  'Standard technical accounts of the ERP left with known passwords':
    'Comptes techniques standard de l’ERP laissés avec des mots de passe connus',
  'Built-in technical and emergency accounts of the ERP keep default or widely known passwords or are not locked.':
    'Les comptes techniques et d’urgence intégrés à l’ERP conservent des mots de passe par défaut ou largement connus, ou ne sont pas verrouillés.',
  'Check the status and password state of the standard technical accounts in every client and instance.':
    'Vérifiez l’état et le mot de passe des comptes techniques standard dans chaque mandant et chaque instance.',
  'Direct changes allowed in production': 'Modifications directes autorisées en production',
  'Debugging, table edits or code changes are possible directly in the production system, bypassing application controls and audit trails.':
    'Le débogage, la modification de tables ou de code sont possibles directement dans le système de production, en contournant les contrôles applicatifs et les pistes d’audit.',
  'Review who holds debug and direct table maintenance rights in production and whether their use is logged.':
    'Examinez qui détient les droits de débogage et de maintenance directe des tables en production et si leur usage est journalisé.',
  'Business application patches postponed for stability':
    'Correctifs de l’application métier reportés par souci de stabilité',
  'Security notes for the business application are deferred because of testing effort and change freezes, leaving critical flaws open for long periods.':
    'Les notes de sécurité de l’application métier sont reportées à cause de l’effort de test et des gels de changements, laissant des failles critiques ouvertes longtemps.',
  'Compare applied security notes with those published by the vendor over the last year.':
    'Comparez les notes de sécurité appliquées avec celles publiées par l’éditeur au cours de la dernière année.',
  'Public portal exposing records to anonymous users':
    'Portail public exposant des enregistrements à des utilisateurs anonymes',
  'Public sites, portals or knowledge bases built on the SaaS platform let unauthenticated visitors query internal records through misconfigured sharing.':
    'Des sites, portails ou bases de connaissances publics construits sur la plateforme SaaS permettent à des visiteurs non authentifiés d’interroger des enregistrements internes à cause d’un partage mal configuré.',
  'Review guest user and public access settings and test what an anonymous visitor can retrieve.':
    'Examinez les paramètres d’accès invité et public et testez ce qu’un visiteur anonyme peut récupérer.',
  'Integration tokens with broad, permanent access': 'Jetons d’intégration aux accès larges et permanents',
  'Connected applications and integrations use tokens with wide scopes and no expiry, so a breach at the integration partner exposes the tenant.':
    'Applications connectées et intégrations utilisent des jetons aux portées larges et sans expiration : une compromission chez le partenaire d’intégration expose le tenant.',
  'List connected applications, their scopes and token lifetimes, and remove unused ones.':
    'Listez les applications connectées, leurs portées et la durée de vie de leurs jetons, et supprimez celles qui ne servent plus.',
  'Vulnerable or abandoned plugins and themes': 'Extensions et thèmes vulnérables ou abandonnés',
  'Websites rely on many third-party extensions, some unmaintained, which are the main source of website compromises.':
    'Les sites web reposent sur de nombreuses extensions tierces, dont certaines ne sont plus maintenues, principale source de compromission des sites.',
  'List installed plugins and themes with versions, last update date and known vulnerabilities.':
    'Listez les extensions et thèmes installés avec leur version, leur date de dernière mise à jour et leurs vulnérabilités connues.',
  'Website administration open to brute force': 'Administration du site web exposée à la force brute',
  'The administration login page is public, with no rate limiting or second factor, and is constantly targeted by automated password attacks.':
    'La page de connexion d’administration est publique, sans limitation des tentatives ni second facteur, et subit en permanence des attaques automatisées sur les mots de passe.',
  'Check access restrictions, login rate limits and MFA on the administration page and related remote APIs.':
    'Vérifiez les restrictions d’accès, la limitation des tentatives de connexion et la MFA sur la page d’administration et les API distantes associées.',
  'Web content directories writable by the server': 'Répertoires du site web modifiables par le serveur',
  'The web server can write to its own code directories and accepts uploads of executable files, so a single flaw lets attackers plant a web shell.':
    'Le serveur web peut écrire dans ses propres répertoires de code et accepte le téléversement de fichiers exécutables : une seule faille permet à un attaquant d’y déposer un web shell.',
  'Check file permissions on code directories and the file types accepted by upload features.':
    'Vérifiez les permissions des répertoires de code et les types de fichiers acceptés par les fonctions de téléversement.',
  'Build pipelines with excessive privileges': 'Chaînes de compilation aux privilèges excessifs',
  'Build servers and runners hold production credentials and broad rights, so a malicious change or compromised job can deploy anything anywhere.':
    'Les serveurs et agents de compilation détiennent des identifiants de production et des droits étendus : une modification malveillante ou un job compromis peut tout déployer n’importe où.',
  'Review the secrets and permissions available to pipelines and runners and who can modify pipeline definitions.':
    'Examinez les secrets et permissions accessibles aux chaînes et aux agents, et qui peut modifier la définition des chaînes.',
  'Code merged without review or branch protection': 'Code fusionné sans revue ni protection des branches',
  'Developers can push directly to main branches and release without a second reviewer, so errors and malicious changes reach production.':
    'Les développeurs peuvent pousser directement sur les branches principales et livrer sans second relecteur : erreurs et modifications malveillantes atteignent la production.',
  'Check branch protection rules and required reviews on the main repositories.':
    'Vérifiez les règles de protection des branches et les revues obligatoires sur les dépôts principaux.',
  'Self-hosted development and wiki servers exposed to the internet':
    'Serveurs de développement et de wiki auto-hébergés exposés sur internet',
  'Self-hosted ticketing, wiki and code platforms are published on the internet and patched late, although they hold sensitive data and have suffered critical remote flaws.':
    'Les plateformes de tickets, de wiki et de code auto-hébergées sont publiées sur internet et corrigées tardivement, alors qu’elles contiennent des données sensibles et ont subi des failles critiques exploitables à distance.',
  'Check internet exposure and patch level of self-hosted development and wiki servers.':
    'Vérifiez l’exposition sur internet et le niveau de correctifs des serveurs de développement et de wiki auto-hébergés.',
  'Internal code or projects visible publicly': 'Code ou projets internes visibles publiquement',
  'Repositories, projects or snippets are set to public by mistake, exposing code, internal documentation and embedded secrets.':
    'Des dépôts, projets ou extraits sont rendus publics par erreur, exposant le code, la documentation interne et les secrets qu’ils contiennent.',
  'List repositories and projects with public visibility and confirm each is intended.':
    'Listez les dépôts et projets à visibilité publique et confirmez que chacun est voulu.',
  'No separation between IT and OT networks': 'Aucune séparation entre réseaux IT et OT',
  'Industrial controllers and supervision systems share networks with office IT, so office malware can reach and stop production.':
    'Automates et systèmes de supervision partagent les réseaux de l’informatique de gestion : un logiciel malveillant bureautique peut les atteindre et arrêter la production.',
  'Map connections between office and industrial networks and verify a filtering zone exists between them.':
    'Cartographiez les connexions entre réseaux de gestion et industriels et vérifiez qu’une zone de filtrage existe entre eux.',
  'Industrial protocols without authentication': 'Protocoles industriels sans authentification',
  'Controllers accept read and write commands from any host on the network, and passwords protecting program changes are default or absent.':
    'Les automates acceptent des commandes de lecture et d’écriture de n’importe quel hôte du réseau, et les mots de passe protégeant les modifications de programme sont par défaut ou absents.',
  'Check controller protection levels and passwords and which hosts can send write commands.':
    'Vérifiez les niveaux de protection et mots de passe des automates et quels hôtes peuvent envoyer des commandes d’écriture.',
  'Supervision stations on unsupported operating systems':
    'Postes de supervision sous systèmes d’exploitation non supportés',
  'HMI and engineering workstations run old operating systems that cannot be patched because of vendor certification constraints.':
    'Les postes IHM et d’ingénierie fonctionnent sous d’anciens systèmes d’exploitation impossibles à corriger en raison des contraintes de certification du fournisseur.',
  'Inventory operating system versions of HMI, historian and engineering stations and the compensating measures in place.':
    'Inventoriez les versions de système d’exploitation des postes IHM, historiens et d’ingénierie et les mesures compensatoires en place.',
  'Controller program changes not controlled': 'Modifications des programmes d’automates non maîtrisées',
  'Controller logic can be changed without approval, version control or a backup of the previous program, so errors or tampering are hard to detect and reverse.':
    'La logique des automates peut être modifiée sans approbation, gestion de versions ni sauvegarde du programme précédent : erreurs ou sabotages sont difficiles à détecter et à annuler.',
  'Check how controller programs are versioned, approved and backed up, and compare running logic with the reference.':
    'Vérifiez comment les programmes d’automates sont versionnés, approuvés et sauvegardés, et comparez la logique en service avec la référence.',
  'Connected device without security updates': 'Objet connecté sans mises à jour de sécurité',
  'The manufacturer provides few or no updates, or devices are never updated, so known flaws stay open for the whole device life.':
    'Le fabricant fournit peu ou pas de mises à jour, ou les appareils ne sont jamais mis à jour : les failles connues restent ouvertes pendant toute la vie de l’appareil.',
  'Check the manufacturer support policy and the firmware version of each device.':
    'Vérifiez la politique de support du fabricant et la version du micrologiciel de chaque appareil.',
  'Devices calling home to the manufacturer cloud': 'Appareils communiquant avec le cloud du fabricant',
  'Devices connect to manufacturer cloud services by default, sending data abroad and creating an uncontrolled path into the network.':
    'Les appareils se connectent par défaut aux services cloud du fabricant, envoient des données à l’étranger et créent une voie d’accès non maîtrisée vers le réseau.',
  'Review outbound traffic from devices and disable cloud features not needed.':
    'Examinez le trafic sortant des appareils et désactivez les fonctions cloud inutiles.',
  'Print and scan data kept on the device':
    'Données d’impression et de numérisation conservées sur l’appareil',
  'Multifunction devices keep copies of printed and scanned documents on internal storage, and printouts wait uncollected in the tray.':
    'Les multifonctions conservent des copies des documents imprimés et numérisés sur leur stockage interne, et les impressions attendent dans le bac sans être récupérées.',
  'Check internal storage encryption, automatic job deletion and secure release of print jobs.':
    'Vérifiez le chiffrement du stockage interne, la suppression automatique des travaux et la libération sécurisée des impressions.',
  'Service credentials stored in the printer': 'Identifiants de service stockés dans l’imprimante',
  'Scan-to-email and scan-to-folder accounts are stored in the device with broad rights and can be read back by anyone reaching its admin page.':
    'Les comptes de numérisation vers courriel ou vers dossier sont stockés dans l’appareil avec des droits étendus et peuvent être relus par quiconque atteint sa page d’administration.',
  'Review accounts configured on multifunction devices and their rights in the directory and mail system.':
    'Examinez les comptes configurés sur les multifonctions et leurs droits dans l’annuaire et la messagerie.',
};
