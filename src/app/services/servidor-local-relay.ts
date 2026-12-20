import axios, { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { environment } from "src/environments/environment";

/**
 * Camino alternativo al servidor local (Pi) a traves de la api, para cuando la
 * pantalla no lo alcanza por la red local (aislamiento del wifi, otra red, etc.)
 * pero los dos tienen internet.
 *
 * El chequeo de salud (AppComponent) decide el modo: si la llamada directa falla
 * y por la api responde, activa el modo "api". Mientras esta activo, todo pedido
 * de axios a MACHINE_HOST se manda a la api (POST /maquinas/:id/relay), el Pi lo
 * toma, lo ejecuta y la pantalla espera la respuesta. Para el codigo que llama es
 * igual que la llamada directa (misma respuesta o el mismo tipo de error).
 *
 * La api solo deja pasar las rutas de venta y consulta (no las de prueba de motores).
 */

let modoApi = false;
let host: string | null = null;
let maquinaId: string | null = null;
let instalado = false;

const ESPERA_S = 20;
// si la api no contesta al consultar la respuesta, se reintenta (el cobro puede
// estar en curso: no se puede dar por fallido); pasado esto se corta
const REINTENTOS_MAX_MS = 15 * 60 * 1000;

export function usandoApi() {
   return modoApi;
}

/** Lo llama el chequeo de salud con el host y el id actuales y el modo elegido */
export function configurarServidorLocal(opciones: {
   host: string | null;
   maquinaId: string | null;
   usarApi: boolean;
}) {
   host = opciones.host ? opciones.host.replace(/\/+$/, "") : null;
   maquinaId = opciones.maquinaId;
   modoApi = opciones.usarApi && !!host && !!maquinaId;
}

/** Instala (una vez) el desvio de los pedidos a MACHINE_HOST cuando el modo api esta activo */
export function instalarDesvioServidorLocal() {
   if (instalado) return;
   instalado = true;
   axios.interceptors.request.use((config) => {
      // "directo": el chequeo de salud prueba siempre la red local
      if (modoApi && host && !(config as any).directo && esDelServidorLocal(config.url))
         config.adapter = adapterPorApi;
      return config;
   });
}

function esDelServidorLocal(url?: string) {
   return !!url && !!host && (url === host || url.startsWith(host + "/") || url.startsWith(host + "?"));
}

/** Prueba el servidor local por la api (GET /) sin depender del modo actual */
export async function probarPorApi(hostPrueba: string, maquinaIdPrueba: string, timeout: number) {
   const config = { url: `${hostPrueba.replace(/\/+$/, "")}/`, method: "get", timeout } as any;
   await pedirPorApi(config, maquinaIdPrueba, hostPrueba);
   return true;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function adapterPorApi(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
   return pedirPorApi(config, maquinaId!, host!);
}

async function pedirPorApi(config: any, idMaquina: string, hostBase: string): Promise<AxiosResponse> {
   const url = new URL(config.url, hostBase);
   const path = url.pathname;
   const method = String(config.method || "get").toUpperCase();
   let body: any = config.data ?? null;
   if (typeof body === "string") {
      try {
         body = JSON.parse(body);
      } catch {
         // se manda tal cual
      }
   }
   const base = `${environment.apiUrl}/maquinas/${idMaquina}/relay`;
   const limite = config.timeout ? Date.now() + config.timeout : null;
   const vencio = () => limite !== null && Date.now() > limite;
   const errorTimeout = () =>
      new AxiosError(`timeout of ${config.timeout}ms exceeded`, "ECONNABORTED", config);

   let pedidoId: string;
   try {
      const { data } = await axios.post(
         base,
         { method, path, body },
         { timeout: config.timeout ? Math.min(config.timeout, 15000) : 15000 },
      );
      pedidoId = data.id;
   } catch (e: any) {
      // la api rechazo el pedido (ruta no permitida, maquina inexistente) o no hay internet
      throw e?.response
         ? new AxiosError(e.message, e.code, config, null, e.response)
         : new AxiosError(`No se pudo enviar el pedido por la api: ${e?.message}`, "ERR_NETWORK", config);
   }

   const inicio = Date.now();
   while (true) {
      if (vencio()) throw errorTimeout();
      let data: any;
      try {
         const espera = limite ? Math.max(1, Math.min(ESPERA_S, Math.floor((limite - Date.now()) / 1000))) : ESPERA_S;
         ({ data } = await axios.get(`${base}/${pedidoId}`, {
            params: { espera, _: Date.now() },
            timeout: (espera + 10) * 1000,
         }));
      } catch (e: any) {
         if (e?.response?.status === 404)
            throw new AxiosError("La api perdio el pedido (se reinicio)", "ERR_NETWORK", config);
         if (Date.now() - inicio > REINTENTOS_MAX_MS) throw new AxiosError(e?.message, "ERR_NETWORK", config);
         await sleep(2000);
         continue;
      }
      if (data?.estado !== "respondido") continue;

      const status = Number(data.respuesta?.status) || 502;
      const respuesta: AxiosResponse = {
         data: data.respuesta?.data,
         status,
         statusText: "",
         headers: {},
         config,
         request: {},
      };
      if (status >= 200 && status < 300) return respuesta;
      throw new AxiosError(
         `Request failed with status code ${status}`,
         status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
         config,
         null,
         respuesta,
      );
   }
}
