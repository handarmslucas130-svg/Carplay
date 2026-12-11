package br.com.hb20.carplaybridge;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;

/** Ponte que a interface web usa dentro do APK. */
public class AppBridge {

    private static final String TAG = "CarPlayBridge";
    private static final String PREFS = "carplay_bridge";

    private final Context context;
    private final List<String> logLines = new ArrayList<>();

    AppBridge(Context context) {
        this.context = context.getApplicationContext();
        addLog("app iniciado");
    }

    private SharedPreferences prefs() {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private void addLog(String line) {
        synchronized (logLines) {
            logLines.add(line);
            while (logLines.size() > 200) {
                logLines.remove(0);
            }
        }
        Log.d(TAG, line);
    }

    private String configJson() {
        SharedPreferences p = prefs();
        JSONObject root = new JSONObject();
        JSONObject bridge = new JSONObject();
        JSONObject mirror = new JSONObject();
        JSONObject youtube = new JSONObject();
        try {
            bridge.put("mode", "android");
            bridge.put("transport", "device");
            bridge.put("engine", "auto");
            bridge.put("detected", new JSONArray());
            bridge.put("autostart", p.getBoolean("autostart", true));
            bridge.put("running", true);
            bridge.put("connected", false);
            bridge.put("uptime", 0);
            bridge.put("mock", false);
            bridge.put("last_error", "");

            mirror.put("url", p.getString("mirror_url", ""));
            mirror.put("running", false);
            mirror.put("reachable", false);

            youtube.put("region", "BR");
            youtube.put("has_key", !p.getString("youtube_key", "").isEmpty());
            youtube.put("favorites", favoritesJson());

            root.put("mode", "android");
            root.put("app", new JSONObject().put("title", "CarPlay Bridge"));
            root.put("bridge", bridge);
            root.put("mirror", mirror);
            root.put("youtube", youtube);
            root.put("ui", new JSONObject().put("screen", "device"));
        } catch (Exception error) {
            Log.e(TAG, "config", error);
        }
        return root.toString();
    }

    private JSONArray favoritesJson() {
        JSONArray items = new JSONArray();
        String saved = prefs().getString("favorites", "");
        try {
            if (saved != null && !saved.isEmpty()) {
                return new JSONArray(saved);
            }
            items.put(new JSONObject().put("id", "jfKfPfyJRdk").put("title", "lofi hip hop radio"));
            items.put(new JSONObject().put("id", "21X5lGlDOfg").put("title", "NASA ao vivo"));
        } catch (Exception error) {
            Log.e(TAG, "favoritos", error);
        }
        return items;
    }

    @JavascriptInterface
    public String getStatus() {
        try {
            JSONObject config = new JSONObject(configJson());
            JSONObject out = new JSONObject();
            out.put("bridge", config.getJSONObject("bridge"));
            out.put("mirror", config.getJSONObject("mirror"));
            return out.toString();
        } catch (Exception error) {
            return "{\"bridge\":{\"mode\":\"android\",\"running\":true},\"mirror\":{}}";
        }
    }

    @JavascriptInterface
    public String getConfig() {
        return configJson();
    }

    @JavascriptInterface
    public String saveConfig(String body) {
        try {
            JSONObject patch = new JSONObject(body == null ? "{}" : body);
            SharedPreferences.Editor edit = prefs().edit();

            JSONObject youtube = patch.optJSONObject("youtube");
            if (youtube != null && youtube.has("api_key")) {
                String key = youtube.optString("api_key", "").trim();
                if (!key.isEmpty()) {
                    edit.putString("youtube_key", key);
                    addLog("chave do YouTube salva");
                }
            }

            JSONObject mirror = patch.optJSONObject("mirror");
            if (mirror != null && mirror.has("url")) {
                edit.putString("mirror_url", mirror.optString("url", "").trim());
            }

            JSONObject bridge = patch.optJSONObject("bridge");
            if (bridge != null && bridge.has("autostart")) {
                edit.putBoolean("autostart", bridge.optBoolean("autostart", true));
            }

            edit.apply();
            addLog("configuração salva");
        } catch (Exception error) {
            Log.e(TAG, "saveConfig", error);
            return "{\"error\":\"falha ao salvar\"}";
        }
        return configJson();
    }

    @JavascriptInterface
    public String getLog() {
        JSONArray lines = new JSONArray();
        synchronized (logLines) {
            for (String line : logLines) {
                lines.put(line);
            }
        }
        return "{\"lines\":" + lines.toString() + "}";
    }

    @JavascriptInterface
    public String getFavorites() {
        return "{\"items\":" + favoritesJson().toString() + "}";
    }

    @JavascriptInterface
    public String setMirror(String action) {
        boolean start = "start".equals(action);
        addLog(start ? "espelhamento: abrir" : "espelhamento: fechar");
        return "{\"ok\":true,\"message\":\"" + (start ? "Espelhamento aberto" : "Espelhamento fechado") + "\",\"url\":\""
                + prefs().getString("mirror_url", "") + "\"}";
    }

    @JavascriptInterface
    public String searchYouTube(String term) {
        String query = term == null ? "" : term.trim();
        if (query.isEmpty()) {
            return "{\"items\":[],\"error\":\"busca vazia\"}";
        }
        String key = prefs().getString("youtube_key", "");
        if (key.isEmpty()) {
            return "{\"items\":[],\"error\":\"Salve a chave da API do YouTube em Ajustes.\"}";
        }

        HttpURLConnection connection = null;
        try {
            String url = "https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=24"
                    + "&regionCode=BR&q=" + URLEncoder.encode(query, "UTF-8")
                    + "&key=" + URLEncoder.encode(key, "UTF-8");
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(9000);
            connection.setReadTimeout(9000);
            connection.setRequestProperty("Accept", "application/json");
            if (connection.getResponseCode() != 200) {
                return "{\"items\":[],\"error\":\"YouTube respondeu " + connection.getResponseCode() + "\"}";
            }
            String body = read(connection.getInputStream());
            JSONObject data = new JSONObject(body);
            JSONArray entries = data.optJSONArray("items");
            JSONArray items = new JSONArray();
            if (entries != null) {
                for (int i = 0; i < entries.length(); i++) {
                    JSONObject entry = entries.getJSONObject(i);
                    JSONObject id = entry.optJSONObject("id");
                    if (id == null || id.optString("videoId", "").isEmpty()) {
                        continue;
                    }
                    JSONObject snippet = entry.optJSONObject("snippet");
                    JSONObject thumbs = snippet == null ? null : snippet.optJSONObject("thumbnails");
                    JSONObject medium = thumbs == null ? null : thumbs.optJSONObject("medium");
                    JSONObject item = new JSONObject();
                    item.put("id", id.optString("videoId"));
                    item.put("title", snippet == null ? "" : snippet.optString("title"));
                    item.put("channel", snippet == null ? "" : snippet.optString("channelTitle"));
                    item.put("thumb", medium == null ? "" : medium.optString("url"));
                    items.put(item);
                }
            }
            addLog("busca: " + query + " (" + items.length() + " vídeos)");
            return "{\"items\":" + items.toString() + "}";
        } catch (Exception error) {
            Log.e(TAG, "busca", error);
            return "{\"items\":[],\"error\":\"Falha na busca: " + error.getMessage() + "\"}";
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    private String read(InputStream stream) throws Exception {
        StringBuilder out = new StringBuilder();
        BufferedReader reader = new BufferedReader(new InputStreamReader(stream, "UTF-8"));
        String line;
        while ((line = reader.readLine()) != null) {
            out.append(line);
        }
        reader.close();
        return out.toString();
    }
}
