const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const crypto = require("crypto");

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3000);
const API_TIMEOUT_MS = 15000;
const DEFAULT_POLL_SEC = 120;
const MIN_POLL_SEC = 30;
const MAX_POLL_SEC = 300;
const CONFIG_PATH = process.env.CONFIG_PATH || path.join(__dirname, "local-config.json");
const PUBLIC_DIR = path.join(__dirname, "public");
const MESSAGES_ENDPOINT = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const PROBE_MODEL = "claude-haiku-4-5-20251001";
const USER_AGENT = "claude-usage-web/1.0.0";

let encryptedConfig = loadConfig();
let session = {
  unlocked: false,
  token: null,
  usage: null,
  error: null,
  fetchedAt: 0,
  polling: null,
};

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    return null;
  }

  const raw = fs.readFileSync(CONFIG_PATH, "utf8");
  return JSON.parse(raw);
}

function saveConfig(config) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");
  encryptedConfig = config;
}

function updateConfig(patch) {
  if (!encryptedConfig) {
    return null;
  }

  const nextConfig = { ...encryptedConfig, ...patch };
  saveConfig(nextConfig);
  return nextConfig;
}

function clampPollSec(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_POLL_SEC;
  }
  return Math.max(MIN_POLL_SEC, Math.min(MAX_POLL_SEC, Math.round(numeric)));
}

function deriveKey(pin, salt) {
  return crypto.pbkdf2Sync(pin, salt, 100000, 32, "sha256");
}

function encryptToken(token, pin) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(pin, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decryptToken(blob, pin) {
  const key = deriveKey(pin, Buffer.from(blob.salt, "base64"));
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(blob.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(blob.tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(blob.ciphertext, "base64")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 1024 * 1024) {
        reject(new Error("body_too_large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!data) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(data));
      } catch (error) {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, code, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendFile(res, targetPath) {
  const ext = path.extname(targetPath).toLowerCase();
  const typeMap = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
  };

  if (!fs.existsSync(targetPath)) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }

  const body = fs.readFileSync(targetPath);
  res.writeHead(200, {
    "Content-Type": typeMap[ext] || "application/octet-stream",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function appMeta() {
  if (!encryptedConfig) {
    return {
      configured: false,
      unlocked: false,
      pollSec: DEFAULT_POLL_SEC,
      appName: "Claude Usage Web",
      usage: null,
      error: null,
      fetchedAt: 0,
    };
  }

  return {
    configured: true,
    unlocked: session.unlocked,
    pollSec: encryptedConfig.pollSec,
    appName: encryptedConfig.appName,
    usage: session.usage,
    error: session.error,
    fetchedAt: session.fetchedAt,
  };
}

function fetchUsage(token) {
  return new Promise((resolve, reject) => {
    const url = new URL(MESSAGES_ENDPOINT);
    const body = JSON.stringify({
      model: PROBE_MODEL,
      max_tokens: 1,
      messages: [{ role: "user", content: "." }],
    });

    const request = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname,
        method: "POST",
        timeout: API_TIMEOUT_MS,
        headers: {
          Authorization: `Bearer ${token}`,
          "anthropic-version": ANTHROPIC_VERSION,
          "anthropic-beta": "oauth-2025-04-20",
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          "User-Agent": USER_AGENT,
        },
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const h5Raw = response.headers["anthropic-ratelimit-unified-5h-utilization"];
          const d7Raw = response.headers["anthropic-ratelimit-unified-7d-utilization"];
          const h5ResetRaw = response.headers["anthropic-ratelimit-unified-5h-reset"];
          const d7ResetRaw = response.headers["anthropic-ratelimit-unified-7d-reset"];

          if (!h5Raw && !d7Raw && response.statusCode === 401) {
            reject(new Error("auth_failed"));
            return;
          }

          if (!h5Raw && !d7Raw) {
            const text = Buffer.concat(chunks).toString("utf8");
            reject(new Error(`no_usage_headers:${response.statusCode}:${text.slice(0, 120)}`));
            return;
          }

          resolve({
            h5: Number(h5Raw || 0) * 100,
            d7: Number(d7Raw || 0) * 100,
            h5ResetEpoch: Number(h5ResetRaw || 0),
            d7ResetEpoch: Number(d7ResetRaw || 0),
          });
        });
      }
    );

    request.on("timeout", () => {
      request.destroy(new Error("timeout"));
    });
    request.on("error", reject);
    request.write(body);
    request.end();
  });
}

async function refreshUsage() {
  if (!session.unlocked || !session.token) {
    return;
  }

  try {
    const usage = await fetchUsage(session.token);
    session.usage = usage;
    session.error = null;
    session.fetchedAt = Date.now();
  } catch (error) {
    session.error = error.message;
    session.fetchedAt = Date.now();
  }
}

function restartPolling() {
  if (session.polling) {
    clearInterval(session.polling);
    session.polling = null;
  }

  if (!encryptedConfig || !session.unlocked) {
    return;
  }

  session.polling = setInterval(() => {
    refreshUsage().catch(() => {});
  }, encryptedConfig.pollSec * 1000);
}

async function handleSetup(req, res) {
  const body = await readRequestBody(req);
  const token = String(body.token || "").trim();
  const pin = String(body.pin || "").trim();
  const appName = String(body.appName || "").trim() || "Claude Usage Web";
  const pollSec = clampPollSec(body.pollSec);

  if (!token || pin.length < 4 || pin.length > 8) {
    sendJson(res, 400, { error: "token and 4-8 digit pin required" });
    return;
  }

  if (!/^\d{4,8}$/.test(pin)) {
    sendJson(res, 400, { error: "pin must be 4-8 digits" });
    return;
  }

  const blob = encryptToken(token, pin);
  saveConfig({
    appName,
    pollSec,
    blob,
    savedAt: new Date().toISOString(),
  });

  session.unlocked = true;
  session.token = token;
  session.usage = null;
  session.error = null;
  session.fetchedAt = 0;

  restartPolling();
  await refreshUsage();
  sendJson(res, 200, appMeta());
}

async function handleSettings(req, res) {
  if (!encryptedConfig) {
    sendJson(res, 400, { error: "not_configured" });
    return;
  }

  if (!session.unlocked) {
    sendJson(res, 401, { error: "locked" });
    return;
  }

  const body = await readRequestBody(req);
  const pollSec = clampPollSec(body.pollSec);

  updateConfig({
    pollSec,
    updatedAt: new Date().toISOString(),
  });

  restartPolling();
  sendJson(res, 200, appMeta());
}

async function handleUnlock(req, res) {
  if (!encryptedConfig) {
    sendJson(res, 400, { error: "not_configured" });
    return;
  }

  const body = await readRequestBody(req);
  const pin = String(body.pin || "").trim();

  try {
    session.token = decryptToken(encryptedConfig.blob, pin);
    session.unlocked = true;
    session.error = null;
    restartPolling();
    await refreshUsage();
    sendJson(res, 200, appMeta());
  } catch (error) {
    sendJson(res, 401, { error: "wrong_pin" });
  }
}

function handleLock(res) {
  session.unlocked = false;
  session.token = null;
  session.usage = null;
  session.error = null;
  session.fetchedAt = 0;
  restartPolling();
  sendJson(res, 200, appMeta());
}

async function handleRefresh(res) {
  if (!session.unlocked) {
    sendJson(res, 401, { error: "locked" });
    return;
  }

  await refreshUsage();
  sendJson(res, 200, appMeta());
}

async function routeApi(req, res) {
  if (req.method === "GET" && req.url === "/api/status") {
    sendJson(res, 200, appMeta());
    return;
  }

  if (req.method === "POST" && req.url === "/api/setup") {
    await handleSetup(req, res);
    return;
  }

  if (req.method === "POST" && req.url === "/api/unlock") {
    await handleUnlock(req, res);
    return;
  }

  if (req.method === "POST" && req.url === "/api/settings") {
    await handleSettings(req, res);
    return;
  }

  if (req.method === "POST" && req.url === "/api/refresh") {
    await handleRefresh(res);
    return;
  }

  if (req.method === "POST" && req.url === "/api/lock") {
    handleLock(res);
    return;
  }

  sendJson(res, 404, { error: "not_found" });
}

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = requestUrl.pathname;

    if (pathname.startsWith("/api/")) {
      await routeApi(req, res);
      return;
    }

    const urlPath = pathname === "/" ? "/index.html" : pathname;
    const targetPath = path.normalize(path.join(PUBLIC_DIR, urlPath));
    if (!targetPath.startsWith(PUBLIC_DIR)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }

    sendFile(res, targetPath);
  } catch (error) {
    sendJson(res, 500, { error: error.message || "server_error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Claude Usage Web running at http://${HOST}:${PORT}`);
  if (encryptedConfig) {
    console.log("Config found. Unlock in browser to start polling.");
  } else {
    console.log("No config found. Open browser and complete setup.");
  }
});
