import { Component, Input, OnDestroy, OnInit } from "@angular/core";
import { ModalController } from "@ionic/angular";
import axios from "axios";
import { StorageService } from "src/app/services/storage.service";
import { toDataURL } from "qrcode";
import { PantallaClienteService, Red } from "src/app/services/pantalla-cliente.service";

const NOMBRE_RED: Record<Red, string> = {
   instagram: "Instagram",
   facebook: "Facebook",
   tiktok: "TikTok",
};

// sin tocar la pantalla el QR se cierra solo para dejar libre la maquina
const CIERRE_AUTOMATICO_MS = 30_000;
// el servidor puede girar la espiral otra vez antes de responder (y mas lento por la api)
const AVISO_TIMEOUT_MS = 30_000;

/**
 * QR al terminar una venta para enviar un reclamo o sugerencia por WhatsApp,
 * con el id de la venta ya escrito en el mensaje. El telefono se configura por
 * maquina en el admin; sin telefono solo se agradece la compra. El QR se genera en el
 * dispositivo (sin red) y el modal no bloquea nada: la venta ya termino.
 */
@Component({
   selector: "app-reclamo-qr-modal",
   templateUrl: "./reclamo-qr-modal.component.html",
   styleUrls: ["./reclamo-qr-modal.component.scss"],
})
export class ReclamoQrModalComponent implements OnInit, OnDestroy {
   @Input() ventaId!: string;
   @Input() demo = false;
   // id de la venta en el servidor local: habilita "No recibi mi producto"
   @Input() ventaLocalId: number | null = null;

   // aviso "No recibi mi producto": queda como evento NO_RECIBIDO en la maquina
   aviso: "inicial" | "enviando" | "enviado" | "error" = "inicial";
   // el sensor no vio caer el producto: el servidor puede girar la espiral otra vez
   @Input() sinEntrega = false;
   // el servidor giro de nuevo y el sensor vio caer el producto
   entregado = false;

   qrDataUrl: string | null = null;
   // telefono de soporte para mostrar (0973 489 861), null si no hay
   telefono: string | null = null;
   // redes configuradas en el admin, cada una con su QR al perfil
   redes: { red: Red; nombre: string; usuario: string; qr: string | null }[] = [];
   private cierreTimer?: ReturnType<typeof setTimeout>;

   constructor(
      private modalController: ModalController,
      private pantallaCliente: PantallaClienteService,
      private storageService: StorageService,
   ) {}

   get puedeAvisar() {
      return this.demo || this.ventaLocalId != null;
   }

   async avisarNoRecibido() {
      if (this.aviso === "enviando" || this.aviso === "enviado") return;
      // no se cierra solo mientras la maquina intenta entregar
      clearTimeout(this.cierreTimer);
      this.aviso = "enviando";
      try {
         if (!this.demo) {
            const host = await this.storageService.get("MACHINE_HOST");
            if (!host) throw new Error("MACHINE_HOST no configurado");
            const { data } = await axios.post(
               `${host}/vending/${this.ventaLocalId}/no-recibido`,
               null,
               { timeout: AVISO_TIMEOUT_MS },
            );
            this.entregado = data?.reintento?.entregado === true;
         }
         this.aviso = "enviado";
      } catch (e) {
         console.error("No se pudo registrar el aviso de no recibido", e);
         this.aviso = "error";
      } finally {
         this.reiniciarCierre();
      }
   }

   ngOnInit() {
      this.reiniciarCierre();
      this.cargarRedes();
      const texto = `Hola, tengo un reclamo o sugerencia. Venta: ${this.ventaId}`;
      const url = this.pantallaCliente.linkWhatsapp(texto);
      if (!url) return;
      this.telefono = formatoTelefono(this.pantallaCliente.config.telefono_soporte!);
      toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: "M" })
         .then((dataUrl) => (this.qrDataUrl = dataUrl))
         .catch((e) => console.error("No se pudo generar el QR", e));
   }

   private cargarRedes() {
      this.redes = this.pantallaCliente.redes().map(({ red, usuario, url }) => {
         const item = { red, nombre: NOMBRE_RED[red], usuario, qr: null as string | null };
         toDataURL(url, { margin: 1, width: 200, errorCorrectionLevel: "M" })
            .then((dataUrl) => (item.qr = dataUrl))
            .catch((e) => console.error("No se pudo generar el QR de", red, e));
         return item;
      });
   }

   ngOnDestroy() {
      clearTimeout(this.cierreTimer);
   }

   // cada toque reinicia los 30 s
   reiniciarCierre() {
      clearTimeout(this.cierreTimer);
      if (this.aviso === "enviando") return;
      this.cierreTimer = setTimeout(
         () => this.modalController.dismiss({ avisado: this.aviso === "enviado" }, "timeout"),
         CIERRE_AUTOMATICO_MS,
      );
   }

   cerrar() {
      this.modalController.dismiss({ avisado: this.aviso === "enviado" }, "cerrar");
   }
}

// 595973489861 -> 0973 489 861 (numeros de Paraguay); otros paises +codigo
function formatoTelefono(tel: string) {
   if (tel.startsWith("595") && tel.length === 12) {
      const local = "0" + tel.slice(3);
      return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
   }
   return `+${tel}`;
}
