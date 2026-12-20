import {
   Component,
   Input,
   OnChanges,
   OnInit,
   OnDestroy,
   NgZone,
} from "@angular/core";
import { Storage } from "@ionic/storage-angular";
import { StorageService } from "./services/storage.service";
import { TokenService } from "./services/auth/token.service";
import { NavigationEnd, Router } from "@angular/router";
import { MenuController, ModalController, Platform } from "@ionic/angular";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { MeService } from "./services/auth/me.service";
import { Subscription, from, interval, of, timer } from "rxjs";
import { catchError, filter, switchMap } from "rxjs/operators";
import axios from "axios";

import { environment } from "../environments/environment";
import { MaquinaExpendedoraService } from "./services/maquina-expendedora.service";
import { SyncMaquinaService } from "./services/sync-maquina.service";
import { PantallaClienteService } from "./services/pantalla-cliente.service";
import { describirDispositivo, getPantallaId } from "./services/pantalla-id";
import { aplicarMaquinaIdCorrecto, normalizarMaquinaIdGuardado } from "./services/maquina-id";
import {
   configurarServidorLocal,
   instalarDesvioServidorLocal,
   probarPorApi,
   usandoApi,
} from "./services/servidor-local-relay";
import { BloqueoService, esRutaCliente } from "./services/bloqueo.service";
import { KioscoService } from "./services/kiosco.service";
import { PinModalComponent } from "./components/pin-modal/pin-modal.component";

const VERSION_CHECK_INTERVAL_MS = 60000;
const IP_REFRESH_INTERVAL_MS = 60000;
const HEALTH_CHECK_INTERVAL_MS = 15000;
const HEALTH_CHECK_TIMEOUT_MS = 5000;
// chequeo por la api cuando no se llega por la red local (entra en el intervalo de 15 s)
const HEALTH_CHECK_RELAY_TIMEOUT_MS = 8000;
// fallos seguidos antes de mostrar "fuera de servicio", evita parpadeos por
// un solo request perdido
const HEALTH_CHECK_MAX_FALLOS = 2;
const RUTA_CLIENTE = "/keyboard";
const RUTA_FUERA_DE_SERVICIO = "/fuera-de-servicio";
const RUTA_CONFIGURACION = "/maquina-local";
// marca (en localStorage, sobrevive a las recargas) de que "fuera de servicio" se
// eligio desde el menu: entonces no se vuelve solo al teclado. Antes se guardaba
// en memoria la marca contraria ("entro solo") y una recarga estando en fuera de
// servicio la perdia: la pantalla quedaba ahi aunque el servidor local respondiera.
const FUERA_DE_SERVICIO_MANUAL_KEY = "FUERA_DE_SERVICIO_MANUAL";
// gesto oculto para entrar a Configuracion: toques seguidos en la esquina
// superior izquierda dentro de este tiempo
const TOQUES_CONFIG = 5;
const TOQUES_CONFIG_MS = 3000;

@Component({
   selector: "app-root",
   templateUrl: "app.component.html",
   styleUrls: ["app.component.scss"],
})
export class AppComponent implements OnChanges, OnInit, OnDestroy {
   public storageSub: Subscription | undefined;
   private intervaloSub: Subscription | undefined;
   private versionCheckSub: Subscription | undefined;
   private healthCheckSub: Subscription | undefined;
   private healthCheckFallos = 0;
   // version con la que se cargo esta pestaña; se muestra en pantalla y se
   // reporta a la api para verificar a distancia que la maquina se actualizo
   public currentVersion: string | null = null;
   private quitarListenerFullscreen: (() => void) | null = null;
   // momento en que se cargo la app: el admin ve si la pantalla se recargo
   private readonly cargadaEn = new Date().toISOString();
   // por que fallo el ultimo reporte de estado (null si salio bien): viaja en la
   // consulta de version, que llega aunque este reporte falle
   private errorReportePantalla: string | null = null;
   // por que fallo el ultimo chequeo del servidor local (null si respondio):
   // tambien viaja en la consulta de version para verlo sin estar en la maquina
   private errorServidorLocal: string | null = null;
   // pantalla del cliente: sin menu, sin boton atras, con la zona oculta del PIN
   public enRutaCliente = false;
   private toquesConfig: number[] = [];
   private pidiendoPin = false;
   private routerSub: Subscription | undefined;

   @Input()
   public usuario: any = null;
   public isProd: boolean = environment.production ?? false;

   public appPages: any[] = [];
   public labels = [];
   constructor(
      private storage: Storage,
      private storageService: StorageService,
      private tokenService: TokenService,
      private router: Router,
      private menu: MenuController,
      private meService: MeService,
      private maquinaService: MaquinaExpendedoraService,
      private zone: NgZone,
      private syncMaquina: SyncMaquinaService,
      private pantallaCliente: PantallaClienteService,
      private bloqueo: BloqueoService,
      private modalCtrl: ModalController,
      private platform: Platform,
      private kiosco: KioscoService,
   ) {}

   async ngOnInit() {
      console.log("Ambiente es productivo? ", this.isProd);
      await this.storage.create();
      // antes de cualquier consulta: un MAQUINA_ID con un espacio o un caracter
      // invisible de mas hace que la api responda 404 en todas sus rutas
      await normalizarMaquinaIdGuardado(this.storageService);
      // pedidos al servidor local por la api cuando no se llega por la red local
      instalarDesvioServidorLocal();

      this.listenFullscreen();
      this.bloquearNavegacionCliente();

      // Genera el menu dependiendo del ambiente
      this.setMenuSide();

      this.storageSub = this.storageService.watchStorage().subscribe(() => {
         this.getUserData();
      });
      this.getUserData();

      // El chequeo de version va antes de cualquier validacion de la maquina:
      // tiene que funcionar aunque no haya MAQUINA_ID ni MACHINE_HOST, para
      // poder actualizar remotamente una pantalla sin configurar.
      this.watchAppVersion();

      // info de la maquina
      const maquina_id = await this.storageService.get("MAQUINA_ID");
      if (!maquina_id) {
         alert("Maquina no esta definida");

         this.router.navigate(["/maquina-local"]);
         return;
      }

      // recargar el valor de la ip: dispara de inmediato y luego cada 30 seg
      this.intervaloSub = timer(0, IP_REFRESH_INTERVAL_MS)
         .pipe(
            switchMap(() =>
               from(
                  // el id se lee en cada vuelta: la api puede corregirlo (ver consultarVersion)
                  this.storageService
                     .get("MAQUINA_ID")
                     // asignamo el slot numero 1, pero puede ser cualquier
                     .then((id) => this.maquinaService.getMaquinaExpendedoraByUuuid(id, 1)),
               ).pipe(
                  // si falla una consulta, se ignora y se reintenta en el siguiente ciclo
                  catchError((e) => {
                     console.error("No se pudo actualizar la ip de la maquina", e);
                     return of(null);
                  }),
               ),
            ),
         )
         .subscribe((data) => {
            const maquinaIp = data?.maquinaIp?.[0]?.ip || null;
            if (maquinaIp != null) {
               this.storageService.set(
                  "MACHINE_HOST",
                  `http://${maquinaIp}:5001`,
               );
            }
         });

      this.watchMaquinaHealth();

      // copia del PIN en la apk para la pantalla nativa "sin conexion"
      this.bloqueo.sincronizarPinConLaApk();

      // atiende el "Sincronizar ahora" del admin en cualquier pantalla
      this.syncMaquina.iniciarAtencionPedidos();

      // instructivo y WhatsApp de reclamos configurados en el admin
      this.pantallaCliente.iniciar();
   }

   ngOnDestroy(): void {
      if (this.storageSub) this.storageSub.unsubscribe();
      if (this.intervaloSub) this.intervaloSub.unsubscribe();
      if (this.versionCheckSub) this.versionCheckSub.unsubscribe();
      if (this.healthCheckSub) this.healthCheckSub.unsubscribe();
      if (this.quitarListenerFullscreen) this.quitarListenerFullscreen();
      this.syncMaquina.detenerAtencionPedidos();
      this.pantallaCliente.detener();
      this.routerSub?.unsubscribe();
   }

   // En las pantallas del cliente no hay menu (ni deslizando desde el borde) y
   // el boton atras de Android no hace nada. Al volver al teclado se bloquea
   // de nuevo: para salir hay que poner el PIN otra vez.
   bloquearNavegacionCliente() {
      this.routerSub = this.router.events
         .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
         .subscribe((e) => {
            this.enRutaCliente = esRutaCliente(e.urlAfterRedirects);
            this.menu.enable(!this.enRutaCliente);
            if (this.enRutaCliente) {
               this.bloqueo.bloquear();
               this.menu.close();
               // si se salio del kiosco para hacer mantenimiento, se vuelve a entrar
               this.kiosco.entrar();
            }
         });

      // con un listener registrado Capacitor deja de hacer "atras" en el
      // WebView y le pasa el evento a Ionic, que lo filtra abajo
      if (Capacitor.isNativePlatform()) App.addListener("backButton", () => {});
      this.platform.backButton.subscribeWithPriority(10000, (siguiente) => {
         if (!esRutaCliente(this.router.url)) siguiente();
      });
   }

   // zona invisible en la esquina superior izquierda del teclado
   toqueOculto() {
      const ahora = Date.now();
      this.toquesConfig = [...this.toquesConfig, ahora].filter(
         (t) => ahora - t < TOQUES_CONFIG_MS,
      );
      if (this.toquesConfig.length < TOQUES_CONFIG) return;
      this.toquesConfig = [];
      this.abrirConfiguracion();
   }

   async abrirConfiguracion() {
      if (this.pidiendoPin) return;
      this.pidiendoPin = true;
      try {
         const pide = await this.bloqueo.pidePin();
         if (pide === false) {
            this.bloqueo.desbloquearSinPin();
            await this.router.navigate([RUTA_CONFIGURACION]);
            return;
         }
         const modal = await this.modalCtrl.create({
            component: PinModalComponent,
            cssClass: "pin-modal",
            backdropDismiss: false,
         });
         await modal.present();
         const { role } = await modal.onDidDismiss();
         if (role === "ok") await this.router.navigate([RUTA_CONFIGURACION]);
      } finally {
         this.pidiendoPin = false;
      }
   }

   // Consulta el servidor local de la maquina; si no responde muestra la
   // pantalla de "fuera de servicio" y vuelve al teclado cuando se recupera.
   // Solo actua sobre la pantalla del cliente, no interrumpe las de configuracion.
   watchMaquinaHealth() {
      this.healthCheckSub = timer(0, HEALTH_CHECK_INTERVAL_MS)
         .pipe(switchMap(() => from(this.isMaquinaDisponible())))
         .subscribe((disponible) => {
            this.healthCheckFallos = disponible ? 0 : this.healthCheckFallos + 1;
            const ruta = this.router.url.split("?")[0];

            if (
               this.healthCheckFallos >= HEALTH_CHECK_MAX_FALLOS &&
               ruta === RUTA_CLIENTE
            ) {
               localStorage.removeItem(FUERA_DE_SERVICIO_MANUAL_KEY);
               this.router.navigate([RUTA_FUERA_DE_SERVICIO], {
                  replaceUrl: true,
               });
            } else if (
               disponible &&
               ruta === RUTA_FUERA_DE_SERVICIO &&
               localStorage.getItem(FUERA_DE_SERVICIO_MANUAL_KEY) !== "1"
            ) {
               this.router.navigate([RUTA_CLIENTE], { replaceUrl: true });
            }

            this.reportarPantalla(disponible);
         });
   }

   // Desde el menu: "Fuera de servicio" elegido a mano queda puesto aunque la
   // maquina responda; cualquier otra opcion quita esa marca
   alElegirPagina(url: string) {
      if (url === RUTA_FUERA_DE_SERVICIO)
         localStorage.setItem(FUERA_DE_SERVICIO_MANUAL_KEY, "1");
      else localStorage.removeItem(FUERA_DE_SERVICIO_MANUAL_KEY);
   }

   // Avisa a la api que la pantalla esta abierta y en que estado (el admin lo
   // muestra en la pestaña Estado). Si falla no importa: se reporta de nuevo
   // en el siguiente chequeo.
   async reportarPantalla(servidorLocal: boolean) {
      try {
         const maquinaId = await this.storageService.get("MAQUINA_ID");
         if (!maquinaId) return;
         const ruta = this.router.url.split("?")[0];
         await axios.post(
            `${environment.apiUrl}/maquinas/${maquinaId}/pantalla`,
            {
               version: this.currentVersion,
               ruta,
               cargada_en: this.cargadaEn,
               servidor_local: servidorLocal,
               conexion_local: servidorLocal ? (usandoApi() ? "api" : "directa") : null,
               machine_host: await this.storageService.get("MACHINE_HOST"),
               fuera_de_servicio: ruta === RUTA_FUERA_DE_SERVICIO,
               pantalla_completa: !!document.fullscreenElement,
               visible: document.visibilityState === "visible",
               // separa esta pantalla de otras abiertas con el mismo MAQUINA_ID
               pantalla_id: await getPantallaId(this.storageService),
               dispositivo: describirDispositivo(),
            },
            { timeout: HEALTH_CHECK_TIMEOUT_MS },
         );
         this.errorReportePantalla = null;
      } catch (e: any) {
         console.error("No se pudo reportar el estado de la pantalla", e);
         const status = e?.response?.status;
         this.errorReportePantalla = [status ? `HTTP ${status}` : e?.code, e?.message]
            .filter(Boolean)
            .join(" ")
            .slice(0, 200) || "error desconocido";
      }
   }

   async isMaquinaDisponible(): Promise<boolean> {
      const maquinaHost = await this.storageService.get("MACHINE_HOST");
      if (!maquinaHost) {
         this.errorServidorLocal = "sin MACHINE_HOST";
         return false;
      }
      const maquinaId = await this.storageService.get("MAQUINA_ID");
      const inicio = Date.now();
      try {
         // GET / del servidor local responde "api v1". Siempre directo (aunque
         // este activo el camino por la api) para volver a la red local apenas se pueda
         await axios.get(`${maquinaHost}/`, {
            timeout: HEALTH_CHECK_TIMEOUT_MS,
            params: { _: Date.now() },
            directo: true,
         } as any);
         this.errorServidorLocal = null;
         configurarServidorLocal({ host: maquinaHost, maquinaId, usarApi: false });
         return true;
      } catch (e: any) {
         // si respondio con un status de error el servidor igual esta vivo
         if (e?.response) {
            this.errorServidorLocal = null;
            configurarServidorLocal({ host: maquinaHost, maquinaId, usarApi: false });
            return true;
         }
         // el tiempo distingue un bloqueo (falla al instante) de una red a la
         // que no se llega (agota el timeout)
         this.errorServidorLocal = [e?.code, e?.message, `${Date.now() - inicio}ms`, maquinaHost]
            .filter(Boolean)
            .join(" ")
            .slice(0, 200);
      }

      // No llega por la red local: se prueba el camino por la api (el Pi toma los
      // pedidos de la api). Si responde, las ventas siguen por ahi.
      if (!maquinaId) return false;
      try {
         await probarPorApi(maquinaHost, maquinaId, HEALTH_CHECK_RELAY_TIMEOUT_MS);
         configurarServidorLocal({ host: maquinaHost, maquinaId, usarApi: true });
         return true;
      } catch (e: any) {
         this.errorServidorLocal = `${this.errorServidorLocal} | por la api: ${
            e?.response?.status ? `HTTP ${e.response.status}` : e?.code || ""
         } ${e?.message || ""}`.slice(0, 200);
         configurarServidorLocal({ host: maquinaHost, maquinaId, usarApi: false });
         return false;
      }
   }

   // Recarga la app sola cuando detecta que se publicó una nueva versión
   async watchAppVersion() {
      try {
         const { data } = await this.consultarVersion();
         this.currentVersion = data[0]?.nro_version ?? null;
         // la consulta inicial sale sin version (todavia no se conocia);
         // se reporta de nuevo enseguida para no esperar al siguiente ciclo
         this.reportarVersion();
      } catch (e) {
         console.error("No se pudo obtener la versión inicial de la app", e);
      }

      this.versionCheckSub = interval(VERSION_CHECK_INTERVAL_MS)
         .pipe(
            switchMap(() =>
               from(this.consultarVersion()).pipe(
                  // si la api no responde se ignora y se reintenta en el siguiente ciclo,
                  // sin esto el primer error corta el interval para siempre
                  catchError((e) => {
                     console.error("No se pudo consultar la versión de la app", e);
                     return of(null);
                  }),
               ),
            ),
         )
         .subscribe((res) => {
            if (!res) return;
            const latestVersion = res.data?.[0]?.nro_version ?? null;
            // si la consulta inicial fallo (app abierta con la api caida), la
            // primera respuesta valida pasa a ser la version actual
            if (!this.currentVersion) {
               this.currentVersion = latestVersion;
               this.reportarVersion();
               return;
            }
            if (
               this.currentVersion &&
               latestVersion &&
               latestVersion !== this.currentVersion
            ) {
               window.location.reload();
            }
         });
   }

   // GET /versiones enviando la maquina y la version cargada: la api guarda
   // el ultimo reporte de cada pantalla (GET /versiones/pantallas)
   async consultarVersion() {
      const maquinaId = await this.storageService.get("MAQUINA_ID");
      const res = await axios.get(`${environment.apiUrl}/versiones`, {
         params: {
            maquina_id: maquinaId || undefined,
            v: this.currentVersion || undefined,
            p: await getPantallaId(this.storageService),
            pe: this.errorReportePantalla || undefined,
            se: this.errorServidorLocal || undefined,
            cl: usandoApi() ? "api" : "directa",
            _: Date.now(),
         },
      });
      // si la api detecta que el id guardado esta mal cargado, manda el correcto;
      // lo demas lee el MAQUINA_ID en cada vuelta y lo toma solo
      await aplicarMaquinaIdCorrecto(this.storageService, res.data?.[0]?.maquina_id_correcto);
      return res;
   }

   // reporte suelto con la version ya conocida; si falla no importa, el
   // siguiente ciclo del interval vuelve a reportar
   reportarVersion() {
      if (!this.currentVersion) return;
      this.consultarVersion().catch((e) =>
         console.error("No se pudo reportar la versión de la app", e),
      );
   }

   ngOnChanges(changes: any) {
      console.log(changes);
   }

   async getUserData() {
      this.usuario = await this.meService.me();
   }

   async closeSession() {
      await this.storageService.remove("usuario");
      this.usuario = null;
      this.tokenService.removeToken();

      await this.menu.close();
      this.router.navigate(["/login"]);
   }

   // Pide pantalla completa al tocar la pantalla. Se registra fuera de la zona
   // de Angular: con @HostListener cada toque disparaba deteccion de cambios de
   // toda la app. Solo "click" (touchstart no habilita fullscreen en Chrome/
   // WebView, se rechazaba y reintentaba en cada toque).
   listenFullscreen() {
      this.zone.runOutsideAngular(() => {
         const handler = () => this.goFullscreen();
         document.addEventListener("click", handler, {
            passive: true,
            capture: true,
         });
         this.quitarListenerFullscreen = () =>
            document.removeEventListener("click", handler, { capture: true });
      });
   }

   goFullscreen() {
      if (document.fullscreenElement) return;
      const el = document.documentElement as any;
      try {
         if (el.requestFullscreen) {
            el.requestFullscreen()?.catch(() => {});
         } else if (el.webkitRequestFullscreen) {
            el.webkitRequestFullscreen(); // Safari
         } else if (el.msRequestFullscreen) {
            el.msRequestFullscreen(); // IE11
         }
      } catch {
         // Fullscreen puede estar bloqueado por permisos del navegador/entorno
      }
   }

   async setMenuSide() {
      this.appPages = [
         // maquina local
         {
            title: "Teclado Cliente",
            url: "/keyboard",
         },
         {
            title: "Teclado Cliente Prueba (solo flujo)",
            url: "/keyboard-demo",
         },
         {
            title: "Teclado Prueba",
            url: "/keyboard-slot-test",
         },
         {
            title: "Dispensador Prueba",
            url: "/dispenser-list-test",
         },
         {
            title: "Fuera de Servicio",
            url: "/fuera-de-servicio",
         },
         {
            title: "Configuración",
            url: "/maquina-local",
         },
      ];
   }
}
