// REQ-054 Fluctuación de cartera: lo que devuelve /api/dashboard/fluctuacion-cartera.

export type ModoFluctuacion = 'MES' | 'DIA';

export interface SubcarteraFluctuacion {
  idInquilino: number;
  inquilino: string;
  idCartera: number;
  cartera: string;
  idSubcartera: number;
  subcartera: string;
}

/** Un corte: un mes (clave AAAA-MM) o un día de carga (clave AAAA-MM-DD). */
export interface PeriodoFluctuacion {
  clave: string;
  etiqueta: string;
  etiquetaCorta: string;
  fecha: string;
}

export interface Indicadores {
  clientes: number;
  cj: number;
  capital: number;
  score: number | null;
}

export type GrupoFluctuacion = Indicadores;

export interface PuntoSerie {
  clave: string;
  etiqueta: string;
  score: number | null;
  cj: number;
  capital: number;
}

export interface FilaRiesgo {
  codigo: string;
  nombre: string;
  regla: string;
  peso: number;
  porcentajeAnterior: number | null;
  porcentajeActual: number | null;
  puntosAnterior: number | null;
  puntosActual: number | null;
}

export interface FilaOportunidad {
  tipificacion: string;
  base: string;
  clientesMantienen: number;
  capitalMantienen: number;
  clientesSalieron: number;
  capitalSalieron: number;
}

export interface GestionResumen {
  tipificacion: string | null;
  montoPromesa: number | null;
  estadoPago: string | null;
  fecha: string | null;
  deOtroCj: boolean;
}

export interface FilaAlerta {
  documento: string;
  cj: string;
  producto: string | null;
  capital: number;
  mejorEstado: string | null;
  ultimaGestion: GestionResumen | null;
  fechaSalida: string | null;
}

export interface AlertaFluctuacion {
  clientesSalieron: number;
  cjSalieron: number;
  capitalSalieron: number;
  filas: FilaAlerta[];
}

/** CJ asignado que llega sin óptimo de cancelación y lo tuvo en una carga anterior. */
export interface FilaOptimoRetirado {
  documento: string | null;
  cj: string;
  capital: number;
  optimoAnterior: number;
  ultimaConOptimo: string;
  sinOptimoDesde: string;
}

export type Asignacion = 'ASIGNADO' | 'MANTIENE' | 'ENTRO' | 'SALIO';

export interface FilaDetalle {
  documento: string | null;
  cj: string;
  producto: string | null;
  capital: number;
  asignacion: Asignacion;
  fechaMovimiento: string | null;
  score: number | null;
  riesgos: string[] | null;
  prioridad: number | null;
  fechaCastigo: string | null;
  mejorEstado: string | null;
  ultimaGestion: GestionResumen | null;
  conOportunidadOPromesa: boolean;
  /** Niveles de la gestión que define mejorEstado; solo salen en el Excel. */
  tipificacionNivel1: string | null;
  tipificacionNivel2: string | null;
}

/** REQ-2026-0047: totales de nuevos o de los que se repiten. Los % van como en el archivo (0.29 es 29%). */
export interface ResumenDescuento {
  clientes: number;
  cj: number;
  capital: number;
  pctAnterior: number | null;
  pctActual: number | null;
}

export type CambioDescuento = 'SUBIO' | 'BAJO' | 'IGUAL';

export interface FilaDescuento {
  documento: string | null;
  cj: string;
  producto: string | null;
  capital: number;
  grupo: 'NUEVO' | 'REPITE';
  /** Fecha en que entró; solo en los nuevos. */
  ingreso: string | null;
  pctAnterior: number | null;
  pctActual: number | null;
  /** Null en los nuevos y en los que no traen uno de los dos %. */
  cambio: CambioDescuento | null;
}

/** REQ-2026-0047: clientes nuevos y % de descuento contra el cierre del mes anterior al corte. */
export interface DescuentosFluctuacion {
  mesAnterior: PeriodoFluctuacion;
  /** False si la subcartera no enlaza el % de descuento en Config. Cabeceras. */
  conPorcentaje: boolean;
  nuevos: ResumenDescuento;
  repiten: ResumenDescuento;
  subio: number;
  bajo: number;
  igual: number;
  filas: FilaDescuento[];
}

export interface DashboardFluctuacion {
  subcartera: SubcarteraFluctuacion;
  corte: PeriodoFluctuacion;
  anterior: PeriodoFluctuacion | null;
  actual: Indicadores;
  previo: Indicadores | null;
  serie: PuntoSerie[];
  riesgos: FilaRiesgo[];
  salieron: GrupoFluctuacion;
  mantienenAntes: GrupoFluctuacion;
  mantienen: GrupoFluctuacion;
  entraron: GrupoFluctuacion;
  oportunidades: FilaOportunidad[];
  alerta: AlertaFluctuacion;
  /** Null si la subcartera no tiene óptimo de cancelación. */
  optimoRetirado: FilaOptimoRetirado[] | null;
  detalle: FilaDetalle[];
  cjSinDatos: number;
  desdeGestiones: string;
  /** Null si no hay foto del mes anterior al corte con CJ asignados. */
  descuentos: DescuentosFluctuacion | null;
}
