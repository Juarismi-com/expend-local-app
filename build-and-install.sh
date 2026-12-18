#!/bin/bash
# Genera la apk de debug y la instala por adb en la tablet conectada.
#
# La apk carga la app publicada (server.url en capacitor.config.ts): no hace
# falta compilar el frontend, cada deploy llega solo a las tablets.
#
# Uso:
#   ./build-and-install.sh              # una sola tablet conectada
#   ./build-and-install.sh SERIAL       # elegir tablet (ver: adb devices)
#   ./build-and-install.sh --kiosco     # ademas activa el modo kiosco (una vez)
#   ./build-and-install.sh --solo-apk   # solo genera la apk, sin instalar

set -e
cd "$(dirname "$0")"

PAQUETE="io.ionic.starter"
APK_PATH="android/app/build/outputs/apk/debug/app-debug.apk"
SERIAL=""
KIOSCO=0
SOLO_APK=0

for arg in "$@"; do
   case "$arg" in
      --kiosco) KIOSCO=1 ;;
      --solo-apk) SOLO_APK=1 ;;
      *) SERIAL="$arg" ;;
   esac
done

# capacitor sync necesita que exista webDir aunque la apk cargue la url publicada
if [ ! -f www/index.html ]; then
   echo "📦 No existe www/: compilando el frontend una vez..."
   npm run build
fi

echo "🔄 1. Copiando config y plugins al proyecto Android..."
npx cap sync android

echo "⚙️ 2. Compilando APK debug..."
(cd android && ./gradlew assembleDebug)

if [ ! -f "$APK_PATH" ]; then
   echo "❌ No se encontró la APK: $APK_PATH"
   exit 1
fi
echo "✅ APK lista: $APK_PATH"
[ "$SOLO_APK" = 1 ] && exit 0

ADB=(adb)
[ -n "$SERIAL" ] && ADB=(adb -s "$SERIAL")

CONECTADAS=$(adb devices | awk 'NR>1 && $2=="device"' | wc -l)
if [ -z "$SERIAL" ] && [ "$CONECTADAS" -ne 1 ]; then
   echo "❌ Hay $CONECTADAS tablets listas en adb (se necesita exactamente 1, o pasar el SERIAL):"
   adb devices -l
   echo "   'unauthorized' = aceptar la pregunta de depuración en la tablet."
   exit 1
fi

echo "📲 3. Instalando en la tablet..."
"${ADB[@]}" install -r "$APK_PATH"

if [ "$KIOSCO" = 1 ]; then
   echo "🔒 4. Activando modo kiosco (la tablet no puede tener cuentas de Google)..."
   "${ADB[@]}" shell dpm set-device-owner "$PAQUETE/.KioscoAdminReceiver"
fi

echo "🚀 Abriendo la app..."
"${ADB[@]}" shell monkey -p "$PAQUETE" -c android.intent.category.LAUNCHER 1 >/dev/null
echo "✅ Instalación completada"
