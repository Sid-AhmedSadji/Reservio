# Réservio V2

Architecture événementielle : passerelle, Keycloak, Catalogue, Partenaires, Réservations, Paiements et Notifications. Kafka transporte les commandes et événements ; Temporal orchestre les réservations ; chaque domaine possède son stockage.

```powershell
cd Reservio-back
npm run docker:up
```

Ouvrir **https://localhost:8443** et accepter le certificat de développement pour cette adresse. Se connecter avec `RESERVIO_ADMIN_EMAIL` et `RESERVIO_ADMIN_PASSWORD` du fichier local `Reservio-back/.env`. Ces valeurs ne sont pas publiées dans le dépôt. Docker Desktop avec conteneurs Linux et Node.js 22 sont nécessaires ; prévoir environ 8 Go de mémoire disponibles pour Docker.

- [Installation, commandes et tests](Reservio-back/README.md)
- [ADR-003](../ADR/ADR-003%20Architecture%20microservices.md)
- [Dossier de présentation, schémas et saga](docs/Dossier-V2.md)
- [Préparation Kubernetes](Reservio-back/k8s/README.md)

La V1 reste dans son dossier. Les données ne sont pas migrées automatiquement. Paiements et confirmations hébergeur sont simulés ; aucun débit bancaire réel n’est effectué.
