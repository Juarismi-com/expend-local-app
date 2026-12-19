import { Component, OnDestroy } from "@angular/core";
import { limpiarMaquinaId } from "src/app/services/maquina-id";
import { AlertController, ToastController } from "@ionic/angular";
import { Subscription } from "rxjs";
import { StorageService } from "src/app/services/storage.service";
import { EstadoSync, SyncMaquinaService } from "src/app/services/sync-maquina.service";
import { EstadoKiosco, KioscoService } from "src/app/services/kiosco.service";

// claves del dispositivo que se pueden editar desde el panel
const CLAVES_DISPOSITIVO = [
   { key: "MAQUINA_ID", label: "ID de la máquina", ayuda: "UUID de la máquina en el admin" },
   { key: "MACHINE_HOST", label: "Servidor local", ayuda: "Se actualiza solo con la IP que reporta la máquina" },
   { key: "BANCARD_API_URL", label: "URL de Bancard", ayuda: "" },
];

// campos que el admin configura y la maquina descarga
const CAMPOS = [
   { key: "producto_id", label: "producto" },
   { key: "precio", label: "precio" },
   { key: "precio_oferta", label: "oferta" },
   { key: "stock_minimo", label: "mínimo" },
   { key: "fila", label: "fila" },
   { key: "columna", label: "columna" },
   { key: "activo", label: "activo" },
];

interface FilaSlot {
   slot_num: number;
   maquina: any | null;
   admin: any | null;
   diferencias: string[];
   estado: "ok" | "diferente" | "falta_en_maquina" | "solo_en_maquina";
}

@Component({
   selector: "app-maquina-config",
   templateUrl: "./maquina-config.page.html",
   styleUrls: ["./maquina-config.page.scss"],
})
export class MaquinaConfigPage implements OnDestroy {
   cargando = false;
   maquinaOnline: boolean | null = null;
   adminOnline: boolean | null = null;
   ultimaSync: Date | null = null;
   pedidoAdmin: any = null;

   filas: FilaSlot[] = [];
   filtro: "todos" | "diferencias" = "todos";

   dispositivo: { key: string; label: string; ayuda: string; value: string }[] = [];
   mostrarAvanzado = false;
   nuevaClave = "";
   nuevoValor = "";

   sync: EstadoSync | null = null;
   // modo kiosco de Android (solo en la apk; null en el navegador)
   kioscoEstado: EstadoKiosco | null = null;
   private syncSub: Subscription | undefined;

   constructor(
      private toastController: ToastController,
      private alertController: AlertController,
      private storageService: StorageService,
      private syncMaquina: SyncMaquinaService,
      public kiosco: KioscoService,
   ) {}

   ionViewWillEnter() {
      // cuando termina un sync (desde aca o pedido por el admin) se recarga la tabla
      this.syncSub = this.syncMaquina.estado$.subscribe((estado) => {
         const terminoUnSync = this.sync?.ejecutando && !estado.ejecutando;
         this.sync = estado;
         if (terminoUnSync) this.cargar();
      });
      this.cargar();
      this.cargarKiosco();
   }

   ionViewWillLeave() {
      this.syncSub?.unsubscribe();
   }

   ngOnDestroy() {
      this.syncSub?.unsubscribe();
   }

   async cargar(event?: any) {
      this.cargando = true;
      try {
         await this.cargarDispositivo();
         const [maquina, admin, pedido] = await Promise.all([
            this.syncMaquina.getSlotsMaquina().then(
               (r) => ((this.maquinaOnline = true), r),
               () => ((this.maquinaOnline = false), null),
            ),
            this.syncMaquina.getSlotsAdmin().then(
               (r) => ((this.adminOnline = true), r),
               () => ((this.adminOnline = false), null),
            ),
            this.syncMaquina.getEstadoPedido().catch(() => null),
         ]);
         this.pedidoAdmin = pedido;
         this.filas = this.comparar(maquina || [], admin || [], maquina !== null, admin !== null);
         this.ultimaSync = this.calcularUltimaSync(maquina || []);
      } finally {
         this.cargando = false;
         event?.target?.complete();
      }
   }

   async sincronizar() {
      try {
         const res = await this.syncMaquina.sincronizar("pantalla");
         if (res?.en_curso) {
            this.toast("La máquina ya estaba sincronizando, se actualiza en unos segundos", "medium");
         } else {
            this.toast("Configuración sincronizada con el admin", "success");
         }
      } catch {
         this.toast(this.sync?.error || "No se pudo sincronizar", "danger");
      }
   }

   get filasVisibles() {
      return this.filtro === "diferencias"
         ? this.filas.filter((f) => f.estado !== "ok")
         : this.filas;
   }

   get totalDiferencias() {
      return this.filas.filter((f) => f.estado !== "ok").length;
   }

   get totalAlDia() {
      return this.filas.filter((f) => f.estado === "ok").length;
   }

   /** Pedido del admin que esta pantalla todavia no atendio */
   get pedidoPendiente(): boolean {
      if (!this.pedidoAdmin?.pendiente) return false;
      const solicitado = new Date(this.pedidoAdmin.sync_solicitado_en).getTime();
      const atendido = this.sync?.fecha && !this.sync.error && this.sync.fecha.getTime() >= solicitado;
      return !atendido;
   }

   get resumenResultado(): string {
      const r = this.sync?.resultado;
      if (!r) return "";
      if (r.en_curso) return "la máquina ya estaba sincronizando";
      const partes = [
         r.reposiciones_aplicadas ? `${r.reposiciones_aplicadas} reposición(es) aplicada(s)` : "",
         r.ventas_enviadas ? `${r.ventas_enviadas} venta(s) enviada(s)` : "",
         r.slots_enviados ? `${r.slots_enviados} slots actualizados` : "",
      ].filter(Boolean);
      return partes.join(" · ") || "Sin cambios";
   }

   /** Compara lo que tiene la maquina con lo configurado en el admin, slot por slot */
   private comparar(maquina: any[], admin: any[], hayMaquina: boolean, hayAdmin: boolean): FilaSlot[] {
      const nums = new Set<number>([
         ...maquina.map((s) => s.slot_num),
         ...admin.map((s) => s.slot_num),
      ]);
      const filas: FilaSlot[] = [];
      for (const slot_num of [...nums].sort((a, b) => a - b)) {
         const m = maquina.find((s) => s.slot_num === slot_num) || null;
         const a = admin.find((s) => s.slot_num === slot_num) || null;
         let estado: FilaSlot["estado"] = "ok";
         let diferencias: string[] = [];
         if (!m && hayMaquina) estado = "falta_en_maquina";
         else if (!a && hayAdmin) estado = "solo_en_maquina";
         else if (m && a) {
            diferencias = CAMPOS.filter((c) => !this.igual(c.key, m[c.key], a[c.key])).map(
               (c) => c.label,
            );
            if (diferencias.length) estado = "diferente";
         }
         filas.push({ slot_num, maquina: m, admin: a, diferencias, estado });
      }
      return filas;
   }

   private igual(campo: string, local: any, remoto: any) {
      if (campo === "activo") return !!Number(local ?? 1) === !!(remoto ?? true);
      if (campo === "precio_oferta") return (Number(local) || 0) === (Number(remoto) || 0);
      if (local == null || remoto == null) return local == remoto;
      return Number(local) === Number(remoto);
   }

   /** fecha_sync local viene de sqlite en UTC sin zona: "2026-12-18 13:00:00" */
   private calcularUltimaSync(slots: any[]): Date | null {
      const fechas = slots
         .map((s) => s.fecha_sync)
         .filter(Boolean)
         .map((f: string) => new Date(f.includes("T") ? f : f.replace(" ", "T") + "Z"))
         .filter((d) => !isNaN(d.getTime()));
      if (!fechas.length) return null;
      return new Date(Math.max(...fechas.map((d) => d.getTime())));
   }

   haceCuanto(fecha: Date | null) {
      if (!fecha) return "nunca";
      const min = Math.floor((Date.now() - fecha.getTime()) / 60000);
      if (min < 1) return "hace instantes";
      if (min < 60) return `hace ${min} min`;
      const h = Math.floor(min / 60);
      if (h < 24) return `hace ${h} h`;
      return `hace ${Math.floor(h / 24)} día(s)`;
   }

   precio(valor: any) {
      const n = Number(valor);
      if (!n) return "—";
      return "Gs. " + n.toLocaleString("es-PY", { maximumFractionDigits: 0 });
   }

   // ---- dispositivo ----

   async cargarDispositivo() {
      this.dispositivo = await Promise.all(
         CLAVES_DISPOSITIVO.map(async (c) => ({
            ...c,
            value: (await this.storageService.get(c.key)) || "",
         })),
      );
   }

   async editar(item: { key: string; label: string; value: string }) {
      const alert = await this.alertController.create({
         header: item.label,
         subHeader: item.key,
         message: "Cambiar este valor puede dejar la máquina sin funcionar.",
         inputs: [{ name: "valor", type: "text", value: item.value }],
         buttons: [
            { text: "Cancelar", role: "cancel" },
            {
               text: "Guardar",
               handler: async ({ valor }) => {
                  await this.guardarClave(item.key, (valor || "").trim());
               },
            },
         ],
      });
      await alert.present();
   }

   async agregarClave() {
      if (!this.nuevaClave || !this.nuevoValor) {
         this.toast("Ingrese clave y valor", "warning");
         return;
      }
      await this.guardarClave(this.nuevaClave.trim(), this.nuevoValor.trim());
      this.nuevaClave = "";
      this.nuevoValor = "";
   }

   private async guardarClave(key: string, value: string) {
      if (key === "MAQUINA_ID" && value) {
         const limpio = limpiarMaquinaId(value);
         if (!limpio) {
            this.toast("El ID de la máquina no es válido: copialo del admin", "danger");
            return;
         }
         value = limpio;
      }
      await this.storageService.set(key, value);
      await this.cargarDispositivo();
      const requiereRecarga = key === "MAQUINA_ID";
      this.toast(
         requiereRecarga ? "Guardado. Recargá la app para aplicar el cambio" : "Guardado",
         "success",
      );
   }

   async cargarKiosco() {
      try {
         this.kioscoEstado = await this.kiosco.estado();
      } catch (e) {
         console.error(e);
         this.kioscoEstado = null;
      }
   }

   /** Sale del kiosco para tocar el Wi-Fi o los ajustes; vuelve solo al ir al teclado */
   async salirKiosco(abrir?: "wifi" | "general") {
      try {
         this.kioscoEstado = await this.kiosco.salir();
         if (abrir) await this.kiosco.abrirAjustes(abrir);
      } catch (e: any) {
         this.toast(e?.message || "No se pudo salir del modo kiosco", "danger");
      }
   }

   async volverKiosco() {
      this.kioscoEstado = await this.kiosco.entrar();
      if (this.kioscoEstado?.duenioDispositivo && !this.kioscoEstado.activo)
         this.toast("No se pudo activar el modo kiosco", "danger");
   }

   /** Deshace el kiosco del todo (para devolver o reutilizar la tablet) */
   async quitarKiosco() {
      const alert = await this.alertController.create({
         header: "Quitar modo kiosco",
         message:
            "La tablet vuelve a ser un Android normal y la app deja de ser la pantalla de inicio. " +
            "Para volver a activarlo hay que conectarla por adb y repetir el comando.",
         buttons: [
            { text: "Cancelar", role: "cancel" },
            {
               text: "Quitar",
               role: "destructive",
               handler: async () => {
                  try {
                     this.kioscoEstado = await this.kiosco.quitar();
                     this.toast("Modo kiosco quitado", "success");
                  } catch (e: any) {
                     this.toast(e?.message || "No se pudo quitar el modo kiosco", "danger");
                  }
               },
            },
         ],
      });
      await alert.present();
   }

   recargarApp() {
      window.location.reload();
   }

   private async toast(message: string, color: string) {
      const toast = await this.toastController.create({
         message,
         duration: 2500,
         color,
         position: "bottom",
      });
      await toast.present();
   }
}
