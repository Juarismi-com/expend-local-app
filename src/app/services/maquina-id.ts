import { StorageService } from "./storage.service";

const STORAGE_KEY = "MAQUINA_ID";
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * El UUID de la maquina sin nada alrededor (espacios, saltos de linea o
 * caracteres invisibles que se cuelan al pegarlo), o null si no hay un UUID.
 * Con un caracter de mas la api responde 404 en todas las rutas de la maquina.
 */
export function limpiarMaquinaId(valor: unknown): string | null {
   const match = typeof valor === "string" ? valor.match(UUID_RE) : null;
   return match ? match[0].toLowerCase() : null;
}

/** Corrige el MAQUINA_ID guardado si trae caracteres de mas; no toca uno vacio o invalido */
export async function normalizarMaquinaIdGuardado(storage: StorageService) {
   const guardado = await storage.get(STORAGE_KEY);
   const limpio = limpiarMaquinaId(guardado);
   if (limpio && limpio !== guardado) {
      console.warn("MAQUINA_ID con caracteres de mas, se corrige", JSON.stringify(guardado));
      await storage.set(STORAGE_KEY, limpio);
   }
}
