#!/usr/bin/env python3
"""CarPlay Bridge.

Kiosk app + supervisor for a phone-side CarPlay bridge (see README).

- Roda o motor que se passa por um iPhone no USB/Bluetooth do carro.
- Serve a interface que o carro mostra (Chromium em kiosk).
- Inicia a sessao automaticamente no boot e religa se cair.

Somente biblioteca padrao do Python 3.9+.
"""

import argparse
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from collections import deque
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(ROOT, "web")

DEFAULT_CONFIG = {
    "app": {"title": "HB20S CarPlay Bridge", "host": "127.0.0.1", "port": 3001},
    "bridge": {
        "command": [],
        "workdir": "",
        "transport": "wired",
        "autostart": True,
        "env": {},
        "connected_pattern": r"(?i)(carplay .*(started|active)|session up|link up)",
    },
    "mirror": {
        "url": "http://127.0.0.1:8000",
        "start_command": [],
        "stop_command": [],
    },
    "youtube": {
        "api_key": "",
        "region": "BR",
        "favorites": [
            {"id": "jfKfPfyJRdk", "title": "lofi hip hop radio"},
            {"id": "21X5lGlDOfg", "title": "NASA ao vivo"},
        ],
    },
    "ui": {"screen": "1280x480", "rotate": 0},
}


def deep_merge(base, extra):
    out = dict(base)
    for key, value in (extra or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = deep_merge(out[key], value)
        else:
            out[key] = value
    return out


class Config:
    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        self.data = deep_merge(DEFAULT_CONFIG, self._read())

    def _read(self):
        try:
            with open(self.path, "r", encoding="utf-8") as fh:
                return json.load(fh)
        except FileNotFoundError:
            return {}
        except (OSError, json.JSONDecodeError) as exc:
            print("config: %s" % exc, file=sys.stderr)
            return {}

    def get(self):
        with self.lock:
            return json.loads(json.dumps(self.data))

    def update(self, patch):
        with self.lock:
            self.data = deep_merge(self.data, patch)
            tmp = self.path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(self.data, fh, indent=2, ensure_ascii=False)
            os.replace(tmp, self.path)
            return json.loads(json.dumps(self.data))


class Bridge:
    """Supervisiona o processo que fala CarPlay com a central."""

    MAX_RESTARTS = 5
    RESTART_WINDOW = 120.0

    def __init__(self, config, mock=False):
        self.config = config
        self.mock = mock
        self.lock = threading.RLock()
        self.proc = None
        self.started_at = None
        self.last_error = ""
        self.restarts = deque()
        self.stopping = False
        self.log = deque(maxlen=600)

    # -- log -------------------------------------------------------------
    def _append(self, line):
        line = line.rstrip("\n")
        if not line:
            return
        with self.lock:
            self.log.append("%s %s" % (time.strftime("%H:%M:%S"), line))
        print(line, flush=True)

    def tail(self, limit=200):
        with self.lock:
            return list(self.log)[-limit:]

    # -- estado ----------------------------------------------------------
    def connected(self):
        pattern = self.config.get()["bridge"]["connected_pattern"]
        try:
            rx = re.compile(pattern)
        except re.error:
            rx = re.compile(r"(?i)connected")
        with self.lock:
            for line in list(self.log)[-40:]:
                if rx.search(line):
                    return True
        return False

    def status(self):
        with self.lock:
            cfg = self.config.get()
            running = self.proc is not None and self.proc.poll() is None
            uptime = int(time.time() - self.started_at) if running and self.started_at else 0
            state = "stopped"
            if self.mock:
                state = "mock"
            elif running:
                state = "running"
            elif self.last_error:
                state = "error"
            return {
                "state": state,
                "running": running,
                "pid": self.proc.pid if running else None,
                "uptime": uptime,
                "connected": self.connected() if not self.mock else True,
                "transport": cfg["bridge"]["transport"],
                "mock": self.mock,
                "autostart": cfg["bridge"]["autostart"],
                "last_error": self.last_error,
            }

    # -- controle --------------------------------------------------------
    def start(self):
        if self.mock:
            self._append("mock: sessao simulada iniciada")
            return True, "mock"
        cfg = self.config.get()["bridge"]
        cmd = cfg.get("command") or []
        if not cmd:
            self.last_error = "Nenhum comando configurado em bridge.command"
            self._append("erro: " + self.last_error)
            return False, self.last_error
        with self.lock:
            if self.proc is not None and self.proc.poll() is None:
                return True, "ja em execucao"
            env = dict(os.environ)
            env.update({str(k): str(v) for k, v in (cfg.get("env") or {}).items()})
            env["CARPLAY_TRANSPORT"] = str(cfg.get("transport", "wired"))
            workdir = cfg.get("workdir") or ROOT
            try:
                self.proc = subprocess.Popen(
                    [str(part) for part in cmd],
                    cwd=workdir,
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    bufsize=1,
                    start_new_session=True,
                )
            except (OSError, ValueError) as exc:
                self.last_error = "Falha ao iniciar: %s" % exc
                self._append("erro: " + self.last_error)
                return False, self.last_error
            self.started_at = time.time()
            self.last_error = ""
            self.stopping = False
            proc = self.proc
            self._append("motor iniciado: pid %d" % proc.pid)
        threading.Thread(target=self._reader, args=(proc,), daemon=True).start()
        return True, "iniciado"

    def _reader(self, proc):
        for line in iter(proc.stdout.readline, ""):
            self._append(line)
        code = proc.wait()
        with self.lock:
            if self.stopping:
                self._append("motor encerrado (parada pedida), codigo %s" % code)
                return
            self.started_at = None
            self.last_error = "motor saiu com codigo %s" % code
            self._append("motor caiu, codigo %s" % code)
        self._schedule_restart()

    def _schedule_restart(self):
        if not self.config.get()["bridge"]["autostart"] or self.mock:
            return
        now = time.time()
        with self.lock:
            while self.restarts and now - self.restarts[0] > self.RESTART_WINDOW:
                self.restarts.popleft()
            if len(self.restarts) >= self.MAX_RESTARTS:
                self._append("muitas quedas seguidas, religamento pausado")
                return
            self.restarts.append(now)
            delay = min(2 ** len(self.restarts), 30)
        self._append("religando em %ds" % delay)
        threading.Timer(delay, self.start).start()

    def stop(self):
        with self.lock:
            proc = self.proc
            self.stopping = True
        if proc is None or proc.poll() is not None:
            with self.lock:
                self.proc = None
                self.started_at = None
            return True, "ja parado"
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except (OSError, ProcessLookupError):
            proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except (OSError, ProcessLookupError):
                proc.kill()
        with self.lock:
            self.proc = None
            self.started_at = None
            self.last_error = ""
        self._append("motor parado")
        return True, "parado"

    def restart(self):
        self.stop()
        time.sleep(0.4)
        return self.start()


class Mirror:
    def __init__(self, config):
        self.config = config
        self.lock = threading.Lock()
        self.proc = None

    def url(self):
        return str(self.config.get()["mirror"]["url"])

    def reachable(self):
        base = self.url()
        if not base:
            return False
        try:
            with urllib.request.urlopen(base, timeout=1.5):
                return True
        except Exception:
            return False

    def status(self):
        with self.lock:
            running = self.proc is not None and self.proc.poll() is None
        return {"url": self.url(), "running": running, "reachable": self.reachable()}

    def start(self):
        cfg = self.config.get()["mirror"]
        cmd = cfg.get("start_command") or []
        if not cmd:
            return False, "Nenhum comando de espelhamento configurado"
        with self.lock:
            if self.proc is not None and self.proc.poll() is None:
                return True, "ja em execucao"
            try:
                self.proc = subprocess.Popen(
                    [str(part) for part in cmd],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    start_new_session=True,
                )
            except (OSError, ValueError) as exc:
                return False, "Falha ao iniciar espelhamento: %s" % exc
        return True, "iniciado"

    def stop(self):
        cfg = self.config.get()["mirror"]
        with self.lock:
            proc = self.proc
            self.proc = None
        if proc is not None and proc.poll() is None:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except (OSError, ProcessLookupError):
                proc.terminate()
        if cfg.get("stop_command"):
            try:
                subprocess.run([str(p) for p in cfg["stop_command"]], timeout=8, check=False)
            except (OSError, ValueError, subprocess.TimeoutExpired):
                pass
        return True, "parado"


CONFIG = None
BRIDGE = None
MIRROR = None

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".webmanifest": "application/manifest+json",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "CarPlayBridge/1.0"

    def log_message(self, fmt, *args):
        pass

    # -- helpers ---------------------------------------------------------
    def _json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return {}
        if size <= 0 or size > 64 * 1024:
            return {}
        try:
            return json.loads(self.rfile.read(size).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return {}

    def _static(self, path):
        rel = path.lstrip("/") or "index.html"
        if rel in ("", "/"):
            rel = "index.html"
        full = os.path.normpath(os.path.join(WEB_DIR, rel))
        if not full.startswith(WEB_DIR + os.sep) and full != WEB_DIR:
            self._json({"error": "caminho invalido"}, HTTPStatus.FORBIDDEN)
            return
        if not os.path.isfile(full):
            self._json({"error": "nao encontrado"}, HTTPStatus.NOT_FOUND)
            return
        ext = os.path.splitext(full)[1].lower()
        with open(full, "rb") as fh:
            body = fh.read()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    # -- rotas -----------------------------------------------------------
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        route = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if route == "/api/status":
            payload = {"bridge": BRIDGE.status(), "mirror": MIRROR.status()}
            return self._json(payload)
        if route == "/api/config":
            cfg = CONFIG.get()
            cfg["youtube"]["has_key"] = bool(cfg["youtube"]["api_key"])
            cfg["youtube"].pop("api_key", None)
            return self._json(cfg)
        if route == "/api/log":
            limit = 200
            try:
                limit = max(1, min(600, int(query.get("lines", ["200"])[0])))
            except ValueError:
                pass
            return self._json({"lines": BRIDGE.tail(limit)})
        if route == "/api/youtube/search":
            return self._youtube_search(query.get("q", [""])[0])
        if route == "/api/youtube/favorites":
            return self._json({"items": CONFIG.get()["youtube"]["favorites"]})
        if route == "/api/mirror/status":
            return self._json(MIRROR.status())
        return self._static(route)

    def do_POST(self):
        route = urllib.parse.urlparse(self.path).path

        if route == "/api/bridge/start":
            ok, msg = BRIDGE.start()
            return self._json({"ok": ok, "message": msg, "bridge": BRIDGE.status()})
        if route == "/api/bridge/stop":
            ok, msg = BRIDGE.stop()
            return self._json({"ok": ok, "message": msg, "bridge": BRIDGE.status()})
        if route == "/api/bridge/restart":
            ok, msg = BRIDGE.restart()
            return self._json({"ok": ok, "message": msg, "bridge": BRIDGE.status()})
        if route == "/api/config":
            patch = self._read_json()
            if not isinstance(patch, dict):
                return self._json({"error": "corpo invalido"}, HTTPStatus.BAD_REQUEST)
            applied = CONFIG.update(patch)
            applied["youtube"]["has_key"] = bool(applied["youtube"]["api_key"])
            applied["youtube"].pop("api_key", None)
            return self._json({"ok": True, "config": applied})
        if route == "/api/mirror/start":
            ok, msg = MIRROR.start()
            return self._json({"ok": ok, "message": msg, "mirror": MIRROR.status()})
        if route == "/api/mirror/stop":
            ok, msg = MIRROR.stop()
            return self._json({"ok": ok, "message": msg, "mirror": MIRROR.status()})
        return self._json({"error": "rota desconhecida"}, HTTPStatus.NOT_FOUND)

    # -- youtube ---------------------------------------------------------
    def _youtube_search(self, term):
        term = (term or "").strip()
        if not term:
            return self._json({"items": [], "error": "busca vazia"}, HTTPStatus.BAD_REQUEST)
        cfg = CONFIG.get()["youtube"]
        if not cfg.get("api_key"):
            return self._json(
                {"items": [], "error": "Configure a chave da API do YouTube em Ajustes."},
                HTTPStatus.BAD_REQUEST,
            )
        params = urllib.parse.urlencode(
            {
                "part": "snippet",
                "type": "video",
                "maxResults": "24",
                "q": term,
                "regionCode": cfg.get("region") or "BR",
                "key": cfg["api_key"],
            }
        )
        req = urllib.request.Request(
            "https://www.googleapis.com/youtube/v3/search?" + params,
            headers={"Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=9) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            return self._json({"items": [], "error": "Falha na busca: %s" % exc},
                              HTTPStatus.BAD_GATEWAY)
        items = []
        for entry in data.get("items", []):
            vid = (entry.get("id") or {}).get("videoId")
            if not vid:
                continue
            snippet = entry.get("snippet") or {}
            thumbs = snippet.get("thumbnails") or {}
            thumb = (thumbs.get("medium") or thumbs.get("default") or {}).get("url", "")
            items.append(
                {
                    "id": vid,
                    "title": snippet.get("title", ""),
                    "channel": snippet.get("channelTitle", ""),
                    "thumb": thumb,
                }
            )
        return self._json({"items": items})


def main():
    global CONFIG, BRIDGE, MIRROR
    parser = argparse.ArgumentParser(description="CarPlay Bridge")
    parser.add_argument("--config", default=os.path.join(ROOT, "config.json"))
    parser.add_argument("--host", default=None)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--mock", action="store_true", help="sessao simulada, sem hardware")
    args = parser.parse_args()

    CONFIG = Config(args.config)
    cfg = CONFIG.get()
    mock = args.mock or not (cfg["bridge"].get("command") or [])
    BRIDGE = Bridge(CONFIG, mock=mock)
    MIRROR = Mirror(CONFIG)

    host = args.host or cfg["app"]["host"]
    port = args.port or int(cfg["app"]["port"])

    if cfg["bridge"]["autostart"]:
        BRIDGE.start()

    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    print("CarPlay Bridge em http://%s:%d (motor: %s)" %
          (host, port, "simulado" if mock else "real"), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        BRIDGE.stop()
        MIRROR.stop()
        server.server_close()


if __name__ == "__main__":
    main()
