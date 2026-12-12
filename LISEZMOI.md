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
- **Actions > debut et fin** : facultatif. Un défi daté (une fête, un événement) ne peut être déclaré qu'entre ces
  deux dates. Pour le rejouer la saison suivante, ajouter une nouvelle ligne avec un nouvel identifiant.
- **Actions > binome** : vide, `oui` (le défi se fait à deux) ou `autre antenne` (à deux, avec quelqu'un d'une autre
  antenne). Le binôme confirme d'un clic dans son carnet.
- **Actions > rejouable** : vide, ou `antenne` (le défi se refait une fois dans chaque antenne ; chaque validation
  rapporte ses points et coche une étape du tour de France). Une seule demande en cours à la fois.
  `mois` : le défi se refait une fois par mois ; les points ne comptent que la première fois, la persévérance
  débloque des badges (3, 5 et 10 mois).
  `saison` : pour les grands rendez-vous (AG, RMC), une fois par saison, et chaque année de participation rapporte
  ses points. Vide : le défi ne se fait qu'une fois (défis de fête datés, « devenir référent·e »).
- **Événements** (onglet créé tout seul) : `titre`, `date`, `antenne` (vide = national), `lien`, `titre_en`, `message` et `message_en` (un mot affiché sous l'événement et repris dans l'e-mail de rappel). Les
  événements des trois prochains mois s'affichent sur le site. Pour les rappels par e-mail (une semaine avant, aux
  personnes qui ont coché la case dans leur profil), lancer une fois la fonction `activerRappels` dans Apps Script.
- **Réglages > mur_photo** : la photo révélée derrière le mur (`mur.jpg`, à déposer dans `docs/`, ou une adresse
  https). **mur_photo_cadre** : la partie à montrer, en % (gauche, haut, largeur, hauteur). Sans photo, le mur
  garde son mot.
- **Chantiers > vague** : un numéro (1, 2, 3…) pour choisir les chantiers proposés en premier ; ceux de la vague 1
  d'abord, puis la 2… Sans numéro, le chantier passe après tous les autres. Dans une même vague, l'ordre change chaque jour.
- **Chantiers > anecdote, anecdote_en, photo** : la récompense affichée une fois le chantier trouvé (une phrase,
  et une adresse https d'image). Chaque jour, chacun·e reçoit cinq chantiers à deviner parmi ceux qui lui restent.
- **Vitesse** : le catalogue est gardé dix minutes en mémoire côté Google. Une modification du Sheet (défis,
  événements, réglages…) peut donc mettre jusqu'à dix minutes à apparaître sur le site.
- **Qui valide** : le rôle `salarié·e` valide pour toutes les antennes ; les autres référent·es valident les
  demandes de leur antenne et les défis réalisés chez elle.
- **Parcours > regle** : vide en général. `tous` pour un parcours de saison dont il faut valider chaque défi
  (« D'une fête à l'autre »).
- **Récompenses** : les paliers du mur collectif. `seuil` (points) et `recompense` (le texte affiché). Le dernier
  seuil est l'objectif du mur. Le compteur collectif repart de zéro à chaque saison, le 1er septembre ; pour choisir
  une autre date, ajouter la ligne `saison_debut` dans Réglages. Les points de chaque personne, eux, se gardent.
- **Réglages > mur_titre et mur_mot** : le titre du mur et le mot qui apparaît derrière les briques.
- **Bingo** : une ligne par grille de saison. `nom`, `debut`, `fin`, puis neuf identifiants de défis (`case1` à
  `case9`, de gauche à droite et de haut en bas). Le site montre la grille en cours, sinon la prochaine.
- **Chantiers** : le jeu « Devine les chantiers ». `id` (un mot sans espace), `antenne`, `nom` (la réponse), `lieu`
  (autre réponse acceptée, par exemple la commune), `lat` et `lon` (la position ; le site ne reçoit qu'un arrondi),
  `indice`, `autres_reponses` (séparées par des points-virgules). Les réponses ne sont jamais envoyées au site avant
  d'être trouvées. Les majuscules, les accents, les tirets et « Saint »/« St » ne comptent pas.
- **Antennes > lat et lon** : la position de l'antenne sur la carte du profil (tour de France des antennes).
- **Bravos** et **Chantiers trouvés** : remplis par le site (bravos de la photothèque, chantiers devinés).
- **Version anglaise** : le drapeau en haut à droite bascule le site. Les textes du site sont dans `docs/en.js`. Pour
  le contenu du Sheet, remplir les colonnes `…_en` (`titre_en`, `texte_lien_en`, `nom_en`, `recompense_en`,
  `indice_en`) et les réglages `niveau1_en`, `mur_titre_en`, `mur_mot_en` ; une case vide affiche le français.
- **Bénévoles** : la colonne `parrain` garde qui a fait découvrir le carnet. La colonne `role` donne accès à la validation (`référent·e`) ou à tout (`salarié·e`).
  La colonne `mot_de_passe` contient une empreinte illisible, jamais le mot de passe. La vider oblige la personne à en
  choisir un nouveau par « Mot de passe oublié ».
- **Hauts faits** : toutes les déclarations. On peut aussi valider à la main en changeant la colonne `statut`.
  `lieu` est l'antenne où le défi a été réalisé, `avec` et `avec_statut` le binôme et sa réponse. Un défi réalisé dans
  une autre antenne, ou en binôme avec quelqu'un d'une autre antenne, compte aussi pour la part de mur de celle-ci.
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
node test/jeux.test.js
```

```bash
node test/langue.test.js
```

```bash
node test/parcours.e2e.js
```

Les deux premiers vérifient les règles (connexion, déclaration, validation, droits, mur, binôme, jeux). Le troisième
vérifie que chaque texte a sa traduction anglaise. Le dernier joue le parcours complet dans un
navigateur (il demande Playwright). Tous tournent sur une imitation des services Google : ils ne remplacent pas un
essai sur le vrai Sheet.
