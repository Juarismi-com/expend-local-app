import { Component, OnInit } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import {
   ToastController,
   AlertController,
   LoadingController,
   ModalController,
} from "@ionic/angular";
import axios from "axios";
import { StorageService } from "src/app/services/storage.service";
import { FacturaModalComponent } from "src/app/components/factura-modal/factura-modal.component";
import { ReclamoQrModalComponent } from "src/app/components/reclamo-qr-modal/reclamo-qr-modal.component";

@Component({
   selector: "app-keyboard",
   templateUrl: "./keyboard.page.html",
   styleUrls: ["./keyboard.page.scss"],
})
export class KeyboardPage implements OnInit {
   constructor(
      private toastController: ToastController,
      private alertController: AlertController,
      private loadingController: LoadingController,
      private storageService: StorageService,
      private modalController: ModalController,
      private route: ActivatedRoute,
   ) {}

   // /keyboard-demo: pago simulado y factura sin enviar (ver app-routing)
   readonly demo = this.route.snapshot.data["demo"] === true;

   ngOnInit() {}

   activeField: string | null = null;
   displayValue = "";
   resultPreventa: any;
   isProcesandoPago = false;

   keys: string[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

   // Filas fijas: antes el template llamaba a getRows(), que devolvia arrays
   // nuevos en cada deteccion de cambios y Angular destruia y recreaba todos
   // los botones en cada toque (retardo y toques perdidos en la tablet)
   readonly rows: string[][] = [
      this.keys.slice(0, 3), // 1 2 3
      this.keys.slice(3, 6), // 4 5 6
      this.keys.slice(6, 9), // 7 8 9
   ];

   // paso de la guia de compra a resaltar
   get pasoActual(): 1 | 2 | 3 {
      if (this.isProcesandoPago) return 3;
      return this.displayValue ? 2 : 1;
   }

   setActiveField(field: string) {
      this.activeField = field;
   }

   // La pantalla tactil es sensible: un solo toque a veces llega como dos
   // pointerdown seguidos (rebote del dedo o un segundo punto de contacto) y
   // se cargaba "55" o "555" en vez de "5". Se ignoran los contactos
   // secundarios y se acepta un toque solo si hubo KEY_DEBOUNCE_MS sin ningun
   // toque antes; los toques ignorados tambien reinician la espera, asi una
   // rafaga de toques fantasma mientras el dedo esta apoyado cuenta como uno.
   private static readonly KEY_DEBOUNCE_MS = 250;
   private lastKeyAt = 0;

   onKeyPointer(event: PointerEvent, key: string) {
      if (event.isPrimary === false) return;
      const now = Date.now();
      const muyPronto = now - this.lastKeyAt < KeyboardPage.KEY_DEBOUNCE_MS;
      this.lastKeyAt = now;
      if (muyPronto) return;
      this.handleKey(key);
   }

   handleKey(key: string) {
      if (key === "Backspace") {
         this.onBackspace();
      } else if (key === "Enter") {
         this.onEnter();
      } else {
         this.addCharacter(key);
      }
   }

   addCharacter(char: string) {
      this.displayValue += char;
   }

   async createVenta(metodoPago: String, slotNum: any, quiereFactura = false) {
      if (this.isProcesandoPago) return;
      if (this.demo) return this.simularVenta(metodoPago, slotNum, quiereFactura);
      this.isProcesandoPago = true;

      const loading = await this.loadingController.create({
         message: "Siga las instrucciones en el POS. Puede demorar unos segundos",
         backdropDismiss: false,
      });
      await loading.present();

      // uuid de la venta aprobada, para pedir los datos de factura al final
      let ventaAprobadaUuid: string | null = null;

      try {
         const maquinaHost = await this.storageService.get("MACHINE_HOST");

         if (!maquinaHost) throw "HOST LOCAL no esta disponible";

         // Genera la venta pendiente en el servidor local (valida stock local);
         // la maquina la sube a la api en segundo plano
         const res: any = await axios.post(`${maquinaHost}/vending/`, {
            slot_num: parseInt(slotNum),
         });

         // con la forma de pago si selecciono qr, solo se espera a lo que
         // retorne
         const venta_id = res?.data?.id;
         let resPos: any;
         if (metodoPago == "QR") {
            resPos = await axios.patch(`${maquinaHost}/vending/${venta_id}/qr`);
         } else {
            resPos = await axios.patch(`${maquinaHost}/vending/${venta_id}/ux`);
         }

         if (resPos.data?.bancard_status >= 400) {
            throw resPos.data?.message;
         }

         console.log(resPos?.data?.bancard_status);
         console.log(resPos);
         await this.showToast("Pago procesado correctamente", "success");
         ventaAprobadaUuid = resPos?.data?.uuid || res?.data?.uuid || null;
      } catch (error: any) {
         console.log(error);
         await this.showToast(
            error?.response?.data?.message ||
               error?.response?.data?.error ||
               error?.message ||
               error ||
               "No se pudo realizar la venta",
            "danger",
         );
      } finally {
         await loading.dismiss();
         this.isProcesandoPago = false;
      }

      if (ventaAprobadaUuid) {
         this.mostrarPostVenta(ventaAprobadaUuid, quiereFactura);
      }
   }

   // Despues de una venta aprobada: factura (si la pidio) y luego el QR de
   // reclamos. No se espera a que se cierren: la venta ya termino y nada de
   // esto la demora.
   private async mostrarPostVenta(ventaId: string, quiereFactura: boolean) {
      try {
         if (quiereFactura) {
            const factura = await this.abrirFacturaModal(ventaId);
            factura.onDidDismiss().then(() => this.abrirReclamoQr(ventaId));
         } else {
            await this.abrirReclamoQr(ventaId);
         }
      } catch (e) {
         console.error("No se pudo mostrar la pantalla post venta", e);
      }
   }

   async abrirReclamoQr(ventaId: string) {
      const modal = await this.modalController.create({
         component: ReclamoQrModalComponent,
         componentProps: { ventaId, demo: this.demo },
         cssClass: "modal-factura",
      });
      await modal.present();
      return modal;
   }

   // Modo prueba: no llama al servidor local, ni al POS, ni dispensa. Solo
   // recorre las mismas pantallas que ve el cliente.
   async simularVenta(metodoPago: String, slotNum: any, quiereFactura: boolean) {
      this.isProcesandoPago = true;
      const loading = await this.loadingController.create({
         message: `PRUEBA: simulando pago ${metodoPago} del slot ${slotNum}...`,
         backdropDismiss: false,
      });
      await loading.present();
      await new Promise((r) => setTimeout(r, 1500));
      await loading.dismiss();
      this.isProcesandoPago = false;
      await this.showToast("PRUEBA: pago simulado, no se cobro ni dispenso", "warning");
      this.mostrarPostVenta(`PRUEBA-${Date.now()}`, quiereFactura);
   }

   async abrirFacturaModal(ventaUuid: string) {
      const modal = await this.modalController.create({
         component: FacturaModalComponent,
         componentProps: { ventaUuid, demo: this.demo },
         backdropDismiss: false,
         cssClass: "modal-factura",
      });
      // no se espera el cierre: el handler del alert de pago sigue abierto
      // hasta que createVenta termina
      await modal.present();
      return modal;
   }

   onBackspace() {
      if (this.displayValue.length > 0) {
         this.displayValue = this.displayValue.slice(0, -1);
      }
   }

   async onEnter() {
      if (!this.displayValue) {
         await this.showToast("Ingrese un valor primero", "warning");
         return;
      }

      if (this.displayValue.length > 2) {
         await this.showToast(
            "Ingrese un valor en el rango permitido",
            "warning",
         );
         this.displayValue = "";
         return;
      }

      const slotNum = this.displayValue;

      const alert = await this.alertController.create({
         // botones grandes y apilados: en la pantalla tactil costaba acertar
         // a las opciones (estilos en global.scss)
         cssClass: "alerta-grande",
         header: "Confirmar su metodo de pago",
         message: `¿Seleccione su forma de pago, slot seleccionado ${this.displayValue}?`,
         inputs: [
            {
               type: "checkbox",
               label: "Deseo factura",
               value: "factura",
            },
         ],
         buttons: [
            {
               text: "Cancelar",
               role: "cancel",
               cssClass: "btn-cancelar",
            },
            {
               text: "QR",
               cssClass: "btn-pagar",
               handler: async (values: string[]) =>
                  await this.createVenta(
                     "QR",
                     slotNum,
                     values?.includes("factura"),
                  ),
            },
            {
               text: "Tarjeta Credito/Debito",
               cssClass: "btn-pagar",
               handler: async (values: string[]) =>
                  await this.createVenta(
                     "TARJETA",
                     slotNum,
                     values?.includes("factura"),
                  ),
            },
         ],
      });

      this.ignorarToquesRepetidos(alert, ".alert-checkbox-button");
      await alert.present();

      this.displayValue = "";
   }

   // Un toque fantasma doble sobre "Deseo factura" lo marcaba y desmarcaba
   // al instante, y parecia que no respondia. Se descartan (en fase de
   // captura, antes de que llegue al alert) los clicks sobre el selector que
   // llegan a menos de KEY_DEBOUNCE_MS del anterior.
   private ignorarToquesRepetidos(alert: HTMLElement, selector: string) {
      let ultimoToque = 0;
      alert.addEventListener(
         "click",
         (ev) => {
            if (!(ev.target as HTMLElement)?.closest?.(selector)) return;
            const ahora = Date.now();
            const muyPronto = ahora - ultimoToque < KeyboardPage.KEY_DEBOUNCE_MS;
            ultimoToque = ahora;
            if (muyPronto) {
               ev.stopPropagation();
               ev.preventDefault();
            }
         },
         true,
      );
   }

   async showToast(message: string, color: string) {
      const toast = await this.toastController.create({
         message,
         duration: 2000,
         color,
         position: "bottom",
      });
      await toast.present();
   }
}
