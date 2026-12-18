import { NgModule } from "@angular/core";
import { PreloadAllModules, RouterModule, Routes } from "@angular/router";
import { authGuard } from "./guards/auth.guard";
import { bloqueoGuard } from "./guards/bloqueo.guard";

const routes: Routes = [
   {
      path: "",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import("./maquina-expendedora-local/inicio/inicio.module").then(
            (m) => m.InicioPageModule,
         ),
   },
   {
      path: "producto-list",
      canActivate: [authGuard, bloqueoGuard],
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora/producto/producto-list/producto-list.module"
         ).then((m) => m.ProductoListPageModule),
   },
   {
      path: "login",
      loadChildren: () =>
         import("./pages/auth/login-form/login-form.module").then(
            (m) => m.LoginFormPageModule,
         ),
   },

   {
      path: "about-us",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import("./pages/about-us/about-us.module").then(
            (m) => m.AboutUsPageModule,
         ),
   },
   {
      path: "maquina-expendedora-list",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora/maquina-expendedora-list/maquina-expendedora-list.module"
         ).then((m) => m.MaquinaExpendedoraListPageModule),
   },
   {
      path: "maquina-expendedora-list/:uuid",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora/maquina-expendedora-detail/maquina-expendedora-detail.module"
         ).then((m) => m.MaquinaExpendedoraDetailPageModule),
   },
   {
      path: "venta-list",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora/venta-list/venta-list.module"
         ).then((m) => m.VentaListPageModule),
   },
   {
      path: "keyboard",
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora-local/keyboard/keyboard.module"
         ).then((m) => m.KeyboardPageModule),
   },
   {
      // mismo teclado del cliente pero con el pago simulado y sin enviar la
      // factura, para probar el flujo sin comprar. No es la ruta del cliente.
      path: "keyboard-demo",
      canActivate: [bloqueoGuard],
      data: { demo: true },
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora-local/keyboard/keyboard.module"
         ).then((m) => m.KeyboardPageModule),
   },
   {
      path: "maquina-local",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import(
            "./maquina-expendedora-local/maquina-config/maquina-config.module"
         ).then((m) => m.MaquinaConfigPageModule),
   },
   {
      path: "keyboard-slot-test",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora-local/keyboard-slot-test/keyboard-slot-test.module"
         ).then((m) => m.KeyboardSlotTestPageModule),
   },
   {
      path: "inicio",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import("./maquina-expendedora-local/inicio/inicio.module").then(
            (m) => m.InicioPageModule,
         ),
   },
   {
      path: "fuera-de-servicio",
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora-local/fuera-de-servicio/fuera-de-servicio.module"
         ).then((m) => m.FueraDeServicioPageModule),
   },
   {
      path: "dispenser-list-test",
      canActivate: [bloqueoGuard],
      loadChildren: () =>
         import(
            "./pages/maquina-expendedora-local/dispenser-list/dispenser-list.module"
         ).then((m) => m.DispenserListPageModule),
   },
];

@NgModule({
   imports: [
      RouterModule.forRoot(routes, { preloadingStrategy: PreloadAllModules }),
   ],
   exports: [RouterModule],
})
export class AppRoutingModule {}
