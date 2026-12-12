# ViaWrist

App web perso et gratuite pour exploiter le bracelet **Bionny 4.0** sur iPhone, sans l'appli officielle. Le nom de l'app est **ViaWrist** ; « Bionny » ne désigne que le bracelet. UI et commentaires en **français**, tutoiement, jamais de tiret cadratin dans les textes affichés.

Exigence centrale : **des vraies données, rien d'inventé**. Sans mesure, on affiche « – » ; chaque calcul est expliqué dans Réglages → « D'où viennent les chiffres » ; ce qui n'est pas fiable n'est pas affiché (calories).

En ligne : https://vdelbreu.github.io/Bionny-live/ (dépôt `vdelbreu/Bionny-live`, GitHub Pages sur `main`). Toujours demander avant de pousser.

## Les 5 onglets (pensés pour un non-médecin : un chiffre, une phrase qui l'explique, une action)

1. **Aujourd'hui** (`#jour`) : bandeau direct (états `absent`, `deconnecte`, `connexion`, `synchro`, `connecte`, `mesure`, `direct`, `demo` sur `#carteDirect[data-etat]`) : connecté et sur l'app, ton pouls en direct bat (chiffre, cœur, tracé de 2 min), 10 min au plus à chaque ouverture (`DIRECT_MAX_MS`), puis `connecte` (« Pouls en direct en pause », bouton « Voir mon pouls » `#btnDirect`, dernier pouls relevé), puis une tuile « Ta forme » et 6 tuiles de chiffres (sommeil, au lit ce soir, pas, effort, cœur au repos, oxygène) : un chiffre et deux mots chacune. Toucher une tuile ouvre sa fiche (`<dialog id="fiche">`, feuille en bas d'écran) avec l'explication et l'action (lever du jour visé, sport déclaré). Demande de l'utilisateur : pas de texte en première vue, le détail seulement au toucher.
2. **Données** (`#donnees`, lien direct `#donnees/coeur/2026-10-12`) : Sommeil, Activité, Cœur, Oxygène (+ Variabilité et Stress seulement s'ils passent `fiabilite()`). Détail du jour, tendance 7/30/90 j, calendrier.
3. **Détente** (`#detente`) : respiration guidée (`EXOS` dans live.js : cohérence cardiaque, soupir physiologique, 4-7-8, carrée ; phases [consigne, secondes, volume visé]), durée 1/3/5/10 min, pouls en direct pendant l'exercice et bilan début/fin.
4. **Réveil** (`#reveil`) : heures de lever par jour de la semaine, réveil vibreur, rappel du coucher, rappels, test du vibreur, appels et messages (désactivé de base, explication).
5. **Réglages** (`#reglages`) : prénom, âge, objectifs (sommeil, pas), bracelet, Apple Santé, sauvegarde ; le reste dans « Avancé » (FC max mesurée, contrôles de fiabilité, méthodes, démo, exemple, journal Bluetooth, effacer).

Pas d'entraînement en direct : le bracelet n'est pas porté au sport. Ses séances se déclarent (« J'ai fait du sport » : durée + tranquille/soutenu) et comptent dans les minutes d'effort (`seanceDeclaree`, soutenu = intense, compte double).

## Le bracelet : protocole Colmi (app QRing)

Le Bionny 4.0 expose `1800`, `1801`, `180A`, `FEE7`, `6e40fff0-…`, `de5bf728-…`. Pas de profil cardio standard `180D`, et l'app Bionny n'écrit pas dans Apple Santé. Les deux derniers services sont ceux des bagues **Colmi** ; protocole décodé par [colmi_r02_client](https://github.com/tahnok/colmi_r02_client) et Gadgetbridge (`devices/colmi/ColmiR0xConstants.java`, `ColmiR0xPacketHandler.java`, `service/devices/colmi/ColmiR0xDeviceSupport.java`).

| Canal | UUID |
|---|---|
| Service V1 | `6e40fff0-b5a3-f393-e0a9-e50e24dcca9e` |
| Écriture V1 | `6e400002-…`, paquets de 16 octets : cmd, 14 octets, somme & 0xff |
| Notifications V1 | `6e400003-…` |
| Service V2 | `de5bf728-d711-4e47-af26-65e3012a5dc7` |
| Écriture V2 | `de5bf72a-…`, sans cadre ni somme |
| Notifications V2 | `de5bf729-…`, `[0xbc, type, longueur LE, 2 octets, données]` en plusieurs notifications |

Commandes en lecture, plus la mesure en direct :
- `0x03` batterie → `[1]` niveau, `[2]` en charge ; aussi notification `0x73 0x0c`.
- `0x73 0x12` activité du jour en direct : pas `[2..4]`, distance `[8..10]` en big-endian 24 bits.
- Pouls en direct (`0x69` seulement) : sur Aujourd'hui quand l'app est ouverte et connectée, 10 min au plus par ouverture (relance au bouton ou au retour sur l'app), arrêté dès qu'on quitte l'app ou que l'écran se verrouille ; sans limite pendant un exercice de Détente. `0x69 [1,1]` démarrer, `[1,3]` continuer (toutes les 15 s), `0x6a [1,0,0]` arrêter. Réponse `[2]` erreur (1 = mal porté, 2 = pas encore), `[3]` bpm. Pas de R-R. Écran gardé allumé pendant un exercice seulement.
- `0x1e` (« pouls en continu » de Gadgetbridge) : **jamais allumé**. Ce bracelet n'y répond que par `[1e 00]` (journal du 11/12, au poignet) et, resté allumé, il cesse d'enregistrer le pouls (incidents ci-dessous). `0x1e [02]` (arrêt) est envoyé à chaque connexion au cas où il serait resté dans ce mode.
- `0x15 + uint32 LE` FC d'une journée, un relevé toutes les 5 min ; heure murale locale encodée comme de l'UTC (`secondesMurales`).
- `0x43 [jours avant, 0x0f, 0, 0x5f, 1]` activité par quart d'heure : date BCD, calories `[7..8]` (×10 si en-tête `0xf0` `[3] == 1`, unité non documentée : stockées, jamais affichées), pas `[9..10]`, distance m `[11..12]`.
- `0x39 [jours avant]` variabilité, `0x37 [0]` stress du jour : une valeur par demi-heure (12 puis 13 par paquet).
- V2 `bc 27 01 00 ff 00 ff` sommeil : `[6]` nb de jours, puis `[jours avant, taille, début LE, fin LE, (stade, minutes)…]`, stades 2 léger, 3 profond, 4 paradoxal, 5 éveil. La nuit est bornée par ce début et cette fin (stade qui déborde coupé, jour aux heures impossibles ignoré) ; une réponse incomplète (`!collecte.fini`) n'est pas lue.
- V2 `bc 2a 01 00 ff 00 ff` oxygène : blocs de 49 octets `[jours avant, (min, max) × 24 h]`.

**Incident du 21-23/10** : après la mise en ligne du pouls en continu (0x1e), le bracelet a cessé ses mesures automatiques (une seule mesure de pouls par jour, plus de pas, plus d'oxygène, aucune nuit enregistrée les 21-22 et 22-23). Cause la plus probable : le mode continu laissé allumé quand l'app passait en arrière-plan. Depuis : le continu s'arrête dès qu'on quitte l'app (`visibilitychange`) et `verifierMesuresAuto()` lit à chaque connexion les réglages pouls `0x16` (`[16 01]` → `[16 01 actif minutes]`, écriture `[16 02 01 05]`), oxygène `0x2c`, stress `0x36`, variabilité `0x38` (`[cmd 02 01]`), rallume ceux qui sont coupés et relit ; état dans Réglages → Bracelet.

**Incidents du 17-19/11 et du 9-11/12** (sauvegarde et journal du 11/12) : les deux fois juste après une synchro au coucher (17/11 22 h 30, 9/12 0 h 24), dernier pouls 5 min après, puis plus aucun pouls ni pas pendant 1 à 2 jours, alors que réglages lus « pouls oui (5 min) ». À l'époque l'app lançait `0x1e` à chaque connexion et gardait l'écran allumé : l'app restée ouverte au coucher le laissait tourner toute la nuit. Pendant le 9-11/12 le bracelet a pourtant mesuré oxygène, variabilité, stress et une « nuit » avec phases, mais avec une horloge en retard d'environ 7 h (la fin de sa « nuit » tombe juste avant la synchro du matin). Après la remise à l'heure, ces jours ne sont plus renvoyés (réponses vides). Depuis : `0x1e` jamais allumé, pouls en direct par `0x69` seulement, 10 min au plus hors exercice, écran jamais gardé allumé hors exercice ; une nuit sans pouls mais avec oxygène ou variabilité s'affiche « pouls pas enregistré » (`nuitNonPortee` → `'sans pouls'`), pas « bracelet pas porté ».

Écritures (à la demande de l'utilisateur, formats du code Gadgetbridge `service/devices/yawell/ring/YawellRingDeviceSupport.java` et `devices/yawell/ring/YawellRingPacketHandler.java`, appareils Yawell/QRing du même protocole ; le bracelet H59 a 10 réveils nommés) :
- `0x01 [aa mm jj hh mi ss]` en BCD, heure locale : mise à l'heure à chaque connexion (`mettreALHeure`), changement d'heure compris.
- `0x50 [0x55, 0xaa]` « trouver l'appareil » : le bracelet vibre (bouton Tester le vibreur).
- Grande trame `bc type longueur(LE) crc16-Modbus(LE) charge` (`paquetGros`, la demande de sommeil suit le même schéma) ; réveils type `0x2c` : lecture `[01]` → `[01, n, (taille, drapeaux, minutes LE, nom UTF-8 ≤ 28 o)…]`, drapeaux bit 7 = actif, bits 0-6 = jours (0 = dimanche) ; écriture `[02, n, …]` remplace toute la liste, accusé `[02]`. Trame longue : d'un bloc si écriture avec réponse, sinon morceaux de 20 octets.
- Réveils qui ne vibrent pas (dit par l'utilisateur le 14/11 ; seul « trouver l'appareil » `0x50` vibre). Format vérifié identique à Gadgetbridge (`YawellRingPacketHandler.encodeAlarmsPayload`, `H59Coordinator` : 10 réveils, nom ≤ 28 o, bit 0 = dimanche, bit 7 = actif, trame `bc 2c` sur `de5bf72a`). Gadgetbridge envoie aussi à la connexion les préférences `0x0a` (format 24 h, unités, profil) : pas fait ici. Le réveil vibreur est désactivé de base (il l'était dans la sauvegarde du 03/11). Bouton « Essayer un réveil dans 3 min » (Réveil, `essayerReveil`, alarme « Essai » retirée 10 min après) ; le journal note l'essai et le détail des réveils relus.
- Réveil « dynamique » (16/11, l'essai vibrait mais une vibration ne réveille pas) : rafale de `RAFALE` = 5 vibrations, une par minute, de 5 min à 1 min avant le prochain réveil (force et durée non réglables). Prochain réveil (`prochainsReveils`) = réveils de l'app Horloge encore à venir (`R.horloge = { t: [instants], recu }`), sinon `leverJours` du prochain matin. Horloge : un site ne peut pas la lire et Bluefy n'a pas de schéma d'URL (rien de documenté) ; le raccourci « ViaWrist Réveils » (alarmes activées → presse-papiers → ouvrir Bluefy, automatisation « Horloge est fermée ») puis un appui sur « Coller mes réveils de l'Horloge » (`collerHorloge`, `navigator.clipboard.readText`, champ de secours `#horlogeTexte`) ; `lireHorloge` prend toutes les heures du texte à leur prochaine occurrence dans les 24 h, active le réveil vibreur. `planSommeil` prend le réveil de l'Horloge du matin visé comme lever (`source: 'horloge'`).
- `js/reveil.js` décide la liste : rafale du prochain réveil, rappel du coucher 30 min avant l'heure conseillée (jour du soir visé), rappels de l'utilisateur, rafales des autres réveils de l'Horloge, puis une vibration 5 min avant le lever les autres jours de `leverJours` ; 10 au plus. Première lecture : les réveils déjà présents (app Bionny) deviennent des rappels. Écrit seulement si la liste diffère, puis relu pour vérifier. Pas de réglage de durée ni de force de vibration dans ce protocole, et pas de notifications d'appel ou de message : sur iPhone c'est iOS qui les envoie (ANCS) une fois le bracelet associé, ce qui le bloque pour ViaWrist ; désactivé de base, la carte explique.

`synchroniser(jours)` produit le même objet que `parseImport` (+ `activite`, `stress`) : tout passe par `fusionner`, puis `nuits` et `journees`. Synchro du bracelet (`parJour`) : le sommeil est remplacé nuit par nuit (chaque période renvoyée, à 2 h près), une nuit que le bracelet ne renvoie plus reste.

## Calculs (tous dans du code pur testé)

- `coach.js` (onglet Coach retiré le 12/12 à la demande de l'utilisateur, avec sa conversation ; restent les calculs d'Aujourd'hui) : `planSommeil` (besoin = objectif + ¼ de la dette nette des 7 nuits, 1 h max, cf. NSF 7 à 9 h à 18-25 ans ; lever = `R.leverJours[jour du matin visé]` (cours variables, réglé par jour de la semaine, la carte Sommeil modifie le jour visé), sinon médiane des réveils ; coucher = lever − besoin − éveils médians dans la nuit − 15 min, jamais calé sur l'habitude ; `avance` ≥ 60 min sur l'endormissement habituel → conseil écrans/lumière ; `tard` + `possible` quand l'heure est passée ; pas de cycles de 90 min, sans base solide), `effort` (OMS/ACSM : relevés ≥ 64 % FC max = modéré, ≥ 77 % = intense ×2, séances déclarées en plus), `conseilJour`, `semaine` (dont décalage du week-end), phrases d'explication selon le cas.
- `sante.js` : `parseImport`, `fusionner`, `analyseNuit` (efficacité seulement avec segments « au lit »), `sansCopies`, `fcRepos`, `resume`, `recuperation` (nuit vs objectif, FC de repos vs 14 nuits, VFC seulement si fiable).
- `sommeil.js` : `nuits`, `nuitAuPouls`, `nuitNonPortee`, `siestesFaites`, `siestesProbables`, d'après le pouls seul (voir Sommeil plus bas).
- `stats.js` : `journees`, `repere` (normale = moyenne ± 1 écart-type sur 30 j, bornée aux valeurs observées), `comparerSemaines`, `records`, `pointsAttention`, `fiabilite` (VFC/stress physiologiques ou non).
- `coeur.js` : zones en mots simples (Repos, Léger, Modéré, Soutenu, Intense, Maximal), `fcMaxTanaka`, `trimp`, `parseHR`.
- Mesures qui s'accumulent dans la journée (pas, stress) : la journée en cours est exclue des normales, moyennes et couleurs.

## Structure (statique, sans build)

- `index.html` (CSP stricte, tout en `'self'`), `style.css` (tokens clair/sombre ; section « Version simplifiée » en fin de fichier)
- `js/app.js` : stockage (`nettoyer`), réglages (dont `reveil`), navigation, imports, sport déclaré, sauvegarde
- `js/coach.js` (pur), `js/vues/jour.js`, `js/vues/donnees.js`, `js/ui.js`
- `js/live.js` : direct, synchro, démo, cohérence ; `js/connexion.js` (Web Bluetooth, journal) ; `js/bracelet.js` (protocole, pur)
- Sommeil : **algorithme de la nuit validé par l'utilisateur le 12/12 (« les données m'ont l'air meilleures ») : ne plus le modifier sans sa demande.** `js/sommeil.js`, reconstruit de zéro le 11/12 (l'ancien calcul empilait des règles et affichait la « nuit » du bracelet, 18 h → 4 h, quand l'utilisateur avait dormi 1 h → 11 h 30 ; on a compris ensuite que l'horloge du bracelet retardait de 7 h et qu'il n'enregistrait plus le pouls : voir Incidents). Règles de l'utilisateur : il ne porte le bracelet que la nuit (parfois une partie) ; **pas de pouls = pas porté, jamais du sommeil** ; sous `R.seuilEveil` (65 bpm par défaut, Réglages → Objectifs, gardé seulement si réglé à la main, `seuilRegle`) il dort, au-dessus il est éveillé. `etatsAuSeuil` : éveillé si 2 relevés de suite au-dessus (10 min) ou 3 pics sur 5 relevés ; pic isolé = rêve ; creux isolé dans l'éveil = éveillé. `nuitAuPouls` (de 22 h la veille à midi) : blocs de sommeil ≥ 20 min ; 30 min sans pouls coupent (bracelet retiré) ; un éveil entre deux blocs fait partie de la nuit s'il dure ≤ 30 min, ou ≤ 90 min suivi d'au moins le double de sommeil (et 1 h) ; bloc final < 30 min retiré (petit calme puis long éveil = levé) ; la nuit = l'épisode avec le plus de sommeil, ≥ 1 h. `nuits(d, { seuil })` : heures du pouls ; phases du bracelet (`sansCopies`, segments coupés aux heures du pouls) seulement si elles recouvrent la moitié de la nuit ; éveils comptés éveillés ; `porte` = de ton premier à ton dernier relevé ; heure de réveil corrigée à la main (`D.reveils[cle]`) prioritaire (`finSource: 'toi'`, `finAuto`). `nuitNonPortee` : < 6 relevés entre 22 h et midi alors que le bracelet a été porté dans les 14 jours : `'pas porte'` (« bracelet pas porté »), ou `'sans pouls'` (« pouls pas enregistré ») si oxygène ou variabilité ont été mesurés dans ce créneau ; rien n'est deviné. `siestesFaites(d, ns)` = déclarées ou confirmées, hors nuits ; `siestesProbables` = ≥ 30 min sous le seuil, de 6 h à 21 h, hors nuits (± 30 min), ≤ 150 pas/h, à confirmer. Le bracelet renvoie aussi d'anciennes nuits redatées (constaté le 03/11, mêmes phases à la minute près) : `sansCopies` (sante.js) les écarte des phases et de la fusion ; en-têtes reçus notés dans le journal (`entetesSommeil`).
- Siestes (12/12) : détectées avec les mêmes critères qu'une nuit (`episodes`, blocs ≥ 20 min sous le seuil, éveils courts compris), de 6 h à 22 h hors nuits (± 30 min), ≥ 20 min de sommeil, ≤ 150 pas/h ; proposées, Oui → `D.siestes`, Non → `D.nonSiestes`. Acceptée, elle compte dans le sommeil du jour (`journees` : `sieste`, `sommeil` = nuit + siestes ; Lo JC et al., Sleep 2020, PMID 32619240 : à total égal sur 24 h, sommeil fractionné et continu se valent, adolescents). `planSommeil` : siestes d'avant le dernier réveil → moins de dette ; sieste du jour → besoin de la nuit réduit d'autant, jamais sous 7 h (`NUIT_MIN`, NSF) ni sous l'objectif ; `siesteTardive` si finie moins de 8 h avant le coucher conseillé (Sleep Foundation, « before 3 p.m. »). Pas d'étude lue sur l'effet d'une sieste sur la nuit suivante (PubMed bloqué) : rien de plus n'est appliqué. Une sieste déclarée remplace celles qu'elle chevauche. Fiche Sommeil : « Tes dernières nuits » (7, sieste du jour comprise, lien vers Données).
- Apple Santé : un site ne peut pas écrire dans Santé. « Envoyer mon pouls vers Santé » (Réglages, fiche Cœur) copie les mesures de pouls pas encore envoyées (`R.santeJusqua`, 24 h au plus, une par quart d'heure + la dernière), une ligne `jj/mm/aaaa hh:mm;bpm` chacune, puis ouvre `shortcuts://run-shortcut?name=ViaWrist Santé`. Le raccourci (créé à la main, étapes dans Réglages) lit le presse-papiers et enregistre chaque ligne ; « Mon pouls » lit le dernier échantillon pour un widget. Non testé sur iPhone (presse-papiers et ouverture de Raccourcis depuis Bluefy).
- Connexion : une recherche (`requestDevice`) ne voit pas un bracelet que l'iPhone tient déjà (il n'émet plus). Ordre : bracelet déjà connecté dans la page (`S.appareilOk`, connexion directe) ; à l'ouverture, une tentative discrète sur `getDevices` (+ `watchAdvertisements`), mise en pause une semaine après 2 échecs sans réussite (`localStorage viawrist-reconnexion`) car Bluefy retrouve l'appareil sans savoir s'y reconnecter ; sinon la liste. Sur écran tactile, la liste montre tous les appareils : le filtre de Bluefy cache le bracelet. La connexion reste ouverte tant que l'app l'est (pouls en direct 10 min au plus, écran gardé allumé seulement pendant un exercice de Détente) ; seule la fermeture de la page (`pagehide`) libère le bracelet. Si l'app Bionny est associée, iOS reprend le bracelet en permanence : il faut couper son Bluetooth (Réglages → Apps → Bionny) et « Oublier » le bracelet. Étapes notées dans le journal (`info`).
- `js/graphes.js`, `js/exemple.js`, `sw.js`

Stockage : `localStorage` `bionny-reglages` et `bionny-sante` (noms gardés pour ne pas perdre les données), toujours en `try/catch`. Bluefy, Safari et Chrome ont chacun leur stockage : sauvegarde/restauration JSON pour passer de l'un à l'autre.

## Tester

- `npm test` : 86 tests (sante, sommeil, coeur, bracelet, stats, coach, reveil, et `connexion.test.js` avec un faux bracelet)
- `npm run test:navigateur` (site servi sur le port 8765) : scénarios dans un Chrome sans fenêtre, profil jetable (`test/navigateur/` : parcours, connexion avec faux Web Bluetooth, ouverture, Santé, sommeil, réveils, mesures automatiques ; `captures` fait seulement des images). `CAPTURES=dossier` pour des images.
- `python -m http.server 8765`, puis `outils/apercu.html#donnees/coeur` (données d'exemple, refuse d'écraser de vraies données) ou `outils/mobile.html#bilan` (cadre 390 px pour les captures headless)
- Debug BLE : `chrome://bluetooth-internals` sur PC (couper le Bluetooth de l'iPhone pour libérer le bracelet)

## Constaté sur le vrai bracelet

- Format Colmi confirmé : nuits avec phases, FC toutes les 5 min, pas et distance **par heure** (index de quart d'heure multiple de 4), oxygène par heure (quelques jours), variabilité par heure, stress par demi-heure (jour en cours).
- **Variabilité et stress du bracelet ne sont pas physiologiques** : pas plus hauts (ou plus bas) pendant le sommeil, sans lien avec la FC, valeurs bornées. `fiabilite()` (stats.js) les écarte ; détail dans Réglages → Avancé. Ils réapparaissent seuls s'ils passent le test.
- Le bracelet commence la nuit à l'endormissement (pas de segment « au lit ») : l'efficacité n'est pas mesurable, donc masquée.
- Calories brutes ≈ 33 par pas (avec le ×10 de l'en-tête) : probablement des calories au sens strict (kcal = brut ÷ 1000). **À confirmer avec l'app Bionny avant de les afficher.**
- Batterie lue correctement.

Aucune donnée personnelle (valeurs mesurées, prénom, identifiants) dans ce dépôt public : les sauvegardes et captures restent sur le PC.

## À vérifier

- [ ] Sommeil reconstruit (11/12) : comparer les heures affichées avec le ressenti sur les prochaines nuits ; ajuster le pouls d'éveil dans Réglages si besoin.
- [x] Réveil d'essai : le bracelet vibre (16/11), mais trop peu pour réveiller : d'où la rafale.
- [ ] Raccourci « ViaWrist Réveils » : nom exact de l'action Horloge, texte copié (heures lisibles ?), lecture du presse-papiers dans Bluefy (sinon champ de secours).
- [ ] Copies de nuits : vérifier dans le journal les « J-n » reçus après une nuit sans bracelet.

- [ ] Pouls en direct `0x69` (exercice de Détente) : une valeur arrive-t-elle au poignet ? prolongation toutes les 15 s, relance après 45 s sans paquet ; vérifier avec le journal Bluetooth (Réglages → Avancé).
- [ ] Après les incidents du 9-11/12 : la nuit suivante a-t-elle du pouls (« Dernier pouls relevé » du matin) ? Sinon le bracelet est resté bloqué : chercher comment le redémarrer.
- [ ] Comparer une nuit et un total de pas avec l'app Bionny (les pas de l'app Santé viennent de l'iPhone, pas du bracelet).
- [ ] iPhone : Bluefy ne voit pas le bracelet tant qu'iOS le garde connecté (« Bionny 4.0 » dans le Centre de contrôle).
