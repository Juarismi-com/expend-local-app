import { Component, Input, OnDestroy, OnInit } from "@angular/core";
import { ModalController } from "@ionic/angular";
import { toDataURL } from "qrcode";

// WhatsApp de reclamos y sugerencias (0973 489 861, Paraguay +595)
const RECLAMOS_WHATSAPP = "595973489861";

// sin tocar la pantalla el QR se cierra solo para dejar libre la maquina
const CIERRE_AUTOMATICO_MS = 30_000;

/**
 * QR al terminar una venta para enviar un reclamo o sugerencia por WhatsApp,
 * con el id de la venta ya escrito en el mensaje. El QR se genera en el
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
   private cierreTimer?: ReturnType<typeof setTimeout>;

   constructor(private modalController: ModalController) {}

   ngOnInit() {
      this.reiniciarCierre();
      const texto = `Hola, tengo un reclamo o sugerencia. Venta: ${this.ventaId}`;
      const url = `https://wa.me/${RECLAMOS_WHATSAPP}?text=${encodeURIComponent(texto)}`;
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
