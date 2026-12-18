package io.ionic.starter;

import android.app.admin.DeviceAdminReceiver;

/**
 * Administrador del dispositivo para el modo kiosco. Se activa una sola vez por
 * tablet (sin cuentas de Google cargadas) con:
 *   adb shell dpm set-device-owner io.ionic.starter/.KioscoAdminReceiver
 */
public class KioscoAdminReceiver extends DeviceAdminReceiver {}
