# Réservio V2

Le site utilise des services séparés, une gateway Traefik configurée en YAML, MongoDB Atlas, Kafka et Keycloak. Le service Réservations gère le suivi des paiements et des confirmations dans Atlas.

```powershell
cd Reservio-back
npm run docker:up
```

Ouvrir **http://localhost:8080**. Se connecter avec `RESERVIO_ADMIN_EMAIL` et `RESERVIO_ADMIN_PASSWORD` du fichier local `Reservio-back/.env`. Ces valeurs ne sont pas publiées dans le dépôt. Docker Desktop avec conteneurs Linux et Node.js 22 sont nécessaires ; prévoir environ 8 Go de mémoire disponibles pour Docker.

- [Installation, commandes et tests](Reservio-back/README.md)
- [ADR-003](../ADR/ADR-003%20Architecture%20microservices.md)
- [Dossier de présentation, schémas et saga](docs/Dossier-V2.md)

La V1 reste dans son dossier. Les données ne sont pas migrées automatiquement. Paiements et confirmations hébergeur sont simulés ; aucun débit bancaire réel n’est effectué.
