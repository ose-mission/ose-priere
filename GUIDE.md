# OSE. — Guide de mise en ligne (semaine 1)

Ce que fait cette première version :
- inscription et connexion (e-mail + mot de passe, mot de passe oublié) ;
- trois cercles : **Équipe**, **Intercesseurs**, **Abonné·e** (ceux qui vous suivent) ;
- sujets de prière par cercle, bouton **« J'ai prié »**, compteur, statut **Exaucé** ;
- l'équipe publie, modifie et supprime les sujets, et choisit le cercle de chaque membre ;
- appli installable sur l'écran d'accueil du téléphone.

Coût : 0 €. Tout tient dans la formule gratuite de Firebase (« Spark », sans carte bancaire) et dans GitHub Pages (gratuit).

Compte environ 45 minutes la première fois, sur ordinateur de préférence.

---

## Étape 1 — Créer le projet Firebase

1. Va sur https://console.firebase.google.com et connecte-toi avec un compte Google (idéalement un compte dédié à OSE., pas ton compte perso).
2. **Créer un projet** → nom : `ose-priere` → tu peux désactiver Google Analytics.
3. Vérifie en bas à gauche que la formule est **Spark** (gratuite). N'active jamais « Blaze » : c'est la formule payante.

## Étape 2 — Déclarer l'application web

1. Sur la page d'accueil du projet, clique sur l'icône **`</>`** (Web).
2. Nom : `OSE. Prière`. Ne coche pas « Firebase Hosting ».
3. Firebase affiche un bloc `const firebaseConfig = { ... }`.
4. Ouvre le fichier **`firebase-config.js`** et remplace chaque `A_REMPLIR` par les valeurs affichées (apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId).

Ces valeurs ne sont pas secrètes : la protection des données repose sur les règles de l'étape 4.

## Étape 3 — Activer la connexion par e-mail

1. Menu **Authentication** → **Commencer**.
2. Onglet **Sign-in method** → **E-mail/Mot de passe** → activer → Enregistrer.
3. Optionnel : onglet **Templates** → passe les e-mails en français (langue du modèle).

## Étape 4 — Créer la base de données et la protéger

1. Menu **Firestore Database** → **Créer une base de données**.
2. Emplacement : choisis une région européenne (par exemple `eur3 (europe)`), pour rester dans le cadre du RGPD. Ce choix est définitif.
3. Démarre en **mode production**.
4. Onglet **Règles** : efface tout, colle le contenu du fichier **`firestore.rules`**, puis **Publier**.

Ces règles garantissent que :
- personne ne peut se donner un rôle lui-même (toute inscription arrive en « Abonné·e ») ;
- un sujet « Équipe » n'est jamais visible par les intercesseurs ni le public ;
- chacun peut seulement cocher ou décocher **son propre** « J'ai prié ».

## Étape 5 — Mettre l'appli en ligne avec GitHub Pages

1. Crée un compte sur https://github.com (gratuit) si tu n'en as pas.
2. **New repository** → nom : `ose-priere` → **Public** → Create.
3. **Add file → Upload files** → glisse **tout le contenu** du dossier (y compris le dossier `icons`), puis **Commit changes**.
4. **Settings → Pages** → Source : `Deploy from a branch` → Branch : `main` / `(root)` → Save.
5. Après une à deux minutes, l'adresse s'affiche, du type `https://ton-pseudo.github.io/ose-priere/`.

Le dépôt public ne contient que le code et la configuration, aucune donnée : les sujets et les membres restent dans Firebase, protégés par les règles.

## Étape 6 — Autoriser cette adresse dans Firebase

**Authentication → Settings → Authorized domains → Add domain** → ajoute `ton-pseudo.github.io`.

Sans cette étape, la connexion échouera.

## Étape 7 — Te donner les droits « Équipe »

1. Ouvre l'adresse de l'appli et **inscris-toi** (tu arrives en « Abonné·e », c'est normal).
2. Dans la console Firebase → **Firestore Database** → collection `users` → ton document → champ `role` → remplace `public` par `equipe` → Mettre à jour.
3. Recharge l'appli : l'onglet **Membres** apparaît.
4. Ensuite, tout se fait dans l'appli : quand Eloïse et les autres se sont inscrits, passe-les dans le bon cercle depuis **Membres**.

C'est la seule fois où tu passes par la console.

## Étape 8 — Installer sur le téléphone

- **iPhone** : ouvrir l'adresse dans **Safari** → bouton Partager → **Sur l'écran d'accueil**. C'est indispensable pour les notifications à venir (semaine 3).
- **Android** : ouvrir dans **Chrome** → menu ⋮ → **Installer l'application** (ou « Ajouter à l'écran d'accueil »).

---

## Mettre à jour l'appli plus tard

Sur GitHub, ouvre le fichier à remplacer → icône crayon ou **Upload files** pour écraser → Commit. L'appli se met à jour au prochain lancement (parfois il faut la fermer et la rouvrir deux fois).

Quand tu modifies des fichiers, change aussi `ose-v1` en `ose-v2` (puis v3…) en haut de `sw.js` : ça force les téléphones à prendre la nouvelle version.

## Règles d'usage à transmettre à l'équipe

- Pas de prénom, photo ni lieu concernant les enfants et les ados en dehors du cercle **Équipe**.
- Les lieux et situations sensibles restent dans le cercle **Équipe**.
- En cas de doute sur un cercle, choisir le plus restreint.

## Si ça ne marche pas

| Symptôme | Cause probable |
|---|---|
| Écran « Chargement… » qui ne bouge pas | `firebase-config.js` mal rempli |
| « Une erreur est survenue » à la connexion | Domaine non autorisé (étape 6) ou e-mail/mot de passe non activé (étape 3) |
| « Tu n'as pas les droits » | Règles non publiées (étape 4) ou rôle non passé à `equipe` (étape 7) |
| Les modifications n'apparaissent pas | Changer le numéro de version dans `sw.js`, fermer et rouvrir l'appli |

## Prochaines étapes

- **Semaine 2** : nouvelles du terrain et chaîne de prière (créneaux à l'heure de La Réunion et de la France/Belgique).
- **Semaine 3** : notifications et rappels.
- **Semaines 4 à 6** : test avec l'équipe et quelques intercesseurs, puis corrections.
