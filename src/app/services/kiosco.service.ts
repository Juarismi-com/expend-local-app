import { Injectable } from "@angular/core";
import { Capacitor, registerPlugin } from "@capacitor/core";

export interface EstadoKiosco {
   // la app es duenia del dispositivo (dpm set-device-owner): sin esto no hay kiosco
   duenioDispositivo: boolean;
   // lock task activo: sin inicio, recientes ni cortina
   activo: boolean;
   // se salio desde Configuracion para hacer mantenimiento
   suspendido: boolean;
}

interface KioscoPlugin {
   estado(): Promise<EstadoKiosco>;
   entrar(): Promise<EstadoKiosco>;
   salir(): Promise<EstadoKiosco>;
   abrirAjustes(opciones?: { pantalla?: "wifi" | "general" }): Promise<void>;
}

// plugin nativo de la apk (android/.../KioscoPlugin.java)
const Kiosco = registerPlugin<KioscoPlugin>("Kiosco");

/**
 * Modo kiosco de Android desde la app. En el navegador (Chrome) no existe: todo
 * queda en null / sin efecto.
 */
@Injectable({
   providedIn: "root",
})
export class KioscoService {
   get disponible() {
      return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Kiosco");
   }

   async estado(): Promise<EstadoKiosco | null> {
      if (!this.disponible) return null;
      return Kiosco.estado();
   }

   async entrar(): Promise<EstadoKiosco | null> {
      if (!this.disponible) return null;
      try {
         return await Kiosco.entrar();
      } catch (e) {
         console.error("No se pudo entrar al modo kiosco", e);
         return null;
      }
   }

   async salir(): Promise<EstadoKiosco | null> {
      if (!this.disponible) return null;
      return Kiosco.salir();
   }

   async abrirAjustes(pantalla: "wifi" | "general" = "wifi") {
      if (!this.disponible) return;
      await Kiosco.abrirAjustes({ pantalla });
   }
}
