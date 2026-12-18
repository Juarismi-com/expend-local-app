package io.ionic.starter;

import android.content.Context;
import android.content.SharedPreferences;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Copia nativa del PIN de configuracion (el mismo hash que guarda la app web:
 * sha256("maquinaId:pin")). La usa la pantalla "sin conexion", que no tiene la
 * app web cargada, para dejar abrir el Wi-Fi solo a quien sabe el PIN.
 */
final class PinLocal {
    private static final String PREFS = "kiosco";

    private PinLocal() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** La app web avisa si la maquina tiene PIN y, si lo valido alguna vez, su hash */
    static void recordar(Context ctx, String maquinaId, boolean configurado, String hash) {
        prefs(ctx)
            .edit()
            .putString("maquina_id", maquinaId)
            .putBoolean("configurado", configurado)
            .putString("hash", configurado ? hash : null)
            .apply();
    }

    /**
     * Sin PIN en el admin se entra directo (igual que en la app web). Con PIN
     * pero sin hash guardado no se puede validar sin internet: no se entra.
     */
    static boolean valida(Context ctx, String pin) {
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean("configurado", false)) return true;
        String hash = p.getString("hash", null);
        String maquinaId = p.getString("maquina_id", null);
        if (hash == null || maquinaId == null || pin == null) return false;
        return hash.equals(sha256(maquinaId + ":" + pin));
    }

    static boolean pidePin(Context ctx) {
        return prefs(ctx).getBoolean("configurado", false);
    }

    private static String sha256(String texto) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(texto.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
