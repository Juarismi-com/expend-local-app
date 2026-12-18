import { Injectable } from "@angular/core";
import axios from "axios";
import { environment } from "src/environments/environment";
import { StorageService } from "./storage.service";
import { KioscoService } from "./kiosco.service";

const API_TIMEOUT_MS = 8000;
// hash del ultimo PIN validado con la api: permite entrar sin internet
const PIN_CACHE_KEY = "PIN_CONFIG_HASH";

// pantallas que ve el cliente: sin menu ni boton atras
export const RUTAS_CLIENTE = ["/keyboard", "/fuera-de-servicio"];

export const esRutaCliente = (url: string) =>
   RUTAS_CLIENTE.includes(url.split("?")[0].split("#")[0]);

export type ResultadoPin =
   | { ok: true }
   | { ok: false; error: string };

/**
 * Bloqueo de la pantalla: el cliente solo ve el teclado. Para entrar a
 * Configuracion (y al menu) hay que hacer el gesto oculto y poner el PIN que
 * se define por maquina en el admin. Se vuelve a bloquear al volver al teclado.
 */
@Injectable({
   providedIn: "root",
})
export class BloqueoService {
   private desbloqueado = false;

   constructor(
      private storageService: StorageService,
      private kiosco: KioscoService,
   ) {}

   get estaDesbloqueado() {
      return this.desbloqueado;
   }

   bloquear() {
      this.desbloqueado = false;
   }

   /**
    * true si la maquina pide PIN. null si no se pudo consultar (sin internet):
    * en ese caso se pide igual si hay un PIN validado guardado.
    */
   async pidePin(): Promise<boolean | null> {
      const maquinaId = await this.storageService.get("MAQUINA_ID");
      if (!maquinaId) return false;
      try {
         const { data } = await axios.get(`${environment.apiUrl}/maquinas/${maquinaId}/pin`, {
            timeout: API_TIMEOUT_MS,
            params: { _: Date.now() },
         });
         if (!data?.configurado) await this.storageService.remove(PIN_CACHE_KEY);
         await this.copiarPinALaApk(maquinaId, !!data?.configurado);
         return !!data?.configurado;
      } catch (e: any) {
         if (e?.response?.status === 404) return false;
         return null;
      }
   }

   /**
    * Al arrancar: deja en la apk el PIN vigente para la pantalla nativa
    * "sin conexion" (que no tiene esta app cargada).
    */
   async sincronizarPinConLaApk() {
      if (!this.kiosco.disponible) return;
      await this.pidePin();
   }

   private async copiarPinALaApk(maquinaId: string, configurado: boolean) {
      const hash = configurado ? (await this.storageService.get(PIN_CACHE_KEY)) || null : null;
      await this.kiosco.recordarPin(maquinaId, configurado, hash);
   }

   /** Sin PIN configurado en el admin: se entra directo */
   desbloquearSinPin() {
      this.desbloqueado = true;
   }

   async tienePinGuardado() {
      return !!(await this.storageService.get(PIN_CACHE_KEY));
   }

   async verificar(pin: string): Promise<ResultadoPin> {
      const maquinaId = await this.storageService.get("MAQUINA_ID");
      try {
         const { data } = await axios.post(
            `${environment.apiUrl}/maquinas/${maquinaId}/pin`,
            { pin },
            { timeout: API_TIMEOUT_MS },
         );
         if (!data?.ok) return { ok: false, error: "PIN incorrecto" };
         if (data.configurado)
            await this.storageService.set(PIN_CACHE_KEY, await this.hash(maquinaId, pin));
         await this.copiarPinALaApk(maquinaId, !!data.configurado);
         this.desbloqueado = true;
         return { ok: true };
      } catch (e: any) {
         if (e?.response)
            return {
               ok: false,
               error: e.response.data?.message || "No se pudo validar el PIN",
            };
         // sin conexion: se compara con el ultimo PIN validado en esta pantalla
         const guardado = await this.storageService.get(PIN_CACHE_KEY);
         if (!guardado)
            return { ok: false, error: "Sin conexión para validar el PIN" };
         if (guardado !== (await this.hash(maquinaId, pin)))
            return { ok: false, error: "PIN incorrecto" };
         this.desbloqueado = true;
         return { ok: true };
      }
   }

   private async hash(maquinaId: string, pin: string) {
      const datos = new TextEncoder().encode(`${maquinaId}:${pin}`);
      const digest = await crypto.subtle.digest("SHA-256", datos);
      return [...new Uint8Array(digest)]
         .map((b) => b.toString(16).padStart(2, "0"))
         .join("");
   }
}
