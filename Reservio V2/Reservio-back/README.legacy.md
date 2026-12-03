# Réservio V2 — Backend microservices

La V2 reprend les fonctionnalités du backend V1 dans **cinq services métier**, chacun exécuté dans son propre processus et son propre conteneur. Une passerelle conserve les routes `/API/V1` utilisées par le frontend React.

## Démarrer avec Docker

Prérequis : Docker Desktop démarré avec le moteur Linux, Docker Compose et Node.js 22.14 ou supérieur pour générer la configuration locale.

Depuis la racine du projet :

```powershell
cd "Reservio V2/Reservio-back"
npm run setup:legacy
docker compose -f compose.legacy.yaml up --build -d
docker compose -f compose.legacy.yaml ps
```

`npm run setup:legacy` crée `.env` avec des secrets aléatoires et ne remplace jamais un fichier existant. Ce fichier est ignoré par Git et exclu des images Docker. Il n'est pas nécessaire d'installer les dépendances npm sur l'hôte pour lancer les conteneurs.

| Adresse | Usage |
| --- | --- |
| http://localhost:5173 | Application React, servie par Nginx |
| http://localhost:3000 | Passerelle API |
| http://localhost:3000/health | État de la passerelle |
| http://localhost:3000/ready | Disponibilité des cinq services |

Au premier accès, créer l'administrateur depuis l'interface avec le code `ADMIN_SETUP_TOKEN` du fichier `.env`. Créer ensuite un partenaire, une offre et ses créneaux, puis un compte usager pour réserver. Les bases V2 sont initialement vides : aucune donnée de la V1 n'est copiée ou modifiée.

Si les ports sont déjà utilisés par la V1, changer `GATEWAY_PORT` et `FRONTEND_PORT` dans `.env`, puis relancer Compose. Les adresses internes des conteneurs restent identiques.

```powershell
docker compose -f compose.legacy.yaml logs -f gateway reservations payments
docker compose -f compose.legacy.yaml up --build -d --no-deps reservations
docker compose -f compose.legacy.yaml stop
docker compose -f compose.legacy.yaml start
docker compose -f compose.legacy.yaml down
```

`down` retire les conteneurs et le réseau, mais conserve les données du volume MongoDB. L'option `down -v` supprime aussi ces données. Les comptes MongoDB sont créés uniquement à la première initialisation du volume : modifier un mot de passe dans `.env` ne change pas automatiquement celui d'une base existante.

## Architecture

```mermaid
flowchart TD
    Browser[Navigateur] --> Front[Frontend React / Nginx :5173]
    Front --> Gateway[Passerelle :3000]
    Gateway --> Identity[Identité et comptes]
    Gateway --> Catalogue[Catalogue et recherche]
    Gateway --> Reservations[Réservations]
    Gateway --> Payments[Paiements]
    Gateway --> Notifications[Notifications]
    Catalogue --> Redis[Redis]
    Catalogue --> Reservations
    Reservations --> Catalogue
    Payments --> Reservations
    Reservations -->|Confirmations durables| Notifications
    Identity --> DB1[(Base identité)]
    Catalogue --> DB2[(Base catalogue)]
    Reservations --> DB3[(Base réservations)]
    Payments --> DB4[(Base paiements)]
    Notifications --> DB5[(Base notifications)]
```

Les services métier interrogent également Identité pour vérifier les sessions et récupérer les comptes nécessaires à leurs opérations. Les cinq bases partagent une instance MongoDB pour limiter les ressources consommées localement. Chaque service dispose d'un utilisateur MongoDB autorisé uniquement sur sa propre base.

| Dossier | Routes publiques | Données possédées |
| --- | --- | --- |
| `services/identity` | `/auth`, `/partenaire` | Comptes et sessions |
| `services/catalogue` | `/catalogue`, `/recherche` | Offres, définition des créneaux, recherches |
| `services/reservations` | `/reservation` | Occupation des créneaux et réservations |
| `services/payments` | `/paiement` | Paiements simulés et suivi de confirmation |
| `services/notifications` | `/notification` | Notifications et file d'e-mails |
| `services/gateway` | Préfixe `/API/V1` | Aucune base |

Les contrôleurs et modèles de la V1 sont conservés dans les dossiers `Modules` des services concernés. `shared` contient uniquement les composants techniques et les fonctions communes : connexion locale à la base du processus, HTTP interne, contrôles d'accès, dates et validation des créneaux. Il n'existe pas d'accès générique à la base d'un autre service.

Le Dockerfile construit une image distincte par service grâce à l'argument `SERVICE`. Une image contient le code de ce service, les utilitaires partagés et les dépendances npm verrouillées. Une modification métier peut être déployée avec `docker compose -f compose.legacy.yaml up --build -d --no-deps <service>` ; une modification de `shared` nécessite de reconstruire les services concernés.

## Communications et accès

Les appels internes utilisent HTTP et des routes métier `/internal`. EJSON conserve les `ObjectId` et les dates entre services. Ces routes exigent `INTERNAL_API_TOKEN`, ne sont pas publiées par la passerelle et les ports des services, de MongoDB et de Redis ne sont pas exposés sur l'hôte.

Les API publiques conservent les sessions Bearer et les restrictions par rôle de la V1. Chaque service vérifie la session auprès d'Identité, puis les droits sur la ressource. Une désactivation de compte prend donc effet sans attendre l'expiration d'un cache de session. Une panne d'Identité empêche temporairement les opérations authentifiées ; le catalogue public reste consultable.

Les appels internes expirent après 5 secondes et ceux de la passerelle après 15 secondes. `/health` vérifie la connexion MongoDB du service ; `/ready` agrège les cinq services. Compose utilise les contrôles de santé pour ordonner le démarrage, selon la [documentation Docker Compose](https://docs.docker.com/compose/how-tos/startup-order/).

## Réservations, paiements et reprises

- Un index unique sur `bookingKey` empêche deux réservations du même créneau. Le service Réservations décide de la disponibilité ; Redis ne contient que les recherches du catalogue.
- Une réservation impayée expire après **15 minutes**. Le contrôle métier refuse immédiatement un paiement tardif ; l'index TTL nettoie ensuite le document. Une nouvelle réservation peut libérer un document déjà expiré sans attendre le nettoyage.
- Un paiement accepté confirme atomiquement la réservation, retire `expiresAt`, enregistre sa preuve et place le marqueur `confirmationEmailPending` dans la même écriture.
- Le service Paiements enregistre son intention avant d'appeler Réservations. Si la réponse est perdue, un traitement périodique reprend la confirmation. Le service Réservations reconnaît un paiement déjà appliqué et renvoie le même résultat.
- `Idempotency-Key` est accepté sur `POST /paiement`. Sans cet en-tête, une réservation utilise une clé dérivée du compte, de la réservation et du scénario simulé. Répéter la même demande renvoie le même paiement ; réutiliser une clé avec un montant différent produit une erreur 409.
- Si la réservation expire ou est annulée avant confirmation, le paiement simulé est marqué `annule`. Les paiements restent **simulés, sans débit bancaire**. Un prestataire réel nécessiterait sa propre idempotence et un mécanisme d'annulation/remboursement.
- Le service Réservations transmet les confirmations à Notifications et retire le marqueur uniquement après leur enregistrement. Deux clés uniques, une pour le client et une pour le partenaire, empêchent de recréer les tâches lors d'une reprise. Aucun courtier de messages supplémentaire n'est nécessaire pour cette version.
- La suppression d'un paiement masque son historique dans l'interface tout en gardant la preuve d'idempotence. Une réservation payée supprimée est également masquée et libère son créneau, mais conserve sa preuve pour les reprises réseau.

Sans configuration SMTP, les e-mails restent en attente. Pour activer l'envoi, renseigner `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` et `SMTP_FROM`, puis exécuter `docker compose -f compose.legacy.yaml up -d notifications`. Le worker reprend les échecs avec un délai croissant. SMTP ne garantit pas un envoi exactement une fois : une coupure après acceptation par le fournisseur peut encore produire un doublon.

## Développer sans Docker

Avec un MongoDB local de développement, renseigner `MONGODB_URI` dans `.env`, puis installer les dépendances :

```powershell
npm ci
```

Ouvrir six terminaux dans `Reservio V2/Reservio-back`, un par commande :

```text
npm run start:identity       # port 3001
npm run start:catalogue      # port 3002
npm run start:reservations   # port 3003
npm run start:payments       # port 3004
npm run start:notifications  # port 3005
npm start                   # passerelle, port 3000
```

Chaque service utilise par défaut `reservio_v2_<nom>` comme base. Ne pas définir un `MONGODB_DB_NAME` commun aux six processus. Le mode local avec une URI sans authentification ne fournit pas le cloisonnement des comptes MongoDB configuré par Compose. `REDIS_URL` peut rester vide pour désactiver le cache.

Dans `Reservio V2/Reservio-front`, lancer `npm ci` puis `npm run dev`. Le proxy Vite transmet déjà `/API` à la passerelle sur le port 3000.

## Vérification

```powershell
npm ci
npm test
docker compose -f compose.legacy.yaml config --quiet
```

Les tests lancent un MongoDB temporaire et six vrais processus Node.js sur des ports libres. Ils couvrent les contrats HTTP, les droits d'accès, les réservations concurrentes, l'expiration, les paiements répétés, une réponse de confirmation perdue, le redémarrage du service Paiements et une panne de Notifications. Aucun e-mail réel n'est envoyé. Le premier lancement peut télécharger le binaire MongoDB de test.

Les tests de validation des modèles sont repris de la V1. Les tests du frontend restent disponibles avec `npm test` dans `Reservio-front`.

Cette version privilégie une installation locale reproductible. L'instance MongoDB et la passerelle restent des dépendances communes ; le limiteur de connexions hérité de la V1 reste en mémoire par processus. La mise en place d'une haute disponibilité ou d'un limiteur distribué constitue une évolution distincte.
