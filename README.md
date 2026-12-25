# Last One

PWA de comptage de score pour jeux de dés : Yams, Yams 6 colonnes et 421. Hors ligne d'abord. Les comptes, qui synchronisent les parties entre téléphones, s'activent en branchant le serveur de `server/`.

```
npm install
npm run dev        # développement
npm test           # tests unitaires
npm run build      # vérifie les types, puis produit dist/
npm run preview    # sert dist/ sur le port 4173
```

`dist/` se dépose tel quel sur n'importe quel hébergement statique **en HTTPS** (obligatoire pour l'installation, le hors-ligne et la caméra), à la racine ou dans un sous-dossier.

## Structure

- `src/core` : types, moteur (saisie, annulation, fin de partie), palmarès. Ne connaît aucun jeu.
- `src/modules` : un fichier par jeu, plus `registry.ts`.
- `src/storage` : IndexedDB, schéma strict, migrations, sauvegarde JSON.
- `src/share` : instantané QR (sans réseau) et copie d'une partie partagée dans ses propres parties.
- `src/account` : connexion et synchronisation ; la modification la plus récente gagne. `live.ts` : partie partagée en direct ; chaque saisie est rejouée sur le dernier état du serveur, donc deux saisies simultanées sont gardées.
- `server` : serveur de comptes, à héberger soi-même.
- `android` : projet Capacitor de l'APK.
- `src/ui`, `src/i18n` : écrans et textes FR/EN.

## Ajouter un jeu

Écrire un `GameModule` dans `src/modules`, puis l'ajouter à `MODULES` dans `registry.ts`. Les tests de traduction et d'aller-retour QR le couvrent d'office.

## Changer les règles d'un jeu

Incrémenter `rulesVersion` dans le module et garder l'ancienne feuille pour les versions précédentes, comme dans `src/modules/yams6.ts` : les parties commencées conservent leur grille.

## Changer le format des données

Incrémenter `SCHEMA_VERSION` dans `src/storage/schema.ts` et ajouter une étape à `BACKUP_MIGRATIONS` et `QR_MIGRATIONS`. Si la structure IndexedDB change, incrémenter aussi la version dans `src/storage/db.ts`.

## Mise en ligne

Appli : https://last-one.a1nakinj.com/

Chaque envoi sur `main` lance les tests, puis publie l'appli si tout passe.

## APK

```
npm run build:android
cd android && ./gradlew assembleRelease
```

Java et le SDK Android sont nécessaires. La clé de signature est lue dans `~/last-one-signature` (ou `LAST_ONE_SIGNATURE`) et ne doit jamais entrer dans le dépôt. Augmenter `version` dans `package.json` avant chaque nouvel APK.
