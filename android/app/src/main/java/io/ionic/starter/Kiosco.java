package io.ionic.starter;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;

/**
 * Modo kiosco (lock task) de Android: con la app como dueña del dispositivo no se
 * puede ir al inicio, a recientes, ni bajar la cortina de notificaciones/Wi-Fi.
 * Para tocar ajustes se sale desde Configuración (con PIN) y se vuelve a entrar al
 * volver al teclado del cliente o al reabrir la app.
 */
public final class Kiosco {
    // suspendido desde Configuracion para hacer mantenimiento (no se re-bloquea al volver)
    private static boolean suspendido = false;

    private Kiosco() {}

    static ComponentName admin(Context ctx) {
        return new ComponentName(ctx, KioscoAdminReceiver.class);
    }

    static DevicePolicyManager dpm(Context ctx) {
        return (DevicePolicyManager) ctx.getSystemService(Context.DEVICE_POLICY_SERVICE);
    }

    static boolean esDuenio(Context ctx) {
        return dpm(ctx).isDeviceOwnerApp(ctx.getPackageName());
    }

    static boolean activo(Activity activity) {
        ActivityManager am = (ActivityManager) activity.getSystemService(Context.ACTIVITY_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
        }
        return am.isInLockTaskMode();
    }

    static boolean estaSuspendido() {
        return suspendido;
    }

    /** Se llama al abrir/volver a la app: bloquea salvo que se haya suspendido */
    static void aplicar(Activity activity) {
        if (suspendido || !esDuenio(activity)) return;
        DevicePolicyManager dpm = dpm(activity);
        ComponentName admin = admin(activity);

        dpm.setLockTaskPackages(admin, new String[] { activity.getPackageName() });
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            // sin inicio, recientes, notificaciones, barra de estado ni menu de apagado
            dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            dpm.setStatusBarDisabled(admin, true);
        }

        // la app queda como pantalla de inicio: al prender la tablet arranca sola
        IntentFilter home = new IntentFilter(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.addCategory(Intent.CATEGORY_DEFAULT);
        dpm.addPersistentPreferredActivity(
            admin,
            home,
            new ComponentName(activity, MainActivity.class)
        );

        if (!activo(activity)) activity.startLockTask();
    }

    static void entrar(Activity activity) {
        suspendido = false;
        aplicar(activity);
    }

    static void salir(Activity activity) {
        suspendido = true;
        if (esDuenio(activity) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            dpm(activity).setStatusBarDisabled(admin(activity), false);
        }
        if (activo(activity)) activity.stopLockTask();
    }

    /**
     * Deshace el modo kiosco del todo: la app deja de ser duenia del dispositivo
     * y de ser la pantalla de inicio. Para volver a activarlo hay que repetir
     * adb shell dpm set-device-owner ...
     */
    static void quitar(Activity activity) {
        suspendido = false;
        if (!esDuenio(activity)) return;
        if (activo(activity)) activity.stopLockTask();
        DevicePolicyManager dpm = dpm(activity);
        ComponentName admin = admin(activity);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            dpm.setStatusBarDisabled(admin, false);
        }
        dpm.clearPackagePersistentPreferredActivities(admin, activity.getPackageName());
        dpm.setLockTaskPackages(admin, new String[0]);
        dpm.clearDeviceOwnerApp(activity.getPackageName());
    }
}
