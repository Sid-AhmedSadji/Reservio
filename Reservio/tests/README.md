# Guide des tests Réservio

[← README global](../../README.md)

**Les commandes de ce guide se lancent depuis `Reservio`, sauf la section frontend.** Installer les dépendances avec `npm ci` avant le premier lancement.

## Quel test lancer ?

| Je veux vérifier… | Commande | À démarrer avant |
| --- | --- | --- |
| Les fonctions principales du backend | `npm test` | Rien |
| Les parcours avec un vrai MongoDB temporaire | `npm run test:integration` | Rien ; téléchargement MongoDB possible au premier lancement |
| La connexion à ma base configurée | `npm run test:db` | MongoDB indiqué dans `.env` |
| 16 réservations simultanées sur un créneau | `npm run test:reservation-concurrente` | Rien ; MongoDB temporaire |
| Le cache et ses invalidations | `npm run test:redis` | Redis : `npm run redis:start` dans un autre terminal |
| L’envoi d’un vrai e-mail | `npm run test:email` | Configuration SMTP + `SMTP_TEST_TO` ; voir plus bas |
| k6 avec des données fictives | `npm run test:perf:isolated` | k6 installé ; Redis facultatif |
| Les durées sur mon backend, test court | `npm run test:perf` | k6 + backend + MongoDB ; Redis facultatif |
| Les durées avec plusieurs utilisateurs | `npm run test:perf:load` | k6 + backend + MongoDB ; Redis facultatif |

`npm test` **ne lance pas toutes les suites**. Les tests d’intégration, Redis, SMTP et k6 ont leurs propres commandes.

## 1. Backend courant — `npm test`

Ces tests utilisent des données simulées en mémoire. Ils n’ont besoin ni du backend démarré, ni d’un serveur MongoDB ou Redis. Aucun vrai e-mail n’est envoyé.

| Fichier | Ce qu’il vérifie |
| --- | --- |
| [auth.test.js](auth.test.js) | Première installation, connexion, administration, rôles et séparation des données entre usagers |
| [partenaire.test.js](partenaire.test.js) | Mots de passe salés, identifiants, anciennes routes d’authentification partenaire et permissions |
| [catalogue.test.js](catalogue.test.js) | Création, lecture, modification et suppression/archivage via HTTP pour **catalogue, paiement, recherche et réservation** ; connexion MongoDB partagée et arrêt du serveur |
| [models.test.js](models.test.js) | Champs autorisés, dates et identifiants ; liens entre catalogue, réservation, paiement et notification |
| [expiration.test.js](expiration.test.js) | Délai de 15 minutes, index TTL et conservation d’une réservation payée à temps |
| [paiement.test.js](paiement.test.js) | Paiements simulés acceptés, refusés ou indisponibles ; rejet des données invalides |
| [notification.test.js](notification.test.js) | Notifications simulées, refus, indisponibilité et consultation |

### Lancer un seul fichier

Remplacer le nom du fichier dans cette commande :

```powershell
node --require ./tests/helpers/disableCache.js --test tests/auth.test.js
```

Pour filtrer les cas d’un fichier par leur titre :

```powershell
node --require ./tests/helpers/disableCache.js --test --test-name-pattern="catalogue" tests/catalogue.test.js
```

`disableCache.js` désactive Redis afin que ces tests vérifient les accès MongoDB simulés, indépendamment du `.env` local. Utiliser la commande dédiée pour les tests Redis.

## 2. Intégration — `npm run test:integration`

Ces tests démarrent un vrai MongoDB temporaire, puis le ferment. Ils n’utilisent pas la base de l’application. Le binaire MongoDB peut être téléchargé au premier lancement.

| Fichier | Ce qu’il vérifie |
| --- | --- |
| [booking.integration.test.js](booking.integration.test.js) | Planning, concurrence entre réservations, expiration, annulation, paiements et séparation des accès partenaires |
| [catalogue-search.integration.test.js](catalogue-search.integration.test.js) | Recherche MongoDB par mot-clé et ville, combinaison des critères, texte littéral, exclusion des archives et critères invalides |
| [email.integration.test.js](email.integration.test.js) | Modèles HTML, destinataires client/partenaire, traitements concurrents et reprise après erreur SMTP ; transport simulé, aucun envoi réel |

Pour cibler un de ces fichiers, utiliser la même commande `node --require ... --test ...` que ci-dessus.

## 3. Réservation concurrente — `npm run test:reservation-concurrente`

**Fichier :** [reservation.concurrent.test.js](reservation.concurrent.test.js).

16 usagers demandent le même créneau en même temps. Le test attend **1 réponse HTTP 201**, **15 réponses HTTP 409** et **1 seule réservation enregistrée**. Il utilise un MongoDB temporaire. C’est le test ciblé de l’exclusivité d’un créneau ; le parcours d’intégration couvre aussi ce comportement dans un scénario plus large.

## 4. Connexion MongoDB — `npm run test:db`

**Fichier :** [db.test.js](db.test.js).

Ce test se connecte au MongoDB de `Reservio/.env`, exécute un `ping`, puis ferme la connexion. Il ne crée pas de réservation et ne remplace pas les tests métier. Vérifier `MONGODB_URI` avant de le lancer.

## 5. Cache Redis — `npm run test:redis`

**Fichier :** [redis.integration.test.js](redis.integration.test.js).

Lancer Redis dans un premier terminal avec `npm run redis:start`, puis les tests dans un second. Pour l’installation : [guide Redis](../../README.md#installer-redis-sous-windows-une-seule-fois).

| Cas | Résultat attendu |
| --- | --- |
| Premier appel, répétition et expiration | `MISS`, puis `HIT`, puis nouvelle lecture après le TTL |
| Critères différents | Résultats mis en cache séparément |
| Lecture lente pendant une modification | Les anciens résultats ne redeviennent pas le cache courant |
| Éviction ou contenu corrompu | Reconstruction du cache ou retour à MongoDB |
| Panne et reconnexion | Retour à MongoDB, puis invalidation à la reprise |
| Serveur muet | Le délai Redis est borné ; MongoDB reste utilisable |
| Création, modification, archivage et ajout de créneau | Invalidation vérifiée via HTTP avec MongoDB et Redis réels |

MongoDB est temporaire ; Redis utilise des clés séparées de celles du projet. Par défaut, le test cible `redis://127.0.0.1:6379`. Pour un autre serveur :

```powershell
$env:REDIS_TEST_URL = "redis://127.0.0.1:6380"
npm run test:redis
Remove-Item Env:REDIS_TEST_URL
```

## 6. E-mail réel — `npm run test:email`

**Fichier :** [email.smtp.test.js](email.smtp.test.js).

Ce test envoie **un vrai e-mail HTML et texte**, clairement marqué TEST, à l’adresse choisie. Configurer SMTP dans `.env`, puis :

```powershell
$env:SMTP_TEST_TO = "ton-adresse@example.com"
npm run test:email
Remove-Item Env:SMTP_TEST_TO
```

Sans `SMTP_TEST_TO`, le test est ignoré. Une réussite confirme l’acceptation par le serveur SMTP ; vérifier ensuite la boîte de réception et les spams. Pour tester les confirmations sans envoi réel, utiliser `email.integration.test.js`.

## 7. Performance k6

**Scénario :** [k6/catalogue.js](k6/catalogue.js) · **Rapport :** [k6/report.mjs](k6/report.mjs) · **Lanceur :** [runK6.js](../scripts/runK6.js).

Le scénario effectue trois lectures : catalogue complet, recherche par mot-clé, puis recherche par mot-clé et ville. Ces routes sont publiques, sans identifiant. Aucune réservation ni aucun paiement n’est créé.

| Commande | Charge simulée | Données utilisées |
| --- | --- | --- |
| `npm run test:perf:isolated` | 1 utilisateur pendant 5 s | API et MongoDB temporaires ; 1 000 offres fictives, dont 100 archivées |
| `npm run test:perf` | 1 utilisateur pendant 5 s | Backend déjà démarré et ses données |
| `npm run test:perf:load` | Montée à 10 utilisateurs en 15 s, maintien 30 s, descente 15 s | Backend déjà démarré et ses données |

Chaque utilisateur répète les trois requêtes avec une seconde de pauses au total par parcours. Le nombre d’utilisateurs n’est pas un nombre fixe de requêtes par seconde. k6 peut attendre les dernières itérations après la durée prévue. Le mode isolé ne lance aucun worker e-mail.

### Lancement et options

Installer k6 une seule fois sous Windows :

```powershell
winget install --id GrafanaLabs.k6 --exact --source winget
```

Exemple sur le backend démarré :

```powershell
$env:BASE_URL = "http://127.0.0.1:3000"
$env:SEARCH_Q = "restaurant"
$env:SEARCH_ZONE = "Paris"
$env:VUS = "20"
$env:P95_MS = "800"
npm run test:perf:load
```

| Variable | Valeur par défaut / rôle |
| --- | --- |
| `BASE_URL` | `http://127.0.0.1:3000`, sans `/API/V1` |
| `SEARCH_Q`, `SEARCH_ZONE` | Titre et ville de la première offre si non renseignés |
| `VUS` | `10` ; pic d’utilisateurs du profil `load` |
| `P95_MS` | `500` ; objectif de temps de réponse en millisecondes |
| `K6_BIN` | Chemin personnalisé de l’exécutable k6, si nécessaire |

Le mode isolé impose son API temporaire et les critères `Restaurant` / `Paris`. Un catalogue vide produit un avertissement. Les variables PowerShell restent actives dans le terminal ; utiliser `Remove-Item Env:NOM_VARIABLE` pour revenir aux valeurs par défaut.

### Lire le rapport rapidement

```powershell
Invoke-Item .\tests\k6\results\latest.html
```

| Indicateur | Comment le lire |
| --- | --- |
| Verdict | Réussi, objectifs non atteints ou test incomplet |
| Moyenne | Temps moyen des réponses |
| **95 % sous / p95** | 95 % des réponses sont plus rapides que ce temps |
| Maximum | Réponse la plus lente observée |
| Erreurs HTTP | Objectif : moins de 1 % |
| Servies par Redis | Part des réponses issues du cache ; 0 % peut indiquer un cache désactivé ou indisponible |

Par défaut, chaque type de requête doit avoir un **p95 inférieur à 500 ms**, avec **100 % des vérifications fonctionnelles valides**. Ces seuils sont ajustables. Les durées couvrent l’API et MongoDB/Redis, sans isoler le temps base ; elles excluent le rendu React, le délai de saisie et l’établissement initial de connexion.

`latest.html` et `latest.txt` contiennent le dernier rapport. Les archives horodatées HTML, texte et JSON sont conservées dans `tests/k6/results/`, ignoré par Git. Le HTML fonctionne hors ligne ; la médiane et le p99 figurent dans les détails. Un échec avant le lancement de k6 laisse le rapport précédent : vérifier sa date.

Pour comparer, garder les mêmes données, critères, machine et charge. Le test court est indicatif ; utiliser la montée en charge pour mesurer un changement. Le total HTTP inclut la vérification initiale, contrairement aux mesures par type de requête.

## 8. Frontend — depuis `Reservio-front`

Depuis la racine du projet, ouvrir un autre terminal :

```powershell
cd Reservio-front
npm test
npm run build
```

| Fichier | Ce qu’il vérifie |
| --- | --- |
| [auth.test.js](../../Reservio-front/tests/auth.test.js) | Droits du catalogue, navigation par rôle et traitement des erreurs 401/403 |
| [cardSimulation.test.js](../../Reservio-front/tests/cardSimulation.test.js) | Prix réservé, cartes de test, données transmises et refus des paiements invalides |
| [contracts.test.js](../../Reservio-front/tests/contracts.test.js) | Montants en centimes, références vides, champs modifiables et notifications en lecture seule |
| [countdown.test.js](../../Reservio-front/tests/countdown.test.js) | Décompte, arrêt après paiement accepté et anciennes réservations sans échéance |

Ces tests sont exécutés avec Node.js, sans navigateur ni serveur démarré. `npm run build` vérifie séparément la compilation du frontend. Pour un seul fichier : `node --test tests/countdown.test.js`.

## Résultat des tests et dépannage

- `pass` / `ok` : cas réussi ; `fail` / `not ok` : lire l’erreur sous le nom du test.
- `skip` : cas non exécuté, notamment SMTP sans destinataire configuré.
- `npm test` peut afficher « Erreur MongoDB simulée » : certains cas vérifient volontairement les pannes. Le bilan final détermine la réussite.
- Test Redis en échec de connexion : démarrer `npm run redis:start`.
- Test MongoDB réel en échec : vérifier `.env` et lancer MongoDB.
- Premier test d’intégration lent : MongoDB peut être en cours de téléchargement.
- k6 introuvable : installer l’outil ou définir `K6_BIN`.

Ressources officielles : [installation k6](https://grafana.com/docs/k6/latest/set-up/install-k6/), [métriques](https://grafana.com/docs/k6/latest/using-k6/metrics/reference/) et [seuils](https://grafana.com/docs/k6/latest/using-k6/thresholds/).
