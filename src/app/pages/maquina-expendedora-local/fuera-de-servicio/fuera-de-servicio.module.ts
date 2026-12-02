import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { IonicModule } from "@ionic/angular";

import { FueraDeServicioPageRoutingModule } from "./fuera-de-servicio-routing.module";
import { FueraDeServicioPage } from "./fuera-de-servicio.page";

@NgModule({
   imports: [CommonModule, IonicModule, FueraDeServicioPageRoutingModule],
   declarations: [FueraDeServicioPage],
})
export class FueraDeServicioPageModule {}
