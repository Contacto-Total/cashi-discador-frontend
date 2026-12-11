/**
 * Seguimiento por periodos (tablas seguimiento_periodo / _padron / _lista_dia / _lista_item).
 *
 * Tres capas con vidas distintas:
 *  - PERIODO: un mes por subcartera. Lo activa el supervisor y eso genera el padron.
 *  - PADRON:  el cliente del segmento. Estable todo el mes. AQUI VIVE SU DUENO:
 *    la propiedad esta pegada al cliente, no a la lista del dia (REQ-023).
 *  - LISTA DEL DIA: se rearma cada dia, pero el dueno ya viene decidido.
 */

export type EstadoPeriodo = 'BORRADOR' | 'ACTIVO' | 'CERRADO';
export type EstadoListaDia = 'GENERANDO' | 'ABIERTA' | 'CERRADA';

/**
 * EN_ESPERA = SE LE ACABARON LAS VUELTAS DE ESTE CORTE y vuelve en el siguiente.
 *
 * Es el significado del backend y el unico que vale (REQ-023, hallazgo 3.3).
 * Aqui decia "contesto y no habia asesor libre", que es otra cosa: esa llamada
 * esta en la cola del minidiscador y su item sigue EN_LLAMADA. Con dos
 * significados, la pantalla del asesor y Cobertura contaban cosas distintas con
 * la misma palabra.
 *
 * SIN_TRABAJAR = cerro el dia sin que nadie lo llamara (antes era DESCARTADA con
 * motivo, y por eso no se podia distinguir de una baja del padron).
 */
export type EstadoItem = 'PENDIENTE' | 'EN_LLAMADA' | 'EN_ESPERA'
                       | 'COMPLETADA' | 'SIN_TRABAJAR' | 'DESCARTADA';

/**
 * Las tres sublistas del REQ-023. Un cliente cae en UNA sola y el minidiscador
 * las recorre en este orden: vigentes, rotas, contacto directo.
 */
export type SublistaSeguimiento = 'VIGENTE' | 'ROTA' | 'CONTACTO_DIRECTO';

export const SUBLISTAS: { valor: SublistaSeguimiento; etiqueta: string; detalle: string }[] = [
  {
    valor: 'VIGENTE',
    etiqueta: 'Promesas vigentes',
    detalle: 'El dueno es el asesor que saco la promesa.'
  },
  {
    valor: 'ROTA',
    etiqueta: 'Promesas rotas',
    detalle: 'Reparto equitativo la primera vez; despues se queda fijo, salvo que el contador lo mueva.'
  },
  {
    valor: 'CONTACTO_DIRECTO',
    etiqueta: 'Contacto directo',
    detalle: 'Clientes sin promesa. Reparto equitativo la primera vez y se queda con ese asesor.'
  }
];

export const ETIQUETAS_SUBLISTA: Record<string, string> = {
  VIGENTE: 'Promesas vigentes',
  ROTA: 'Promesas rotas',
  CONTACTO_DIRECTO: 'Contacto directo',
  SIN_SUBLISTA: 'Sin sublista'
};

/** Por que un cliente cambio de dueno. Es lo que explica el movimiento. */
/** Con tildes: son textos de pantalla, no claves (hallazgo 6.7). */
export const MOTIVOS_REASIGNACION: Record<string, string> = {
  GENERACION: 'Reparto del día',
  CONTADOR: 'El contador se lo quitó al asesor anterior',
  CESE: 'Su asesor cesó en Personal',
  INGRESO: 'Entró un asesor nuevo',
  RECALCULO: 'Recálculo del supervisor',
  HUERFANO: 'Liberado por el piso automático',
  MANUAL: 'Movido a mano',
  CASCADA: 'Cambio de sublista',
  SIN_MOTIVO: 'Sin motivo registrado'
};

/** Valores de estado_cliente_calculado. Menor prioridad = mejor. */
export type EstadoSegmento = 'CD' | 'CI' | 'PR' | 'NC';

/**
 * SOLO CD Y PR (punto 3.1 del plan del 04/12).
 *
 * CI y NC se quitaron de la pantalla: con CI entraban clientes de los que solo se
 * hablo con un tercero, y con NC el que nunca contesto, que no tiene nada que
 * seguir. El tipo sigue teniendo los cuatro valores porque la columna de la base
 * los tiene y un periodo viejo puede traerlos.
 */
/**
 * SOLO CD (ajustes del 07/12). PR salio del segmento.
 *
 * PR como ESTADO no decia nada util: una promesa concreta con fecha la cubren las
 * sublistas de vigentes y rotas, y ahora el padron tambien se arma de las promesas,
 * asi que el que tiene algo que cobrar entra por su promesa y no por su estado.
 * Dejar PR aqui solo arrastraba promesas rotas viejas sin nada que trabajar.
 *
 * Contacto directo es el sobrante: lo que no es promesa vigente ni rota.
 */
export const ESTADOS_SEGMENTO: { valor: EstadoSegmento; etiqueta: string }[] = [
  { valor: 'CD', etiqueta: 'CD - Contacto Directo' }
];

/**
 * El campo ya no se elige: es siempre el mejor estado del mes.
 *
 * Se mantiene la constante porque el backend sigue aceptando los tres valores y un
 * periodo viejo puede traer otro guardado; lo que se quito es el selector.
 */
/** Un nivel 2 de tipificación con cuántos clientes lo tienen este mes. */
/** Un evento de la bitacora del asesor: iniciar, pausar, reanudar o salir. */
export interface EventoSeguimiento {
  evento: 'INICIO' | 'PAUSA' | 'REANUDA' | 'SALIDA';
  ocurridoEn: string;
  /** Lo que duro la pausa que este evento cierra. Solo en REANUDA y SALIDA. */
  segundos: number | null;
  motivo: string | null;
}

/** Una ventana horaria del dia del asesor, con lo que hizo dentro de ella. */
export interface CorteDelAsesor {
  /** null = lo que paso fuera de toda ventana. */
  idCorte: number | null;
  horaInicio: string | null;
  horaFin: string | null;
  descripcion: string | null;
  pausas: number;
  segundosEnPausa: number;
  eventos: EventoSeguimiento[];
}

export interface NivelDosDisponible {
  nivel2: string;
  clientes: number;
}

export const CAMPOS_SEGMENTO: { valor: string; etiqueta: string }[] = [
  { valor: 'mejor_estado_historico', etiqueta: 'Mejor estado histórico' },
  { valor: 'mejor_estado_mes', etiqueta: 'Mejor estado del mes' },
  { valor: 'ultimo_estado', etiqueta: 'Último estado' }
];

export interface SeguimientoPeriodo {
  id?: number;
  idSubcartera: number;
  idCartera?: number | null;
  idTenant?: number | null;
  anio?: number;
  mes?: number;
  estado?: EstadoPeriodo;

  // Segmento: que clientes forman el padron
  segmentoFuente?: string;
  segmentoCampo?: string;
  /** CSV: 'PR' o 'PR,CI' */
  segmentoValores?: string | null;
  /**
   * CSV ORDENADO de ruta_nivel_2 para afinar el contacto directo. El orden ES la
   * prioridad. Vacio o null = entran todos los CD del mes, como siempre.
   */
  segmentoNivel2Prioridad?: string | null;

  // Promesas: que entra a la lista de cada dia
  incluyeVencidas?: boolean;
  incluyeVigentes?: boolean;
  /** Tercera sublista: clientes del segmento que no tienen ninguna promesa. */
  incluyeContactoDirecto?: boolean;
  /**
   * SIN USO. Las vencidas entran por mes: las que cayeron dentro del mes en
   * curso hasta T-2 (ayer es periodo de gracia). Se deja porque el backend
   * sigue devolviendo la columna.
   */
  diasVencidasMax?: number | null;
  /** 0 = solo las que vencen hoy */
  diasVigentesAdelante?: number;

  /** null = grupo por defecto de la subcartera (todos sus asesores) */
  idGrupoAsesores?: number | null;

  // ===== Marcacion automatica (REQ-023) =====
  /** Llamadas a la vez por asesor en cada sublista. */
  intensidadVigentes?: number;
  intensidadRotas?: number;
  intensidadContactoDirecto?: number;
  /** Veces que se puede intentar el mismo cliente dentro de un corte horario. */
  vueltasPorCorte?: number;
  /** Minimo de minutos entre dos intentos al mismo cliente. Manda sobre las vueltas. */
  minutosEntreIntentos?: number;
  /** Dias con contacto y sin promesa antes de que una ROTA cambie de asesor. */
  diasContactoSinPromesa?: number;
  /** Dias que un cliente puede quedar huerfano antes de que el sistema lo libere solo. */
  diasLiberarHuerfanos?: number;

  // Bajas
  bajaPorPagoCumplido?: boolean;
  bajaPorCuotasMes?: boolean;

  // Auditoria
  creadoPor?: number | null;
  activadoPor?: number | null;
  activadoEn?: string | null;
  cerradoPor?: number | null;
  cerradoEn?: string | null;
  creadoEn?: string | null;
  actualizadoEn?: string | null;
}

export interface SeguimientoListaItem {
  id: number;
  idLista: number;
  idPadron: number;
  idAsesor: number;
  orden: number;

  idGestion?: number | null;
  idCuota?: number | null;
  sublista: SublistaSeguimiento;
  fechaPromesa?: string | null;
  montoPromesa?: number | null;
  diasVencida?: number | null;
  telefono?: string | null;
  idMetodoContacto?: number | null;

  estado: EstadoItem;
  motivoDescarte?: string | null;
  intentos: number;
  /** Vuelta consumida dentro del corte horario de `idCorteHorario`. */
  vuelta?: number;
  ultimoIntentoEn?: string | null;
  idCorteHorario?: number | null;
  claimedBy?: string | null;
  claimedAt?: string | null;

  uuidLlamada?: string | null;
  idGestionResultado?: number | null;
  resultado?: string | null;
  atendidoEn?: string | null;
}

/** Respuesta de /mi-lista/{idAsesor}. 204 = la subcartera no tiene periodo activo. */
export interface MiListaSeguimiento {
  idLista: number;
  fecha: string;
  estadoLista: EstadoListaDia;
  total: number;
  /** PENDIENTE + EN_ESPERA: entre dos cortes la lista no terminó, está esperando. */
  pendientes: number;
  /** Cuántos de esos esperan el próximo corte (REQ-023, 3.3). */
  enEspera?: number;
  /** "HH:MM" del próximo corte horario, o null si ya no queda ninguno hoy. */
  proximoCorte?: string | null;
  completadas: number;
  items: SeguimientoListaItem[];
}

/**
 * Una fila del padron, como la devuelve /periodos/{id}/padron. Es lo que se ve
 * en la pantalla de baja manual: el cliente del segmento, su estado y, si salio,
 * por que motivo.
 */
export interface PadronCliente {
  id: number;
  idPeriodo: number;
  documentoCliente: string;
  idCliente?: number | null;
  nombreCliente?: string | null;
  estadoSegmento?: string | null;
  estado: 'ACTIVO' | 'EXCLUIDO';
  motivoExclusion?: string | null;
  excluidoEn?: string | null;
  excluidoPor?: string | null;
  fechaAlta?: string;
  origenAlta?: string;
}

export interface CoberturaAsesor {
  idAsesor: number;
  asesor: string;
  asignados: number;
  pendientes: number;
  enEspera: number;
  enLlamada: number;
  completadas: number;
  sinTrabajar: number;
  descartadas: number;
  /** Clientes que le llegaron hoy por una reasignacion. */
  recibidosHoy: number;
  /** Las tres columnas del prototipo (image3), por sublista. */
  vigentes?: number;
  rotas?: number;
  contactoDirecto?: number;
  /** Lo que todavia no se toco hoy: por llamar + en espera + en llamada. */
  porTrabajar?: number;

  // AVANCE Y CONTACTABILIDAD (ajustes del 07/12). Ver DesgloseSublista.
  contactados?: number;
  trabajados?: number;
  /** trabajados / asignados, EN PORCENTAJE y POR CORTE. */
  avance?: number;
  /**
   * Veces que pulso Pausar hoy, y segundos que estuvo en pausa (REQ-023).
   *
   * El detalle -que hizo en CADA corte- no viene aqui: se pide aparte al abrir
   * al asesor, porque esta pantalla se refresca cada 10 segundos.
   */
  pausas?: number;
  segundosEnPausa?: number;
  /** contactados / trabajados, en porcentaje. */
  contactabilidad?: number;
}

/** Una fila del desglose por sublista del dia. */
export interface DesgloseSublista {
  sublista: string;
  /** Llamadas a la vez que permite esa sublista. Explica por que una avanza mas rapido. */
  intensidad: number | null;
  total: number;
  pendientes: number;
  enEspera: number;
  enLlamada: number;
  completadas: number;
  sinTrabajar: number;
  descartadas: number;

  // AVANCE Y CONTACTABILIDAD (ajustes del 07/12). Los calcula el backend para que
  // las dos tablas de Cobertura midan igual.
  /** Llego a hablar con el asesor y quedo gestion. No es lo mismo que marcado. */
  contactados?: number;
  /** COMPLETADA + EN_ESPERA: se le agotaron las vueltas del corte o se lo contacto. */
  trabajados?: number;
  /** trabajados / total, EN PORCENTAJE y POR CORTE: baja cuando entra un corte nuevo. */
  avance?: number;
  /** contactados / trabajados, en porcentaje. Sobre lo trabajado, no sobre lo asignado. */
  contactabilidad?: number;
}

export interface ReasignacionResumen {
  motivo: string;
  total: number;
}

export interface ExclusionPadron {
  motivo: string;
  total: number;
}

export interface CoberturaSeguimiento {
  idPeriodo: number;
  fecha: string;
  padronActivo: number;
  padronExcluido: number;
  exclusiones: ExclusionPadron[];
  /** Clientes que cambiaron de dueno ese dia, agrupados por motivo. */
  reasignaciones: ReasignacionResumen[];
  lista: {
    idLista: number;
    estado: EstadoListaDia;
    totalItems: number;
    totalAsesores: number;
    generadaEn: string | null;
  } | null;
  // EL MOVIMIENTO DEL DIA (ajustes del 11/12). El padron activo cambia poco y
  // visto solo no dice si la cartera crece o se agota; esto es lo que lo dice.
  /** Entraron hoy: gestion o promesa nueva. */
  altasHoy?: number;
  /** Salieron hoy: pagaron, dejaron la cartera o cambiaron de segmento. */
  bajasHoy?: number;
  /**
   * Lo repartido ayer. NULL cuando ayer no hubo lista -domingo, feriado o el
   * primer dia del periodo-: un 0 ahi se leeria como "ayer no se repartio nada",
   * que es otra afirmacion.
   */
  repartidoAyer?: number | null;

  /** Vacio mientras no haya lista del dia. */
  desglose?: DesgloseSublista[];
  asesores: CoberturaAsesor[];
  /**
   * Cambios de dueño de VERDAD de hoy (REQ-023, hallazgo 5.7).
   *
   * No cuenta GENERACION -la primera asignación del mes, donde el cliente no
   * cambió de dueño sino que recién lo tuvo- ni CASCADA -el que pasó de una
   * sublista a otra y lo sigue trabajando quien corresponde-. Contarlos inflaba la
   * tarjeta con cientos de "reasignados" el día 1.
   */
  reasignados?: number;
}

// ==================== CESE E INGRESO (REQ-023) ====================

/** Un asesor y su carga frente a lo que le tocaria. */
export interface CargaAsesor {
  idAsesor: number;
  nombre: string;
  clientes: number;
  justo: number;
  /** Cuantos de sus clientes se pueden mover sin romper nada. */
  movibles: number;
}

/**
 * Lo que el sistema SENALA a las 08:00. No mueve nada: mover es el boton del
 * supervisor, y esa fue decision suya.
 */
export interface DiagnosticoReparto {
  idPeriodo: number;
  clientesConDueno: number;
  asesoresVigentes: number;
  justoPorAsesor: number;
  /** Duenos que ya no estan vigentes en Personal: sus clientes no se llaman. */
  cesados: CargaAsesor[];
  porDebajo: CargaAsesor[];
  porEncima: CargaAsesor[];
  /** Con rol de asesor en la subcartera pero sin ficha vigente en Personal. */
  sinFichaEnPersonal: number[];
  requiereRecalculo: boolean;
}

export interface MovimientoReparto {
  idPadron: number;
  documento: string;
  sublista: SublistaSeguimiento;
  de: number | null;
  a: number;
}

export interface RecalculoReparto {
  idPeriodo: number;
  /** false = vista previa: no se movio nada. */
  aplicado: boolean;
  movimientos: MovimientoReparto[];
  antes: DiagnosticoReparto;
}

// ==================== MINIDISCADOR ====================

/** En que anda cada llamada que el motor tiene abierta para este asesor. */
export type EstadoLlamadaEnCurso = 'TIMBRANDO' | 'REVISANDO_BUZON'
                                 | 'ESPERANDO_ASESOR' | 'CONECTADO';

/** Una de las tres tarjetas de la pantalla del asesor. */
export interface TarjetaSublista {
  sublista: SublistaSeguimiento;
  /** "Marca N a la vez". */
  intensidad: number;
  total: number;
  trabajados: number;
  /**
   * MARCANDO solo la que tiene el turno de la cascada.
   *
   * SIN_CLIENTES es la sublista vacia, y no es lo mismo que TERMINADA: con 0
   * clientes la tarjeta decia "Terminada · 0 de 0 trabajados", que se lee como
   * "ya la trabajaste".
   */
  estado: 'MARCANDO' | 'EN_ESPERA' | 'TERMINADA' | 'SIN_CLIENTES';
}

export interface LlamadaEnCurso {
  estado: EstadoLlamadaEnCurso;
  idItem?: number;
  nombreCliente?: string;
  sublista?: SublistaSeguimiento;
  /** Ya enmascarado por el backend: 51 9** *** 482. */
  telefono?: string;
}

/** Una fila de MI LISTA DE HOY. */
export interface FilaMiLista {
  idItem: number;
  sublista: SublistaSeguimiento;
  estado: EstadoItem;
  intentos: number;
  /**
   * Vueltas que lleva este cliente DENTRO DE `idCorteHorario`, y solo ahi.
   *
   * El backend la reinicia a 1 en cuanto lo marca en un corte distinto, asi que
   * sin el corte al lado el numero no significa nada: una fila que llego a la
   * vuelta 2 por la manana sigue diciendo 2 toda la tarde hasta que la vuelvan a
   * marcar. Para leerla hay que comparar su corte con el de ahora (`idCorte`).
   */
  vuelta: number;
  /** El corte al que pertenece `vuelta`. */
  idCorteHorario?: number | null;
  fechaPromesa: string | null;
  montoPromesa: number | null;
  /**
   * Que cuota es la del dia: la que se cayo en una ROTA, la que toca pagar en una
   * VIGENTE. Con varias cuotas por cliente la fecha sola no lo dice. Opcional
   * porque un backend sin desplegar todavia no la manda.
   */
  numeroCuota?: number | null;
  telefono: string | null;
  resultado: string | null;
  atendidoEn: string | null;
  idCuota: number | null;
  nombreCliente: string | null;
  documento: string | null;
}

/**
 * TODO lo que pinta la pantalla del asesor en modo motor.
 *
 * Llega de un solo endpoint (GET /motor/mi-estado/{idAsesor}) porque la pantalla
 * refresca cada 3 segundos y la foto tiene que ser coherente consigo misma.
 */
export interface MiEstadoSeguimiento {
  pausado: boolean;
  /**
   * El asesor YA pulso "Iniciar seguimiento" (punto 1 del plan del 04/12).
   *
   * Entrar a la pantalla no marca nada, asi que hace falta distinguir los dos
   * momentos: antes se ve el boton, despues "Marcando N clientes" y Pausar. Sale de
   * la sesion y no del estado, para que sobreviva a un F5 mientras el asesor esta
   * EN_LLAMADA o TIPIFICANDO, que son parte del ciclo.
   */
  iniciado: boolean;
  tieneLista: boolean;
  idLista?: number;
  corteInicio: string | null;
  corteFin: string | null;
  /**
   * El corte abierto ahora mismo, para poder leer la `vuelta` de cada fila.
   *
   * Opcional porque el backend lo agrego despues: con un backend anterior llega
   * sin el, y entonces la pantalla no dice la vuelta de cada sublista en vez de
   * decir una que no es.
   */
  idCorte?: number | null;
  fueraDeHorario: boolean;
  /** La vuelta del corte abierto: la mas alta de las filas de este corte. */
  vuelta: number;
  /** Vueltas que permite el periodo dentro de un corte. */
  vueltasTotal: number;
  sublistas: TarjetaSublista[];
  enCurso: LlamadaEnCurso[];
  siguientesEnEspera: number;
  ultimoResultado?: {
    nombreCliente: string | null;
    sublista: SublistaSeguimiento | null;
    montoPromesa: number | null;
    resultado: string | null;
  };
  filas: FilaMiLista[];
}

/**
 * La respuesta de "Iniciar seguimiento".
 *
 * Ya no hay EstadoMotor ni interruptor que consultar (punto 1 del plan del
 * 04/12): el marcado arranca con este boton y para este asesor.
 */
export interface InicioSeguimiento {
  success: boolean;
  idLista: number;
  total: number;
  /** "HH:mm:ss" del corte horario en el que acaba de entrar. */
  corteInicio: string | null;
  corteFin: string | null;
}

/** Lo que el asesor todavia no vio en su tarjeta. */
export interface AvisoReasignacion {
  recibidos: number;
  /** Cuantos de esos llegaron porque el contador se los quito a otro asesor. */
  porContador: number;
  ultimo: string | null;
}

/** Etiquetas de los motivos por los que un cliente sale del padron. */
export const MOTIVOS_EXCLUSION: Record<string, string> = {
  PAGO_CUMPLIDO: 'Pago cumplido en la base',
  CUOTAS_MES_PAGADAS: 'Pagó las cuotas del mes',
  FUERA_DE_CARTERA: 'Ya no está en la cartera',
  FUERA_DE_SEGMENTO: 'Cambió de segmento',
  MANUAL: 'Lo sacó el supervisor',
  SIN_MOTIVO: 'Sin motivo registrado'
};
