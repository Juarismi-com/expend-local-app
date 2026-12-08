import { Component, Input, OnDestroy, OnInit } from "@angular/core";
import { ModalController, ToastController } from "@ionic/angular";
import type { InputInputEventDetail } from "@ionic/core";
import axios from "axios";
import { environment } from "src/environments/environment";
import { StorageService } from "src/app/services/storage.service";

// si el cliente se va sin completar el formulario el modal se cierra solo
// para no bloquear la maquina al siguiente cliente
const INACTIVIDAD_MS = 120_000;

// La pantalla tactil es sensible y un toque a veces llega dos veces al teclado
// del sistema ("Juuan" en vez de "Juan"). Si el mismo caracter se repite a
// menos de este tiempo del cambio anterior se descarta, igual que en el
// teclado numerico.
const REPETICION_MS = 250;

type CampoTexto = "ruc" | "razonSocial" | "email" | "telefono";

/**
 * Pide los datos de facturacion despues de una compra aprobada y los envia
 * a la api (POST /ventas/facturacion), vinculados por el uuid de la venta local.
 */
@Component({
   selector: "app-factura-modal",
   templateUrl: "./factura-modal.component.html",
   styleUrls: ["./factura-modal.component.scss"],
})
export class FacturaModalComponent implements OnInit, OnDestroy {
   @Input() ventaUuid!: string;
   // modo prueba: valida el formulario pero no envia nada a la api
   @Input() demo = false;

   ruc = "";
   razonSocial = "";
   email = "";
   telefono = "";
   isEnviando = false;
   private inactividadTimer?: ReturnType<typeof setTimeout>;
   private ultimoCambio: Partial<Record<CampoTexto, number>> = {};

   constructor(
      private modalController: ModalController,
      private toastController: ToastController,
      private storageService: StorageService,
   ) {}

   ngOnInit() {
      this.reiniciarInactividad();
   }

   ngOnDestroy() {
      clearTimeout(this.inactividadTimer);
   }

   reiniciarInactividad() {
      clearTimeout(this.inactividadTimer);
      this.inactividadTimer = setTimeout(
         () => this.modalController.dismiss(null, "timeout"),
         INACTIVIDAD_MS,
      );
   }

   /**
    * Aplica el valor tipeado salvo que sea un toque fantasma: el ultimo
    * caracter repetido justo despues del anterior. Los cambios descartados
    * tambien reinician la espera, asi una rafaga de repeticiones cuenta
    * como un solo toque.
    */
   // Se escucha ionInput directo y no ngModel: el value accessor de Ionic no
   // emite si el valor es igual al ultimo que vio, y en una rafaga de toques
   // ("a", "aa" descartado, "aa" de nuevo) el tercero no llegaba aca.
   filtrarRepeticion(campo: CampoTexto, ev: Event) {
      const { value, event } = (ev as CustomEvent<InputInputEventDetail>).detail;
      const previo = this[campo];
      const nuevo = value ?? "";
      const ahora = Date.now();
      const muyPronto = ahora - (this.ultimoCambio[campo] ?? 0) < REPETICION_MS;
      this.ultimoCambio[campo] = ahora;

      // lo agregado es solo el ultimo caracter repetido (uno o varios)
      const ultimo = previo.slice(-1);
      const agregado = nuevo.slice(previo.length);
      const esRepeticion =
         ultimo !== "" &&
         nuevo.startsWith(previo) &&
         agregado.length > 0 &&
         [...agregado].every((c) => c === ultimo);
      // Mientras el teclado del sistema compone una palabra (Gboard con
      // sugerencias) no se puede corregir el texto: el teclado vuelve a
      // escribir su propia version y queda peor ("090998"). En ese caso se
      // acepta tal cual.
      const componiendo = (event as InputEvent | undefined)?.isComposing;
      if (muyPronto && esRepeticion && !componiendo) {
         // el input ya muestra lo extra: se lo quita en el ion-input y en el
         // input nativo (el ion-input recien re-renderiza en el proximo frame)
         (ev.target as HTMLIonInputElement).value = previo;
         const nativo = event?.target as HTMLInputElement | undefined;
         if (nativo) nativo.value = previo;
         return;
      }
      this[campo] = nuevo;
   }

   get rucValido() {
      return /^[0-9]{3,15}(-[0-9])?$/.test(this.ruc.trim());
   }

   get emailValido() {
      const email = this.email.trim();
      return !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
   }

   get formValido() {
      return (
         this.rucValido &&
         this.razonSocial.trim().length >= 2 &&
         this.emailValido
      );
   }

   cancelar() {
      this.modalController.dismiss(null, "cancel");
   }

   async enviar() {
      if (!this.formValido || this.isEnviando) return;
      if (this.demo) {
         console.log("PRUEBA: datos de factura (no enviados)", {
            ruc: this.ruc.trim(),
            razon_social: this.razonSocial.trim(),
            email: this.email.trim() || null,
            telefono: this.telefono.trim() || null,
         });
         await this.showToast(
            `PRUEBA: datos válidos, no se enviaron (${this.ruc.trim()} · ${this.razonSocial.trim()})`,
            "warning",
         );
         await this.modalController.dismiss(null, "demo");
         return;
      }
      this.isEnviando = true;
      this.reiniciarInactividad();

      try {
         const maquina_id = await this.storageService.get("MAQUINA_ID");
         if (!maquina_id) throw "La maquina no tiene MAQUINA_ID configurado";

         const { data } = await axios.post(
            `${environment.apiUrl}/ventas/facturacion`,
            {
               maquina_id,
               venta_uuid: this.ventaUuid,
               ruc: this.ruc.trim(),
               razon_social: this.razonSocial.trim(),
               email: this.email.trim() || null,
               telefono: this.telefono.trim() || null,
            },
            { timeout: 15000 },
         );

         await this.showToast("Datos de facturación enviados", "success");
         await this.modalController.dismiss(data, "confirm");
      } catch (error: any) {
         console.error(error);
         await this.showToast(
            error?.response?.data?.message ||
               (typeof error === "string" ? error : null) ||
               "No se pudieron enviar los datos, intente de nuevo",
            "danger",
         );
      } finally {
         this.isEnviando = false;
      }
   }

   async showToast(message: string, color: string) {
      const toast = await this.toastController.create({
         message,
         duration: 2500,
         color,
         position: "bottom",
      });
      await toast.present();
   }
}
