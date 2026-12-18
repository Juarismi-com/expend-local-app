package io.ionic.starter;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.getcapacitor.Bridge;

/**
 * Pantalla nativa cuando la app web (app.vending.juarismi.com) no carga: sin
 * internet no hay PIN ni Configuracion, y con el kiosco activo la tablet
 * quedaria trabada. Reintenta sola y deja abrir el Wi-Fi con el PIN.
 */
final class SinConexion {
    private static final long REINTENTO_MS = 15000;

    private final Activity activity;
    private final Bridge bridge;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private FrameLayout vista;

    private final Runnable reintento = new Runnable() {
        @Override
        public void run() {
            if (!visible()) return;
            reintentar();
            handler.postDelayed(this, REINTENTO_MS);
        }
    };

    SinConexion(Activity activity, Bridge bridge) {
        this.activity = activity;
        this.bridge = bridge;
    }

    boolean visible() {
        return vista != null && vista.getParent() != null;
    }

    void mostrar() {
        if (visible()) return;
        if (vista == null) vista = crearVista();
        activity.addContentView(
            vista,
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        );
        handler.removeCallbacks(reintento);
        handler.postDelayed(reintento, REINTENTO_MS);
    }

    void ocultar() {
        handler.removeCallbacks(reintento);
        if (visible()) ((ViewGroup) vista.getParent()).removeView(vista);
    }

    private void reintentar() {
        bridge.getWebView().loadUrl(bridge.getAppUrl());
    }

    private void pedirPinYAbrirWifi() {
        if (!PinLocal.pidePin(activity)) {
            abrirWifi();
            return;
        }
        EditText input = new EditText(activity);
        input.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        input.setHint("PIN de configuración");
        new AlertDialog.Builder(activity)
            .setTitle("PIN de configuración")
            .setView(input)
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Entrar", (d, w) -> {
                if (PinLocal.valida(activity, input.getText().toString().trim())) {
                    abrirWifi();
                } else {
                    Toast.makeText(activity, "PIN incorrecto", Toast.LENGTH_LONG).show();
                }
            })
            .show();
    }

    private void abrirWifi() {
        // al volver de los ajustes, MainActivity.onResume vuelve a bloquear
        Kiosco.salir(activity);
        Intent intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.startActivity(intent);
    }

    private FrameLayout crearVista() {
        FrameLayout fondo = new FrameLayout(activity);
        fondo.setBackgroundColor(Color.parseColor("#1F2933"));
        fondo.setClickable(true);

        LinearLayout caja = new LinearLayout(activity);
        caja.setOrientation(LinearLayout.VERTICAL);
        caja.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = dp(32);
        caja.setPadding(pad, pad, pad, pad);

        TextView titulo = new TextView(activity);
        titulo.setText("Sin conexión");
        titulo.setTextColor(Color.WHITE);
        titulo.setTextSize(TypedValue.COMPLEX_UNIT_SP, 34);
        titulo.setGravity(Gravity.CENTER);
        caja.addView(titulo);

        TextView texto = new TextView(activity);
        texto.setText("La pantalla no pudo cargar. Se reintenta sola cada 15 segundos.");
        texto.setTextColor(Color.parseColor("#CBD2D9"));
        texto.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        texto.setGravity(Gravity.CENTER);
        texto.setPadding(0, dp(12), 0, dp(28));
        caja.addView(texto);

        Button reintentar = new Button(activity);
        reintentar.setText("Reintentar ahora");
        reintentar.setOnClickListener(v -> reintentar());
        caja.addView(reintentar, botonParams());

        Button wifi = new Button(activity);
        wifi.setText("Configurar Wi-Fi (PIN)");
        wifi.setOnClickListener(v -> pedirPinYAbrirWifi());
        caja.addView(wifi, botonParams());

        fondo.addView(
            caja,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        );
        return fondo;
    }

    private LinearLayout.LayoutParams botonParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(320), ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        return lp;
    }

    private int dp(int valor) {
        return Math.round(valor * activity.getResources().getDisplayMetrics().density);
    }
}
