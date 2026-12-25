# Serveur de comptes Last One

Node 24 et SQLite, un seul conteneur. Il garde les e-mails, les mots de passe hachés, les joueurs et les parties.

## Installer

1. Faire pointer un sous-domaine vers le serveur, par exemple `last-one.exemple.fr`.
2. `cp .env.example .env`, le remplir, puis `docker compose up -d --build`.
3. Ajouter le sous-domaine au proxy HTTPS déjà en place, vers `127.0.0.1:8787` (port modifiable avec `HOST_PORT` dans `.env`).

nginx (certificat à part, par exemple avec certbot) :

```
server {
  listen 443 ssl;
  server_name last-one.exemple.fr;
  client_max_body_size 5m;
  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```

Caddy :

```
last-one.exemple.fr {
  reverse_proxy 127.0.0.1:8787
}
```

Vérifier : `https://last-one.exemple.fr/health` doit répondre `{"ok":true}`.

## Brancher l'appli

- En ligne : créer la variable `API_URL` du dépôt GitHub (Settings, Secrets and variables, Actions, Variables), puis relancer la mise en ligne.
- APK : `VITE_API_URL=https://last-one.exemple.fr npm run build:android`, puis `./gradlew assembleRelease` dans `android/`.

Sans cette adresse, l'appli se compile sans compte.

## Partage en direct

Un QR code contient un jeton (table `shares`) qui pointe vers une fiche du compte. `/api/live` la lit et l'écrit sans compte ; une écriture n'est acceptée que sur la dernière révision. Mettre le serveur à jour avant l'appli.

## Sauvegarder la base

```
docker compose exec last-one node -e "new (require('node:sqlite').DatabaseSync)('/app/data/last-one.db').exec(\"VACUUM INTO '/app/data/copie.db'\")"
docker compose cp last-one:/app/data/copie.db ./last-one-copie.db
docker compose exec last-one rm /app/data/copie.db
```
