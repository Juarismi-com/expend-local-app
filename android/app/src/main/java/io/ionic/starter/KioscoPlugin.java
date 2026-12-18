package io.ionic.starter;

import android.app.Activity;
import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Puente para que la app web maneje el modo kiosco (ver Kiosco) */
@CapacitorPlugin(name = "Kiosco")
public class KioscoPlugin extends Plugin {

    @PluginMethod
    public void estado(PluginCall call) {
        call.resolve(estadoActual());
    }

    @PluginMethod
    public void entrar(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            Kiosco.entrar(activity);
            call.resolve(estadoActual());
        });
    }

    @PluginMethod
    public void salir(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            Kiosco.salir(activity);
            call.resolve(estadoActual());
        });
    }

    /** Ajustes de Wi-Fi (o ajustes generales con { pantalla: "general" }); solo fuera del kiosco */
    @PluginMethod
    public void abrirAjustes(PluginCall call) {
        if (Kiosco.activo(getActivity())) {
            call.reject("Primero hay que salir del modo kiosco");
            return;
        }
        String accion = "general".equals(call.getString("pantalla"))
            ? Settings.ACTION_SETTINGS
            : Settings.ACTION_WIFI_SETTINGS;
        Intent intent = new Intent(accion);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getActivity().startActivity(intent);
        call.resolve();
    }

    private JSObject estadoActual() {
        JSObject res = new JSObject();
        res.put("duenioDispositivo", Kiosco.esDuenio(getContext()));
        res.put("activo", Kiosco.activo(getActivity()));
        res.put("suspendido", Kiosco.estaSuspendido());
        return res;
    }
}
