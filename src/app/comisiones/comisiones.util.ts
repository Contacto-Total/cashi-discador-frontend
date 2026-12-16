import { Signal, computed, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { saveAs } from 'file-saver';
import {
  AccionAuditoria,
  BonoPeriodo,
  ClienteContenido,
  DetalleComision,
  EscalaComision,
  EstadoPeriodo,
  FormaPagoBono,
  GrupoComision,
  LineaDesglose,
  MetaCantidad,
  ModoPagoBono,
  MotivoExclusion,
  PagoSustento,
  ParticipanteComision,
  RolComision,
  TipoBono,
  TipoMetaCantidad,
  TipoMetrica,
  VistaPeriodo
} from './models/comision.model';

export const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

export function nombreMes(mes: number): string {
  return MESES[mes - 1] ?? '';
}

/** Periodo como lo escribe administración: 2026-09 */
export function codigoPeriodo(anio: number, mes: number): string {
  return `${anio}-${String(mes).padStart(2, '0')}`;
}

/**
 * Porcentaje cortado a 2 decimales para mostrarlo: 49.996 se ve 49.99, nunca 50.00. El nivel se decide con
 * el valor exacto, así que un porcentaje en pantalla igual al de un nivel siempre lo alcanzó.
 */
export function truncar2(valor: number | null | undefined): number {
  return valor == null ? 0 : Math.trunc(valor * 100 + (valor >= 0 ? 1e-9 : -1e-9)) / 100;
}

/** dd/mm de una fecha ISO (yyyy-mm-dd) */
/**
 * REQ-082: «Del 02/11 al 13/11» para un asesor que no está todo el mes en la cartera; null si está todo el mes.
 * desde null = día 1, hasta null = fin de mes.
 */
export function fechasEnCartera(desde: string | null | undefined, hasta: string | null | undefined, anio: number, mes: number): string | null {
  if (!desde && !hasta) {
    return null;
  }
  const mm = String(mes).padStart(2, '0');
  return `Del ${diaMes(desde ?? `${anio}-${mm}-01`)} al ${diaMes(hasta ?? `${anio}-${mm}-${new Date(anio, mes, 0).getDate()}`)}`;
}

export function diaMes(fechaIso: string | null | undefined): string {
  if (!fechaIso) {
    return '';
  }
  const [, m, d] = fechaIso.slice(0, 10).split('-');
  return `${d}/${m}`;
}

/** Cómo se ve un mes en pantalla: abierto, cerrado, sin configurar o sin pagos */
export type EstadoVista = 'ABIERTO' | 'CERRADO' | 'SIN_CONFIG' | 'SIN_PAGOS';

export const ESTADO_VISTA_INFO: Record<EstadoVista, { etiqueta: string; clase: string; punto: string }> = {
  ABIERTO: { etiqueta: 'Abierto', clase: 'cmx-st-abierto', punto: 'is-ab' },
  CERRADO: { etiqueta: 'Cerrado', clase: 'cmx-st-cerrado', punto: 'is-ce' },
  SIN_CONFIG: { etiqueta: 'Sin configurar', clase: 'cmx-st-sinconfig', punto: 'is-no' },
  SIN_PAGOS: { etiqueta: 'Sin pagos', clase: 'cmx-st-sinpagos', punto: 'is-no' }
};

export function estadoVista(estado: EstadoPeriodo | null | undefined, pagos: number): EstadoVista {
  if (estado === 'CERRADO') {
    return 'CERRADO';
  }
  if (estado === 'EN_CURSO') {
    return 'ABIERTO';
  }
  return pagos > 0 ? 'SIN_CONFIG' : 'SIN_PAGOS';
}

export function estadoDeVista(vista: VistaPeriodo): EstadoVista {
  return estadoVista(vista.reporte?.periodo.estado, vista.pagos.cantidad);
}

export const METRICA_INFO: Record<TipoMetrica, { etiqueta: string; logrado: string; acumulado: string; descripcion: string; ejemplos: string[] }> = {
  RECAUDO: {
    etiqueta: 'Recaudo',
    logrado: 'Recaudo',
    acumulado: 'Recaudo acumulado',
    descripcion: 'Cuenta lo que paga el cliente.',
    ejemplos: ['Debe S/ 8,000 y paga S/ 450 → suma S/ 450']
  },
  CONTENCION: {
    etiqueta: 'Contención',
    logrado: 'Contención',
    acumulado: 'Contención acumulada',
    descripcion: 'Cuenta toda la deuda, si el cliente paga su baja 30 (lo mínimo para no empeorar de tramo).',
    ejemplos: ['Debe S/ 8,000 y paga su baja 30 (S/ 450) → suma S/ 8,000', 'Paga menos de S/ 450 → suma S/ 0']
  }
};

/** Por qué un pago no suma, como se muestra */
export const MOTIVO_INFO: Record<MotivoExclusion, string> = {
  PAGO_SISTEMA: 'Pago sin gestión (lo registró el supervisor)',
  GESTION_ANULADA: 'Gestión anulada',
  NO_CUADRA: 'El pago no cuadra con el reporte mensual del banco',
  SUPERVISOR_NO_ASIGNA: 'El supervisor no se lo asignó al asesor',
  USUARIO_EXCLUIDO: 'Persona excluida del cálculo',
  AGENTE_NO_PARTICIPANTE: 'Lo gestionó alguien que no participa este mes',
  PARTICIPANTE_QUITADO: 'Persona quitada del periodo',
  NO_CONTENIDO: 'El banco no lo marcó como contenido',
  YA_CONTENIDO: 'Ya estaba contenido desde antes',
  PDP_DESPUES_CONTENCION: 'La promesa se hizo después de que se contuvo',
  SIN_BAJA30: 'El banco no envió su baja 30',
  PDP_MENOR_BAJA30: 'La promesa fue menor a su baja 30',
  CLIENTE_OTRA_CARTERA: 'Cliente de la otra cartera',
  CLIENTE_DOS_CARTERAS: 'Tiene deudas en las dos carteras',
  CLIENTE_SIN_CARTERA: 'No se sabe a qué cartera pertenece (sin periodo de compra)'
};

/** Por qué un cliente no cuadra contra el consolidado mensual del banco (ver BcpConsolidadoService) */
export const CUADRE_INFO: Record<string, string> = {
  FALTA_EN_SISTEMA: 'Falta en sistema: el banco reporta más de lo que llegó en los archivos diarios',
  SOBRA_EN_SISTEMA: 'Sobra en sistema: llegó más de lo que reporta el banco',
  PENDIENTE_CONCILIAR: 'Pendiente de conciliar: llegó todo, pero una parte aún no se aplica a una cuota',
  NO_EN_CONSOLIDADO: 'No está en el consolidado: el banco no reporta pagos de este cliente'
};

/** Categoría del banco de un pago que llegó incompleto: suma, con observación */
export const PARCIAL_EN_ESPERA = 'PARCIAL_EN_ESPERA';

/** Cartera de Tramo Propio como se muestra; vacío en GENERAL */
export const GRUPO_INFO: Record<GrupoComision, string> = {
  GENERAL: '',
  ANTIGUA: 'CP Antigua',
  NUEVA: 'CP Nueva'
};

/** "TRAMO PROPIO · CP Antigua", o solo el nombre de la subcartera */
export function nombreConGrupo(nombreSubcartera: string, grupo: GrupoComision | null | undefined): string {
  return grupo && grupo !== 'GENERAL' ? `${nombreSubcartera} · ${GRUPO_INFO[grupo]}` : nombreSubcartera;
}

export const ACCION_INFO: Record<AccionAuditoria, string> = {
  CREAR_PERIODO: 'Configuró el período',
  EDITAR_CONFIGURACION: 'Cambió la configuración',
  EDITAR_ROLES: 'Cambió los roles',
  EDITAR_TRAMOS: 'Cambió la escala',
  EDITAR_PARTICIPANTE: 'Agregó un participante',
  CALCULAR: 'Recalculó',
  CAMBIAR_ESTADO: 'Cambió el estado'
};

/**
 * Días hábiles del mes desde un día (inclusive): lunes a viernes, sin feriados (yyyy-mm-dd).
 * Es la misma regla del backend.
 */
export function diasHabilesDesde(anio: number, mes: number, desdeDia: number, feriados: string[]): number {
  return diasHabilesEntre(anio, mes, desdeDia, null, feriados);
}

/** Días hábiles del mes entre dos días (inclusive), lunes a viernes sin feriados; hastaDia null = fin de mes */
export function diasHabilesEntre(anio: number, mes: number, desdeDia: number, hastaDia: number | null, feriados: string[]): number {
  const fin = Math.min(hastaDia ?? 31, new Date(anio, mes, 0).getDate());
  const fuera = new Set(feriados.map(f => f.slice(0, 10)));
  let dias = 0;
  for (let d = Math.max(desdeDia, 1); d <= fin; d++) {
    const w = new Date(anio, mes - 1, d).getDay();
    const iso = `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (w !== 0 && w !== 6 && !fuera.has(iso)) {
      dias++;
    }
  }
  return dias;
}

export const ROL_INFO: Record<RolComision, string> = {
  ASESOR: 'Asesor',
  SUPERVISOR: 'Supervisor'
};

/** Niveles de un rol ordenados por porcentajeDesde */
export function tramosDe(escalas: EscalaComision[], rol: RolComision): EscalaComision[] {
  return escalas
    .filter(e => e.rol === rol)
    .sort((a, b) => a.porcentajeDesde - b.porcentajeDesde);
}

/**
 * Nivel alcanzado con la comparación del backend: logrado × 100 ≥ desde × base.
 * tramos ordenados ascendente.
 */
export function tramoAlcanzado(tramos: EscalaComision[], logrado: number, base: number): EscalaComision | null {
  let alcanzado: EscalaComision | null = null;
  for (const t of tramos) {
    if (logrado * 100 >= t.porcentajeDesde * base) {
      alcanzado = t;
    }
  }
  return alcanzado;
}

export interface SegmentoBarra {
  ancho: number;
  nivel: number;
  titulo: string;
}

export interface Barra {
  segmentos: SegmentoBarra[];
  marcador: number;
}

/**
 * Barra de la escala: un segmento por nivel (el primero, "sin comisión", si la escala no empieza en 0)
 * y un marcador en el cumplimiento. La barra llega hasta el último nivel + 30 puntos.
 */
export function construirBarra(tramos: EscalaComision[], porcentaje: number | null): Barra {
  const ultimo = tramos.length ? tramos[tramos.length - 1].porcentajeDesde : 100;
  const escala = Math.max(ultimo + 30, 120);
  const cortes: { desde: number; monto: number | null }[] = [];
  if (!tramos.length || tramos[0].porcentajeDesde > 0) {
    cortes.push({ desde: 0, monto: null });
  }
  tramos.forEach(t => cortes.push({ desde: t.porcentajeDesde, monto: t.montoComision }));

  const conBase = cortes[0].monto == null ? 0 : 1;
  const segmentos = cortes.map((c, i) => {
    const hasta = i + 1 < cortes.length ? cortes[i + 1].desde : escala;
    return {
      ancho: Math.max(((hasta - c.desde) / escala) * 100, 0),
      nivel: c.monto == null || c.monto === 0 ? 0 : Math.min(i + conBase, 7),
      titulo: c.monto == null
        ? `0 – ${hasta} %: sin comisión`
        : `${c.desde} %${i + 1 < cortes.length ? ' – ' + hasta + ' %' : ' a más'}: S/ ${c.monto}`
    };
  });
  const pct = porcentaje ?? 0;
  return {
    segmentos,
    marcador: Math.min(pct, escala - 0.5) / escala * 100
  };
}

export interface SiguienteTramo {
  desde: number;
  monto: number;
  falta: number;
}

/**
 * Cuánto le falta para el siguiente nivel (con monto). null si ya está en el más alto.
 * base = meta del participante (su meta individual, o la meta del mes para el supervisor).
 */
export function siguienteTramo(
  tramos: EscalaComision[],
  tramoActual: number | null,
  logrado: number,
  base: number | null
): SiguienteTramo | null {
  if (base == null) {
    return null;
  }
  const siguiente = tramos.find(t => (tramoActual == null || t.porcentajeDesde > tramoActual) && t.montoComision > 0);
  if (!siguiente) {
    return null;
  }
  const falta = (siguiente.porcentajeDesde / 100) * base - logrado;
  return falta > 0 ? { desde: siguiente.porcentajeDesde, monto: siguiente.montoComision, falta } : null;
}

// ==================== METAS DE CANTIDAD Y BONOS ====================

export const TIPOS_META: { tipo: TipoMetaCantidad; nombre: string; descripcion: string; unidad: string }[] = [
  { tipo: 'GESTIONES', nombre: 'Meta de gestiones', descripcion: 'Llamadas o contactos que registró en el mes', unidad: 'gest.' },
  { tipo: 'PDP', nombre: 'Meta de PDP', descripcion: 'Promesas de pago que realizó en el mes', unidad: 'PDP' },
  { tipo: 'PAGOS', nombre: 'Meta de pagos', descripcion: 'Pagos de sus clientes que se confirmaron en el mes', unidad: 'pagos' },
  { tipo: 'META', nombre: 'Meta de %MET%', descripcion: 'Llegar al 100 % de su meta individual', unidad: '' }
];

export const TIPOS_BONO: Record<TipoBono, string> = {
  LTD: 'Bono por LTD',
  PKM: 'Bono por PKM',
  SOBRE: 'Bono por sobrecumplimiento',
  SIP: 'Bono SIP'
};

/** Qué es cada bono, en una línea */
export const DESCRIPCION_BONO: Record<TipoBono, string> = {
  LTD: 'Premio según cuántas LTD del mes corresponden (se revisan en Cruce).',
  PKM: 'Premio según cuántos PKM del mes corresponden (se revisan en Cruce).',
  SOBRE: 'Premio por pasar la meta interna: paga según lo logrado en soles.',
  SIP: 'Premio del banco si el equipo llega a la Meta SIP; se reparte entre todos.'
};


/** Cómo se paga el bono: lo configurado o, por defecto, tarjeta de alimentos (REQ-092) */
export function formaPagoBono(b: Pick<BonoPeriodo, 'formaPago'>): FormaPagoBono {
  return b.formaPago ?? 'TARJETA_ALIMENTOS';
}

export const FORMAS_PAGO: Record<FormaPagoBono, string> = {
  TARJETA_ALIMENTOS: 'Tarjeta de alimentos',
  EFECTIVO: 'Efectivo'
};

/** LTD y PKM: por cada uno (asesor) o monto fijo (supervisor) si no está configurado (REQ-092) */
export function modoPagoBono(b: Pick<BonoPeriodo, 'modoPago' | 'aplica'>): ModoPagoBono {
  return b.modoPago ?? (b.aplica === 'SUPERVISOR' ? 'FIJO' : 'POR_CADA');
}

/** Bono SIP: mínimo de su meta individual que se propone para recibir la parte de los asesores */
export const MINIMO_SIP = 70;

/** Tabla de SIP de julio 2026 (alcance de la Meta SIP → bono) */
export const TABLA_SIP_JUL26 = [{ desde: 80, monto: 700 }, { desde: 85, monto: 1200 }, { desde: 90, monto: 1800 }];

/** Valores de campo_monto_origen que cuentan como LTD */
export const ORIGENES_LTD = ['ltd', 'ltd_especial_feria', 'ltd_plus', 'ltd_especial'];

/** Nombre legible de una oferta de la cartera (ltd_especial_feria → LTD especial feria) */
export function nombreOferta(origen: string | null | undefined): string {
  const nombres: Record<string, string> = {
    ltd: 'LTD', ltd_especial: 'LTD especial', ltd_plus: 'LTD plus', ltd_especial_feria: 'LTD especial feria',
    baja30: 'Baja 30', sld_mora: 'Saldo en mora', pkm: 'PKM'
  };
  return origen ? nombres[origen.toLowerCase()] ?? origen : '—';
}

export type PresetBono = 'LTD_A' | 'LTD_S' | 'PKM_A' | 'SOBRE_A' | 'SOBRE_S' | 'SIP';

export const PRESETS_BONO: { clave: PresetBono; etiqueta: string }[] = [
  { clave: 'LTD_A', etiqueta: 'Bono por LTD · asesor' },
  { clave: 'LTD_S', etiqueta: 'Bono por LTD · supervisor' },
  { clave: 'PKM_A', etiqueta: 'Bono por PKM · asesor' },
  { clave: 'SOBRE_A', etiqueta: 'Bono por sobrecumplimiento · asesor' },
  { clave: 'SOBRE_S', etiqueta: 'Bono por sobrecumplimiento · supervisor' },
  { clave: 'SIP', etiqueta: 'Bono SIP · asesores y supervisor' }
];

/** Bono nuevo con los niveles de las tablas de setiembre 2026 (el sobrecumplimiento se llena a mano) */
export function bonoDePreset(clave: PresetBono): BonoPeriodo {
  const nivel = (desde: number, monto: number) => ({ desde, monto, montoSegundo: null });
  const base = {
    id: null, activo: true, origenes: [] as string[], baseTotal: false, porPuesto: false, requiereMetaSubcartera: false,
    porcentajeMetaIndividual: null, excluidos: [] as number[], formaPago: 'TARJETA_ALIMENTOS' as FormaPagoBono
  };
  switch (clave) {
    case 'LTD_A':
      return { ...base, tipo: 'LTD', aplica: 'ASESOR', modoPago: 'POR_CADA', origenes: [...ORIGENES_LTD], niveles: [nivel(10, 15), nivel(26, 20)] };
    case 'LTD_S':
      return { ...base, tipo: 'LTD', aplica: 'SUPERVISOR', modoPago: 'FIJO', origenes: [...ORIGENES_LTD], niveles: [nivel(70, 300), nivel(110, 500), nivel(160, 1000)] };
    case 'PKM_A':
      return { ...base, tipo: 'PKM', aplica: 'ASESOR', modoPago: 'POR_CADA', niveles: [nivel(10, 15), nivel(26, 20)] };
    case 'SOBRE_A':
      return { ...base, tipo: 'SOBRE', aplica: 'ASESOR', niveles: [] };
    case 'SOBRE_S':
      return { ...base, tipo: 'SOBRE', aplica: 'SUPERVISOR', niveles: [] };
    case 'SIP':
      return {
        ...base, tipo: 'SIP', aplica: null, niveles: TABLA_SIP_JUL26.map(n => nivel(n.desde, n.monto)),
        reparto: 'GRUPO', porcentajeAsesores: 60, porcentajeSupervisor: 40, porcentajes: [],
        repartoAsesores: 'IGUALES', porcentajeMetaIndividual: MINIMO_SIP
      };
  }
}

export function nombreBono(b: Pick<BonoPeriodo, 'tipo' | 'aplica'>): string {
  if (b.tipo === 'SIP') {
    return TIPOS_BONO.SIP;
  }
  return `${TIPOS_BONO[b.tipo]} · ${b.aplica === 'ASESOR' ? 'asesor' : 'supervisor'}`;
}

/** Nombre corto de una línea de bono del desglose: "Bono por LTD · asesor" → "LTD" */
export function bonoCorto(nombre: string): string {
  return nombre.replace(/^Bono (por )?/, '').replace(/ · .*$/, '');
}

export interface ChipMeta {
  nombre: string;
  valor: string;
  cumple: boolean;
  monto: number;
}

/** Metas de cantidad del asesor a partir del desglose que calculó el backend */
export function chipsMetas(p: ParticipanteComision): ChipMeta[] {
  return (p.desglose ?? [])
    .filter(l => l.tipo === 'META')
    .map(l => ({
      nombre: l.nombre.replace(/^Meta de /, ''),
      // "3300 de 3300 (150 por día × 22…)" → "3300 / 3300"; "95.5 % de su meta…" → "95.5 %"
      valor: l.detalle.includes(' % ') && !l.detalle.includes(' por día')
        ? l.detalle.slice(0, l.detalle.indexOf('%') + 1)
        : l.detalle.split(' (')[0].replace(' de ', ' / '),
      cumple: l.cumple,
      monto: l.monto
    }));
}

/** Lo que cobra por la escala (o logros) y por las metas de cantidad */
export function partesComision(p: ParticipanteComision): { escala: number; metas: number } {
  const suma = (lineas: LineaDesglose[]) => lineas.filter(l => l.cumple).reduce((s, l) => s + l.monto, 0);
  const lineas = p.desglose ?? [];
  return {
    escala: suma(lineas.filter(l => l.tipo === 'NIVEL' || l.tipo === 'LOGRO')),
    metas: suma(lineas.filter(l => l.tipo === 'META'))
  };
}

export function bonosGanados(p: ParticipanteComision): LineaDesglose[] {
  return (p.desglose ?? []).filter(l => l.tipo === 'BONO' && l.cumple && l.monto > 0);
}

/** Metas de cantidad en el orden de la pantalla, con las que no están marcadas vacías */
export function metasParaEditar(metas: MetaCantidad[] | null | undefined): { tipo: TipoMetaCantidad; activa: boolean; cantidadDia: number | null; monto: number | null }[] {
  return TIPOS_META.map(t => {
    const m = (metas ?? []).find(x => x.tipo === t.tipo);
    return { tipo: t.tipo, activa: !!m, cantidadDia: m?.cantidadDia ?? null, monto: m?.monto ?? null };
  });
}

// ==================== DETALLE ====================

/** Lo que suma el pago según la métrica: el recaudo, o en contención el capital asignado (0 si el cliente ya sumó) */
export function montoDetalle(d: DetalleComision): number {
  return d.recaudoContenido ?? d.recaudo ?? 0;
}

export interface DiaDetalle {
  fecha: string;
  pagos: DetalleComision[];
  clientes?: ClienteContenido[];
  /** Supervisor en RECAUDO: todos los pagos conciliados del día, sumen o no a un asesor */
  pagosSustento?: PagoSustento[];
  etiqueta?: string;
  /** Lo que suma cada pago (por conciliacionId) */
  sumas: Map<number, number>;
  monto: number;
  acumulado: number;
  porcentaje: number | null;
  nivel: EscalaComision | null;
  /** El nivel cambió este día */
  sube: boolean;
}

/**
 * Agrupa los pagos por fecha de banco y acumula. base = meta contra la que se mide
 * (la del asesor o la del mes para el supervisor); tramos = su escala.
 * unaVezPorCliente: el capital de un cliente que pagó a dos asesores suma una sola vez.
 */
export function agruparPorDia(filas: DetalleComision[], base: number | null, tramos: EscalaComision[],
                              unaVezPorCliente = false): DiaDetalle[] {
  const ordenadas = [...filas].sort((a, b) =>
    a.fechaBanco.localeCompare(b.fechaBanco) || a.conciliacionId - b.conciliacionId);
  const dias: DiaDetalle[] = [];
  const contados = new Set<string>();
  let acumulado = 0;
  let nivelAnterior: EscalaComision | null = null;
  for (const d of ordenadas) {
    let dia = dias[dias.length - 1];
    if (!dia || dia.fecha !== d.fechaBanco) {
      dia = { fecha: d.fechaBanco, pagos: [], sumas: new Map(), monto: 0, acumulado: 0, porcentaje: null, nivel: null, sube: false };
      dias.push(dia);
    }
    let monto = montoDetalle(d);
    if (unaVezPorCliente && monto > 0) {
      const cliente = d.documentoCliente ?? '';
      monto = contados.has(cliente) ? 0 : monto;
      contados.add(cliente);
    }
    acumulado += monto;
    dia.pagos.push(d);
    dia.sumas.set(d.conciliacionId, monto);
    dia.monto += monto;
    dia.acumulado = acumulado;
  }
  for (const dia of dias) {
    dia.porcentaje = base ? dia.acumulado / base * 100 : null;
    dia.nivel = base ? tramoAlcanzado(tramos, dia.acumulado, base) : null;
    dia.sube = !!dia.nivel && dia.nivel.montoComision > 0
      && (nivelAnterior == null || nivelAnterior.porcentajeDesde !== dia.nivel.porcentajeDesde);
    nivelAnterior = dia.nivel;
  }
  return dias;
}

/** Supervisor en RECAUDO: suma todos los pagos conciliados del mes, sumen o no a un asesor */
export function agruparPagosPorDia(pagos: PagoSustento[], base: number | null, tramos: EscalaComision[]): DiaDetalle[] {
  const ordenados = [...pagos].sort((a, b) =>
    a.fechaBanco.localeCompare(b.fechaBanco) || a.conciliacionId - b.conciliacionId);
  const dias: DiaDetalle[] = [];
  let acumulado = 0;
  let nivelAnterior: EscalaComision | null = null;
  for (const pg of ordenados) {
    let dia = dias[dias.length - 1];
    if (!dia || dia.fecha !== pg.fechaBanco) {
      dia = { fecha: pg.fechaBanco, pagos: [], pagosSustento: [], sumas: new Map(), monto: 0, acumulado: 0, porcentaje: null, nivel: null, sube: false };
      dias.push(dia);
    }
    const monto = pg.montoAplicado ?? 0;
    acumulado += monto;
    dia.pagosSustento!.push(pg);
    dia.sumas.set(pg.conciliacionId, monto);
    dia.monto += monto;
    dia.acumulado = acumulado;
  }
  for (const dia of dias) {
    dia.porcentaje = base ? dia.acumulado / base * 100 : null;
    dia.nivel = base ? tramoAlcanzado(tramos, dia.acumulado, base) : null;
    dia.sube = !!dia.nivel && dia.nivel.montoComision > 0
      && (nivelAnterior == null || nivelAnterior.porcentajeDesde !== dia.nivel.porcentajeDesde);
    nivelAnterior = dia.nivel;
  }
  return dias;
}

/** Los contenidos sin fecha ya venían contenidos: se agrupan en el primer día del mes */
export function agruparContenidosPorDia(
  contenidos: ClienteContenido[], primerDiaMes: string, base: number | null, tramos: EscalaComision[]
): DiaDetalle[] {
  const porFecha = new Map<string, DiaDetalle>();
  for (const cliente of contenidos) {
    const fecha = cliente.fechaContencion ?? primerDiaMes;
    let dia = porFecha.get(fecha);
    if (!dia) {
      dia = { fecha, pagos: [], clientes: [], sumas: new Map(), monto: 0, acumulado: 0, porcentaje: null, nivel: null, sube: false };
      porFecha.set(fecha, dia);
    }
    dia.clientes!.push(cliente);
    dia.monto += cliente.capitalAsignado ?? 0;
    if (cliente.fechaContencion == null) {
      dia.etiqueta = 'Ya venían contenidos';
    }
  }
  const dias = [...porFecha.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  let acumulado = 0;
  let nivelAnterior: EscalaComision | null = null;
  for (const dia of dias) {
    dia.clientes!.sort((a, b) => a.documentoCliente.localeCompare(b.documentoCliente));
    acumulado += dia.monto;
    dia.acumulado = acumulado;
    dia.porcentaje = base ? acumulado / base * 100 : null;
    dia.nivel = base ? tramoAlcanzado(tramos, acumulado, base) : null;
    dia.sube = !!dia.nivel && dia.nivel.montoComision > 0
      && (nivelAnterior == null || nivelAnterior.porcentajeDesde !== dia.nivel.porcentajeDesde);
    nivelAnterior = dia.nivel;
  }
  return dias;
}

// ==================== VARIOS ====================

/** Mensaje del backend ({ message } del manejador global, o { error }) o uno genérico */
export function mensajeError(error: unknown, porDefecto: string): string {
  if (error instanceof HttpErrorResponse) {
    const cuerpo = error.error;
    if (cuerpo && typeof cuerpo === 'object' && typeof cuerpo.message === 'string' && cuerpo.message) {
      return cuerpo.message;
    }
    if (cuerpo && typeof cuerpo === 'object' && typeof cuerpo.error === 'string' && cuerpo.error
        && !('status' in cuerpo)) {
      return cuerpo.error;
    }
    if (error.status === 0) {
      return 'No hay conexión con el servidor. Intenta de nuevo.';
    }
    if (error.status === 403) {
      return 'No tienes acceso al módulo de comisiones.';
    }
  }
  return porDefecto;
}

export function descargar(blob: Blob, nombre: string): void {
  saveAs(blob, nombre);
}

/** Nombre de archivo sin caracteres raros */
export function nombreArchivo(...partes: (string | number)[]): string {
  return partes
    .map(p => String(p).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_'))
    .join('_')
    .replace(/_+/g, '_') + '.xlsx';
}

/** Paginado en pantalla de una lista que ya llegó completa */
export class Paginado<T> {
  readonly tamanos = [10, 15, 20];
  readonly tamano = signal(10);
  private readonly pedida = signal(1);
  readonly total = computed(() => this.lista().length);
  readonly paginas = computed(() => Math.max(1, Math.ceil(this.total() / this.tamano())));
  /** La lista puede achicarse en un recálculo: la página no pasa de la última */
  readonly pagina = computed(() => Math.min(this.pedida(), this.paginas()));
  readonly desde = computed(() => this.total() ? (this.pagina() - 1) * this.tamano() + 1 : 0);
  readonly hasta = computed(() => Math.min(this.pagina() * this.tamano(), this.total()));
  readonly filas = computed(() => this.lista().slice(this.desde() - 1, this.hasta()));

  constructor(private readonly lista: Signal<T[]>) {
  }

  cambiarTamano(valor: string): void {
    this.tamano.set(Number(valor));
    this.pedida.set(1);
  }

  mover(paso: number): void {
    this.pedida.set(Math.min(Math.max(this.pagina() + paso, 1), this.paginas()));
  }

  reiniciar(): void {
    this.pedida.set(1);
  }
}

/** Contención solo donde la tabla trae la fecha de contención (hoy Tramo 3). Si el back todavía no lo dice, por nombre */
export function admiteContencion(v: { admiteContencion?: boolean; nombreSubcartera: string | null }): boolean {
  return v.admiteContencion ?? esTramo3(v.nombreSubcartera);
}

/** Bono por PKM solo donde la tabla marca a los clientes PKM (Tramo 3). Si el back todavía no lo dice, por nombre */
export function admitePkm(v: { admitePkm?: boolean; nombreSubcartera: string | null }): boolean {
  return v.admitePkm ?? esTramo3(v.nombreSubcartera);
}

function esTramo3(nombre: string | null): boolean {
  return /^\s*TRAMO\s*0?3\s*$/i.test(nombre ?? '');
}

/**
 * Bonos que lleva cada cartera, según la reunión de comisiones (REQ-092):
 * T3 = LTD, PKM, SIP y sobrecumplimiento · T5 = LTD, SIP y sobrecumplimiento · Castigo = sobrecumplimiento ·
 * Tramo Propio = ninguno (no se paga en tarjeta de alimentos)
 */
export function bonosDeCartera(nombreSubcartera: string | null, grupo: string | null): TipoBono[] {
  if ((grupo ?? 'GENERAL') !== 'GENERAL') {
    return [];
  }
  const n = (nombreSubcartera ?? '').toUpperCase();
  if (n.includes('CASTIGO')) {
    return ['SOBRE'];
  }
  if (/TRAMO\s*0?5\b/.test(n)) {
    return ['LTD', 'SIP', 'SOBRE'];
  }
  return ['LTD', 'PKM', 'SIP', 'SOBRE'];
}
