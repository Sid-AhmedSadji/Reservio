# Réservio — backend

## Lancer le site

Avec Docker Desktop et Node.js 22, depuis ce dossier :

```powershell
npm run docker:up
```

Ouvrir **http://localhost:8080**. La connexion Atlas est dans `.env` (`MONGODB_URI`). Les identifiants du compte initial sont `RESERVIO_ADMIN_EMAIL` et `RESERVIO_ADMIN_PASSWORD`.

Les routes de cette version commencent par `/API/V2` : par exemple `/API/V2/catalogue` et `/API/V2/auth/config`. Le frontend et la gateway utilisent ce même préfixe.

## Structure

```text
compose.yaml              # Lance tous les services
.env                      # Configuration locale, non publiée
services/
  gateway/                # Traefik : Dockerfile + configuration YAML
  identity/               # Comptes et rôles Keycloak
  catalogue/              # Recherche et disponibilité des offres
  partners/               # Offres et confirmations partenaires
  reservations/           # Réservations et suivi des paiements
  payments/               # Paiements simulés et remboursements
  notifications/          # Notifications et e-mails
  kafka-init/             # Création des topics, puis arrêt
shared/                   # Connexions, sécurité et messages communs
scripts/                  # Initialisation et test d'intégration
tests/                    # Tests métier
```

Chaque service Node.js possède `index.js`, `server.js` et son Dockerfile. Les dépendances npm sont regroupées dans le `package.json` racine. Chaque image contient seulement son service et `shared/`.

La gateway utilise `services/gateway/traefik.yaml` pour son démarrage et `services/gateway/routes.yaml` pour le routage. Elle transmet les appels aux services ; ceux-ci vérifient les jetons Keycloak et les droits. Les routes internes et l'administration Keycloak ne sont pas publiées. [Format YAML Traefik](https://doc.traefik.io/traefik/reference/dynamic-configuration/file/).

## Stockage

- **MongoDB Atlas** : cinq bases préfixées par `MONGODB_DB_NAME` (par défaut `reservio_v2`) pour catalogue, partenaires, réservations, paiements et notifications. La base V1 reste indépendante.
- **Keycloak** : comptes conservés dans le volume `keycloak`, avec H2.
- **Kafka** : un broker local, avec le volume `kafka-single`.

Le suivi des réservations est enregistré dans Atlas. Le service `reservations` reprend automatiquement les opérations inachevées après redémarrage. Kafka transporte les commandes et événements ; leur déduplication et les transactions évitent les doubles réservations et paiements. La recherche utilise des mots et une zone, sans syntaxe Elasticsearch.

Il n'y a plus de Redis, Elasticsearch, Temporal, WAF séparé, supervision ou configuration Kubernetes. Le frontend reste dans `../Reservio-front`. Dix conteneurs fonctionnent en continu ; `kafka-init` s'arrête normalement après l'initialisation.

Les paramètres Keycloak sont générés dans `.generated/realm.json`. Ce dossier local peut aussi contenir les sauvegardes des migrations. Les paiements sont simulés. Avec `SMTP_HOST` vide, les notifications sont conservées sans envoyer d'e-mail.

## Commandes utiles

```powershell
docker compose ps
docker compose logs -f reservations
docker compose up -d --build --no-deps partners
docker compose down
npm test
npm run test:integration
npm run test:load
npm run test:load:demo
```

Les tests de charge consultent et recherchent le catalogue sans modifier les données. Le profil `demo` monte progressivement à 25 utilisateurs simultanés pendant deux minutes et produit un rapport HTML. Voir le [guide des tests de charge](tests/load/README.md).

`docker compose down` conserve les données. Ne pas ajouter `-v` pour un simple arrêt. Les tests d'intégration ajoutent des données de test dans les bases Atlas V2 et suppriment leurs comptes temporaires.
