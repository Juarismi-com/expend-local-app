import { Injectable } from "@angular/core";
import axios from "axios";
import { BehaviorSubject, Subscription, from, of, timer } from "rxjs";
import { catchError, exhaustMap } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { StorageService } from "./storage.service";

// cada cuanto se consulta si el admin pidio "Sincronizar ahora"
const PEDIDO_SYNC_INTERVAL_MS = 10000;
const API_TIMEOUT_MS = 8000;
// el sync del servidor local sube ventas/eventos y baja slots: puede tardar
const SYNC_LOCAL_TIMEOUT_MS = 60000;

export interface EstadoSync {
   ejecutando: boolean;
   // origen del ultimo sync disparado desde esta pantalla
   origen: "admin" | "pantalla" | null;
   fecha: Date | null;
   resultado: any;
   error: string | null;
}

/**
 * Sincronizacion de la maquina con lo configurado en el admin.
 *
 * El servidor local (Pi) ya descarga la configuracion cada minuto; esto permite
 * adelantarlo: desde el panel de la pantalla o desde el admin ("Sincronizar
 * ahora"), que deja un pedido en la api que esta pantalla atiende.
 */
@Injectable({
   providedIn: "root",
})
export class SyncMaquinaService {
   readonly estado$ = new BehaviorSubject<EstadoSync>({
      ejecutando: false,
      origen: null,
      fecha: null,
      resultado: null,
      error: null,
   });

   private pedidosSub: Subscription | undefined;
   // pedido del admin ya atendido, para no sincronizar dos veces por el mismo
   private ultimoPedidoAtendido: string | null = null;

   constructor(private storageService: StorageService) {}

   /** Empieza a atender los pedidos de sync del admin (una sola vez) */
   iniciarAtencionPedidos() {
      if (this.pedidosSub) return;
      this.pedidosSub = timer(0, PEDIDO_SYNC_INTERVAL_MS)
         .pipe(
            // si un sync tarda, no se acumulan consultas
            exhaustMap(() =>
               from(this.atenderPedido()).pipe(
                  catchError((e) => {
                     console.error("No se pudo consultar el pedido de sync", e);
                     return of(null);
                  }),
               ),
            ),
         )
         .subscribe();
   }

   detenerAtencionPedidos() {
      this.pedidosSub?.unsubscribe();
      this.pedidosSub = undefined;
   }

   private async atenderPedido() {
      const estado = await this.getEstadoPedido();
      if (!estado?.pendiente || !estado.sync_solicitado_en) return;
      if (estado.sync_solicitado_en === this.ultimoPedidoAtendido) return;
      this.ultimoPedidoAtendido = estado.sync_solicitado_en;
      try {
         const res = await this.sincronizar("admin");
         // se cruzo con un sync que ya estaba corriendo (pudo descargar antes del
         // pedido): se vuelve a intentar en el siguiente ciclo si sigue pendiente
         if (res?.en_curso) this.ultimoPedidoAtendido = null;
      } catch {
         // si fallo se reintenta en el siguiente ciclo mientras siga pendiente
         this.ultimoPedidoAtendido = null;
      }
   }

   /** Pedido de sync hecho desde el admin: { sync_solicitado_en, ultima_sync, pendiente } */
   async getEstadoPedido(): Promise<any> {
      const maquinaId = await this.storageService.get("MAQUINA_ID");
      if (!maquinaId) return null;
      const { data } = await axios.get(`${environment.apiUrl}/maquinas/${maquinaId}/sync`, {
         timeout: API_TIMEOUT_MS,
         params: { _: Date.now() },
      });
      return data;
   }

   /** Fuerza un ciclo de sync del servidor local con la api */
   async sincronizar(origen: "admin" | "pantalla" = "pantalla") {
      if (this.estado$.value.ejecutando) return this.estado$.value.resultado;
      this.estado$.next({ ...this.estado$.value, ejecutando: true, origen, error: null });
      try {
         const host = await this.getHost();
         const { data } = await axios.post(`${host}/stock/sync`, null, {
            timeout: SYNC_LOCAL_TIMEOUT_MS,
         });
         this.estado$.next({
            ejecutando: false,
            origen,
            fecha: new Date(),
            resultado: data,
            error: null,
         });
         return data;
      } catch (e: any) {
         const error =
            e?.response?.data?.error ||
            (e?.response ? "La máquina no pudo sincronizar con el servidor" : "Sin conexión con la máquina");
         this.estado$.next({
            ejecutando: false,
            origen,
            fecha: new Date(),
            resultado: null,
            error,
         });
         throw e;
      }
   }

   /** Lo que la maquina tiene cargado hoy (base local de la Pi) */
   async getSlotsMaquina(): Promise<any[]> {
      const host = await this.getHost();
      const { data } = await axios.get(`${host}/stock/`, {
         timeout: API_TIMEOUT_MS,
         params: { _: Date.now() },
      });
      return Array.isArray(data) ? data : [];
   }

   /** Lo que esta configurado en el admin (lo mismo que descarga la maquina) */
   async getSlotsAdmin(): Promise<any[]> {
      const maquinaId = await this.storageService.get("MAQUINA_ID");
      if (!maquinaId) return [];
      const { data } = await axios.get(
         `${environment.apiUrl}/maquinas/${maquinaId}/stock-sync`,
         { timeout: API_TIMEOUT_MS, params: { _: Date.now() } },
      );
      return data?.slots || [];
   }

   private async getHost() {
      const host = await this.storageService.get("MACHINE_HOST");
      if (!host) throw new Error("MACHINE_HOST no configurado");
      return host;
   }
}
