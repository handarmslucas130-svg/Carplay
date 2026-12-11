// Ponte entre a interface e o Android.
// Dentro do APK, window.AndroidBridge existe e todas as chamadas vão para o Java.
// No navegador, nada disto é usado: o app fala com o servidor por HTTP.
(function (root) {
  function parse(raw) {
    try {
      return JSON.parse(raw);
    } catch (error) {
      return { error: "resposta inválida do Android" };
    }
  }

  function request(path, method, body) {
    const bridge = root.AndroidBridge;
    if (!bridge) {
      return Promise.resolve({ ok: false, data: { error: "sem ponte nativa" } });
    }

    const raw = String(path);
    const cut = raw.indexOf("?");
    const route = cut >= 0 ? raw.slice(0, cut) : raw;
    const query = new URLSearchParams(cut >= 0 ? raw.slice(cut + 1) : "");
    const verb = method || "GET";
    const config = () => (verb === "POST" ? parse(bridge.saveConfig(JSON.stringify(body || {}))) : parse(bridge.getConfig()));

    try {
      if (route === "/api/status") return Promise.resolve({ ok: true, data: parse(bridge.getStatus()) });
      if (route === "/api/config") return Promise.resolve({ ok: true, data: config() });
      if (route === "/api/log") return Promise.resolve({ ok: true, data: parse(bridge.getLog()) });
      if (route === "/api/youtube/search") {
        return Promise.resolve({ ok: true, data: parse(bridge.searchYouTube(query.get("q") || "")) });
      }
      if (route === "/api/youtube/favorites") return Promise.resolve({ ok: true, data: parse(bridge.getFavorites()) });
      if (route === "/api/mirror/status") return Promise.resolve({ ok: true, data: parse(bridge.getStatus()).mirror });
      if (route === "/api/mirror/start") return Promise.resolve({ ok: true, data: parse(bridge.setMirror("start")) });
      if (route === "/api/mirror/stop") return Promise.resolve({ ok: true, data: parse(bridge.setMirror("stop")) });
      if (route.indexOf("/api/bridge/") === 0) return Promise.resolve({ ok: true, data: parse(bridge.getStatus()) });
      return Promise.resolve({ ok: false, data: { error: "rota desconhecida: " + route } });
    } catch (error) {
      return Promise.resolve({ ok: false, data: { error: String(error && error.message ? error.message : error) } });
    }
  }

  root.CarPlayNative = { request: request };
})(typeof globalThis !== "undefined" ? globalThis : window);
