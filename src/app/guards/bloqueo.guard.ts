import { inject } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";
import { BloqueoService } from "../services/bloqueo.service";
import { StorageService } from "../services/storage.service";

/**
 * Pantallas internas (configuracion, pruebas): solo despues de poner el PIN.
 * Sin MAQUINA_ID se deja pasar: es la primera configuracion de la tablet.
 */
export const bloqueoGuard: CanActivateFn = async () => {
   const bloqueo = inject(BloqueoService);
   const router = inject(Router);
   const storage = inject(StorageService);

   if (bloqueo.estaDesbloqueado) return true;
   if (!(await storage.get("MAQUINA_ID"))) return true;
   return router.parseUrl("/keyboard");
};
