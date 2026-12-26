# Definition of done

**[T]** couvert par un test automatique · **[N]** vérifié à la main dans un navigateur de bureau, tailles téléphone et tablette simulées · **[ ]** reste à faire

## Yams classique
- [T] 13 lignes, valeurs impossibles refusées
- [T] Bonus de 35 à 63 pile, rien à 62
- [T] Barrer, corriger, effacer, annuler jusqu'à la feuille vide
- [T] Corriger une partie terminée recalcule le gagnant
- [T] Aller-retour QR à 10 joueurs
- [T] Aller-retour JSON
- [N] Portrait et paysage, reprise après rechargement

## Yams 6 colonnes
- [T] 15 lignes : + et − à la place de la chance, « moins de 8 » (50 points) sous le yams
- [T] − strictement inférieur à + dans chaque colonne, une ligne barrée n'impose rien
- [T] + et − hors bonus
- [T] Six colonnes dans l'ordre demandé
- [T] Ordre forcé descendant et montant, « Barrer » pour avancer
- [T] Verrou « sec » des colonnes 5 et 6, sauf pour barrer
- [T] Doublage bonus inclus, colonnes 4 et 6 seulement
- [T] Case passée d'une colonne forcée : corrigeable, effaçable seulement si c'est la dernière
- [T] Aller-retour QR à 6 joueurs, grille pleine, et lecture d'une image de QR générée
- [T] Aller-retour JSON
- [N] Portrait et paysage, téléphone et tablette
- [N] Lien partagé ouvert en lecture seule

## 421
- [T] Manches, points négatifs, correction d'une manche passée
- [T] Nom obligatoire pour terminer
- [T] Le plus haut gagne, chaque ex æquo reçoit une victoire
- [T] Palmarès : parties en cours exclues, corrections et suppressions suivies
- [T] Aller-retour QR (totaux) et JSON
- [N] Portrait et paysage, à 4 et 10 joueurs

## Commun
- [T] Imports malformés, incohérents ou trop récents refusés, migrations enchaînées
- [T] Mêmes clés et mêmes variables en FR et en EN
- [N] Bascule FR/EN sans rechargement
- [N] Base vidée : écran de restauration, puis données retrouvées depuis le JSON
- [N] Rechargement hors ligne, serveur arrêté
- [N] Nouvelle version chargée toute seule, jamais pendant une saisie
- [ ] Installation sur un vrai Android et un vrai iPhone
- [ ] Scan caméra d'un QR entre deux téléphones, cas le plus dense compris
- [ ] Export JSON par la feuille de partage iOS et Android
- [ ] Lisibilité autour d'une vraie table

## Comptes
- [T] Codes, mots de passe, limites d'essais, Google (simulé), isolation, suppression
- [T] Synchronisation : la plus récente gagne, fiches illisibles ignorées
- [T] Synchronisation toutes les 5 secondes appli affichée, reprise après un réveil sans réseau ou une base coupée par iOS
- [N] Deux navigateurs et le vrai code du serveur : inscription, hors ligne, suppression, session expirée, mot de passe oublié
- [ ] Installation sur le serveur, vrais e-mails, vrai Google

## Partage en direct
- [T] Saisies simultanées gardées, hors ligne puis renvoi, réponse perdue, annulation, partie terminée, arrêt, expiration
- [T] Un invité ne change ni les joueurs, ni le jeu, ni une partie terminée
- [T] Copie dans ses parties, QR code hors ligne compris
- [N] Deux navigateurs et le vrai code du serveur : invité sans compte, coupure, fin, connexion puis ajout, arrêt du partage
- [T] Partage malgré une requête perdue, raison affichée si le direct ne démarre pas
- [ ] Deux vrais téléphones, avec le vrai serveur et Google

## APK
- [N] Émulateur Android 37 : compte, partie, bouton retour, export, retour de Google (simulé)
- [ ] Vrai téléphone, scan caméra
