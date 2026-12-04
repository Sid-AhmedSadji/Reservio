# Tests de charge — présentation

## Démonstration de 3 000 requêtes

Avec Docker Desktop et l'application déjà démarrés, ouvrir un terminal dans `Reservio V2/Reservio-back` :

```powershell
npm run test:load:3000
```

25 utilisateurs virtuels se partagent 1 000 parcours. Chaque parcours envoie 3 requêtes GET : liste du catalogue, recherche par mot, filtre sur Paris. Cela représente **3 000 requêtes au total**, et non 3 000 utilisateurs simultanés. Il n'y a aucun appel de préparation, redirection suivie ou écriture dans la base. Les détails et plannings sont exclus de ce profil pour conserver le nombre exact, même si le catalogue est vide.

Prévoir environ une minute avec une API réactive. Une pause d'une seconde sépare les parcours ; le test s'arrête au plus tard après cinq minutes, plus le délai de fin. S'il est interrompu ou dépasse ce délai, le total peut être inférieur : le seuil `http_reqs: count==3000` vérifie que toutes les requêtes ont été effectuées. Les erreurs HTTP et les réponses JSON sont aussi contrôlées.

Pendant la présentation :

1. Montrer le catalogue avec des offres représentatives.
2. Lancer la commande et montrer sa progression dans le terminal.
3. Dans un deuxième terminal, lancer `docker stats` pour observer CPU et mémoire.
4. À la fin, ouvrir le rapport avec cette commande dans le premier terminal :

```powershell
$rapport = Get-ChildItem ./tests/load/results -Directory -Filter '*-presentation' | Sort-Object Name -Descending | Select-Object -First 1
Start-Process -FilePath (Join-Path $rapport.FullName 'rapport.html')
```

Présenter le total de requêtes, le taux d'erreurs et le p95 (95 % des durées sont inférieures à cette valeur). Les graphiques du rapport sont disponibles après le test. `Ctrl+C` permet d'interrompre le test. Chaque lancement conserve ses propres résultats datés.

## Autres profils

Depuis `Reservio V2/Reservio-back`, avec Docker Desktop et le site démarrés :

```powershell
npm run test:load
npm run test:load:demo
npm run test:load:charge
```

| Commande | Utilisateurs virtuels | Durée prévue |
| --- | --- | --- |
| `test:load` | 1 | 20 secondes |
| `test:load:demo` | Montée à 5, 10 puis 25, palier et descente | 2 minutes |
| `test:load:charge` | Montée à 10, 25, 50 puis 100, palier et descente | 5 minutes |

Prévoir en plus le téléchargement initial de l'image k6, la préparation et jusqu'à 10 secondes de fin des requêtes. Le conteneur k6 est temporaire ; aucun Grafana ni service de supervision n'est ajouté au Compose.

## Parcours testé

Chaque utilisateur consulte la liste des offres, effectue une recherche par mot et filtre sur Paris. Si le catalogue contient des offres, il consulte aussi un détail et son planning. Une pause d'une seconde sépare les parcours.

Les requêtes passent par la gateway Traefik puis Catalogue et MongoDB Atlas ; le planning appelle aussi Réservations. Aucun compte, paiement, réservation ou offre n'est créé. Ce test ne mesure pas la capacité des écritures, de Kafka, de la connexion Keycloak ou du rendu React dans un navigateur.

Créer quelques offres et créneaux depuis le site avant la présentation pour tester des résultats représentatifs. Un catalogue vide est accepté, mais les détails et plannings sont alors ignorés et le test le signale. Ne pas supprimer ou archiver les offres pendant l'exécution.

## Présenter les résultats

1. Montrer le catalogue et les offres utilisées.
2. Lancer `npm run test:load:demo` et expliquer la montée progressive des utilisateurs.
3. Dans un second terminal, `docker stats` permet de voir CPU et mémoire pendant le test.
4. Ouvrir le fichier **rapport.html** indiqué à la fin : les graphiques sont consultables hors ligne.
5. Présenter le débit en requêtes/seconde, le taux d'erreurs et la latence **p95** : 95 % des durées mesurées sont inférieures à cette valeur.

Chaque exécution crée un dossier daté sous `tests/load/results/`, contenant le rapport HTML, `summary.json`, le journal et les paramètres d'exécution. Aucun résultat n'est écrasé.

Objectifs de démonstration : moins de 1 % d'erreurs HTTP, plus de 99 % de vérifications réussies et latence API p95 inférieure à 1 500 ms. Ce sont des objectifs à discuter, pas des performances garanties. Un seuil dépassé fait échouer la commande et reste visible dans les rapports.

Les utilisateurs virtuels sont des parcours simultanés, pas un nombre fixe de requêtes/seconde. Le générateur et l'application partagent la machine ; Atlas et la connexion Internet influencent les résultats. Ces mesures locales ne prouvent pas la capacité maximale d'un déploiement de production.

Documentation : [rapports HTML k6](https://grafana.com/docs/k6/latest/results-output/web-dashboard/) et [seuils k6](https://grafana.com/docs/k6/latest/using-k6/thresholds/).
