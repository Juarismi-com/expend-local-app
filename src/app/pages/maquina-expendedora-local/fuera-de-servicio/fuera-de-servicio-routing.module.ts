import { NgModule } from "@angular/core";
import { Routes, RouterModule } from "@angular/router";

import { FueraDeServicioPage } from "./fuera-de-servicio.page";

const routes: Routes = [
   {
      path: "",
      component: FueraDeServicioPage,
   },
];

@NgModule({
   imports: [RouterModule.forChild(routes)],
   exports: [RouterModule],
})
export class FueraDeServicioPageRoutingModule {}
