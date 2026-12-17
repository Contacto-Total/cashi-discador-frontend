// ==================== CATÁLOGOS ====================
// Los usan también los reportes, bot de voz y meta-alcance: no cambiar su forma.

/**
 * Inquilino (tenant) para dropdown
 */
export interface Inquilino {
  id: number;
  codigoInquilino?: string;
  nombreInquilino: string;
  razonSocial?: string;
  estaActivo?: boolean;
}

/**
 * Cartera (portfolio) para dropdown
 */
export interface Cartera {
  id: number;
  codigoCartera?: string;
  nombreCartera: string;
  descripcion?: string;
  idInquilino?: number;
  estaActivo?: boolean;
}

/**
 * Subcartera para dropdown
 */
export interface Subcartera {
  id: number;
  codigoSubcartera?: string;
  nombreSubcartera: string;
  descripcion?: string;
  idCartera?: number;
  estaActivo?: boolean;
  /** Comisiones: carteras que se comisionan aparte (Tramo Propio: ANTIGUA y NUEVA); null en las demás */
  grupos?: GrupoComision[] | null;
}

// ==================== PERÍODOS DE COMISIÓN ====================

/** Tramo Propio se comisiona en dos carteras (CP Antigua y CP Nueva); las demás subcarteras son GENERAL */
export type GrupoComision = 'GENERAL' | 'ANTIGUA' | 'NUEVA';

/** Qué se mide contra la meta: todo lo pagado, o solo lo pagado por clientes CONTENIDO */
export type TipoMetrica = 'RECAUDO' | 'CONTENCION';

/** EN_CURSO se muestra como "Abierto". Cerrar es el paso final; se puede reabrir. */
export type EstadoPeriodo = 'EN_CURSO' | 'CERRADO';

export type RolComision = 'ASESOR' | 'SUPERVISOR';

export type AccionAuditoria =
  | 'CREAR_PERIODO'
  | 'EDITAR_CONFIGURACION'
  | 'EDITAR_ROLES'
  | 'EDITAR_TRAMOS'
  | 'EDITAR_PARTICIPANTE'
  | 'CALCULAR'
  | 'CAMBIAR_ESTADO';

/** Nivel de la escala: aplica desde que el cumplimiento llega a porcentajeDesde. El "hasta" es el desde del siguiente. */
export interface EscalaComision {
  id?: number;
  rol: RolComision;
  porcentajeDesde: number;
  montoComision: number;
}

/** Meta de cantidad del asesor. META = llegar al 100 % de su meta individual (sin cantidad). */
export type TipoMetaCantidad = 'GESTIONES' | 'PDP' | 'PAGOS' | 'META';

/** cantidadDia: por día hábil; la meta = cantidadDia × días hábiles que trabaja el asesor */
export interface MetaCantidad {
  tipo: TipoMetaCantidad;
  cantidadDia: number | null;
  monto: number;
}

/**
 * LTD: PDP con campo_monto_origen en origenes y todas sus cuotas pagadas; cada nivel paga su monto por cada LTD de
 * su tramo. PKM: clientes con la columna PKM. SOBRE: sobrecumplimiento en soles.
 * SIP (REQ-092): lo paga el cliente SIP si la subcartera no llega al 100 % de la Meta SIP; niveles = tabla de SIP
 * (desde % de alcance → bono en soles).
 */
export type TipoBono = 'LTD' | 'PKM' | 'SOBRE' | 'SIP';

/** Reparto del Bono SIP: un % para asesores y otro para el supervisor, o un % por persona */
export type RepartoSip = 'GRUPO' | 'PERSONA';

/** EFECTIVO o TARJETA_ALIMENTOS (por defecto todos los bonos van en tarjeta de alimentos, REQ-092) */
export type FormaPagoBono = 'EFECTIVO' | 'TARJETA_ALIMENTOS';

/** LTD y PKM: POR_CADA = cantidad × monto del nivel más alto; FIJO = el monto del nivel */
export type ModoPagoBono = 'POR_CADA' | 'FIJO';

/** Bono SIP por grupo: la parte de los asesores en partes iguales o según su avance de la meta individual */
export type RepartoAsesoresSip = 'IGUALES' | 'AVANCE';

/** Nivel de un bono: desde (cantidad o soles) → monto; montoSegundo = 2° puesto */
export interface NivelBono {
  desde: number;
  monto: number;
  montoSegundo: number | null;
}

export interface BonoPeriodo {
  id?: number | null;
  tipo: TipoBono;
  /** null en el Bono SIP: es de asesores y supervisor */
  aplica: RolComision | null;
  activo: boolean;
  /** Solo LTD */
  origenes: string[];
  /** SOBRE de asesor: compara el total de la subcartera en vez de su logrado */
  baseTotal: boolean;
  /** SOBRE de asesor: solo cobran el 1° y el 2° */
  porPuesto: boolean;
  /** SOBRE de asesor contra su logrado: solo paga si la subcartera llega al 100 % de la meta del mes */
  requiereMetaSubcartera: boolean;
  /** SOBRE de asesor contra su logrado: solo cobra quien llega a este % de su meta individual; null = no se exige (INC-010) */
  porcentajeMetaIndividual?: number | null;
  /** Asesores que no lo reciben (en el SIP, solo con el reparto por grupo) */
  excluidos: number[];
  niveles: NivelBono[];
  /** Solo SIP */
  reparto?: RepartoSip | null;
  /** Solo SIP por grupo: % del bono para los asesores y para el supervisor */
  porcentajeAsesores?: number | null;
  porcentajeSupervisor?: number | null;
  /** Solo SIP por persona: % de cada participante; quien no está recibe 0 % */
  porcentajes?: { idUsuario: number; porcentaje: number }[] | null;
  /** Solo SIP por grupo; null = IGUALES. El mínimo de la meta individual va en porcentajeMetaIndividual */
  repartoAsesores?: RepartoAsesoresSip | null;
  /** Solo LTD y PKM; null = POR_CADA asesor, FIJO supervisor */
  modoPago?: ModoPagoBono | null;
  /** null = TARJETA_ALIMENTOS */
  formaPago?: FormaPagoBono | null;
}

/** Una línea de lo que cobra */
export interface LineaDesglose {
  tipo: 'NIVEL' | 'LOGRO' | 'META' | 'BONO';
  nombre: string;
  detalle: string;
  cumple: boolean;
  monto: number;
  /** Solo en las líneas BONO */
  formaPago?: FormaPagoBono | null;
}

/** Candidato a asesor: el personal con la subcartera asignada en el mes (como suya o como otra cartera) */
export interface CandidatoAsesor {
  idUsuario: number;
  nombre: string | null;
  /** Tramo Propio: la otra cartera en la que también es asesor este mes (se puede elegir igual); null si no */
  participaEn: string | null;
  /** Sus fechas en la subcartera dentro del mes según Personal (yyyy-mm-dd); null = desde el día 1 / hasta fin de mes */
  fechaDesde: string | null;
  fechaHasta: string | null;
  /** Está por la otra cartera asignada en Personal, no porque sea su subcartera */
  otraCartera: boolean;
}

/** Candidato a supervisor */
export interface SupervisorCashi {
  idUsuario: number;
  nombre: string | null;
  nombreRol: string;
}

export interface PeriodoComision {
  id: number;
  idSubcartera: number;
  nombreSubcartera: string;
  anio: number;
  mes: number;
  grupo: GrupoComision;
  tipoMetrica: TipoMetrica;
  /** Meta INTERNA del reporte de producción */
  metaGrupal: number;
  /** Meta del mes ajustada solo para comisiones; null = la INTERNA. En Tramo Propio, la meta de la cartera escrita a mano */
  metaAjustada: number | null;
  /** La que se usa en el cálculo */
  metaDelMes: number;
  /** Entre cuánto se divide la meta del mes para la meta individual de los asesores (admite decimales) */
  divisorMeta: number | null;
  estado: EstadoPeriodo;
  cerradoPorNombre?: string | null;
  fechaCierre?: string | null;
  /** Último recálculo (el cálculo es manual); null = todavía no se recalcula */
  fechaCalculo?: string | null;
  recalculadoPorNombre?: string | null;
  /** Última fecha banco con pagos en el último recálculo */
  pagosHasta?: string | null;
  /** Se guardó configuración, bonos o participantes después del último recálculo */
  cambiosPendientes: boolean;
  /** Pagos conciliados del mes aprobados después del último recálculo */
  pagosNuevos: number;
  /** Cuándo se subió el consolidado mensual del banco del mes; null = todavía no se sube */
  consolidadoFechaCarga?: string | null;
  /** El último recálculo revisó el cuadre con ese consolidado */
  consolidadoAplicado?: boolean;
  /** Días hábiles del mes (lunes a viernes, sin feriados) */
  diasHabiles: number;
  totalComisiones: number;
  escalas: EscalaComision[];
  /** Los niveles alcanzados de la escala del asesor se suman */
  escalaAcumulativa: boolean;
  metasCantidad: MetaCantidad[];
  bonos: BonoPeriodo[];
  totalBonos: number;
  /** Meta SIP del mes (en vivo si está abierto); null = no hay, sin Bono SIP o Tramo Propio */
  metaSip?: number | null;
  /** Total de la subcartera del último recálculo (con el que se comparan el SIP y el sobrecumplimiento) */
  totalSubcartera?: number | null;
}

export interface ParticipanteComision {
  /** null en la simulación */
  idResultado: number | null;
  idUsuario: number;
  nombre: string;
  rol: RolComision;
  metaIndividual: number | null;
  /** Meta propia (excepción); null = meta del mes ÷ divisor del período */
  metaManual: number | null;
  /** Desde cuándo está en la cartera (yyyy-mm-dd); null = desde el día 1 */
  fechaIngreso: string | null;
  /** Hasta cuándo está en la cartera (yyyy-mm-dd); null = hasta fin de mes */
  fechaHasta?: string | null;
  /** Días hábiles en la cartera en el mes */
  diasHabiles: number | null;
  /** false = entró después del último recálculo */
  calculado: boolean;
  logrado: number;
  /** Redondeado, solo para mostrar */
  porcentajeCumplimiento: number | null;
  /** porcentajeDesde del nivel alcanzado; null si no alcanzó ninguno */
  porcentajeTramo: number | null;
  /** Escala (o logros) + metas de cantidad */
  montoComision: number;
  /** Aparte de la comisión */
  montoBonos: number;
  /** Cómo se arma lo que cobra */
  desglose: LineaDesglose[];
}

/** Cruce de LTD y PKM (REQ-092) */
export type TipoCasoCruce = 'LTD' | 'PKM';
export type EstadoCasoCruce = 'POR_REVISAR' | 'CORRESPONDE' | 'NO_CORRESPONDE' | 'DUPLICADO';

export interface CasoCruce {
  id: number;
  tipo: TipoCasoCruce;
  idUsuario: number;
  nombreAsesor: string | null;
  documentoCliente: string;
  nombreCliente: string | null;
  /** yyyy-mm-dd */
  fechaPago: string | null;
  montoPago: number | null;
  concepto: string | null;
  canalPago: string | null;
  estado: EstadoCasoCruce;
  motivo: string | null;
  /** Solo NO_CORRESPONDE: igual se factura al banco */
  seFactura: boolean | null;
  manual: boolean;
  /** Aviso de Cashi: «Aparece 2 veces», «Cashi ya no lo encuentra en el mes» */
  nota: string | null;
  revisadoPor: string | null;
  fechaRevision: string | null;
}

/** Bono adicional del período (REQ-092): extra con persona, monto, motivo y forma de pago */
export interface BonoAdicional {
  id: number;
  idUsuario: number;
  nombreParticipante: string | null;
  monto: number;
  motivo: string;
  formaPago: 'EFECTIVO' | 'TARJETA_ALIMENTOS';
  creadoPor: string | null;
  fechaCreacion: string | null;
}

export interface NuevoBonoAdicional {
  idUsuario: number;
  monto: number;
  motivo: string;
  formaPago: 'EFECTIVO' | 'TARJETA_ALIMENTOS';
}

export interface CruceComision {
  periodoId: number;
  estado: 'EN_REVISION' | 'APROBADO';
  aprobadoPor: string | null;
  fechaAprobacion: string | null;
  /** Período abierto y cruce sin aprobar */
  editable: boolean;
  casos: CasoCruce[];
}

export interface RevisionCasoCruce {
  estado: EstadoCasoCruce;
  motivo: string | null;
  seFactura: boolean;
}

export interface NuevoCasoCruce {
  tipo: TipoCasoCruce;
  idUsuario: number | null;
  documentoCliente: string;
  nombreCliente: string | null;
  fechaPago: string | null;
  montoPago: number | null;
  concepto: string | null;
  canalPago: string | null;
  motivo: string;
}

export interface ReportePeriodo {
  periodo: PeriodoComision;
  participantes: ParticipanteComision[];
  totalComisiones: number;
  totalBonos: number;
  /** Avisos del cálculo que acaba de hacerse (vacío en las consultas) */
  advertencias: string[];
}

/** Lo que se ve al elegir subcartera y mes */
export interface VistaPeriodo {
  idTenant: number;
  idCartera: number;
  idSubcartera: number;
  nombreSubcartera: string | null;
  anio: number;
  mes: number;
  grupo: GrupoComision;
  futuro: boolean;
  /** null = el mes no está configurado */
  reporte: ReportePeriodo | null;
  pagos: {
    cantidad: number;
    total: number;
    primeraFechaBanco: string | null;
    /** Hasta qué día llegaron pagos del banco */
    ultimaFechaBanco: string | null;
  };
  /** Meta INTERNA del reporte de producción; null si no está registrada. En Tramo Propio es la de toda la subcartera */
  metaInterna: number | null;
  /** Días hábiles del mes para la subcartera */
  diasHabiles: number;
  /** Feriados del mes que caen de lunes a viernes (yyyy-mm-dd) */
  feriados: string[];
  /** Se puede medir por contención (su tabla trae la fecha de contención). Sin el dato, se decide por nombre */
  admiteContencion?: boolean;
  /** Admite el Bono por PKM (su tabla marca a los clientes PKM: Tramo 3). Sin el dato, se asume que sí */
  admitePkm?: boolean;
}

/** Lo que el sustento usa de la vista: el mes y hasta qué día entran los pagos */
export interface VistaSustento {
  anio: number;
  mes: number;
  pagos: { ultimaFechaBanco: string | null };
}

/** Mis comisiones: un período recalculado en el que participa el usuario de la sesión */
export interface MiPeriodoComision {
  idPeriodo: number;
  anio: number;
  mes: number;
  idSubcartera: number;
  nombreSubcartera: string;
  grupo: GrupoComision;
  estado: EstadoPeriodo;
  rol: RolComision;
  montoComision: number;
  montoBonos: number;
}

/** Un mes del selector de período */
export interface MesPeriodo {
  anio: number;
  mes: number;
  idPeriodo: number | null;
  estado: EstadoPeriodo | null;
  totalComisiones: number | null;
  pagos: number;
  futuro: boolean;
}

export interface AsesorConfig {
  idUsuario: number;
  metaManual: number | null;
  /** Desde cuándo está en la cartera; null = desde el día 1 */
  fechaIngreso: string | null;
  /** Hasta cuándo está en la cartera; null = hasta fin de mes */
  fechaHasta: string | null;
}

/** Configuración de un mes (guardar o simular) */
export interface ConfiguracionPeriodo {
  idSubcartera: number;
  anio: number;
  mes: number;
  grupo: GrupoComision;
  tipoMetrica: TipoMetrica;
  asesores: AsesorConfig[];
  idSupervisor: number | null;
  /** En Tramo Propio es obligatoria: la meta de la cartera, escrita a mano */
  metaAjustada: number | null;
  /** Entre cuánto se divide la meta del mes para la meta individual de los asesores */
  divisorMeta: number;
  escalas: EscalaComision[];
  escalaAcumulativa: boolean;
  metasCantidad: MetaCantidad[];
  /** null = no se tocan los bonos del período */
  bonos: BonoPeriodo[] | null;
}

/** Asesor que ingresa a mitad de mes: su meta sale de los días hábiles que trabaja */
export interface AgregarParticipanteRequest {
  idUsuario: number;
  /** yyyy-mm-dd, dentro del mes del período */
  fechaIngreso: string;
  /** Último día en la cartera; null = hasta fin de mes */
  fechaHasta?: string | null;
}

/** Cliente CONTENIDO de la tabla del mes: sustento del logrado del supervisor en contención */
export interface ClienteContenido {
  documentoCliente: string;
  nombreCliente: string | null;
  /** Celular de la tabla del mes, para filtrar el sustento */
  celularCliente: string | null;
  capitalAsignado: number | null;
  /** null = ya venía contenido */
  fechaContencion: string | null;
}

/**
 * Fila de comision_detalle: un pago que suma a un asesor y cómo va el asesor hasta ese pago.
 * RECAUDO llena recaudo y recaudoAcumulado. CONTENCION: recaudo = lo pagado (no suma); recaudoContenido =
 * el capital asignado que suma este pago (el del cliente en su primer pago del mes, 0 en los siguientes).
 */
export interface DetalleComision {
  idResultado: number;
  conciliacionId: number;
  idTenant: number;
  idCartera: number;
  idSubcartera: number;
  nombreSubcartera: string | null;
  idUsuario: number;
  nombreAsesor: string | null;
  documentoCliente: string | null;
  nombreCliente: string | null;
  /** Celular de la tabla del mes, para filtrar el sustento */
  celularCliente?: string | null;
  idGestion: number;
  /** Origen de la PDP (registros_gestion.campo_monto_origen) */
  origenPdp: string | null;
  /** registros_gestion.monto_promesa */
  montoPromesa: number | null;
  /** registros_gestion.monto_base: valor del origen al registrar la PDP */
  montoBase: number | null;
  /** Solo contención: día en que el cliente pasó a CONTENIDO */
  fechaContencion: string | null;
  /** Solo contención: baja 30 con la que se comparó la PDP y de dónde salió */
  baja30: number | null;
  baja30Fuente: string | null;
  fechaGestion: string;
  numeroCuota: number;
  fechaVencimientoCuota: string;
  /** Último pago que informa el banco o Financiera OH: decide el mes y el orden */
  fechaBanco: string;
  banco: string | null;
  numeroOperacion: string | null;
  /** Solo BCP; el archivo de Financiera OH no trae hora */
  horaBanco: string | null;
  fechaAprobacionConciliacion: string;
  recaudo: number | null;
  recaudoContenido: number | null;
  recaudoAcumulado: number | null;
  recaudoContenidoAcumulado: number | null;
  metaAsesor: number | null;
  porcentajeAcumulado: number | null;
  comisionAlcanzada: number;
  /** Categoría del pago del banco; PARCIAL_EN_ESPERA suma y se muestra como observación */
  categoriaPago?: string | null;
}

/** Por qué un pago no suma. Los de contención cuentan igual para la meta de pagos del asesor. */
export type MotivoExclusion =
  | 'PAGO_SISTEMA'
  | 'GESTION_ANULADA'
  | 'NO_CUADRA'
  | 'SUPERVISOR_NO_ASIGNA'
  | 'USUARIO_EXCLUIDO'
  | 'AGENTE_NO_PARTICIPANTE'
  | 'PARTICIPANTE_QUITADO'
  | 'NO_CONTENIDO'
  | 'YA_CONTENIDO'
  | 'PDP_DESPUES_CONTENCION'
  | 'SIN_BAJA30'
  | 'PDP_MENOR_BAJA30'
  | 'CLIENTE_OTRA_CARTERA'
  | 'CLIENTE_DOS_CARTERAS'
  | 'CLIENTE_SIN_CARTERA';

/** Un pago conciliado del período (comision_resultado_pago), sume o no */
export interface PagoSustento {
  conciliacionId: number;
  fechaBanco: string;
  banco: string | null;
  numeroOperacion: string | null;
  documentoCliente: string | null;
  nombreCliente: string | null;
  /** Celular de la tabla del mes, para filtrar el sustento */
  celularCliente?: string | null;
  idGestion: number;
  idAgenteGestion: number;
  nombreAgenteGestion: string | null;
  montoAplicado: number;
  contencion: string | null;
  capitalAsignado: number | null;
  origenPdp: string | null;
  fechaGestion: string | null;
  montoPromesa: number | null;
  montoBase: number | null;
  fechaContencion: string | null;
  baja30: number | null;
  baja30Fuente: string | null;
  /** null = suma */
  motivoExclusion: MotivoExclusion | null;
  /** Categoría del pago del banco; PARCIAL_EN_ESPERA suma y se muestra como observación */
  categoriaPago?: string | null;
  /** Cómo salió el cliente en el cuadre contra el consolidado; null = el mes no tenía consolidado */
  resultadoCuadre?: string | null;
  /** Solo Tramo Propio: cartera del cliente según su periodo de compra; null = de ninguna */
  cartera?: GrupoComision | null;
}

export interface AuditoriaComision {
  id: number;
  metaId: number;
  accion: AccionAuditoria;
  estadoAnterior: EstadoPeriodo | null;
  estadoNuevo: EstadoPeriodo | null;
  detalle: string | null;
  idUsuario: number;
  nombreCompleto: string | null;
  fecha: string;
}
