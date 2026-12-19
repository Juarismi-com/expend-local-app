import { Capacitor } from "@capacitor/core";
import { StorageService } from "./storage.service";

const STORAGE_KEY = "PANTALLA_ID";

/**
 * Id propio de esta instalacion de la pantalla (no de la maquina). Se genera una
 * vez y queda guardado en el dispositivo. La api lo usa para separar los reportes
 * cuando hay mas de una pantalla abierta con el mismo id de maquina (por ejemplo,
 * la tablet y alguien probando la app en otro dispositivo).
 */
export async function getPantallaId(storage: StorageService): Promise<string> {
   const guardado = await storage.get(STORAGE_KEY);
   if (guardado) return guardado;
   const id = nuevoId();
   await storage.set(STORAGE_KEY, id);
   return id;
}

function nuevoId(): string {
   try {
      if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
   } catch {
      // WebView viejo o contexto no seguro
   }
   return "p-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

/** Descripcion corta del dispositivo para el admin: "App · Android", "Navegador · Windows" */
export function describirDispositivo(): string {
   const ua = navigator.userAgent || "";
   const so = /Android/i.test(ua)
      ? "Android"
      : /iPhone|iPad/i.test(ua)
        ? "iOS"
        : /Windows/i.test(ua)
          ? "Windows"
          : /Mac OS/i.test(ua)
            ? "Mac"
            : /Linux/i.test(ua)
              ? "Linux"
              : "Otro";
   return `${Capacitor.isNativePlatform() ? "App" : "Navegador"} · ${so}`;
}
