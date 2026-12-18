import { Component, OnDestroy, OnInit } from "@angular/core";
import { ModalController } from "@ionic/angular";
import { BloqueoService } from "src/app/services/bloqueo.service";

const MAX_DIGITOS = 8;
// si nadie lo usa, el modal se cierra solo para no tapar el teclado del cliente
const INACTIVIDAD_MS = 30_000;
// mismo filtro de toques dobles que el teclado de la compra
const REPETICION_MS = 250;

/**
 * Pide el PIN de Configuracion con un teclado numerico propio (la tablet no
 * muestra el teclado de Android). Se cierra con role "ok" si el PIN es valido.
 */
@Component({
   selector: "app-pin-modal",
   templateUrl: "./pin-modal.component.html",
   styleUrls: ["./pin-modal.component.scss"],
})
export class PinModalComponent implements OnInit, OnDestroy {
   pin = "";
   error = "";
   verificando = false;

   readonly teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];

   private timer: any;
   private ultimaTecla = { valor: "", hora: 0 };

   constructor(
      private modalCtrl: ModalController,
      private bloqueo: BloqueoService,
   ) {}

   ngOnInit() {
      this.reiniciarInactividad();
   }

   ngOnDestroy() {
      clearTimeout(this.timer);
   }

   get puntos() {
      return Array.from({ length: Math.max(4, this.pin.length) }, (_, i) => i < this.pin.length);
   }

   tocar(tecla: string) {
      const ahora = Date.now();
      const repetida =
         tecla === this.ultimaTecla.valor && ahora - this.ultimaTecla.hora < REPETICION_MS;
      this.ultimaTecla = { valor: tecla, hora: ahora };
      if (repetida || this.verificando) return;

      this.reiniciarInactividad();
      this.error = "";
      if (tecla === "⌫") this.pin = this.pin.slice(0, -1);
      else if (tecla === "C") this.pin = "";
      else if (this.pin.length < MAX_DIGITOS) this.pin += tecla;
   }

   async confirmar() {
      if (this.pin.length < 4 || this.verificando) return;
      this.verificando = true;
      const res = await this.bloqueo.verificar(this.pin);
      this.verificando = false;
      if (res.ok) {
         this.modalCtrl.dismiss(null, "ok");
         return;
      }
      this.error = res.error;
      this.pin = "";
      this.reiniciarInactividad();
   }

   cancelar() {
      this.modalCtrl.dismiss(null, "cancel");
   }

   private reiniciarInactividad() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.cancelar(), INACTIVIDAD_MS);
   }
}
