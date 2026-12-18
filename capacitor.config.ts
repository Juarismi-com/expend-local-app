import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
   appId: "com.jaupy.app",
   appName: "jaupy",
   webDir: "www",
   server: {
      // la apk carga la app publicada: cada deploy llega solo a las tablets (el
      // chequeo de version recarga la pantalla), sin reinstalar la apk
      url: "https://app.vending.juarismi.com",
      cleartext: true,
   },
   android: {
      // la pagina es https y habla por http con el servidor local de la maquina
      // (http://IP:5001): sin esto el WebView bloquea esas llamadas
      allowMixedContent: true,
   },
};

export default config;
