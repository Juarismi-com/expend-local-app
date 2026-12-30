import { Component, OnDestroy, OnInit } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import {
   ToastController,
   AlertController,
   LoadingController,
   ModalController,
} from "@ionic/angular";
import axios from "axios";
import { StorageService } from "src/app/services/storage.service";
import { PantallaClienteService } from "src/app/services/pantalla-cliente.service";
import { FacturaModalComponent } from "src/app/components/factura-modal/factura-modal.component";
import { ReclamoQrModalComponent } from "src/app/components/reclamo-qr-modal/reclamo-qr-modal.component";

@Component({
   selector: "app-keyboard",
   templateUrl: "./keyboard.page.html",
   styleUrls: ["./keyboard.page.scss"],
})
export class KeyboardPage implements OnInit, OnDestroy {
   constructor(
      private toastController: ToastController,
      private alertController: AlertController,
      private loadingController: LoadingController,
      private storageService: StorageService,
      private modalController: ModalController,
      private route: ActivatedRoute,
      private pantallaCliente: PantallaClienteService,
   ) {}

   // el admin decide si se muestran los pasos de "como comprar"
   readonly config$ = this.pantallaCliente.config$;

   // /keyboard-demo: pago simulado y factura sin enviar (ver app-routing)
   readonly demo = this.route.snapshot.data["demo"] === true;

   ngOnInit() {}

   ngOnDestroy() {
      clearTimeout(this.inactividadTimer);
      clearTimeout(this.sinEntregaTimer);
   }

   // Ultima venta cobrada en la que el sensor no vio caer el producto: el teclado
   // ofrece "No recibi mi producto" hasta 3 minutos despues del pago (el QR se
   // cierra antes). El servidor local valida lo mismo antes de girar de nuevo.
   private static readonly SIN_ENTREGA_MS = 3 * 60_000;
   ventaSinEntrega: { uuid: string; id: number } | null = null;
   private sinEntregaTimer?: ReturnType<typeof setTimeout>;

   private marcarSinEntrega(venta: { uuid: string; id: number } | null) {
      clearTimeout(this.sinEntregaTimer);
      this.ventaSinEntrega = venta;
      if (venta)
         this.sinEntregaTimer = setTimeout(
            () => (this.ventaSinEntrega = null),
            KeyboardPage.SIN_ENTREGA_MS,
         );
   }

   async abrirNoRecibido() {
      const venta = this.ventaSinEntrega;
      if (!venta || this.isProcesandoPago || this.alertaPagoAbierta) return;
      await this.abrirReclamoQr(venta.uuid, venta.id);
   }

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

   // Pago con voucher: al elegir "Voucher" el mismo teclado pasa a cargar el
   // codigo (numerico) del voucher para este slot. null = modo normal.
   voucherSlot: string | null = null;
   static readonly MAX_DIGITOS_VOUCHER = 12;
   static readonly MIN_DIGITOS_VOUCHER = 6;

   get maxDigitos() {
      return this.voucherSlot ? KeyboardPage.MAX_DIGITOS_VOUCHER : KeyboardPage.MAX_DIGITOS;
   }

   salirVoucher() {
      this.voucherSlot = null;
      this.displayValue = "";
   }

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

   // Confirmar respondia mal: usaba (click), y en la pantalla tactil el
   // click se pierde si el dedo se mueve un poco (el navegador lo toma como
   // scroll) o si al achicarse el boton (:active scale) se suelta fuera de
   // el. Ahora se captura el puntero al apoyar (pointerup siempre llega al
   // boton) y se confirma al soltar. Se usa pointerup y no pointerdown para
   // que el click que sigue al toque caiga en este boton y no en el alert
   // que se abre.
   private lastConfirmAt = 0;
   private alertaPagoAbierta = false;

   onConfirmarDown(event: PointerEvent) {
      if (event.isPrimary === false) return;
      const boton = event.currentTarget as HTMLElement;
      try {
         boton.setPointerCapture(event.pointerId);
      } catch {}
   }

   onConfirmarUp(event: PointerEvent) {
      if (event.isPrimary === false) return;
      const now = Date.now();
      const muyPronto = now - this.lastConfirmAt < KeyboardPage.KEY_DEBOUNCE_MS;
      this.lastConfirmAt = now;
      if (muyPronto) return;
      this.handleKey("Enter");
   }

   // Si el cliente se va sin confirmar, el numero quedaba cargado y el
   // siguiente le sumaba digitos ("5" + "12" = "512"). Se borra tras
   // INACTIVIDAD_MS sin tocar el teclado (salvo con el alert o el pago en curso).
   private static readonly INACTIVIDAD_MS = 60_000;
   private inactividadTimer?: ReturnType<typeof setTimeout>;

   private reiniciarInactividad() {
      clearTimeout(this.inactividadTimer);
      this.inactividadTimer = setTimeout(() => {
         if (!this.alertaPagoAbierta && !this.isProcesandoPago) {
            this.displayValue = "";
            this.voucherSlot = null;
         }
      }, KeyboardPage.INACTIVIDAD_MS);
   }

   handleKey(key: string) {
      this.reiniciarInactividad();
      if (key === "Backspace") {
         this.onBackspace();
      } else if (key === "SalirVoucher") {
         this.salirVoucher();
      } else if (key === "Enter") {
         this.onEnter();
      } else {
         this.addCharacter(key);
      }
   }

   // los slots son de 1 o 2 digitos: un tercero no se acepta (antes se dejaba
   // tipear y recien al confirmar se borraba todo)
   static readonly MAX_DIGITOS = 2;

   addCharacter(char: string) {
      if (this.displayValue.length >= this.maxDigitos) return;
      this.displayValue += char;
   }

   async createVenta(
      metodoPago: String,
      slotNum: any,
      quiereFactura = false,
      codigoVoucher?: string,
   ) {
      if (this.isProcesandoPago) return;
      if (this.demo) return this.simularVenta(metodoPago, slotNum, quiereFactura);
      this.isProcesandoPago = true;
      const esVoucher = metodoPago == "VOUCHER";
      // motivo de rechazo que devuelve el servidor (ej. VOUCHER_USADO)
      let motivo: string | undefined;

      const loading = await this.loadingController.create({
         message: esVoucher
            ? "Validando el voucher..."
            : "Siga las instrucciones en el POS. Puede demorar unos segundos",
         backdropDismiss: false,
      });
      await loading.present();

      // uuid de la venta aprobada, para pedir los datos de factura al final
      let ventaAprobadaUuid: string | null = null;
      // id de la venta en el servidor local, para el aviso "No recibi mi producto"
      let ventaAprobadaId: number | null = null;
      // desde aca el servidor pudo haber cobrado: un error ya no significa
      // "no se cobro"
      let cobroIniciado = false;

      try {
         const maquinaHost = await this.storageService.get("MACHINE_HOST");

         if (!maquinaHost) throw "HOST LOCAL no esta disponible";

         // Genera la venta pendiente en el servidor local (valida stock local);
         // la maquina la sube a la api en segundo plano
         const res: any = await axios.post(
            `${maquinaHost}/vending/`,
            { slot_num: parseInt(slotNum, 10) },
            { timeout: KeyboardPage.TIMEOUT_CREAR_MS },
         );

         // con la forma de pago si selecciono qr, solo se espera a lo que
         // retorne
         const venta_id = res?.data?.id;
         if (!venta_id) throw "No se pudo registrar la venta, intente de nuevo";

         // Sin limite de espera: el servidor espera a que el POS diga si cobro
         // o no. Si cortaramos antes, la pantalla mostraba error mientras la
         // maquina terminaba cobrando y despachando.
         const ruta = esVoucher ? "voucher" : metodoPago == "QR" ? "qr" : "ux";
         cobroIniciado = true;
         const resPos: any = await axios.patch(
            `${maquinaHost}/vending/${venta_id}/${ruta}`,
            esVoucher ? { codigo: codigoVoucher } : undefined,
         );

         // El servidor responde 200 aun cuando el pago falla (con message y
         // bancard_status). Antes se tomaba como error solo bancard_status >=
         // 400, y un rechazo con otro codigo de Bancard (201, 204...) se
         // mostraba como "Pago procesado". Aprobado es solo la venta en estado A.
         if (resPos?.data?.estado !== "A") {
            motivo = resPos?.data?.motivo;
            throw resPos?.data?.message || "No se pudo confirmar el pago";
         }

         console.log(resPos?.data?.bancard_status);
         console.log(resPos);
         // el servidor informa si el sensor vio caer el producto; si no, el
         // cliente pago y puede no haberlo recibido: se le indica reclamar
         // con el boton o el QR que se muestran a continuacion
         if (resPos.data?.despacho?.entregado === false) {
            await this.showToast(
               "Pago recibido, pero no pudimos confirmar la entrega. Si no recibió su producto, toque \"No recibí mi producto\"",
               "warning",
               8000,
            );
         } else {
            await this.showToast(
               esVoucher ? "Voucher aceptado, retire su producto" : "Pago procesado correctamente",
               "success",
            );
         }
         ventaAprobadaUuid = resPos?.data?.uuid || res?.data?.uuid || null;
         ventaAprobadaId = venta_id;
         // una venta nueva cobrada reemplaza a la anterior: solo vale la ultima
         this.marcarSinEntrega(
            resPos.data?.despacho?.entregado === false && ventaAprobadaUuid
               ? { uuid: ventaAprobadaUuid, id: venta_id }
               : null,
         );
      } catch (error: any) {
         console.log(error);
         await this.showToast(
            this.mensajeError(error, cobroIniciado),
            "danger",
            KeyboardPage.TOAST_ERROR_MS,
         );
      } finally {
         await loading.dismiss();
         this.isProcesandoPago = false;
         // codigo mal ingresado, usado, vencido...: se queda en modo voucher
         // para que lo vuelva a ingresar (salvo bloqueo por intentos)
         const reintentar =
            esVoucher &&
            !ventaAprobadaUuid &&
            motivo?.startsWith("VOUCHER_") &&
            motivo !== "VOUCHER_BLOQUEADO";
         this.voucherSlot = reintentar ? String(slotNum) : null;
         this.displayValue = "";
         this.reiniciarInactividad();
      }

      if (ventaAprobadaUuid) {
         this.mostrarPostVenta(ventaAprobadaUuid, quiereFactura, ventaAprobadaId);
      }
   }

   // Tiempo maximo para registrar la venta en el servidor local. El cobro no
   // tiene limite (ver createVenta).
   private static readonly TIMEOUT_CREAR_MS = 15_000;
   private static readonly TOAST_ERROR_MS = 4000;

   // Mensaje para el cliente, siempre en español: antes podian salir textos
   // de axios como "Network Error" o "timeout of 0ms exceeded"
   private mensajeError(error: any, cobroIniciado: boolean): string {
      if (typeof error === "string") return error;
      const delServidor = error?.response?.data?.message;
      if (typeof delServidor === "string" && delServidor) return delServidor;
      if (cobroIniciado) {
         return "No pudimos confirmar el pago. Si se le cobró y no recibió el producto, consulte al encargado";
      }
      return "No se pudo iniciar la venta, intente de nuevo";
   }

   // Despues de una venta aprobada: factura (si la pidio) y luego el QR de
   // reclamos. No se espera a que se cierren: la venta ya termino y nada de
   // esto la demora.
   private async mostrarPostVenta(
      ventaId: string,
      quiereFactura: boolean,
      ventaLocalId: number | null = null,
   ) {
      try {
         // se pudo deshabilitar mientras el cliente pagaba
         if (quiereFactura && this.pantallaCliente.config.facturacion_electronica) {
            const factura = await this.abrirFacturaModal(ventaId);
            factura.onDidDismiss().then(() => this.abrirReclamoQr(ventaId, ventaLocalId));
         } else {
            await this.abrirReclamoQr(ventaId, ventaLocalId);
         }
      } catch (e) {
         console.error("No se pudo mostrar la pantalla post venta", e);
      }
   }

   async abrirReclamoQr(ventaId: string, ventaLocalId: number | null = null) {
      const modal = await this.modalController.create({
         component: ReclamoQrModalComponent,
         componentProps: {
            ventaId,
            ventaLocalId,
            demo: this.demo,
            sinEntrega: ventaLocalId != null && this.ventaSinEntrega?.id === ventaLocalId,
         },
         cssClass: "modal-factura",
      });
      // ya aviso (y se intento entregar de nuevo): no se ofrece otra vez
      modal.onDidDismiss().then(({ data }) => {
         if (data?.avisado && this.ventaSinEntrega?.id === ventaLocalId) this.marcarSinEntrega(null);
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
      // no se espera el cierre: luego se encadena el QR de reclamos
      await modal.present();
      return modal;
   }

   onBackspace() {
      if (this.displayValue.length > 0) {
         this.displayValue = this.displayValue.slice(0, -1);
      }
   }

   async onEnter() {
      // un toque doble abria dos alerts apilados: al elegir en uno quedaba
      // el otro encima y la pantalla parecia bloqueada
      if (this.alertaPagoAbierta || this.isProcesandoPago) return;

      if (this.voucherSlot) return this.confirmarVoucher();

      if (!this.displayValue) {
         await this.showToast("Ingrese un valor primero", "warning");
         return;
      }

      if (
         this.displayValue.length > KeyboardPage.MAX_DIGITOS ||
         parseInt(this.displayValue, 10) === 0
      ) {
         await this.showToast(
            "Ingrese un valor en el rango permitido",
            "warning",
         );
         this.displayValue = "";
         return;
      }

      const slotNum = this.displayValue;
      this.alertaPagoAbierta = true;

      try {
         await this.abrirAlertaPago(slotNum);
      } catch (e) {
         // si no se pudo abrir, onDidDismiss nunca llega y Confirmar quedaba
         // bloqueado para siempre
         console.error("No se pudo abrir el alert de pago", e);
         this.alertaPagoAbierta = false;
      }
   }

   private async confirmarVoucher() {
      const codigo = this.displayValue;
      if (codigo.length < KeyboardPage.MIN_DIGITOS_VOUCHER) {
         await this.showToast(
            `El código tiene al menos ${KeyboardPage.MIN_DIGITOS_VOUCHER} números`,
            "warning",
         );
         return;
      }
      // con voucher no se pide factura: el producto no se cobra
      this.createVenta("VOUCHER", this.voucherSlot, false, codigo);
   }

   // Si el cliente se va con el alert abierto, el siguiente lo encontraba con
   // el slot ajeno. Se cierra solo tras ALERTA_PAGO_MS sin tocarlo.
   private static readonly ALERTA_PAGO_MS = 60_000;

   private async abrirAlertaPago(slotNum: string) {
      const alert = await this.alertController.create({
         // botones grandes y apilados: en la pantalla tactil costaba acertar
         // a las opciones (estilos en global.scss)
         cssClass: "alerta-grande",
         header: "Confirmar su metodo de pago",
         message: `¿Seleccione su forma de pago, slot seleccionado ${slotNum}?`,
         // "Deseo factura" solo si la maquina emite factura electronica (admin)
         inputs: this.pantallaCliente.config.facturacion_electronica
            ? [
                 {
                    type: "checkbox",
                    label: "Deseo factura",
                    value: "factura",
                 },
              ]
            : [],
         buttons: [
            {
               text: "Cancelar",
               role: "cancel",
               cssClass: "btn-cancelar",
            },
            // Los handlers no esperan a createVenta: antes el alert seguia
            // abierto (debajo del loading) durante todo el pago en el POS,
            // porque Ionic espera la promesa del handler antes de cerrarlo.
            // El numero se borra recien aca: con Cancelar se conserva.
            {
               text: "QR",
               cssClass: "btn-pagar",
               handler: (values: string[]) => {
                  this.displayValue = "";
                  this.createVenta("QR", slotNum, values?.includes("factura"));
               },
            },
            {
               text: "Tarjeta Credito/Debito",
               cssClass: "btn-pagar",
               handler: (values: string[]) => {
                  this.displayValue = "";
                  this.createVenta("TARJETA", slotNum, values?.includes("factura"));
               },
            },
            // el teclado pasa a cargar el codigo del voucher (ver voucherSlot)
            {
               text: "Voucher",
               cssClass: "btn-pagar",
               handler: () => {
                  this.displayValue = "";
                  this.voucherSlot = slotNum;
               },
            },
         ],
      });

      let cierreTimer: ReturnType<typeof setTimeout> | undefined;
      const reiniciarCierre = () => {
         clearTimeout(cierreTimer);
         cierreTimer = setTimeout(
            () => alert.dismiss(null, "timeout"),
            KeyboardPage.ALERTA_PAGO_MS,
         );
      };
      alert.addEventListener("pointerdown", reiniciarCierre, true);

      alert.onDidDismiss().then(({ role }) => {
         clearTimeout(cierreTimer);
         this.alertaPagoAbierta = false;
         // el cliente se fue: no dejar su numero al siguiente
         if (role === "timeout") this.displayValue = "";
         this.reiniciarInactividad();
      });
      this.tocarAlSoltar(alert, ".alert-button, .alert-checkbox-button");
      await alert.present();
      reiniciarCierre();
   }

   // Los botones del alert (QR, Tarjeta, Cancelar, "Deseo factura") son de
   // Ionic y responden al click, que en la pantalla tactil se pierde si el
   // dedo se mueve un poco. Igual que Confirmar: se captura el puntero al
   // apoyar y se activa el boton al soltar, con btn.click() (sintetico); los
   // clicks reales sobre esos botones se descartan para no duplicar. Ademas
   // se ignoran toques a menos de KEY_DEBOUNCE_MS del anterior: un toque
   // fantasma doble sobre "Deseo factura" lo marcaba y desmarcaba al instante.
   private tocarAlSoltar(alert: HTMLElement, selector: string) {
      let apoyado: HTMLElement | null = null;
      let ultimoToque = 0;

      const botonDe = (ev: Event) =>
         (ev.target as HTMLElement)?.closest?.(selector) as HTMLElement | null;

      alert.addEventListener(
         "pointerdown",
         (ev) => {
            if (ev.isPrimary === false) return;
            apoyado = botonDe(ev);
            if (!apoyado) return;
            try {
               apoyado.setPointerCapture(ev.pointerId);
            } catch {}
         },
         true,
      );

      alert.addEventListener(
         "pointerup",
         (ev) => {
            const boton = apoyado;
            apoyado = null;
            if (!boton || ev.isPrimary === false) return;
            const ahora = Date.now();
            const muyPronto = ahora - ultimoToque < KeyboardPage.KEY_DEBOUNCE_MS;
            ultimoToque = ahora;
            if (muyPronto) return;
            boton.click();
         },
         true,
      );

      alert.addEventListener("pointercancel", () => (apoyado = null), true);

      alert.addEventListener(
         "click",
         (ev) => {
            if (ev.isTrusted && botonDe(ev)) {
               ev.stopPropagation();
               ev.preventDefault();
            }
         },
         true,
      );
   }

   async showToast(message: string, color: string, duration = 2000) {
      const toast = await this.toastController.create({
         message,
         duration,
         color,
         position: "bottom",
      });
      await toast.present();
   }
}
