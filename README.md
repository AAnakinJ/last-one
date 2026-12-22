# Last One

PWA de comptage de score pour jeux de dés : Yams, Yams 6 colonnes et 421. Tout reste sur l'appareil, sans compte ni serveur.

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
- `src/share` : instantané QR.
- `src/ui`, `src/i18n` : écrans et textes FR/EN.

## Ajouter un jeu

Écrire un `GameModule` dans `src/modules`, puis l'ajouter à `MODULES` dans `registry.ts`. Les tests de traduction et d'aller-retour QR le couvrent d'office.

## Changer les règles d'un jeu

Incrémenter `rulesVersion` dans le module et garder l'ancienne feuille pour les versions précédentes, comme dans `src/modules/yams6.ts` : les parties commencées conservent leur grille.

## Changer le format des données

Incrémenter `SCHEMA_VERSION` dans `src/storage/schema.ts` et ajouter une étape à `BACKUP_MIGRATIONS` et `QR_MIGRATIONS`. Si la structure IndexedDB change, incrémenter aussi la version dans `src/storage/db.ts`.

## Mise en ligne

Appli : https://aanakinj.github.io/last-one/

Chaque envoi sur `main` lance les tests, puis publie l'appli si tout passe.
