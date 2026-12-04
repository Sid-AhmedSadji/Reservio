# Réservio V2 — Dossier d’architecture

Ce dossier décrit la version précédente, conservée comme référence pour le cours. La version simplifiée utilise Traefik en YAML, MongoDB Atlas, un broker Kafka et Keycloak. Pour la structure et les commandes actuelles, voir le [README du backend](../Reservio-back/README.md).

La V2 permet de livrer chaque domaine indépendamment, d’isoler les pannes et de dimensionner surtout la recherche. Les changements circulent par événements ; une saga orchestrée conserve la cohérence de la réservation. L’[ADR-003](../../ADR/ADR-003%20Architecture%20microservices.md) trace cette décision et ses compromis.

## Point de départ et migration

La V1 possède des modules, mais partage un processus et un déploiement. Dans le scénario européen du cours, l’équipe passe de six à trente développeurs, répartis en quatre équipes. La recherche est extraite en premier : sa charge justifie une capacité indépendante et sa projection est reconstructible. Le paiement suit pour isoler les défaillances de son prestataire.

```mermaid
flowchart LR
    V1[Monolithe V1] --> E1[Passerelle + recherche extraite]
    E1 --> E2[Recherche + paiement extraits]
    E2 --> V2[Réservation + partenaires + notifications autonomes]
```

La passerelle route progressivement vers le nouveau service. Chaque donnée garde un seul propriétaire d’écriture. Avant une bascule : rattraper les données, comparer les résultats, tester les contrats, puis basculer le routage. Un retour arrière ne doit jamais laisser deux systèmes attribuer le même créneau. Le code V2 et ses volumes sont séparés ; il n’existe pas de migration automatique des données V1.

## Vue logique

```mermaid
flowchart TB
    U[Voyageur / Partenaire / Administrateur] -->|HTTP| W[WAF et entrée HTTP]
    W --> F[Frontend React]
    F --> G[API Gateway : JWT, routage, débit]
    F -->|OIDC Code + PKCE| K[Keycloak]
    G -->|REST| R[Réservations / worker Temporal]
    G -->|REST lecture| C[Catalogue et recherche CQRS]
    G -->|REST écriture offres| P[Partenaires]
    G -->|REST historique| PAY[Paiements]
    G -->|REST suivi| N[Notifications]
    G --> I[Adaptateur Identité]
    I --> K
    K --> KD[(H2 identité locale)]
    R --> RD[(MongoDB Réservations)]
    R --> T[Temporal : historique durable]
    PAY --> PD[(MongoDB Paiements)]
    P --> MD[(MongoDB Partenaires)]
    C --> ES[(Elasticsearch : offres et recherches)]
    N --> ND[(MongoDB Notifications)]
    R -. commandes et événements .-> B[Kafka : 3 brokers]
    B -. réponses .-> R
    B -. commandes .-> PAY
    PAY -. événements .-> B
    B -. commandes .-> P
    P -. réponses et OffrePubliee .-> B
    B -. OffrePubliee .-> C
    B -. ReservationConfirmee / ReservationAnnulee .-> N
```

**Légende :** trait plein = requête synchrone ou accès à ses propres données ; pointillés = message Kafka ; cylindre = stockage privé. Les clients passent par la passerelle. Deux lectures internes ciblées relient Réservations à Partenaires et Catalogue à Réservations pour vérifier l’offre et les créneaux occupés. Ces appels utilisent HTTP et un jeton interne. La projection de recherche ne garantit jamais, seule, une disponibilité.

## Messages et événements

Une commande demande une action à un destinataire ; un événement décrit un fait passé ; une requête attend une réponse. L’enveloppe Kafka porte `id`, `type`, `kind`, `version`, `aggregateId`, `correlationId`, `causationId` éventuel, `occurredAt`, `topic` et `payload`. La clé Kafka est l’identifiant d’offre ou de réservation. Il n’existe pas d’ordre global entre topics.

| Message | Émetteur → consommateur | Effet |
| --- | --- | --- |
| `OffrePubliee` | Partenaires → Catalogue | Projection avec révision croissante |
| `DebiterClient` | Réservations → Paiements | Débit idempotent |
| `PaiementAccepte` / `PaiementRefuse` | Paiements → Réservations | Avancement ou annulation |
| `ConfirmerSejour` | Réservations → Partenaires | Confirmation de l’hébergeur |
| `SejourConfirmeParPartenaire` / `SejourRefuseParPartenaire` | Partenaires → Réservations | Confirmation ou compensation |
| `AnnulerSejour` / `SejourAnnuleParPartenaire` | Réservations ↔ Partenaires | Annulation après confirmation |
| `RembourserClient` / `PaiementRembourse` | Réservations ↔ Paiements | Remboursement ou neutralisation |
| `ReservationConfirmee` / `ReservationAnnulee` | Réservations → Notifications | File de notifications |

Les commandes ont un identifiant stable par réservation et opération. Les événements d’offre incorporent leur révision. Les enveloppes invalides vont dans une dead-letter queue. Un changement incompatible exige une nouvelle version, une coexistence des consommateurs et des tests de contrat.

## Saga orchestrée

Temporal orchestre les étapes ; MongoDB conserve les états métier et intentions de commandes. Les activités rejouées retrouvent cet état. L’orchestration est retenue malgré seulement quatre étapes, car l’ordre des compensations et la reprise financière sont critiques. Notifications reste en chorégraphie et ne conditionne pas la confirmation.

```mermaid
sequenceDiagram
    actor V as Voyageur
    participant R as Réservations / Temporal
    participant P as Paiements
    participant H as Partenaires
    participant N as Notifications
    V->>R: Créer réservation
    R->>R: Transaction : créneau unique + EN_ATTENTE + saga
    R-->>V: 201, échéance de paiement
    V->>R: Demander paiement
    R-->>V: 202, identifiant de saga
    Note over R,H: Commandes et réponses via outbox et Kafka
    R->>P: DebiterClient
    P-->>R: PaiementAccepte
    R->>H: ConfirmerSejour
    H-->>R: SejourConfirmeParPartenaire
    R->>R: CONFIRMEE + outbox
    R-->>N: ReservationConfirmee
    V->>R: Consulter état
    R-->>V: CONFIRMEE
```

```mermaid
sequenceDiagram
    participant R as Saga Réservations
    participant P as Paiements
    participant H as Partenaires
    Note over R,H: Messages via Kafka ; état sauvegardé à chaque réponse
    R->>R: Bloquer le créneau
    R->>P: DebiterClient, clé stable
    P-->>R: PaiementAccepte
    R->>H: ConfirmerSejour
    H-->>R: SejourRefuseParPartenaire
    R->>R: REFUND_PENDING + outbox
    R->>P: RembourserClient
    P-->>R: PaiementRembourse
    R->>R: Transaction : libérer le créneau + ANNULÉE + événement
```

| Étape | Transaction locale | Compensation |
| --- | --- | --- |
| 1 | Attribuer le créneau, statut en attente | Libérer le créneau |
| 2 | Débiter le client | Rembourser ou neutraliser un débit incertain |
| 3 | Confirmer auprès du partenaire | Aucune si refus définitif ; annuler le séjour s’il a déjà été confirmé |
| 4 | Confirmer la réservation | Une annulation ultérieure suit son propre parcours |

Un refus définitif du paiement libère directement le créneau. Si Paiements tombe, la réservation reste en attente et les tentatives reprennent. À l’échéance, la neutralisation du débit doit être confirmée avant libération. Si le partenaire ne répond pas, le blocage reste visible jusqu’à résolution : silence et refus ne sont pas équivalents. Une compensation en panne est elle-même reprise et doit déclencher une alerte si elle dure.

## Outbox et idempotence

Pour MongoDB Réservations et Paiements, donnée métier, inbox et outbox sont validées dans une seule transaction sur replica set. L’identifiant unique du créneau occupé empêche deux réservations concurrentes. Le relais marque la sortie publiée après l’accusé Kafka. Pour MongoDB Partenaires, modification et événement sont intégrés dans le même document atomique. Un crash après publication peut produire un doublon, traité par le consommateur.

Paiements sérialise les opérations par réservation. Un remboursement reçu avant un débit crée une marque empêchant ce débit tardif. Elasticsearch ignore les anciennes révisions. Notifications utilise une clé événement/destinataire. Un crash entre acceptation SMTP et sauvegarde locale peut néanmoins répéter l’e-mail : SMTP ne participe pas à la transaction MongoDB. Un prestataire de paiement réel devra fournir idempotence et réconciliation.

## Sécurité et résilience

| Sujet | Mesure |
| --- | --- |
| Entrée | Port local 8080, HTTP, OWASP CRS/ModSecurity ; aucun port public pour les services, bases ou broker |
| Identité | Keycloak, PKCE S256, JWT courts, vérification de signature, audience, issuer et sujet |
| Autorisation | Usager : ses réservations et paiements ; partenaire : ses offres et réservations ; administrateur : comptes et supervision |
| Réseau | Réseau Docker privé ; HTTP entre services et PLAINTEXT vers Kafka |
| Administration | Administration Keycloak bloquée à l’entrée publique ; métriques privées ; aucune route Swagger publique |
| Secrets | Secrets générés localement, exclus de Git et des images |
| Dépendances | Lockfiles, audit npm, Trivy et Dependabot |
| Résilience | Timeouts, retry borné pour lectures idempotentes, backoff, circuits et plafonds d’appels simultanés |
| Dégradation | Cache de recherche récent ; disponibilité inconnue si Réservations tombe ; frontend charge les modules indépendamment |

La désactivation d’un compte bloque le renouvellement ; un JWT déjà délivré reste valable jusqu’à son expiration, fixée à soixante secondes. Les bases, Redis, Elasticsearch, contrôleurs Kafka et Temporal utilisent encore des flux internes non chiffrés dans la démonstration ; la cible doit étendre le chiffrement à ces flux. La version locale utilise HTTP sans certificat.

## Vue physique cible

```mermaid
flowchart TB
    U[Utilisateurs européens] --> CDN[CDN : fichiers statiques]
    U --> W[Entrée HTTPS / WAF / répartition géographique]
    W --> G
    subgraph CL[Kubernetes Paris et Francfort — cible]
        G[API Gateway : 3]
        K[Keycloak : 2]
        R[Réservations : 3]
        P[Partenaires : 2]
        C[Catalogue : HPA 2 à 20]
        PAY[Paiements : 2]
        N[Notifications : 2]
        T[Temporal haute disponibilité]
        B[Kafka : 3 brokers]
        O[OpenTelemetry / Prometheus / Grafana]
        D[(Stockages privés sauvegardés et répliqués)]
        G --> R & P & C & PAY & N
        G --> K
        R --> T
        R & P & PAY & N & C --> B
        R & P & C & PAY & N & K --> D
        G & R & P & C & PAY & N --> O
    end
```

Les quantités sont des cibles à valider par des mesures. Les topics locaux possèdent vingt-quatre partitions. Une charge ×20 ne signifie pas automatiquement vingt fois plus de répliques ; l’index doit également suivre.

Un quorum de trois brokers réparti 2+1 sur deux régions perd sa majorité si la région à deux brokers tombe. La cible doit choisir des clusters régionaux et une reprise maîtrisée, ou une troisième zone de quorum adaptée. Les écritures de réservation gardent un propriétaire unique, avec fencing à la bascule pour éviter le split-brain. RPO/RTO et restauration doivent être testés avant ouverture.

Compose reste une démonstration sur une machine : Temporal avec SQLite persistant, Keycloak avec H2 persistant et un nœud Elasticsearch. Les quatre bases métier sont hébergées sur MongoDB Atlas ; aucun serveur MongoDB local n'est lancé. H2 est réservé au Keycloak local et ne constitue pas un stockage partagé pour plusieurs instances. Les exemples Kubernetes décrivent les applications ; les opérateurs de données, certificats publics, DNS, CDN et liens interrégionaux restent des prérequis d’exploitation.

## Présentation en dix minutes

| Durée | Sujet | Support |
| --- | --- | --- |
| 0–2 min | V1, nouveau top 3, ADR-003, recherche extraite en premier | Décision et migration |
| 2–4 min | Domaines, données privées et événements | Vue logique |
| 4–7 min | Saga et refus du partenaire | Succès puis remboursement avant libération |
| 7–9 min | Entrée unique, rôles, panne Paiement | Sécurité et état en attente |
| 9–10 min | Déploiement et limites locales | Vue physique |

Répartir ces séquences entre les membres du groupe. Les schémas Mermaid sont modifiables et rendus par les visualiseurs compatibles.
