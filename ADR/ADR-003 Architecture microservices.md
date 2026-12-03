# ADR-003 — Microservices et événements pour Réservio V2

**Date :** 03/12/2026 — **Statut :** Acceptée.

Remplace partiellement l’[ADR-001](ADR-001%20initiale.md) pour le découpage et l’[ADR-002](ADR-002%20MongoDB%20et%20expiration%20TTL.md) pour le stockage et l’expiration. La V1 reste conservée dans son dossier.

## Contexte

La V1 est un monolithe modulaire Node.js/Express : catalogue, recherche, réservations, paiements et notifications partagent un déploiement. L’ADR-002 a introduit MongoDB et une expiration des réservations impayées après quinze minutes.

Le scénario européen du cours prévoit quatre équipes et trente développeurs, avec un budget d’exploitation accru. Les priorités deviennent la déployabilité indépendante, la disponibilité par isolation des pannes et l’élasticité différenciée. La recherche doit absorber une charge ×20 sans multiplier tout le backend. Ce facteur décrit un besoin du scénario, pas une performance mesurée. La fiabilité des réservations reste obligatoire.

## Options

| Option | Avantage | Limite |
| --- | --- | --- |
| Monolithe modulaire | Exploitation et transactions simples | Déploiement et capacité communs |
| Quelques services avec base partagée | Extraction initiale plus facile | Schémas et livraisons restent couplés |
| Microservices, données privées et événements | Livraison et capacité par domaine | Cohérence à terme et exploitation plus complexes |

## Décision

Retenir des microservices alignés sur les domaines métier, une base privée par service et Kafka pour les échanges asynchrones. Une passerelle assure le routage, la validation JWT et la limitation de débit. Les services vérifient également les rôles et la propriété des ressources. Keycloak porte les identités OIDC ; React utilise Authorization Code avec PKCE et conserve les jetons en mémoire.

| Service | Responsabilité | Stockage privé |
| --- | --- | --- |
| Partenaires | Offres, créneaux proposés et confirmation hébergeur | MongoDB |
| Catalogue et recherche | Projection CQRS alimentée par `OffrePubliee` | Elasticsearch |
| Réservations | Attribution des créneaux et saga orchestrée | PostgreSQL, inbox/outbox et état de saga |
| Paiements | Débit, refus, remboursement et registre idempotent | PostgreSQL, inbox/outbox |
| Notifications | Réaction aux événements finaux et reprise des envois | MongoDB |
| Identité | Adaptation des comptes à Keycloak | Base PostgreSQL propre à Keycloak |

La passerelle ne détient pas de données métier ; Redis conserve ses compteurs de débit. Aucun service ne lit directement la base d’un autre. Node.js/Express et React sont conservés pour réutiliser le projet : Spring dans le schéma du cours illustre une technologie possible.

## Saga et messages fiables

Temporal orchestre les quatre étapes : bloquer le créneau, débiter, confirmer auprès du partenaire, confirmer la réservation. En cas de refus du partenaire, rembourser puis libérer le créneau. Les notifications suivent une chorégraphie et ne bloquent pas la saga.

Chaque changement SQL et son message sortant sont validés dans la même transaction. Partenaires utilise une outbox embarquée dans le document MongoDB modifié atomiquement. Un relais publie vers Kafka après commit. Les publications peuvent être répétées : inbox, identifiants stables et contraintes uniques empêchent de répéter les effets métier. Un prestataire externe doit aussi prendre en charge l’idempotence et la réconciliation.

Le délai de quinze minutes est conservé pour commencer le paiement. Le TTL de suppression automatique est remplacé : les traces doivent survivre aux compensations. Si un débit est incertain à l’échéance, le remboursement ou la neutralisation précède la libération. Un timeout partenaire n’est pas assimilé à un refus : le créneau reste bloqué jusqu’à résolution. Une saga durable remplace la transaction distribuée 2PC.

## Migration

Adopter le **Strangler Fig** : passerelle devant la V1, recherche extraite en premier pour son élasticité, paiement ensuite pour isoler les pannes, puis réservations et partenaires. Une seule source écrit chaque donnée à chaque étape ; les bascules exigent rattrapage des données, comparaison et procédure de retour.

La V2 est construite séparément avec de nouveaux volumes Docker. Les données V1 ne sont pas migrées automatiquement. Une migration réelle doit traiter les correspondances d’identifiants, les réservations en cours et les mots de passe Keycloak, éventuellement par réinitialisation.

## Conséquences

Les services peuvent être livrés séparément ; le catalogue peut être répliqué sans multiplier le paiement. Une panne de notification ne remet pas en cause une réservation confirmée. L’isolation dépend aussi des timeouts, reprises bornées, circuits et ressources allouées.

Les lectures deviennent parfois décalées, les opérations exposent leurs états intermédiaires et les compensations peuvent attendre une dépendance indisponible. Contrats compatibles, traces corrélées, métriques, alertes sur les sagas bloquées, sauvegardes et procédures de reprise sont indispensables.

## Mise en œuvre

Le [backend V2](../Reservio%20V2/Reservio-back/README.md) fournit le code événementiel et Docker Compose. Le [dossier V2](../Reservio%20V2/docs/Dossier-V2.md) détaille les vues, échanges, saga, sécurité et présentation.

Compose constitue une démonstration locale : une machine, certificats locaux, serveur Temporal de développement persistant et prestataires simulés. Kubernetes Paris–Francfort, le CDN et la haute disponibilité des stockages sont une cible de déploiement distincte ; le lancement local ne les met pas en place.
