# La marelle de l'engagement

Le carnet des bénévoles : chacun·e déclare ses actions (avec une photo si possible), un·e référent·e valide, les points
s'additionnent. On crée son carnet avec son e-mail (vérifié une fois par un code), puis on se connecte avec son e-mail ou son pseudo et un
mot de passe. Le site est hébergé par GitHub Pages, les données vivent dans un Google Sheet et les photos dans Google Drive.

| Dossier | Contenu |
|---|---|
| `docs/` | Le site (ce que GitHub Pages publie) |
| `apps-script/Code.gs` | Le programme à coller dans le Google Sheet |
| `test/` | Les tests, avec une imitation des services Google |

## Installation côté Google (une seule fois, 10 minutes)

À faire avec le compte Google de l'association qui portera le service : le programme tourne en son nom et les e-mails
de connexion partent de son adresse.

1. Dans le Drive partagé choisi, créer un dossier puis un Google Sheet vide à l'intérieur.
2. Dans le Sheet : **Extensions > Apps Script**. Remplacer tout le contenu par celui de `apps-script/Code.gs`, enregistrer.
3. Choisir la fonction **installer** dans la barre du haut et cliquer **Exécuter**. Accepter les autorisations demandées
   (Sheet, Drive, envoi d'e-mails). Les onglets, le catalogue de départ et le dossier « Hauts faits, photos » se créent.
4. **Déployer > Nouveau déploiement > Application Web**. Exécuter en tant que : **Moi**. Accès : **Tout le monde**.
5. Copier l'adresse obtenue (elle finit par `/exec`) dans `docs/config.js`.

Après chaque modification de `Code.gs` : **Déployer > Gérer les déploiements > Modifier > Nouvelle version**
(l'adresse ne change pas).

## Installation côté GitHub

Dans le dépôt : **Settings > Pages > Deploy from a branch**, branche `main`, dossier `/docs`.

## Au quotidien, dans le Sheet

- **Actions**, **Parcours**, **Paliers**, **Antennes**, **Réglages** : le contenu du site. Toute modification apparaît
  au prochain chargement. Pour retirer une action, mettre `non` dans la colonne `actif` plutôt que supprimer la ligne.
- **Actions > lien et texte_lien** : facultatif. Une adresse `https://…` ou une adresse e-mail dans `lien` ajoute un
  bouton sur la fiche du défi ; `texte_lien` est le texte du bouton (« Écrire au Conseil d'administration »).
- **Parcours** : un nom, puis jusqu'à huit défis (colonnes `etape1` à `etape8`, dans n'importe quel ordre). Le site les
  regroupe par niveau ; le badge s'obtient avec au moins un défi validé dans chaque niveau du parcours.
- **Quêtes** : une ligne par quête. `nom` (« Quête de décembre »), `action` (l'identifiant d'un défi de l'onglet
  Actions), `debut` et `fin` (dates incluses), `bonus` (points en plus, 0 pour une simple mise en avant). La quête
  s'affiche en haut des défis entre ces deux dates ; le bonus est acquis si le défi est déclaré pendant la quête.
- **Bénévoles** : la colonne `role` donne accès à la validation (`référent·e`) ou à tout (`salarié·e`).
  La colonne `mot_de_passe` contient une empreinte illisible, jamais le mot de passe. La vider oblige la personne à en
  choisir un nouveau par « Mot de passe oublié ».
- **Hauts faits** : toutes les déclarations. On peut aussi valider à la main en changeant la colonne `statut`.
- **Réglages > inscription** : `ouverte` (tout le monde peut créer son carnet) ou `liste` (seules les adresses déjà
  présentes dans l'onglet Bénévoles).
- **Réglages > domaine_validation** : `concordia.fr` par défaut. Toute personne inscrite avec une adresse de ce domaine
  peut valider les hauts faits des autres, sans toucher à la colonne `role`. Plusieurs domaines : les séparer par une
  virgule. Vider la valeur désactive la règle. Dans tous les cas, personne ne valide sa propre demande, et « Devenir
  bénévole référent·e » reste validé par l'équipe salariée (colonne `role`).
- Les photos validées se rangent toutes seules dans « Validées, réutilisables » ou « Validées, preuve seulement ».

Ne pas renommer les onglets ni les en-têtes de colonnes.

## Limites connues

- Chaque action prend une à trois secondes : c'est le temps de réponse de Google Apps Script.
- Les aperçus des photos sont stockés dans l'onglet caché « Vignettes ». Au-delà de quelques milliers de photos,
  le Sheet ralentira : ce sera le moment de passer à une vraie base de données.
- Google limite le nombre d'e-mails envoyés par jour par compte.

## Tests

```bash
node test/logique.test.js
```

```bash
node test/parcours.e2e.js
```

Le premier vérifie les règles (connexion, déclaration, validation, droits). Le second joue le parcours complet dans un
navigateur (il demande Playwright). Les deux tournent sur une imitation des services Google : ils ne remplacent pas un
essai sur le vrai Sheet.
