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
- PWA manifest and service worker for installable fullscreen use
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

Copy the environment template:

```bash
cp .env.example .env
```

Create the Docker-managed data volume:

```bash
docker volume create claude-usage-web_claude-usage-data
```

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
Docker named volume: claude-usage-web_claude-usage-data
Container path: /data/local-config.json
```

The token is not stored in the image and not stored in the repository folder. It is encrypted and stored in Docker-managed volume storage.

Auto-start:
- service uses `restart: unless-stopped`
- Docker itself must start on boot/login

If you previously used the old `./docker-data` bind mount, migrate the existing encrypted config into the named volume before removing `docker-data/local-config.json`:

```bash
docker volume create claude-usage-web_claude-usage-data
docker run --rm -v claude-usage-web_claude-usage-data:/data -v ${PWD}/docker-data:/backup alpine sh -c "cp /backup/local-config.json /data/local-config.json"
```

On PowerShell, use:

```powershell
docker volume create claude-usage-web_claude-usage-data
docker run --rm -v claude-usage-web_claude-usage-data:/data -v "${PWD}/docker-data:/backup" alpine sh -c "cp /backup/local-config.json /data/local-config.json"
```

## Persistent HTTPS With Cloudflare Tunnel

Use a named Cloudflare Tunnel for a stable HTTPS URL that survives restarts.

Requirements:
- Cloudflare account
- A domain managed by Cloudflare
- Docker Desktop starts automatically on system startup

Cloudflare dashboard setup:
1. Open Cloudflare Zero Trust
2. Go to `Networks` -> `Tunnels`
3. Create a tunnel
4. Choose `Docker` as the connector
5. Copy the tunnel token
6. Add a public hostname, for example `claude.yourdomain.com`
7. Set the service target to:

```text
http://claude-usage-web:3000
```

Local setup:

```bash
cp .env.example .env
```

Edit `.env`:

```text
CLOUDFLARED_TOKEN=your_real_tunnel_token
```

Start app plus tunnel:

```bash
docker compose --profile tunnel up -d --build
```

Check logs:

```bash
docker compose logs -f cloudflared
```

Your stable PWA URL will be:

```text
https://claude.yourdomain.com
```

Do not commit `.env`; it contains the tunnel secret.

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

## Fullscreen Mobile App

The dashboard includes PWA support. For fullscreen mobile use, open the app in a mobile browser and install it to the home screen:

- Android Chrome: menu `...` -> `Add to Home screen` or `Install app`
- iPhone Safari: Share -> `Add to Home Screen`

Open the dashboard from the home-screen icon, not from the browser tab. That is what removes browser UI such as the address bar.

Important: real PWA install/service-worker behavior requires a secure context. `localhost` is allowed for testing, but `http://YOUR-LAN-IP:3000` on a phone may only create a shortcut unless you serve it over HTTPS or use a trusted tunnel.

## Project Structure

```text
server/
  app.js
  public/
    index.html
    app.js
    styles.css
    manifest.webmanifest
    service-worker.js
    assets/claude-logo.svg
Dockerfile
compose.yaml
package.json
.env.example
```

## Security Notes

- Token encrypted at rest with AES-256-GCM
- PIN not stored
- Decrypted token stays in memory only while unlocked
- `server/local-config.json`, `.env`, and `docker-data/` are gitignored
- Docker mode stores encrypted config in the `claude-usage-web_claude-usage-data` named volume

## License

MIT
