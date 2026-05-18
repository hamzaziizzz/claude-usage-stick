# claude-usage-web

Local web app for Claude Code usage tracking. It polls Anthropic, reads 5-hour and 7-day usage headers, and shows browser dashboard with PIN-locked local token storage.

Recommended repository name:

```text
claude-usage-web
```

## Features

- Live usage bars for both unified rate-limit windows
- Reset countdowns for 5-hour and 7-day buckets
- Local PIN lock with AES-256-GCM encrypted token storage
- Manual refresh plus background polling every 30-300 seconds
- Runs on `0.0.0.0`
- Docker service with persistent encrypted config and auto-restart

## Run Without Docker

Requirements:
- Node.js 18+
- Claude OAuth token from `claude setup-token`

Start:

```bash
npm start
```

Open:

```text
http://127.0.0.1:3000
```

Or from another device on same network:

```text
http://YOUR-LAN-IP:3000
```

Default local config path:

```text
server/local-config.json
```

## Run With Docker

Start:

```bash
docker compose up -d --build
```

Stop:

```bash
docker compose down
```

Persistent encrypted config:

```text
docker-data/local-config.json
```

Auto-start:
- service uses `restart: unless-stopped`
- Docker itself must start on boot/login

## Usage

First run:
1. Enter app name, Claude OAuth token, PIN, and refresh interval
2. Click `Save and Start`

Later runs:
1. Start app or container
2. Open browser
3. Enter PIN only

`Lock` button clears decrypted token from server memory and returns app to PIN screen. Encrypted saved token stays on disk.
`Poll interval` can be changed during runtime from dashboard without re-running setup.

## Project Structure

```text
server/
  app.js
  public/
    index.html
    app.js
    styles.css
Dockerfile
compose.yaml
package.json
```

## Security Notes

- Token encrypted at rest with AES-256-GCM
- PIN not stored
- Decrypted token stays in memory only while unlocked
- `server/local-config.json` and `docker-data/` are gitignored

## License

MIT
