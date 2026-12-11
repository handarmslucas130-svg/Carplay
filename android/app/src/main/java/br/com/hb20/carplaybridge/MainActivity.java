package br.com.hb20.carplaybridge;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.TextView;

/**
 * Tela do CarPlay Bridge.
 *
 * O app nao faz o link CarPlay. Ele mostra, no celular ou na central Android,
 * a interface que roda na placa ligada ao carro. Por isso precisa do endereco
 * da placa na rede local.
 */
public class MainActivity extends Activity {

    private static final String PREFS = "carplay_bridge";
    private static final String KEY_SERVER = "server_url";

    private WebView webView;
    private View setupPanel;
    private EditText serverInput;
    private TextView setupHint;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        webView = findViewById(R.id.webview);
        setupPanel = findViewById(R.id.setupPanel);
        serverInput = findViewById(R.id.serverInput);
        setupHint = findViewById(R.id.setupHint);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                showSetup(getString(R.string.setup_offline));
            }
        });
        webView.setOnLongClickListener(v -> {
            showSetup("");
            return true;
        });

        findViewById(R.id.saveButton).setOnClickListener(v -> {
            String raw = serverInput.getText().toString().trim();
            if (TextUtils.isEmpty(raw)) {
                setupHint.setText(R.string.setup_required);
                return;
            }
            String url = normalize(raw);
            prefs().edit().putString(KEY_SERVER, url).apply();
            connect(url);
        });

        findViewById(R.id.testButton).setOnClickListener(v -> {
            String raw = serverInput.getText().toString().trim();
            if (!TextUtils.isEmpty(raw)) {
                connect(normalize(raw));
            }
        });

        String saved = prefs().getString(KEY_SERVER, "");
        if (TextUtils.isEmpty(saved)) {
            showSetup("");
        } else {
            connect(saved);
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    static String normalize(String raw) {
        String value = raw.trim();
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://" + value;
        }
        while (value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        return value;
    }

    private void connect(String url) {
        serverInput.setText(url);
        setupHint.setText("");
        setupPanel.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(url + "/");
    }

    private void showSetup(String hint) {
        webView.setVisibility(View.GONE);
        setupPanel.setVisibility(View.VISIBLE);
        String saved = prefs().getString(KEY_SERVER, "");
        if (!TextUtils.isEmpty(saved) && TextUtils.isEmpty(serverInput.getText())) {
            serverInput.setText(saved);
        }
        setupHint.setText(hint);
    }

    @Override
    public void onBackPressed() {
        if (webView.getVisibility() == View.VISIBLE && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
