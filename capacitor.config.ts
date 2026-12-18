import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
   appId: "com.jaupy.app",
   appName: "jaupy",
   webDir: "www",
   server: {
      cleartext: true,
      // la app habla por http con el servidor local de la maquina (http://IP:5001):
      // servida desde https://localhost (el default) el WebView bloquea esas
      // llamadas por contenido mixto
      androidScheme: "http",
   },
};

export default config;
