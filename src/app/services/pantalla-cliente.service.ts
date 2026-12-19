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

export type Red = "instagram" | "facebook" | "tiktok";
export const REDES: Red[] = ["instagram", "facebook", "tiktok"];

const URL_RED: Record<Red, (usuario: string) => string> = {
   instagram: (u) => `https://www.instagram.com/${u}`,
   facebook: (u) => `https://www.facebook.com/${u}`,
   tiktok: (u) => `https://www.tiktok.com/@${u}`,
};

export interface PantallaCliente {
   mostrar_instructivo: boolean;
   // ofrece "Deseo factura" al pagar
   facturacion_electronica: boolean;
   // solo digitos con codigo de pais (ej. 595973489861). null = sin QR de reclamos
   telefono_soporte: string | null;
   // usuario de cada red (sin @). null = esa red no se muestra
   instagram: string | null;
   facebook: string | null;
   tiktok: string | null;
}

// hasta recibir la primera respuesta se ve como antes de poder configurarlo
const POR_DEFECTO: PantallaCliente = {
   mostrar_instructivo: true,
   facturacion_electronica: true,
   telefono_soporte: "595973489861",
   instagram: null,
   facebook: null,
   tiktok: null,
};

/**
 * Lo que ve el cliente en la pantalla, configurado por maquina en el admin:
 * si se muestra el instructivo de compra, a que WhatsApp van los reclamos y que
 * redes sociales se muestran al terminar la compra.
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

   /** Redes configuradas, con el link del perfil (para el QR) */
   redes(): { red: Red; usuario: string; url: string }[] {
      return REDES.filter((red) => this.config[red]).map((red) => ({
         red,
         usuario: this.config[red]!,
         url: URL_RED[red](this.config[red]!),
      }));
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
         facturacion_electronica: data?.facturacion_electronica !== false,
         telefono_soporte: data?.telefono_soporte || null,
         instagram: data?.instagram || null,
         facebook: data?.facebook || null,
         tiktok: data?.tiktok || null,
      };
      const actual = this.config;
      const claves = Object.keys(config) as (keyof PantallaCliente)[];
      if (claves.every((k) => actual[k] === config[k])) return;
      this.config$.next(config);
      await this.storageService.set(STORAGE_KEY, config);
   }
}
