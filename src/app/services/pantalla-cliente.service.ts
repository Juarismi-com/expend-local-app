import { Injectable } from "@angular/core";
import axios from "axios";
import { BehaviorSubject, Subscription, from, of, timer } from "rxjs";
import { catchError, exhaustMap } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { StorageService } from "./storage.service";

const REFRESH_INTERVAL_MS = 30000;
const API_TIMEOUT_MS = 8000;
// ultima config recibida: sin internet la pantalla sigue con lo ultimo que supo
const STORAGE_KEY = "PANTALLA_CLIENTE";

export interface PantallaCliente {
   mostrar_instructivo: boolean;
   // solo digitos con codigo de pais (ej. 595973489861). null = sin QR de reclamos
   telefono_soporte: string | null;
}

// hasta recibir la primera respuesta se ve como antes de poder configurarlo
const POR_DEFECTO: PantallaCliente = {
   mostrar_instructivo: true,
   telefono_soporte: "595973489861",
};

/**
 * Lo que ve el cliente en la pantalla, configurado por maquina en el admin:
 * si se muestra el instructivo de compra y a que WhatsApp van los reclamos.
 */
@Injectable({
   providedIn: "root",
})
export class PantallaClienteService {
   readonly config$ = new BehaviorSubject<PantallaCliente>(POR_DEFECTO);
   private sub: Subscription | undefined;

   constructor(private storageService: StorageService) {}

   get config() {
      return this.config$.value;
   }

   /** Link de WhatsApp de reclamos con el texto ya escrito, o null si no hay telefono */
   linkWhatsapp(texto?: string): string | null {
      const tel = this.config.telefono_soporte;
      if (!tel) return null;
      return `https://wa.me/${tel}` + (texto ? `?text=${encodeURIComponent(texto)}` : "");
   }

   /** Carga lo guardado y empieza a consultar la api (una sola vez) */
   async iniciar() {
      if (this.sub) return;
      const guardado = await this.storageService.get(STORAGE_KEY);
      if (guardado) this.config$.next({ ...POR_DEFECTO, ...guardado });
      this.sub = timer(0, REFRESH_INTERVAL_MS)
         .pipe(
            exhaustMap(() =>
               from(this.actualizar()).pipe(
                  catchError((e) => {
                     console.error("No se pudo obtener la config de la pantalla", e);
                     return of(null);
                  }),
               ),
            ),
         )
         .subscribe();
   }

   detener() {
      this.sub?.unsubscribe();
      this.sub = undefined;
   }

   private async actualizar() {
      const maquinaId = await this.storageService.get("MAQUINA_ID");
      if (!maquinaId) return;
      const { data } = await axios.get(
         `${environment.apiUrl}/maquinas/${maquinaId}/pantalla-cliente`,
         { timeout: API_TIMEOUT_MS, params: { _: Date.now() } },
      );
      const config: PantallaCliente = {
         mostrar_instructivo: data?.mostrar_instructivo !== false,
         telefono_soporte: data?.telefono_soporte || null,
      };
      const actual = this.config;
      if (
         actual.mostrar_instructivo === config.mostrar_instructivo &&
         actual.telefono_soporte === config.telefono_soporte
      )
         return;
      this.config$.next(config);
      await this.storageService.set(STORAGE_KEY, config);
   }
}
