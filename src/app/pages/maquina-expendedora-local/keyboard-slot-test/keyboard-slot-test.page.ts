import { Component, OnInit } from "@angular/core";
import { ToastController, AlertController } from "@ionic/angular";
import axios from "axios";
import { StorageService } from "src/app/services/storage.service";
import { VentaService } from "src/app/services/venta.service.service";

@Component({
   selector: "app-keyboard-slot-test",
   templateUrl: "./keyboard-slot-test.page.html",
   styleUrls: ["./keyboard-slot-test.page.scss"],
})
export class KeyboardSlotTestPage implements OnInit {
   constructor(
      private toastController: ToastController,
      private alertController: AlertController,
      private storageService: StorageService,
   ) {}

   ngOnInit() {}

   activeField: string | null = null;
   displayValue = "";
   resultPreventa: any;

   keys: string[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

   // Filas fijas: antes el template llamaba a getRows(), que devolvia arrays
   // nuevos en cada deteccion de cambios y Angular destruia y recreaba todos
   // los botones en cada toque (retardo y toques perdidos en la tablet)
   readonly rows: string[][] = [
      this.keys.slice(0, 3), // 1 2 3
      this.keys.slice(3, 6), // 4 5 6
      this.keys.slice(6, 9), // 7 8 9
   ];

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
      const muyPronto = now - this.lastKeyAt < KeyboardSlotTestPage.KEY_DEBOUNCE_MS;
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

   async slotTest(slotNum: any) {
      const maquinaHost = await this.storageService.get("MACHINE_HOST");

      try {
         await axios.get(`${maquinaHost}/slots/${slotNum}`);
         await this.showToast("Aguarde unos segundos", "SUCCESS");
      } catch (error: any) {
         if (error.response) {
            // El servidor respondió con código 4xx o 5xx
            alert("🔴 DATA:" + error.response.data);
            alert("📦 STATUS:" + error.response.status);
            alert("📄 HEADERS:" + error.response.headers);
         } else if (error.request) {
            // No hubo respuesta del servidor (timeout, conexión fallida, etc.)
            alert("⚠️ NO RESPONSE. REQUEST:" + JSON.stringify(error.request));
         } else {
            // Otro error (config, etc.)
            alert("❗ ERROR MESSAGE:" + error.message);
         }
      }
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
         buttons: [
            {
               text: "Cancelar",
               role: "cancel",
               cssClass: "btn-cancelar",
            },
            {
               text: "Probar slot",
               cssClass: "btn-pagar",
               handler: async () => await this.slotTest(slotNum),
            },
            {
               text: "Forzar caída (atascado)",
               cssClass: "btn-pagar",
               handler: () => {
                  this.pedirDatosForzar(slotNum);
               },
            },
         ],
      });

      await alert.present();

      this.displayValue = "";
   }

   /**
    * Despacho forzado para destrabar un producto atascado (POST /slots/<n>/forzar del
    * processor). Pide la clave tecnica en cada uso: FORZAR_PIN del env.py de la maquina, o
    * por defecto los primeros 6 caracteres de su AUTH_TOKEN. No se guarda en la tablet para
    * que un cliente con acceso al menu no pueda forzar despachos.
    * No descuenta stock: el producto atascado ya se desconto en la venta original.
    */
   async pedirDatosForzar(slotNum: string) {
      const alert = await this.alertController.create({
         cssClass: "alerta-grande",
         header: `Forzar caída slot ${slotNum}`,
         message: "Gira la espiral hasta 2 segundos. Usar solo con un producto atascado.",
         inputs: [
            { name: "token", type: "password", placeholder: "Clave técnica (6 caracteres)" },
            { name: "motivo", type: "text", placeholder: "Motivo (opcional)" },
         ],
         buttons: [
            { text: "Cancelar", role: "cancel", cssClass: "btn-cancelar" },
            {
               text: "Forzar",
               cssClass: "btn-pagar",
               handler: (data) => {
                  if (!data?.token) {
                     this.showToast("Ingrese la clave técnica", "warning");
                     return false;
                  }
                  this.forzarCaida(slotNum, data.token, data.motivo);
                  return true;
               },
            },
         ],
      });
      await alert.present();
   }

   async forzarCaida(slotNum: string, token: string, motivo?: string) {
      const maquinaHost = await this.storageService.get("MACHINE_HOST");
      try {
         const { data } = await axios.post(
            `${maquinaHost}/slots/${slotNum}/forzar`,
            { motivo: motivo || "producto atascado (kiosko)" },
            { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 },
         );
         await this.mostrarResultadoForzar(slotNum, data);
      } catch (error: any) {
         const status = error?.response?.status;
         const mensajes: Record<number, string> = {
            401: "Clave técnica incorrecta",
            429: "Demasiadas claves incorrectas, espere 5 minutos",
            404: "El slot no existe o no está sincronizado",
            409: "El slot no tiene fila/columna configurada",
         };
         const mensaje =
            mensajes[status] ||
            error?.response?.data?.error ||
            (error?.request ? "La máquina no responde" : error?.message);
         await this.showToast(mensaje || "No se pudo forzar la caída", "danger");
      }
   }

   private async mostrarResultadoForzar(slotNum: string, data: any) {
      let message: string;
      if (data?.detectado === true) {
         message = "El sensor detectó la caída del producto.";
      } else if (data?.detectado === false) {
         message = "El sensor no vio caer nada. Puede volver a forzar.";
      } else if (data?.sensor_liberado) {
         message =
            "El sensor estaba tapado y se liberó: lo más probable es que el producto cayó. Verifique antes de repetir.";
      } else if (data?.sensor_bloqueado) {
         message =
            "El sensor sigue tapado: no se puede saber si cayó. Revise la máquina antes de repetir.";
      } else {
         message = "Espiral activada (sin datos del sensor).";
      }
      const alert = await this.alertController.create({
         cssClass: "alerta-grande",
         header: `Slot ${slotNum}`,
         message,
         buttons: [{ text: "Aceptar", cssClass: "btn-pagar" }],
      });
      await alert.present();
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
