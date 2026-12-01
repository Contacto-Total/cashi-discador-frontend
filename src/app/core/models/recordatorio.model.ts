export interface RecordatorioPromesa {
  /**
   * Item de seguimiento_lista_item del que sale esta ficha. Se necesita para
   * soltarlo si el asesor cancela: si no, el cliente queda tomado hasta que lo
   * libere el reaper de los 30 minutos y nadie mas lo puede llamar.
   */
  idItem?: number | null;
  idCuota: number;
  numeroCuota: number;
  totalCuotas: number;
  monto: number;
  fechaPago: string;
  estadoCuota: string;

  // Estado de la promesa para mostrar en UI
  estadoPromesa: 'AL_DIA' | 'PENDIENTE_HOY' | 'VENCIDA' | 'SIN_FECHA';
  diasVencida: number | null;

  idCliente: number;
  nombreCliente: string;
  documentoCliente: string;
  telefono: string;

  idGestion: number;
  rutaJerarquia: string;
  observaciones: string;
  fechaGestion: string;

  idTenant: number;
  idCartera: number;
  idSubcartera: number;
  idCampana: number;

  intentosRecordatorio: number;
  ultimoIntentoRecordatorio: string | null;
  resultadoUltimoIntento: string | null;
  yaLlamoHoy: boolean;

  // Cruce con la agenda del bot (F1f). Ninguno de los dos quita la fila de la
  // lista: avisan de que ya hay una hora pactada, o de que se prometió una llamada
  // y no se pudo cumplir.
  /** Hora de la cita viva, si la hay. El asesor no debería adelantarse. */
  agendadaPara?: string | null;
  /** PENDIENTE | ASIGNADA | SIN_ASESOR */
  estadoAgenda?: string | null;
  /** Se pactó una llamada con el cliente y nunca se le hizo. */
  promesaIncumplida?: boolean;
}

export interface RegistrarRecordatorioRequest {
  idCuota: number;
  idAgente: number;
  resultado: string;
  uuidLlamada?: string;
  observaciones?: string;
}

export interface ResultadoRecordatorio {
  value: string;
  label: string;
}

export interface EstadisticasRecordatorios {
  fecha: string;
  totalLlamadas: number;
  contestadas: number;
  noContestadas: number;
  pendientesHoy: number;
}

// ==================== DIALER INTERFACES ====================

export interface EstadoDiscadoRecordatorios {
  idAgente: number;
  activo: boolean;
  totalRecordatorios: number;
  recordatoriosCompletados: number;
  recordatoriosPendientes: number;
  recordatorioActual: RecordatorioPromesa | null;
  fechaInicio: string | null;
  fechaFin: string | null;
}

export interface IniciarDialerResponse {
  success: boolean;
  mensaje: string;
  estado: EstadoDiscadoRecordatorios;
}

export interface SiguienteRecordatorioResponse {
  /**
   * La ventana de horario se cerró mientras el asesor trabajaba (REQ-023 fase 5).
   *
   * Viene con hayMas=false, pero NO es "terminaste": quedan clientes y mañana se
   * siguen. El backend responde 200 y no 400 porque esto se consulta en bucle.
   */
  fueraDeHorario?: boolean;
  recordatorio: RecordatorioPromesa | null;
  estado: EstadoDiscadoRecordatorios | null;
  hayMas: boolean;
}

export interface CompletarRecordatorioResponse {
  success: boolean;
  mensaje: string;
  estado: EstadoDiscadoRecordatorios;
  terminado: boolean;
}

export interface EstadoDialerResponse {
  activo: boolean;
  estado: EstadoDiscadoRecordatorios | null;
}

// ==================== AMD INTERFACES ====================

export interface ResultadoLlamadaAMD {
  estado: 'HUMANO' | 'BUZON' | 'NO_CONTESTO' | 'ERROR';
  mensaje: string;
  callUuid: string | null;
  agentUuid: string | null;
  razonAMD: string | null;
  recordatorio: RecordatorioPromesa | null;

  // Indicadores booleanos
  esHumano: boolean;
  esBuzon: boolean;
  noContesto: boolean;
  esError: boolean;

  // Estado del dialer (si aplica)
  estadoDialer: EstadoDiscadoRecordatorios | null;
}
