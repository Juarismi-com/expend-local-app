import { Component, Input, OnDestroy, OnInit } from "@angular/core";
import { ModalController, ToastController } from "@ionic/angular";
import axios from "axios";
import { environment } from "src/environments/environment";
import { StorageService } from "src/app/services/storage.service";

// si el cliente se va sin completar el formulario el modal se cierra solo
// para no bloquear la maquina al siguiente cliente
const INACTIVIDAD_MS = 120_000;

// La pantalla tactil es sensible y un toque a veces llega dos veces ("Juuan"
// en vez de "Juan"). Se ignora la misma tecla si vuelve a llegar antes de
// este tiempo, igual que en el teclado numerico de la compra. Las
// repeticiones ignoradas reinician la espera: una rafaga cuenta como un toque.
const REPETICION_MS = 250;

type Campo = "ruc" | "razonSocial" | "email" | "telefono";

// Teclas especiales del teclado en pantalla
const BORRAR = "⌫";
const ESPACIO = "ESPACIO";
const SIGUIENTE = "SIGUIENTE";

interface Tecla {
   // lo que se escribe (o una de las teclas especiales)
   valor: string;
   etiqueta: string;
   // ancho relativo dentro de la fila
   ancho?: number;
   clase?: string;
}

const t = (valor: string, ancho = 1, clase?: string, etiqueta = valor): Tecla => ({
   valor,
   etiqueta,
   ancho,
   clase,
});
const fila = (letras: string) => [...letras].map((c) => t(c));

/**
 * Pide los datos de facturacion despues de una compra aprobada y los envia
 * a la api (POST /ventas/facturacion), vinculados por el uuid de la venta local.
 *
 * No usa el teclado del sistema: en la tablet Gboard tapaba medio formulario,
 * autocorregia ("090998") y duplicaba letras con los toques fantasma. Se
 * muestra un teclado propio con teclas grandes que cambia segun el campo:
 * numerico para RUC y telefono, letras para la razon social, y letras con
 * @ y dominios comunes para el email.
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

   readonly campos: { id: Campo; etiqueta: string; ayuda: string; max: number }[] = [
      { id: "ruc", etiqueta: "RUC o CI *", ayuda: "Ej: 80012345-6 o 1234567", max: 17 },
      { id: "razonSocial", etiqueta: "Nombre o Razón social *", ayuda: "Como figura en el RUC", max: 255 },
      { id: "telefono", etiqueta: "Teléfono (opcional)", ayuda: "Ej: 0981123456", max: 30 },
      { id: "email", etiqueta: "Email (opcional)", ayuda: "Para recibir la factura", max: 255 },
   ];

   valores: Record<Campo, string> = { ruc: "", razonSocial: "", email: "", telefono: "" };
   activo: Campo = "ruc";
   isEnviando = false;

   private inactividadTimer?: ReturnType<typeof setTimeout>;
   private ultimaTecla = "";
   private ultimaTeclaAt = 0;

   // Teclados fijos (no se recrean en cada deteccion de cambios, ver keyboard.page)
   private readonly tecladoNumerico: Tecla[][] = [
      fila("123"),
      fila("456"),
      fila("789"),
      [t("-", 1, "especial"), t("0"), t(BORRAR, 1, "especial borrar")],
      [t(SIGUIENTE, 3, "siguiente", "Siguiente ➜")],
   ];

   private readonly tecladoTelefono: Tecla[][] = [
      fila("123"),
      fila("456"),
      fila("789"),
      [t("+", 1, "especial"), t("0"), t(BORRAR, 1, "especial borrar")],
      [t(SIGUIENTE, 3, "siguiente", "Siguiente ➜")],
   ];

   private readonly tecladoLetras: Tecla[][] = [
      fila("QWERTYUIOP"),
      fila("ASDFGHJKLÑ"),
      [...fila("ZXCVBNM"), t(".", 1, "especial"), t(BORRAR, 2, "especial borrar")],
      [t(ESPACIO, 7, "espacio", "espacio"), t(SIGUIENTE, 3, "siguiente", "Siguiente ➜")],
   ];

   private readonly tecladoEmail: Tecla[][] = [
      fila("1234567890"),
      fila("qwertyuiop"),
      fila("asdfghjkl_"),
      [...fila("zxcvbnm"), t(".", 1, "especial"), t(BORRAR, 2, "especial borrar")],
      [
         t("@", 1, "especial"),
         t("@gmail.com", 3, "especial dominio"),
         t("@hotmail.com", 3, "especial dominio"),
         t(".com", 1.5, "especial dominio"),
         t(".py", 1.5, "especial dominio"),
      ],
      [t(SIGUIENTE, 10, "siguiente", "Listo ✓")],
   ];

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

   get teclado(): Tecla[][] {
      switch (this.activo) {
         case "ruc":
            return this.tecladoNumerico;
         case "telefono":
            return this.tecladoTelefono;
         case "email":
            return this.tecladoEmail;
         default:
            return this.tecladoLetras;
      }
   }

   seleccionar(campo: Campo) {
      this.reiniciarInactividad();
      this.activo = campo;
   }

   onTecla(event: PointerEvent, tecla: Tecla) {
      if (event.isPrimary === false) return;
      // sin esto el toque le saca el foco al campo / hace scroll
      event.preventDefault();
      this.reiniciarInactividad();

      const ahora = Date.now();
      const repetida =
         tecla.valor === this.ultimaTecla && ahora - this.ultimaTeclaAt < REPETICION_MS;
      this.ultimaTecla = tecla.valor;
      this.ultimaTeclaAt = ahora;
      if (repetida || this.isEnviando) return;

      const valor = this.valores[this.activo];
      switch (tecla.valor) {
         case BORRAR:
            this.valores[this.activo] = valor.slice(0, -1);
            return;
         case SIGUIENTE:
            this.siguiente();
            return;
         case ESPACIO:
            // sin espacios al inicio ni dobles
            if (valor && !valor.endsWith(" ")) this.escribir(" ");
            return;
         default:
            this.escribir(tecla.valor);
      }
   }

   // mantener apretado BORRAR no repite: se ofrece un boton para vaciar el campo
   limpiar() {
      this.reiniciarInactividad();
      this.valores[this.activo] = "";
   }

   private escribir(texto: string) {
      const max = this.campos.find((c) => c.id === this.activo)!.max;
      const valor = this.valores[this.activo];
      // en el email los dominios ("@gmail.com") reemplazan lo que ya se
      // escribio despues de la @, y no se permiten dos @
      if (this.activo === "email" && texto.startsWith("@")) {
         const usuario = valor.split("@")[0];
         if (!usuario) return;
         this.valores.email = (usuario + texto).slice(0, max);
         return;
      }
      this.valores[this.activo] = (valor + texto).slice(0, max);
   }

   private siguiente() {
      const i = this.campos.findIndex((c) => c.id === this.activo);
      if (i < this.campos.length - 1) {
         this.activo = this.campos[i + 1].id;
      } else if (this.formValido) {
         this.enviar();
      } else {
         // se lleva al cliente al primer campo que falta o esta mal
         if (!this.rucValido) this.activo = "ruc";
         else if (this.valores.razonSocial.trim().length < 2) this.activo = "razonSocial";
      }
   }

   private get datos() {
      const { ruc, razonSocial, email, telefono } = this.valores;
      return {
         ruc: ruc.trim(),
         razon_social: razonSocial.trim(),
         email: email.trim() || null,
         telefono: telefono.trim() || null,
      };
   }

   get rucValido() {
      return /^[0-9]{3,15}(-[0-9])?$/.test(this.valores.ruc.trim());
   }

   get emailValido() {
      const email = this.valores.email.trim();
      return !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
   }

   error(campo: Campo): string | null {
      const valor = this.valores[campo].trim();
      if (campo === "ruc" && valor && !this.rucValido) return "RUC o CI inválido";
      if (campo === "email" && !this.emailValido) return "Email inválido";
      return null;
   }

   get formValido() {
      return (
         this.rucValido &&
         this.valores.razonSocial.trim().length >= 2 &&
         this.emailValido
      );
   }

   cancelar() {
      this.modalController.dismiss(null, "cancel");
   }

   async enviar() {
      if (!this.formValido || this.isEnviando) return;
      const datos = this.datos;
      if (this.demo) {
         console.log("PRUEBA: datos de factura (no enviados)", datos);
         await this.showToast(
            `PRUEBA: datos válidos, no se enviaron (${datos.ruc} · ${datos.razon_social})`,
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
            { maquina_id, venta_uuid: this.ventaUuid, ...datos },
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
         position: "top",
      });
      await toast.present();
   }
}
