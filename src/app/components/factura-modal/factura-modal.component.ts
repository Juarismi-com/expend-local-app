import { Component, Input, OnDestroy, OnInit } from "@angular/core";
import { ModalController, ToastController } from "@ionic/angular";
import axios from "axios";
import { environment } from "src/environments/environment";
import { StorageService } from "src/app/services/storage.service";

// si el cliente se va sin completar el formulario el modal se cierra solo
// para no bloquear la maquina al siguiente cliente
const INACTIVIDAD_MS = 120_000;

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

   ruc = "";
   razonSocial = "";
   email = "";
   telefono = "";
   isEnviando = false;
   private inactividadTimer?: ReturnType<typeof setTimeout>;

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
