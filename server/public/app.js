const state = {
  status: null,
  countdownTimer: null,
  refreshTimer: null,
  messageTimer: null,
  messageFadeTimer: null,
};

const elements = {
  heroTitle: document.getElementById("hero-title"),
  setupView: document.getElementById("setup-view"),
  unlockView: document.getElementById("unlock-view"),
  dashboardView: document.getElementById("dashboard-view"),
  setupForm: document.getElementById("setup-form"),
  unlockForm: document.getElementById("unlock-form"),
  settingsForm: document.getElementById("settings-form"),
  intervalButtons: document.querySelectorAll(".interval-chip"),
  themeButtons: document.querySelectorAll(".theme-chip"),
  refreshBtn: document.getElementById("refresh-btn"),
  lockBtn: document.getElementById("lock-btn"),
  message: document.getElementById("message"),
  appName: document.getElementById("app-name"),
  h5Value: document.getElementById("h5-value"),
  d7Value: document.getElementById("d7-value"),
  h5Bar: document.getElementById("h5-bar"),
  d7Bar: document.getElementById("d7-bar"),
  h5Reset: document.getElementById("h5-reset"),
  d7Reset: document.getElementById("d7-reset"),
  lastFetch: document.getElementById("last-fetch"),
  pollSec: document.getElementById("poll-sec"),
  pollSelect: document.getElementById("poll-select"),
  pollCurrentPill: document.getElementById("poll-current-pill"),
  localDate: document.getElementById("local-date"),
  localTime: document.getElementById("local-time"),
  apiState: document.getElementById("api-state"),
};

const THEME_STORAGE_KEY = "claude-usage-web-theme";

function setMessage(text, kind = "") {
  if (state.messageTimer) {
    clearTimeout(state.messageTimer);
    state.messageTimer = null;
  }

  if (state.messageFadeTimer) {
    clearTimeout(state.messageFadeTimer);
    state.messageFadeTimer = null;
  }

  if (!text) {
    elements.message.textContent = "";
    elements.message.className = "message";
    return;
  }

  elements.message.textContent = text;
  elements.message.className = `message message--visible ${kind ? `message--${kind}` : ""}`.trim();

  state.messageTimer = setTimeout(() => {
    elements.message.classList.remove("message--visible");
    state.messageFadeTimer = setTimeout(() => {
      elements.message.textContent = "";
      elements.message.className = "message";
      state.messageFadeTimer = null;
    }, 500);
    state.messageTimer = null;
  }, 3000);
}

function showView(view) {
  for (const candidate of [elements.setupView, elements.unlockView, elements.dashboardView]) {
    candidate.classList.add("hidden");
  }
  view.classList.remove("hidden");
}

function formatPercent(value) {
  return `${Math.round(value || 0)}%`;
}

function formatCountdown(epochSeconds) {
  if (!epochSeconds) {
    return "--";
  }

  const diff = epochSeconds * 1000 - Date.now();
  if (diff <= 0) {
    return "now";
  }

  const totalMinutes = Math.floor(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  return `${minutes}m`;
}

function formatNextFetch(status) {
  if (!status || !status.fetchedAt || !status.pollSec) {
    return "--";
  }

  const nextFetchAt = status.fetchedAt + Number(status.pollSec) * 1000;
  const diffSec = Math.max(0, Math.ceil((nextFetchAt - Date.now()) / 1000));
  if (diffSec <= 0) {
    return "now";
  }

  const minutes = Math.floor(diffSec / 60);
  const seconds = diffSec % 60;
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

function paintLocalClock() {
  const now = new Date();

  if (elements.localDate) {
    elements.localDate.textContent = now.toLocaleDateString(undefined, {
      day: "numeric",
      month: "long",
      year: "numeric",
      weekday: "long",
    });
  }

  if (elements.localTime) {
    elements.localTime.textContent = now.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).replace(/\b(am|pm)\b/i, (period) => period.toUpperCase());
  }
}

function syncPollButtons(pollSec) {
  const current = String(pollSec);
  for (const button of elements.intervalButtons) {
    button.classList.toggle("is-active", button.dataset.pollSec === current);
  }
  elements.pollSelect.value = current;
  if (elements.pollCurrentPill) {
    elements.pollCurrentPill.textContent = `${current} sec`;
  }
}

function clearIntervalHover() {
  for (const button of elements.intervalButtons) {
    button.classList.remove("is-hovered");
  }
}

function applyTheme(theme) {
  const nextTheme = ["dark", "light", "system"].includes(theme) ? theme : "system";
  if (nextTheme === "system") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", nextTheme);
  }

  localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  for (const button of elements.themeButtons) {
    button.classList.toggle("is-active", button.dataset.theme === nextTheme);
  }
}

function paintDashboard() {
  if (!state.status || !state.status.unlocked) {
    return;
  }

  const usage = state.status.usage || {};
  elements.heroTitle.textContent = `${state.status.appName} live dashboard.`;
  elements.appName.textContent = state.status.appName;
  elements.h5Value.textContent = formatPercent(usage.h5);
  elements.d7Value.textContent = formatPercent(usage.d7);
  elements.h5Bar.style.width = `${Math.max(0, Math.min(100, usage.h5 || 0))}%`;
  elements.d7Bar.style.width = `${Math.max(0, Math.min(100, usage.d7 || 0))}%`;
  elements.h5Reset.textContent = formatCountdown(usage.h5ResetEpoch);
  elements.d7Reset.textContent = formatCountdown(usage.d7ResetEpoch);
  elements.lastFetch.textContent = formatNextFetch(state.status);
  elements.pollSec.textContent = `${state.status.pollSec} sec`;
  syncPollButtons(state.status.pollSec);
  elements.apiState.textContent = state.status.error ? state.status.error : "Healthy";
}

function applyStatus(status) {
  state.status = status;

  if (!status.configured) {
    elements.heroTitle.textContent = "First boot, now in browser.";
    showView(elements.setupView);
    paintDashboard();
    return;
  }

  if (!status.unlocked) {
    elements.heroTitle.textContent = `${status.appName} locked.`;
    showView(elements.unlockView);
    paintDashboard();
    return;
  }

  showView(elements.dashboardView);
  paintDashboard();
}

async function api(path, payload) {
  const response = await fetch(path, {
    method: payload ? "POST" : "GET",
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "request_failed");
  }
  return data;
}

async function refreshStatus(silent = false) {
  try {
    const status = await api("/api/status");
    applyStatus(status);
    if (!silent) {
      setMessage("");
    }
  } catch (error) {
    setMessage(error.message, "error");
  }
}

elements.setupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  try {
    const status = await api("/api/setup", Object.fromEntries(formData.entries()));
    applyStatus(status);
    setMessage("Setup saved. Token unlocked.", "ok");
  } catch (error) {
    setMessage(error.message, "error");
  }
});

elements.unlockForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(elements.unlockForm);
  try {
    const status = await api("/api/unlock", Object.fromEntries(formData.entries()));
    applyStatus(status);
    setMessage("Unlocked.", "ok");
  } catch (error) {
    setMessage(error.message, "error");
  }
});

elements.refreshBtn.addEventListener("click", async () => {
  try {
    const status = await api("/api/refresh", {});
    applyStatus(status);
    setMessage("Usage refreshed.", "ok");
  } catch (error) {
    setMessage(error.message, "error");
  }
});

elements.lockBtn.addEventListener("click", async () => {
  try {
    const status = await api("/api/lock", {});
    applyStatus(status);
    setMessage("Locked.", "ok");
  } catch (error) {
    setMessage(error.message, "error");
  }
});

for (const button of elements.intervalButtons) {
  button.addEventListener("pointerenter", () => {
    clearIntervalHover();
    button.classList.add("is-hovered");
  });

  button.addEventListener("pointerleave", () => {
    button.classList.remove("is-hovered");
  });

  button.addEventListener("click", async () => {
    clearIntervalHover();
    button.blur();
    try {
      const status = await api("/api/settings", { pollSec: button.dataset.pollSec });
      applyStatus(status);
      setMessage("Poll interval updated.", "ok");
    } catch (error) {
      setMessage(error.message, "error");
    }
  });
}

if (elements.pollSelect) {
  syncPollButtons(elements.pollSelect.value);
}

applyTheme(localStorage.getItem(THEME_STORAGE_KEY) || "system");

for (const button of elements.themeButtons) {
  button.addEventListener("click", () => {
    applyTheme(button.dataset.theme);
  });
}

state.countdownTimer = setInterval(() => {
  paintDashboard();
}, 1000);

state.refreshTimer = setInterval(() => {
  refreshStatus(true);
}, 10000);

paintLocalClock();
setInterval(paintLocalClock, 1000);
refreshStatus();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js?v=20260518n").catch(() => {});
  });
}
