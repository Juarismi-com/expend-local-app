import { Component, Input, OnDestroy, OnInit } from "@angular/core";
import { ModalController } from "@ionic/angular";
import { toDataURL } from "qrcode";
import { PantallaClienteService } from "src/app/services/pantalla-cliente.service";

// sin tocar la pantalla el QR se cierra solo para dejar libre la maquina
const CIERRE_AUTOMATICO_MS = 30_000;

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

   qrDataUrl: string | null = null;
   // telefono de soporte para mostrar (0973 489 861), null si no hay
   telefono: string | null = null;
   private cierreTimer?: ReturnType<typeof setTimeout>;

   constructor(
      private modalController: ModalController,
      private pantallaCliente: PantallaClienteService,
   ) {}

   ngOnInit() {
      this.reiniciarCierre();
      const texto = `Hola, tengo un reclamo o sugerencia. Venta: ${this.ventaId}`;
      const url = this.pantallaCliente.linkWhatsapp(texto);
      if (!url) return;
      this.telefono = formatoTelefono(this.pantallaCliente.config.telefono_soporte!);
      toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: "M" })
         .then((dataUrl) => (this.qrDataUrl = dataUrl))
         .catch((e) => console.error("No se pudo generar el QR", e));
   }

   ngOnDestroy() {
      clearTimeout(this.cierreTimer);
   }

   // cada toque reinicia los 30 s
   reiniciarCierre() {
      clearTimeout(this.cierreTimer);
      this.cierreTimer = setTimeout(
         () => this.modalController.dismiss(null, "timeout"),
         CIERRE_AUTOMATICO_MS,
      );
   }

   cerrar() {
      this.modalController.dismiss(null, "cerrar");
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
