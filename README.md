# Réservio

Application de réservation avec catalogue d’offres, créneaux, comptes utilisateurs et paiements simulés.

**Démarrer :** [Installation](#installation) → [Lancer le projet](#lancer-le-projet).  
**Vérifier le projet :** [Guide des tests](Reservio/tests/README.md).

## Le projet en un regard

| Partie | Technologie | Rôle |
| --- | --- | --- |
| Interface | React + Vite | Catalogue, réservations et espaces par rôle |
| API | Node.js + Express | Règles métier et routes `/API/V1` |
| Base de données | MongoDB | Comptes, offres, réservations et paiements |
| Cache facultatif | Redis | Réutilisation des recherches fréquentes |
| Performances | k6 | Simulation d’utilisateurs et rapports de temps de réponse |

Le navigateur appelle l’API ; l’API lit MongoDB ou, pour une liste du catalogue déjà en cache, Redis.

## Installation

### 1. Prérequis

- **Node.js 22.14 ou supérieur**, avec npm.
- **MongoDB**, installé localement ou accessible via une URI.
- **Redis**, facultatif ; sous Windows, le projet le lance dans Debian/WSL, sans Docker.
- **k6**, uniquement pour les tests de performance.

### 2. Dépendances

Depuis la racine du projet, dans PowerShell :

```powershell
npm --prefix Reservio ci
npm --prefix Reservio-front ci
```

### 3. Configuration

Créer `Reservio/.env` s’il n’existe pas. Si le fichier existe déjà, compléter ses valeurs.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017
MONGODB_DB_NAME=reservio
PORT=3000
ADMIN_SETUP_TOKEN=remplacer-par-un-code-aleatoire
REDIS_URL=redis://127.0.0.1:6379
REDIS_CACHE_TTL_SECONDS=30
```

Pour `ADMIN_SETUP_TOKEN`, générer un code et copier le résultat dans le fichier :

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Ce code d’au moins 32 caractères sert à créer le premier administrateur. Les fichiers `.env` sont ignorés par Git. Laisser `REDIS_URL=` vide pour désactiver le cache. Redémarrer le backend après un changement de configuration.

## Lancer le projet

Démarrer MongoDB avec son service habituel ou `mongod` si son exécutable et son dossier de données sont configurés. Puis ouvrir ces terminaux **depuis la racine du projet** :

| Terminal | Commande | Adresse / rôle |
| --- | --- | --- |
| 1 — Redis, facultatif | `npm --prefix Reservio run redis:start` | `127.0.0.1:6379` |
| 2 — Backend | `npm --prefix Reservio start` | `http://127.0.0.1:3000` |
| 3 — Frontend | `npm --prefix Reservio-front run dev` | Adresse affichée par Vite, généralement `http://127.0.0.1:5173` |

Laisser les terminaux ouverts. **Ctrl+C** arrête le service du terminal concerné.

Le frontend transmet `/API` au backend grâce au proxy Vite. Si le backend utilise une autre adresse, définir `API_TARGET` dans `Reservio-front/.env`, puis redémarrer Vite. Voir [l’exemple de configuration](Reservio-front/.env.example).

### Première connexion

1. Ouvrir l’interface dans le navigateur.
2. Utiliser l’écran de première installation pour créer l’administrateur avec le code `ADMIN_SETUP_TOKEN`.
3. Depuis l’administration, créer un compte partenaire pour publier des offres et leurs créneaux.
4. Créer un compte usager pour réserver.

| Rôle | Usage principal |
| --- | --- |
| Administrateur | Gérer les comptes et les catalogues |
| Partenaire | Gérer ses offres, créneaux et réservations |
| Usager | Consulter le catalogue, réserver et consulter ses paiements |

## Recherche et cache Redis

La recherche du catalogue transmet le **mot-clé** et la **ville** au serveur. MongoDB applique les critères ; les résultats peuvent ensuite être réutilisés depuis Redis pendant **30 secondes**.

La création, la modification et l’archivage d’une offre, ainsi que l’ajout d’un créneau, invalident le cache du catalogue. Le planning des disponibilités, les réservations, paiements et données de compte restent hors cache. Si Redis est indisponible, l’API utilise MongoDB.

La [configuration locale](Reservio/redis.conf) limite Redis à 128 Mo et favorise les clés fréquentes, sans sauvegarde disque. Une reconnexion invalide les anciennes entrées. Les changements directs dans MongoDB peuvent rester invisibles jusqu’à l’expiration du cache ; il en va de même en cas d’échec d’invalidation entre plusieurs instances du backend.

### Vérifier le cache

Avec l’API et Redis démarrés, exécuter deux fois :

```powershell
(Invoke-WebRequest "http://127.0.0.1:3000/API/V1/catalogue?q=restaurant&zone=Paris").Headers['X-Cache']
```

| Valeur | Signification |
| --- | --- |
| `MISS` | MongoDB a répondu ; le résultat vient d’être mis en cache |
| `HIT` | Redis a fourni le résultat |
| `BYPASS` | Cache désactivé ou indisponible ; MongoDB a répondu |

## Réservations, paiements et e-mails

Un créneau accueille une seule réservation. Les réservations impayées expirent après **15 minutes** ; un paiement accepté conserve la réservation. MongoDB garantit l’exclusivité du créneau lors de demandes simultanées.

Les paiements sont **simulés, sans débit bancaire**. Les confirmations par e-mail sont réelles lorsque SMTP est configuré. Pour les activer, compléter `Reservio/.env` avec les valeurs du fournisseur :

```dotenv
SMTP_HOST=smtp.votre-fournisseur.fr
SMTP_PORT=587
SMTP_USER=votre-identifiant
SMTP_PASSWORD=votre-mot-de-passe-smtp
SMTP_FROM=Reservio <reservations@votre-domaine.fr>
```

Sans `SMTP_HOST` ou `SMTP_FROM`, les confirmations restent en attente. Pour consulter les modèles sans envoyer d’e-mail : `npm --prefix Reservio run preview:emails`.

## Tests et performances

Depuis la racine :

```powershell
npm --prefix Reservio test
npm --prefix Reservio run test:integration
npm --prefix Reservio-front test
```

Ces suites sont autonomes : bases simulées ou MongoDB temporaires, sans vrais e-mails. Le premier lancement des tests d’intégration peut télécharger MongoDB.

Le rapport affiche le verdict, les temps de réponse, les erreurs et la part de réponses servies par Redis. **[Voir tous les tests, leurs prérequis et leurs commandes](Reservio/tests/README.md).**

## Où trouver quoi ?

| Emplacement | Contenu |
| --- | --- |
| [Reservio](Reservio/) | Backend, modules métier et configuration Redis |
| [Reservio-front](Reservio-front/) | Interface React |
| [Guide des tests](Reservio/tests/README.md) | Inventaire des tests et rapports k6 |
| [Documentation détaillée du frontend](Reservio-front/README.md) | Comptes, API, règles métier, paiements et e-mails |
| [ADR](ADR/) | Décisions d’architecture |
| [Schéma d’architecture](Reservio_V1.drawio) | Diagramme à ouvrir avec draw.io |