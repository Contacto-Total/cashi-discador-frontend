import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface BotConfig {
  id?: number;
  // `modoRitmo` e `idRitmoActivo` se quitaron: elegian el ritmo del armado GLOBAL,
  // que ya no existe. Y el calendario de ritmos entero murio despues: cada cola lleva
  // ahora su propio `intentosMaximos`.
  // `activo` se quitó: era el interruptor maestro y no lo lee ningún servicio. Cada
  // cola arranca y para con el suyo, así que un 0 aquí no frenaba nada.
  horaInicio: string;             // HH:mm:ss
  horaFin: string;
  diasSemana: string;
  // `maxLlamadasSimultaneas` se quitó de aquí: las llamadas a la vez son de cada cola
  // (BotCola), no un cupo global que repartir. Con tres colas discando, un techo común
  // obligaba a repartir a ojo, y sembrado en 1 dejaba sin efecto lo que dijera la cola.
  actualizadoPor?: string | null;
  fechaActualizacion?: string | null;
}

// `BotRitmo` se elimino junto con la tabla `bot_ritmo`. Elegia cuanto apretar POR EL
// DIA DEL MES y era uno solo para todas las carteras: bajar los intentos de una cola
// se los bajaba a las de los demas, y nadie habia decidido nada para esa cartera. Los
// numeros que de verdad hacian falta —intentos, dias de anticipacion y ancho de la
// ventana de vencidas— viven ahora en cada `BotCola`.

/**
 * Una cola de discado del bot: se crea eligiendo una subcartera y se arranca con un
 * boton. NO es una campaña — una campaña reparte contactos entre asesores y esta
 * marca sola; solo se le parece en como trae a los clientes.
 */
/** El filtro de la cabecera: cliente › cartera › subcartera. Basta el más concreto. */
export interface FiltroCartera {
  idInquilino?: number | null;
  idCartera?: number | null;
  idSubcartera?: number | null;
}

function conCartera(p: HttpParams, f?: FiltroCartera): HttpParams {
  if (f?.idSubcartera) return p.set('idSubcartera', String(f.idSubcartera));
  if (f?.idCartera) return p.set('idCartera', String(f.idCartera));
  if (f?.idInquilino) return p.set('idInquilino', String(f.idInquilino));
  return p;
}

export interface ResultadoPlantilla {
  idPlantilla: number;
  creada: boolean;
  motivo?: string;
  idCola?: number;
  cola?: string;
  encolados?: number;
}

export interface BotCola {
  id?: number;
  nombre: string;
  descripcion?: string;
  idInquilino?: number;
  idCartera?: number;
  idSubcartera: number;
  /**
   * El UNICO objetivo: RECORDATORIO | CREACION | PRIMER_CONTACTO | LEVANTAMIENTO.
   *
   * El campo se sigue llamando `objetivos` y sigue siendo texto —renombrarlo obligaba
   * a migrar datos para no ganar nada—, pero ya no es una lista separada por comas: el
   * backend devuelve 400 si llega mas de uno. Con varios no habia forma de decir
   * cuantos intentos tocaban, porque los intentos son UNO por cola desde que murio el
   * calendario de ritmos.
   */
  objetivos: string;
  /**
   * Con que voz habla. Los tres tonos por objetivo (`idTonoRecordatorio`, `idTonoVencida`
   * e `idTonoPrimera`) se fueron con los objetivos multiples: su bloque del formulario
   * pedia dos objetivos o mas para pintarse, asi que con uno por cola era una pantalla
   * que no se podia alcanzar ni para quitar lo que ya tuviera guardado.
   */
  idTono?: number | null;
  /**
   * Los tres numeros de esta cola. Estaban en el calendario de ritmos, que era unico
   * para todas las carteras y elegia por el dia del mes: la cola apretaba "porque
   * estamos a 21" y no porque nadie lo hubiera decidido para ella.
   *
   * Vacio NO significa "hereda" —ya no hay de quien heredar—, significa "el de por
   * defecto", y el backend los rellena al guardar porque en la base son NOT NULL.
   * `diasAnticipacion` solo cuenta con RECORDATORIO y `maxDiasVencida` solo con
   * CREACION; por eso el formulario ensena cada uno solo cuando toca.
   */
  intentosMaximos?: number | null;
  diasAnticipacion?: number | null;
  maxDiasVencida?: number | null;
  /** Teléfonos de cada cliente que entran en la cola; 0 = todos. */
  maxTelefonosPorCliente?: number | null;
  /**
   * A cuántos productos llama: vacío = a todos, UNO = solo al cliente con una deuda en
   * la cartera, VARIOS = solo al que tiene dos o más.
   *
   * Es alcance de la cola, no una regla del guion: la primera promesa de Castigo
   * Interbank empieza solo con el de un producto, porque con dos códigos judiciales
   * hace falta un acuerdo por cada uno.
   */
  filtroProductos?: 'UNO' | 'VARIOS' | null;
  esPlantilla?: boolean;
  plantillaActiva?: boolean;
  idPlantilla?: number | null;
  /**
   * Cuando se armo por PRIMERA vez, y el criterio con el que el backend ordena la
   * lista. Puede venir null: una cola creada y nunca armada no ha empezado a trabajar.
   */
  fechaLanzamiento?: string | null;
  /**
   * El horario vacío se queda en la ventana legal; una cola solo puede estrecharla.
   *
   * `maxLlamadasSimultaneas` NO hereda de nadie: es el número de esta cola, entre 1 y
   * 5. Vacío vale 1.
   */
  horaInicio?: string | null;
  horaFin?: string | null;
  diasSemana?: string | null;
  /**
   * Tramos del día, "HH:mm-HH:mm" separados por comas. Null = un solo horario, el de
   * `horaInicio`/`horaFin`. Con franjas, esos dos guardan el principio del primer tramo
   * y el final del último, y quien decide si se marca es el tramo.
   */
  franjas?: string | null;
  maxLlamadasSimultaneas?: number | null;
  /**
   * BORRADOR | LISTA | PAUSADA | FINALIZADA.
   *
   * FINALIZADA la pone el SISTEMA, nunca un usuario: la escribe el discador cuando a
   * la cola no le queda ni una fila viva. Por eso hay que recargar las colas cada pocos
   * segundos — sin recargar, la tarjeta se queda diciendo "Discando" para siempre.
   */
  estado?: string;
  estaDiscando?: boolean;
  /** Por qué dejó de discar. Vacío = la paró una persona. */
  motivoPausa?: string | null;
  pausadaAt?: string | null;
  /** Los rellena el backend al leer; no se guardan. */
  nombreSubcartera?: string;
  nombreCartera?: string;
  nombreInquilino?: string;
  ultimaArmadaAt?: string;
  ultimoResumen?: string;
  /** Quién la tocó por última vez y cuándo. Solo lectura: lo pone el backend. */
  actualizadoPor?: string | null;
  fechaActualizacion?: string | null;
}

/** Una personalidad del bot: como se llama, como escribe y como suena. Van juntas. */
export interface BotTono {
  id?: number;
  nombre: string;
  descripcion?: string;
  nombreBot: string;
  generoVoz?: string;            // F | M
  estiloTono?: string;
  voiceId: string;
  vozEtiqueta?: string;
  ttsStability?: number;
  ttsStyle?: number;
  ttsSimilarityBoost?: number;
  ttsSpeed?: number;
  activo?: boolean;
  actualizadoPor?: string | null;
  fechaActualizacion?: string | null;
}

/**
 * Reglas de negociación de una subcartera. `idSubcartera` null es la fila por defecto.
 * Cada número vacío hereda: la fila de la subcartera → la fila por defecto → el código.
 */
export interface BotRegla {
  id?: number;
  idSubcartera?: number | null;
  /**
   * La cola a la que pertenece la regla, o null si es de la subcartera entera.
   *
   * El backend siempre lo ha devuelto; era el front el que no lo miraba, y por eso
   * la pantalla de Reglas dibujaba las cuatro reglas de campaña de propia como si
   * fueran cuatro reglas de la subcartera 21, todas con el mismo titulo.
   */
  idCola?: number | null;
  nombre?: string;
  /**
   * El nombre de la subcartera, que lo rellena el backend.
   *
   * No esta en `bot_regla`. Antes la pantalla lo sacaba de las colas, asi que una
   * subcartera con regla y sin ninguna cola abierta salia como "#21".
   */
  nombreSubcartera?: string | null;
  pctPrimeraMin?: number | null;
  pctPrimeraMax?: number | null;
  kMinPrimera?: number | null;
  diasMaxPrimeraCuota?: number | null;
  /** La última opción de la escalera solo se acepta con pago el mismo día. */
  // `ultimoEscalonSoloHoy` se quitó: la condición del último escalón es fija y vive en
  // el backend (BotOfertaService). No se configura por subcartera.
  activo?: boolean;
  actualizadoPor?: string | null;
  fechaActualizacion?: string | null;
}

/**
 * Las condiciones con las que Clara negocia en UNA cola concreta.
 *
 * No es lo mismo que `BotRegla`: aquella va por subcartera y habla de enganche y
 * cuotas —el trato de castigo—, y esta es el trato de cartera propia, un pago con
 * descuento. Si la cola tiene su fila, manda sobre la de su subcartera; si no la
 * tiene, hereda (y el GET responde 204, no 404: no tenerla es lo normal).
 *
 * Hasta hoy solo se podían poner por SQL, y son justo lo que se retoca cada semana.
 */
export interface BotColaRegla {
  /** Columna sobre la que se calcula el descuento: capital o deuda total. */
  campoBase: string;
  /** PROPIA: los descuentos que ofrece, en orden y separados por comas: "70,80,90". */
  curvaDescuento: string;
  /** CASTIGO: las columnas con el importe ya calculado, de más caro a más barato
   *  ("ltd,ltd_especial_feria,ltd_plus"). Campo aparte de `curvaDescuento` a propósito:
   *  son dos cosas distintas, y compartirlo hacía que el formulario de propia vaciara
   *  los escalones de castigo al editar la cola. */
  escalonesCastigo?: string | null;
  pagoMinimo: number | null;
  diasMaxPago: number | null;
  ultimoTramoSoloHoy: boolean;
  maxCuotasBot: number | null;
}

/** Una condición sobre una columna de la tabla de la subcartera. Igual que en campañas. */
export interface BotColaFiltro {
  id?: number;
  idCola?: number;
  fieldCode: string;
  fieldName?: string;
  dataType?: string;              // NUMERICO | FECHA | TEXTO | BOOLEAN
  minValue?: number | null;
  maxValue?: number | null;
  minDate?: string | null;
  maxDate?: string | null;
  selectedValues?: string | null;
}

export interface BotContacto {
  id: number;
  idCliente: number;
  documento?: string;
  nombreCliente?: string;
  idCuota?: number;
  numeroCuota?: number;
  montoCuota?: number;
  fechaPromesa?: string;
  estadoCuota?: string;
  telefono: string;
  idCola?: number;
  tipoObjetivo?: string;
  estado: string;
  intentos: number;
  /**
   * Con cuantos intentos nacio la fila, copiados de la cola al armar.
   *
   * Sin esto, "3 veces marcado" no dice si le quedan intentos o si ya se agoto: el
   * tope estaba en el ritmo, que es global, y podia haber cambiado entre el armado y
   * la llamada.
   */
  maxIntentos?: number;
  resultado?: string;
  proximoIntentoAt?: string;
}

export interface BotSesion {
  id: number;
  uuidLlamada: string;
  /** De qué cola salió. Se resuelve en el backend por `id_contacto`. */
  idCola?: number | null;
  nombreCola?: string | null;
  idCliente?: number;
  documento?: string;
  nombreCliente?: string;
  telefono?: string;
  idCuota?: number;
  numeroCuota?: number;
  montoCuota?: number;
  fechaPromesa?: string;
  estado?: string;
  resultadoNegocio?: string;
  amdResultado?: string;
  duracionSeg?: number;
  costoEstimadoUsd?: number;
  inicio?: string;
  idGestion?: number;
  /** Si el cliente llegó a decir algo. El estado y el resultado no lo dicen. */
  hablo?: boolean | null;
}

/** Los totales de un día de llamadas, tal y como los cuenta la base. */
export interface ResumenCola {
  idCola: number;
  nombreCola: string | null;
  total: number;
  noDescolgaron: number;
  buzon: number;
  sinHablar: number;
  conversaron: number;
  promesas: number;
  costoUsd: number;
  ultimaLlamada: string | null;
}

export interface ResumenLlamadas {
  /** null cuando no se pidio dia: el resumen es de TODO el historico de esa cola. */
  fecha: string | null;
  total: number;
  porEstado: Record<string, number>;
  porResultado: Record<string, number>;
  /** Llamadas en las que el cliente dijo algo. */
  conversaron?: number;
  /** Descolgaron y no dijeron nada: ni buzón ni no-contesta. */
  sinHablar?: number;
  /** Los resultados, contados solo entre las que conversaron. */
  porResultadoConversacion?: Record<string, number>;
  duracionMediaSeg: number;
  costoUsd: number;
}

/** Un turno de la conversacion, para el detalle de una llamada. */
export interface BotTurno {
  id: number;
  turno: number;
  hablante: string;       // BOT | CLIENTE
  texto: string;
  latenciaMs?: number;
  ts?: string;
  /** Inicio y fin del turno en la grabación, en segundos; vacíos en turnos anteriores a que se midieran. */
  iniSeg?: number | null;
  finSeg?: number | null;
}

@Injectable({ providedIn: 'root' })
export class BotVozService {
  private readonly apiUrl = `${environment.apiUrl}/bot-admin`;

  constructor(private http: HttpClient) {}

  getConfig(): Observable<BotConfig> { return this.http.get<BotConfig>(`${this.apiUrl}/config`); }

  /**
   * El audio de una llamada del bot, listo para guardar. Es el mismo endpoint que usa
   * la pantalla de grabaciones del discador: la llamada del bot vive también en
   * `marcador_llamadas`, y el backend la saca del disco del día o del `.opus` de S3 y la
   * entrega en WAV. Va por HttpClient y no por `<a href>` para que viaje el JWT.
   */
  descargarGrabacion(uuidLlamada: string): Observable<Blob> {
    return this.http.get(`${environment.apiUrl}/recordings/download/${uuidLlamada}`, { responseType: 'blob' });
  }

  // No hay PUT de configuración: `bot_config` ya no es configuración editable, son los
  // límites del sistema. Y de esos solo queda la ventana legal (Ley 29571), que no se
  // negocia. El techo de llamadas simultáneas se quitó de aquí: es de cada cola.

  // `activar`/`desactivar` se quitaron: escribian en bot_config.activo, que ya no
  // gobierna el discado. Cada cola tiene su propio Iniciar/Detener.

  getTurnos(idSesion: number): Observable<BotTurno[]> {
    return this.http.get<BotTurno[]>(`${this.apiUrl}/sesiones/${idSesion}/turnos`);
  }

  // `getRitmos`/`actualizarRitmo` se fueron con la tabla: los dos endpoints devuelven
  // 404. Los numeros que editaban se guardan hoy en cada cola.

  // ---- Colas: definir, armar, iniciar y detener ----

  /** Qué puede hacer quien está mirando. El servidor decide igual; esto solo evita
   *  ofrecer botones que van a devolver 403. */
  getPermisos(): Observable<{ admin: boolean; subcarteras: number[]; configuracionTecnica: boolean }> {
    return this.http.get<any>(`${this.apiUrl}/permisos`);
  }

  /** Ya llegan ORDENADAS por fecha de lanzamiento, la ultima arriba. Aqui no se
   *  reordenan: dos criterios de orden es como se acaba viendo una lista distinta
   *  segun por donde entres. Lo unico que hace el navegador es filtrar. */
  getColas(): Observable<BotCola[]> { return this.http.get<BotCola[]>(`${this.apiUrl}/colas`); }
  getPlantillas(): Observable<BotCola[]> { return this.http.get<BotCola[]>(`${this.apiUrl}/plantillas`); }
  activarPlantilla(id: number, activa: boolean): Observable<BotCola> {
    return this.http.put<BotCola>(`${this.apiUrl}/plantillas/${id}/activa`, { activa });
  }
  generarDesdePlantilla(id: number): Observable<ResultadoPlantilla> {
    return this.http.post<ResultadoPlantilla>(`${this.apiUrl}/plantillas/${id}/generar`, {});
  }
  /** 400 con `{error}` si `objetivos` no trae exactamente uno de los tres valores:
   *  una cola con dos no sabria cuantos intentos aplicarle a cada tarea. */
  crearCola(c: BotCola): Observable<BotCola> { return this.http.post<BotCola>(`${this.apiUrl}/colas`, c); }
  /** Mismo 400 con `{error}` que al crear cuando llega mas de un objetivo. */
  actualizarCola(id: number, c: Partial<BotCola>): Observable<BotCola> {
    return this.http.put<BotCola>(`${this.apiUrl}/colas/${id}`, c);
  }
  /**
   * Anade a la cola los clientes de SU subcartera que todavia no estan dentro.
   *
   * Rearmar ya no borra ni rehace lo pendiente: solo ANADE. Un telefono entra en una
   * cola una vez en toda su vida, asi que rearmar no duplica ni pone a cero los
   * intentos ya gastados. Devuelve 409 con `{error}` si la cola tiene mas de un
   * objetivo guardado de antes: es un dato que hay que arreglar, no una averia.
   */
  armarColaDe(id: number): Observable<any> { return this.http.post<any>(`${this.apiUrl}/colas/${id}/armar`, {}); }
  eliminarCola(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/colas/${id}`);
  }
  /**
   * El boton. Arrancar y parar no pierden lo encolado.
   *
   * Devuelve 409 SIN CUERPO si la cola esta FINALIZADA, y no toca nada: el sistema la
   * cerro porque no le quedaba ni una fila viva, asi que encenderla no marcaria a
   * nadie y la pantalla diria "Discando" sobre una cola vacia. La unica salida de
   * FINALIZADA es volver a armarla.
   */
  iniciarCola(id: number): Observable<BotCola> { return this.http.post<BotCola>(`${this.apiUrl}/colas/${id}/iniciar`, {}); }
  /** Pausa. No cierra nada: se retoma donde quedo, con los intentos ya gastados. */
  detenerCola(id: number): Observable<BotCola> { return this.http.post<BotCola>(`${this.apiUrl}/colas/${id}/detener`, {}); }

  /**
   * Como esta cada cola, contado en la base: seis numeros por cola en una consulta.
   *
   * La pantalla contaba los pendientes de cada tarjeta bajandose la cola entera y
   * filtrando en el navegador. Eso se sostenia mientras "la cola" fuera la del dia;
   * sin dias seria traerse todas las filas de todas las colas cada cinco segundos
   * para pintar un numero.
   */
  getContadores(): Observable<Array<{ idCola: number; pendientes: number; enLlamada: number;
                                      completadas: number; descartadas: number; total: number }>> {
    return this.http.get<Array<{ idCola: number; pendientes: number; enLlamada: number;
                                 completadas: number; descartadas: number; total: number }>>(
      `${this.apiUrl}/colas/contadores`);
  }

  /**
   * Las condiciones de negociación de esta cola, o null si no tiene propias.
   *
   * El backend contesta 204 SIN CUERPO cuando la cola hereda las de su subcartera, y
   * un 204 llega aquí como `null`. No es un fallo: es el caso normal de una cola
   * recién creada, así que quien lo consuma no debe tratarlo como error.
   */
  getReglaDeCola(id: number): Observable<BotColaRegla | null> {
    return this.http.get<BotColaRegla | null>(`${this.apiUrl}/colas/${id}/regla`);
  }

  /** Devuelve 400 si `curvaDescuento` no es una lista de números de 0 a 100. */
  guardarReglaDeCola(id: number, r: BotColaRegla): Observable<BotColaRegla> {
    return this.http.put<BotColaRegla>(`${this.apiUrl}/colas/${id}/regla`, r);
  }

  // ---- Tonos: el catalogo que elige el supervisor y edita el administrador ----

  getTonos(todos = false): Observable<BotTono[]> {
    return this.http.get<BotTono[]>(`${this.apiUrl}/tonos${todos ? '?todos=true' : ''}`);
  }
  crearTono(t: BotTono): Observable<BotTono> { return this.http.post<BotTono>(`${this.apiUrl}/tonos`, t); }
  actualizarTono(id: number, t: Partial<BotTono>): Observable<BotTono> {
    return this.http.put<BotTono>(`${this.apiUrl}/tonos/${id}`, t);
  }
  /**
   * Prueba de voz con la configuración TAL COMO ESTÁ EN PANTALLA.
   *
   * Se manda el tono entero y no su id: antes leía de la base y sonaba lo último
   * guardado, así que cambiabas la velocidad, dabas a Escuchar y oías la anterior.
   */
  demoTono(t: BotTono): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/tonos/demo`, t);
  }

  // ---- Reglas de negociación por subcartera ----

  // ---- Jerarquía proveedor → cartera → subcartera ----
  //
  // Se pide al MISMO backend que todo lo demás de esta pantalla (`/comisiones/...`),
  // no al microservicio de configuración: ese vive en otro host y otra autenticación,
  // y por eso los tres desplegables salían vacíos sin decir por qué.


  getProveedores(): Observable<any[]> {
    return this.http.get<any[]>(`${environment.gatewayUrl}/comisiones/inquilinos`);
  }
  getCarteras(idInquilino: number): Observable<any[]> {
    return this.http.get<any[]>(
      `${environment.gatewayUrl}/comisiones/carteras?idInquilino=${idInquilino}`);
  }
  getSubcarteras(idCartera: number): Observable<any[]> {
    return this.http.get<any[]>(
      `${environment.gatewayUrl}/comisiones/subcarteras?idCartera=${idCartera}`);
  }

  getReglas(): Observable<BotRegla[]> { return this.http.get<BotRegla[]>(`${this.apiUrl}/reglas`); }
  /** Lo que rige HOY para esa subcartera, ya con la herencia aplicada. */
  getReglasEfectivas(idSubcartera?: number): Observable<any> {
    const q = idSubcartera ? `?idSubcartera=${idSubcartera}` : '';
    return this.http.get<any>(`${this.apiUrl}/reglas/efectivas${q}`);
  }
  crearRegla(r: BotRegla): Observable<BotRegla> { return this.http.post<BotRegla>(`${this.apiUrl}/reglas`, r); }
  actualizarRegla(id: number, r: BotRegla): Observable<BotRegla> {
    return this.http.put<BotRegla>(`${this.apiUrl}/reglas/${id}`, r);
  }

  // ---- Filtros ----
  //
  // Van por SUBCARTERA y no por cola. Los filtros son parte de la misma decisión que
  // los objetivos —a quién llamamos— así que se eligen dentro del alta, y ahí la cola
  // todavía no existe. Colgarlos de `/colas/{id}` obligaba a guardar primero y volver
  // después por otro formulario.

  /** Si la carga de esta subcartera trae una fila por deuda (Interbank, por CJ). */
  getPorProducto(idSubcartera: number): Observable<{ porProducto: boolean }> {
    return this.http.get<{ porProducto: boolean }>(
      `${this.apiUrl}/subcarteras/${idSubcartera}/por-producto`);
  }

  /** Por qué campos se puede segmentar esta subcartera. */
  getCampos(idInquilino: number, idCartera: number, idSubcartera: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/subcarteras/${idSubcartera}/campos`,
      { params: { idInquilino, idCartera } });
  }

  /**
   * Un importe representativo de la subcartera sobre esa columna, para la vista previa
   * de la curva. Devuelve `n: 0` si la columna no existe o esta vacia; es una ayuda,
   * no un requisito, asi que el formulario sigue funcionando sin ella.
   */
  /**
   * Los escalones de descuento que EXISTEN en una subcartera de castigo, con su importe
   * mediano. En castigo no se proponen porcentajes: los escalones ya vienen calculados
   * por cliente en la tabla, y aquí solo se marca cuáles entran en la cola.
   *
   * No sale del catálogo de opciones a propósito: ese habilita para castigo cuatro
   * columnas que no existen en la tabla, y ofrecerlas dejaría la cola sin importes.
   */
  getEscalones(idInquilino: number, idCartera: number, idSubcartera: number):
      Observable<{ campo: string; etiqueta: string; n: number; mediana?: number;
                   minimo?: number; maximo?: number }[]> {
    return this.http.get<any[]>(`${this.apiUrl}/subcarteras/${idSubcartera}/escalones`,
      { params: { idInquilino, idCartera } });
  }

  getMuestra(idInquilino: number, idCartera: number, idSubcartera: number, campo: string):
      Observable<{ campo: string; n: number; mediana?: number; minimo?: number; maximo?: number }> {
    return this.http.get<any>(`${this.apiUrl}/subcarteras/${idSubcartera}/muestra`,
      { params: { idInquilino, idCartera, campo } });
  }

  /**
   * Los valores de un campo, contados con los demás filtros puestos, como la lista de
   * un filtro de Excel. El backend ignora el filtro del propio campo.
   */
  getValoresDeCampo(idInquilino: number, idCartera: number, idSubcartera: number,
                    campo: string, filtros: BotColaFiltro[] = [],
                    filtroProductos: string | null = null): Observable<any[]> {
    return this.http.post<any[]>(
      `${this.apiUrl}/subcarteras/${idSubcartera}/campos/${encodeURIComponent(campo)}/valores`,
      { idInquilino, idCartera, filtroProductos, filtros });
  }

  /**
   * Los conteos de los filtros en cascada: objetivo, alcance de productos y cada filtro
   * en el orden de `orden`, contando con los que tiene encima. `contar` son los campos
   * de los que hacen falta los valores (los de rango no tienen lista).
   */
  getValoresEnCascada(idSubcartera: number, req: {
    idCola?: number | null; idInquilino: number; idCartera: number;
    objetivos: string; diasAnticipacion?: number | null; maxDiasVencida?: number | null;
    filtroProductos?: 'UNO' | 'VARIOS' | null;
    orden: string[]; contar: string[]; rangos: string[]; filtros: BotColaFiltro[];
  }): Observable<{ productos?: { TODOS: number; UNO: number; VARIOS: number };
                   campos?: Record<string, { valor: string; n: number }[]>;
                   rangos?: Record<string, number> }> {
    return this.http.post<any>(`${this.apiUrl}/subcarteras/${idSubcartera}/valores-cascada`, req);
  }

  /**
   * Cuánta gente entraría, sin guardar nada.
   *
   * Corre el mismo código que arma la cola, en simulación. La versión anterior contaba
   * con una consulta aparte cuyo universo era el de la primera promesa, así que el
   * número no tenía que ver con lo que entraba por recordatorio ni por vencidas.
   */
  preview(idSubcartera: number, req: {
    idCola?: number | null; idInquilino: number; idCartera: number;
    objetivos: string;
    intentosMaximos?: number | null; diasAnticipacion?: number | null;
    maxDiasVencida?: number | null;
    filtroProductos?: 'UNO' | 'VARIOS' | null;
    filtros: BotColaFiltro[];
  }): Observable<{ entran?: number; candidatos?: number; error?: string }> {
    return this.http.post<any>(`${this.apiUrl}/subcarteras/${idSubcartera}/preview`, req);
  }

  getFiltros(idCola: number): Observable<BotColaFiltro[]> {
    return this.http.get<BotColaFiltro[]>(`${this.apiUrl}/colas/${idCola}/filtros`);
  }
  /** Reemplaza el conjunto entero: así se edita en el formulario. */
  guardarFiltros(idCola: number, f: BotColaFiltro[]): Observable<BotColaFiltro[]> {
    return this.http.put<BotColaFiltro[]>(`${this.apiUrl}/colas/${idCola}/filtros`, f);
  }


  /**
   * Las filas de UNA cola. `idCola` es obligatorio: sin el, el backend responde 400.
   *
   * Antes esto era "la cola del dia" y el dia lo ponia el servidor, asi que se podia
   * pedir a secas. Sin dias, pedirlo todo seria bajarse las filas de todas las colas
   * que han existido para pintar el detalle de una.
   */
  getCola(idCola: number): Observable<BotContacto[]> {
    return this.http.get<BotContacto[]>(`${this.apiUrl}/cola?idCola=${idCola}`);
  }
  /** Los descartes de esa cola. Tambien exige `idCola`, y por lo mismo. */
  getDescartes(idCola: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/cola/descartes?idCola=${idCola}`);
  }

  /**
   * Las últimas llamadas. Con `estados`/`resultados` el backend devuelve solo esas.
   *
   * El filtro va al servidor y no al navegador porque aquí solo hay 100 filas: al
   * clicar una pastilla que cuenta 7 salían 2, y parecía que faltaban cinco.
   */
  /**
   * Las colas que aparecen en el histórico de llamadas, con el nombre que tenían.
   *
   * Endpoint propio y no deducirlo de `getSesiones`: esa devuelve las 100 últimas y el
   * selector se quedaba solo con las colas presentes en esas 100.
   */
  getColasDelHistorico(fecha?: string | null, cartera?: FiltroCartera): Observable<{ idCola: number; nombreCola: string | null }[]> {
    // Con dia elegido solo se ofrecen las colas que llamaron ESE dia: si no, se puede
    // elegir una cola que no disco y la pantalla sale en cero sin decir por que.
    let p = conCartera(new HttpParams(), cartera);
    if (fecha) p = p.set('fecha', fecha);
    return this.http.get<{ idCola: number; nombreCola: string | null }[]>(
      `${this.apiUrl}/sesiones/colas`, { params: p });
  }

  /** Una página de llamadas y cuántas hay en total con esos filtros. La paginación es
   *  del servidor: el histórico entero no cabe en el navegador. */
  getSesiones(estados?: string[], resultados?: string[],
              idCola?: number | null, fecha?: string | null,
              hablo?: boolean | null, q?: string | null,
              pagina = 0, tamanio = 5, cartera?: FiltroCartera): Observable<{ filas: BotSesion[]; total: number }> {
    let p = conCartera(new HttpParams(), cartera);
    (estados ?? []).forEach((e) => (p = p.append('estados', e)));
    (resultados ?? []).forEach((r) => (p = p.append('resultados', r)));
    if (idCola) p = p.set('idCola', String(idCola));
    // La MISMA fecha que el resumen, o los contadores y las filas hablan de días
    // distintos. Vacía = hoy, que es lo que decide el backend.
    if (fecha) p = p.set('fecha', fecha);
    if (hablo != null) p = p.set('hablo', String(hablo));
    // La busqueda va al SERVIDOR: en el navegador solo esta la pagina cargada, y
    // buscar un documento de hace semanas no daba nada aunque existiera.
    if (q) p = p.set('q', q);
    p = p.set('pagina', String(pagina)).set('tamanio', String(tamanio));
    return this.http.get<{ filas: BotSesion[]; total: number }>(`${this.apiUrl}/sesiones`, { params: p });
  }

  /**
   * Los totales del día, contados en la base.
   *
   * `getSesiones` devuelve solo las 100 últimas —suficiente para la tabla, insuficiente
   * para contar—. Las pastillas salen de aquí para que no encojan solas según entran
   * llamadas nuevas.
   */
  getResumenSesiones(idCola?: number | null, fecha?: string | null, cartera?: FiltroCartera): Observable<ResumenLlamadas> {
    // El mismo filtro de cartera que la tabla, o las pastillas cuentan otra cosa.
    let p = conCartera(new HttpParams(), cartera);
    if (idCola) p = p.set('idCola', String(idCola));
    if (fecha) p = p.set('fecha', fecha);
    return this.http.get<ResumenLlamadas>(`${this.apiUrl}/sesiones/resumen`, { params: p });
  }

  getResumenPorCola(fecha?: string | null, cartera?: FiltroCartera): Observable<ResumenCola[]> {
    let p = conCartera(new HttpParams(), cartera);
    if (fecha) p = p.set('fecha', fecha);
    return this.http.get<ResumenCola[]>(`${this.apiUrl}/sesiones/colas/resumen`, { params: p });
  }
}
