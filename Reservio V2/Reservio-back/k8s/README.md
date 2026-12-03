# Déploiement applicatif Kubernetes

Ces manifests préparent la cible du cours ; aucun cluster n’est créé ou déployé. Génération : `node scripts/kubernetes.js`. La base contient sept Deployments, sept Services privés, les budgets de perturbation et le HPA Catalogue 2–20. Paris et Francfort sont des variantes à adapter aux labels du fournisseur ; les comptes de répliques s’appliquent à chaque installation de la variante, pas automatiquement au total interrégional.

Avant déploiement, remplacer le registre et le domaine `.invalid`, fournir des Secrets `reservio-<service>-env` et `reservio-<service>-tls` (fichiers `ca.crt`, `tls.crt`, `tls.key`). Chaque Secret d’environnement contient uniquement les accès nécessaires : `DATABASE_URL` pour Réservations/Paiements ; `MONGODB_URI` et `MONGODB_DB_NAME` pour Partenaires/Notifications ; `KC_SERVICE_SECRET` pour Identité ; jeton interne pour les appels internes. Utiliser un gestionnaire de secrets et des certificats distincts avec renouvellement.

Provisionner PostgreSQL, MongoDB, Elasticsearch, Redis, Temporal, Kafka, Keycloak (deux répliques avec configuration de cache adaptée), leurs Services et sauvegardes. Adapter les URL, le chiffrement des connexions aux bases et les droits Kafka par topic. L’exemple ne crée pas de stockage de production. Les services applicatifs utilisent déjà mTLS HTTP ; la politique réseau limite l’entrée au namespace applicatif et à la supervision. Restreindre également les sorties après définition des adresses des dépendances.

L’entrée publique WAF/HTTPS et le frontend doivent être déployés et étiquetés `system=reservio` pour accéder à la passerelle ; ils présentent un certificat client valide. Ne pas exposer les Services internes par LoadBalancer. Installer metrics-server pour le HPA. Le CDN ne sert que les fichiers statiques ; les API authentifiées ne doivent pas être mises en cache publiquement.

Pour une base partagée entre régions, désigner une région d’écriture et tester le fencing lors des bascules. Une majorité Kafka 2+1 ne tolère pas la perte de la région à deux brokers. Ne pas appliquer les deux variantes comme une promesse de haute disponibilité : choisir et tester la stratégie de reprise, RPO/RTO et restauration décrite dans le dossier.

Validation de rendu avec un outil Kustomize acceptant les ressources parentes :

```sh
kubectl kustomize k8s/paris --load-restrictor=LoadRestrictionsNone
kubectl kustomize k8s/francfort --load-restrictor=LoadRestrictionsNone
```

Valider ensuite les schémas avec kubeconform et les politiques du cluster avant un éventuel `apply`.
