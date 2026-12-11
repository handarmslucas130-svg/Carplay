const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  tab: "home",
  config: null,
  bridge: null,
  mirror: null,
  polling: null,
};

const nativeApp = window.AndroidBridge && window.CarPlayNative ? window.CarPlayNative : null;

async function api(path, options = {}) {
  if (nativeApp) {
    const method = options.method || "GET";
    let body = null;
    if (options.body) {
      try { body = JSON.parse(options.body); } catch (err) { body = options.body; }
    }
    const result = await nativeApp.request(path, method, body);
    const data = result.data || {};
    if (!result.ok && !data.message) {
      throw new Error(data.error || "Falha no Android");
    }
    return data;
  }
  const resp = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok && !data.message) {
    throw new Error(data.error || `Erro ${resp.status}`);
  }
  return data;
}

function toast(text, ms = 2600) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, ms);
}

/* ---------- navegação ---------- */
function setTab(name) {
  state.tab = name;
  $$(".view").forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  $$(".rail-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  if (name === "log") loadLog();
  if (name === "settings") loadConfig();
  if (name === "mirror") syncMirrorFrame();
}

$$("[data-tab]").forEach((el) => {
  el.addEventListener("click", () => setTab(el.dataset.tab));
});

/* ---------- status ---------- */
function fmtUptime(sec) {
  if (!sec) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}min ${s}s` : `${s}s`;
}

function renderStatus() {
  const bridge = state.bridge || {};
  const dot = $("#dot");
  const label = $("#stateLabel");
  const meta = $("#stateMeta");

  if (bridge.mode === "android") {
    dot.className = "dot ok";
    label.textContent = "Pronto";
    meta.textContent = "no aparelho";
    $(".eyebrow").textContent = "No aparelho";
    $("#heroTitle").textContent = "Modo carro";
    $("#heroSub").textContent = "Tudo roda neste aparelho: YouTube, espelhamento e ajustes. Sem placa e sem servidor.";
    $(".hero-actions").hidden = true;
    const mirrorNow = state.mirror || {};
    const badgeMirror = $("#mirrorState");
    badgeMirror.textContent = mirrorNow.url ? "Pronto" : "Desligado";
    badgeMirror.className = "badge" + (mirrorNow.url ? " ok" : "");
    syncMirrorFrame();
    return;
  }

  dot.className = "dot";
  if (bridge.mock) {
    dot.classList.add("ok");
    label.textContent = "Simulação";
    meta.textContent = "sem hardware";
  } else if (bridge.running && bridge.connected) {
    dot.classList.add("ok");
    label.textContent = "Sessão ativa";
    meta.textContent = bridge.transport === "wireless" ? "sem fio" : "cabo";
  } else if (bridge.running) {
    dot.classList.add("wait");
    label.textContent = "Aguardando carro";
    meta.textContent = bridge.transport === "wireless" ? "sem fio" : "cabo";
  } else if (bridge.state === "error") {
    dot.classList.add("bad");
    label.textContent = "Motor parado";
    meta.textContent = bridge.last_error || "";
  } else {
    label.textContent = "Parado";
    meta.textContent = "";
  }

  const title = $("#heroTitle");
  const sub = $("#heroSub");
  if (bridge.mock) {
    title.textContent = "Sessão simulada";
    sub.textContent = "Sem comando de motor configurado. O app funciona; a tela do carro ainda não recebe vídeo.";
  } else if (bridge.running && bridge.connected) {
    title.textContent = "Carro conectado";
    sub.textContent = `Tela ativa há ${fmtUptime(bridge.uptime)}. Use as abas abaixo.`;
  } else if (bridge.running) {
    title.textContent = "Procurando o carro";
    sub.textContent = `Plugue o cabo no carro. Motor ativo há ${fmtUptime(bridge.uptime)}.`;
  } else if (bridge.last_error) {
    title.textContent = "Motor parado";
    sub.textContent = bridge.last_error;
  } else {
    title.textContent = "Sessão parada";
    sub.textContent = "Toque em religar para abrir o link com o carro.";
  }

  $("#toggleBridge").textContent = bridge.running ? "Parar" : "Iniciar";

  const badge = $("#mirrorState");
  const mirror = state.mirror || {};
  badge.textContent = mirror.running ? "Servidor local ativo" : mirror.reachable ? "Pronto" : "Desligado";
  badge.className = "badge" + (mirror.reachable ? " ok" : "");
  syncMirrorFrame();
}

async function poll() {
  try {
    const data = await api("/api/status");
    state.bridge = data.bridge;
    state.mirror = data.mirror;
    renderStatus();
  } catch (err) {
    $("#dot").className = "dot bad";
    $("#stateLabel").textContent = "Sem resposta";
    $("#stateMeta").textContent = err.message;
  }
}

/* ---------- ações ---------- */
$(".hero-actions").addEventListener("click", async (event) => {
  const btn = event.target.closest("button");
  if (!btn || btn.dataset.action !== "restart") return;
  try {
    const data = await api("/api/bridge/restart", { method: "POST" });
    toast(data.message || "Sessão religada");
    await poll();
  } catch (err) {
    toast(err.message);
  }
});

$("#toggleBridge").addEventListener("click", async () => {
  const running = state.bridge && state.bridge.running;
  try {
    const data = await api(running ? "/api/bridge/stop" : "/api/bridge/start", { method: "POST" });
    toast(data.message || (running ? "Parado" : "Iniciado"));
    await poll();
  } catch (err) {
    toast(err.message);
  }
});

/* ---------- youtube ---------- */
const YT_FALLBACK_THUMB =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#0a1118"/><text x="160" y="98" font-family="sans-serif" font-size="34" fill="#45d0ff" text-anchor="middle">▶</text></svg>'
  );

function videoCard(item) {
  const card = document.createElement("button");
  card.className = "video";
  card.type = "button";
  const img = document.createElement("img");
  img.loading = "lazy";
  img.src = item.thumb || YT_FALLBACK_THUMB;
  img.alt = "";
  img.onerror = () => { img.src = YT_FALLBACK_THUMB; };
  const title = document.createElement("span");
  title.textContent = item.title || item.id;
  card.append(img, title);
  card.addEventListener("click", () => openVideo(item.id));
  return card;
}

function renderVideos(items) {
  const grid = $("#ytGrid");
  grid.innerHTML = "";
  if (!items.length) return;
  items.forEach((item) => grid.append(videoCard(item)));
}

function openVideo(id) {
  const frame = $("#ytFrame");
  frame.src = `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&rel=0`;
  $("#ytPlayer").hidden = false;
}

$("#ytClose").addEventListener("click", () => {
  $("#ytFrame").src = "about:blank";
  $("#ytPlayer").hidden = true;
});

$("#searchForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const term = $("#searchInput").value.trim();
  if (!term) return;
  const hint = $("#ytHint");
  hint.textContent = "Buscando…";
  try {
    const data = await api(`/api/youtube/search?q=${encodeURIComponent(term)}`);
    hint.textContent = data.items.length ? `${data.items.length} resultados` : "Nada encontrado";
    renderVideos(data.items);
  } catch (err) {
    hint.textContent = err.message;
  }
});

async function loadFavorites() {
  try {
    const data = await api("/api/youtube/favorites");
    if (data.items && data.items.length) {
      renderVideos(data.items);
      $("#ytHint").textContent = "Atalhos salvos. Sem chave da API, a busca fica desligada.";
    }
  } catch (err) {
    $("#ytHint").textContent = err.message;
  }
}

/* ---------- espelhamento ---------- */
function syncMirrorFrame() {
  const cfg = state.config;
  const mirror = state.mirror || {};
  const frame = $("#mirrorFrame");
  const empty = $("#mirrorEmpty");
  const url = (cfg && cfg.mirror && cfg.mirror.url) || mirror.url || "";
  const ready = Boolean(mirror.running || mirror.reachable || (cfg && cfg.mode === "android" && url));

  if (!ready) {
    frame.removeAttribute("src");
    frame.dataset.src = "";
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  if (url && frame.dataset.src !== url) {
    frame.dataset.src = url;
    frame.src = url;
  }
}

$("#mirrorStart").addEventListener("click", async () => {
  try {
    const data = await api("/api/mirror/start", { method: "POST" });
    toast(data.message);
    await poll();
    syncMirrorFrame();
  } catch (err) {
    toast(err.message);
  }
});

$("#mirrorStop").addEventListener("click", async () => {
  try {
    const data = await api("/api/mirror/stop", { method: "POST" });
    toast(data.message);
    await poll();
  } catch (err) {
    toast(err.message);
  }
});

/* ---------- log ---------- */
async function loadLog() {
  try {
    const data = await api("/api/log?lines=300");
    const box = $("#logBox");
    box.textContent = data.lines.length ? data.lines.join("\n") : "Sem mensagens ainda.";
    box.scrollTop = box.scrollHeight;
    $("#logMeta").textContent = `${data.lines.length} linhas`;
  } catch (err) {
    $("#logBox").textContent = err.message;
  }
}

$("#logReload").addEventListener("click", loadLog);

/* ---------- ajustes ---------- */
function splitCommand(text) {
  return text
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

// Mostra os motores encontrados no aparelho e escolhe automaticamente.
function syncEngineFields(cfg) {
  const form = $("#settingsForm");
  const select = form.elements["bridge.engine"];
  const detected = (cfg && cfg.bridge && cfg.bridge.detected) || [];
  $$("option[data-detected]", select).forEach((opt) => opt.remove());
  detected.forEach((engine) => {
    if (["auto", "manual", "off"].includes(engine.id)) return;
    const opt = document.createElement("option");
    opt.value = engine.id;
    opt.textContent = `${engine.name} (detectado)`;
    opt.dataset.detected = "1";
    select.append(opt);
  });
  if (!["auto", "manual", "off"].includes(select.value) && !detected.some((e) => e.id === select.value)) {
    select.value = "auto";
  }
  $$("[data-engine-manual]").forEach((el) => { el.hidden = select.value !== "manual"; });

  const hint = $("#engineHint");
  const found = detected.find((e) => e.id === select.value);
  if (select.value === "auto") {
    hint.textContent = detected.length
      ? `Detectado: ${detected[0].name} em ${detected[0].path}.`
      : "Nenhum motor encontrado. Informe o comando manual se precisar.";
  } else if (select.value === "manual") {
    hint.textContent = "Usa o comando salvo no campo abaixo.";
  } else if (select.value === "off") {
    hint.textContent = "O motor não inicia. O resto do app continua.";
  } else {
    hint.textContent = found ? `Detectado em ${found.path}.` : `Motor ${select.value} não encontrado.`;
  }
}

async function loadConfig() {
  try {
    const cfg = await api("/api/config");
    state.config = cfg;
    const form = $("#settingsForm");
    const isAndroid = cfg.mode === "android";
    $$("[data-pi]").forEach((el) => { el.hidden = isAndroid; });
    form.elements["bridge.transport"].value = cfg.bridge.transport || "wired";
    form.elements["bridge.engine"].value = cfg.bridge.engine || "auto";
    form.elements["bridge.command"].value = (cfg.bridge.command || []).join(" ");
    form.elements["bridge.autostart"].value = String(cfg.bridge.autostart !== false);
    form.elements["mirror.url"].value = cfg.mirror.url || "";
    form.elements["youtube.api_key"].value = "";
    form.elements["youtube.api_key"].placeholder = cfg.youtube.has_key
      ? "Chave salva"
      : "AIza…";
    if (!isAndroid) syncEngineFields(cfg);
    syncMirrorFrame();
  } catch (err) {
    toast(err.message);
  }
}

$("#settingsForm").elements["bridge.engine"].addEventListener("change", () => {
  syncEngineFields(state.config);
});

$("#settingsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const patch = {
    bridge: {
      transport: form.elements["bridge.transport"].value,
      engine: form.elements["bridge.engine"].value,
      command: splitCommand(form.elements["bridge.command"].value),
      autostart: form.elements["bridge.autostart"].value === "true",
    },
    mirror: {
      url: form.elements["mirror.url"].value.trim(),
    },
  };
  const key = form.elements["youtube.api_key"].value.trim();
  if (key) patch.youtube = { api_key: key };
  try {
    const data = await api("/api/config", {
      method: "POST",
      body: JSON.stringify(patch),
    });
    state.config = data.config || data;
    $("#saveStatus").textContent = nativeApp ? "Salvo no aparelho." : "Salvo. Reinicie a sessão para aplicar o motor.";
    toast("Configuração salva");
    loadConfig();
  } catch (err) {
    $("#saveStatus").textContent = err.message;
  }
});

/* ---------- relógio e boot ---------- */
function tickClock() {
  const now = new Date();
  $("#clock").textContent = now.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function boot() {
  tickClock();
  setInterval(tickClock, 10000);
  await Promise.all([poll(), loadConfig(), loadFavorites()]);
  setTab("home");
  state.polling = setInterval(poll, 2500);
}

boot();
