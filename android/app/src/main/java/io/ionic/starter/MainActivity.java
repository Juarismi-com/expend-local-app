package io.ionic.starter;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import android.graphics.Bitmap;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;

public class MainActivity extends BridgeActivity {

    // pantalla nativa si la app web no carga (sin internet): ver SinConexion
    private SinConexion sinConexion;
    private boolean falloCarga = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(KioscoPlugin.class);
        super.onCreate(savedInstanceState);

        // la pantalla de la maquina no se apaga
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Para admitir redes con http
         WebView webView = getBridge().getWebView();
         webView.getSettings().setMixedContentMode(
            WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
         );

        sinConexion = new SinConexion(this, getBridge());
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (esLaApp(url)) falloCarga = false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) fallo();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                super.onReceivedHttpError(view, request, response);
                if (request.isForMainFrame() && response.getStatusCode() >= 500) fallo();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // cargo bien la app: se saca la pantalla de sin conexion
                if (esLaApp(url) && !falloCarga) sinConexion.ocultar();
            }
        });

        // Cambiar color del status bar
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            Window window = getWindow();
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(getResources().getColor(R.color.colorPrimaryDark));
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        // modo kiosco: sin inicio, recientes ni cortina (si la app es duenia del dispositivo).
        // Si se volvio de los ajustes de Wi-Fi desde "sin conexion", se bloquea de nuevo.
        if (sinConexion != null && sinConexion.visible()) Kiosco.entrar(this);
        else Kiosco.aplicar(this);
    }

    private void fallo() {
        falloCarga = true;
        sinConexion.mostrar();
    }

    private boolean esLaApp(String url) {
        String base = getBridge().getServerUrl();
        if (base == null) base = getBridge().getLocalUrl();
        return url != null && base != null && url.startsWith(base);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enableImmersiveMode();
        }
    }

    private void enableImmersiveMode() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN        // Oculta el status bar
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION   // Oculta la barra de navegación
        );
    }
}
