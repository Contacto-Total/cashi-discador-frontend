import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Asesor (id + nombre + anexo) para miembros de un grupo o el selector. */
export interface AsesorMiembro {
  idUsuario: number;
  nombre: string;
  extension?: string;
}

/** Grupo de asesores de una subcartera (default o especial). */
export interface GrupoAsesor {
  id: number;
  nombre: string;
  idSubcartera: number;
  esDefault: boolean;
  totalMiembros: number;
  miembros?: AsesorMiembro[];
}

export interface Campaign {
  id?: number;
  name: string;
  description?: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  dialMode: 'MANUAL' | 'PROGRESSIVE' | 'PREDICTIVE';
  startDate?: string;
  endDate?: string;
  maxAttempts?: number;
  retryInterval?: number;
  callerId?: string;
  aggressiveness?: number;
  intensidad?: number; // 1-100, default 50
  estaDiscando?: boolean; // Control de discado automático
  createdAt?: string;
  updatedAt?: string;

  // Relaciones con Tenant/Portfolio/SubPortfolio
  tenantId?: number;
  portfolioId?: number;
  subPortfolioId?: number;
  portfolioName?: string;
  subPortfolioName?: string;

  // Grupo dirigido: null/undefined = todos los asesores de la subcartera
  idGrupoAsesores?: number | null;

  // Tipo de filtro de estado para rangos por tipo de contacto
  tipoFiltroEstado?: 'ULTIMO_ESTADO' | 'MEJOR_ESTADO_MES' | 'MEJOR_ESTADO_HISTORICO';

  // Ordenamiento de contactos al importar
  ordenarPorCampo?: string;  // Campo por el cual ordenar (ej: "monto_capital")
  ordenarDireccion?: 'DESC' | 'ASC'; // DESC = mayor a menor, ASC = menor a mayor

  // Filtro categórico de rango de antigüedad (comma-separated)
  filtroRangoAntiguedad?: string;

  // Filtro tipo de teléfono: CELULAR, FIJO, o ambos separados por coma
  filtroTipoTelefono?: string;
  maxTelefonosPorCliente?: number;
  // Con qué se generó: EXCEL = Nueva campaña con Excel; CONTINGENCIA = Campaña de contingencia, que ya no existe; null = Nueva campaña
  origen?: string | null;

  // Clientes según sus deudas en la cartera: UNO = una sola, VARIOS = más de una, vacío = todos
  filtroProductos?: 'UNO' | 'VARIOS' | null;

  // Particionado por bloques: intercala contactos de distintos rangos en rondas
  particionadoPorBloques?: boolean;

  // Timestamps de activación/desactivación
  primeraActivacion?: string;
  ultimaActivacion?: string;
  ultimaDesactivacion?: string;

  // Estadísticas (solo para lectura)
  totalContacts?: number;
  pendingContacts?: number;
  contactedContacts?: number;
  totalCalls?: number;
  answeredCalls?: number;
  contactRate?: number;
}

// Tipos de contacto para filtros de campaña
export type TipoContacto = 'CD' | 'CI' | 'PR' | 'NC';

export interface TipoContactoInfo {
  codigo: TipoContacto;
  nombre: string;
  descripcion: string;
  color: string;
}

export const TIPOS_CONTACTO: TipoContactoInfo[] = [
  { codigo: 'CD', nombre: 'Contacto Directo', descripcion: 'Se contactó directamente con el titular', color: '#10B981' },
  { codigo: 'CI', nombre: 'Contacto Indirecto', descripcion: 'Se contactó con un tercero', color: '#3B82F6' },
  { codigo: 'PR', nombre: 'Promesa Rota', descripcion: 'Tenía promesa de pago que venció sin cumplir', color: '#EF4444' },
  { codigo: 'NC', nombre: 'No Contactado', descripcion: 'No se ha podido contactar', color: '#6B7280' }
];

export const TIPOS_FILTRO_ESTADO = [
  { codigo: 'MEJOR_ESTADO_MES', nombre: 'Mejor Estado del Mes', descripcion: 'Usa el mejor estado conseguido en el mes actual' },
  { codigo: 'ULTIMO_ESTADO', nombre: 'Último Estado', descripcion: 'Usa la última gestión del cliente' },
  { codigo: 'MEJOR_ESTADO_HISTORICO', nombre: 'Mejor Estado Histórico', descripcion: 'Usa el mejor estado histórico del cliente' }
];

export interface ImportStats {
  totalClientes: number;
  fuenteDatos: string;
  inquilino?: number;
  cartera?: number;
  subcartera?: number;
}

export interface ImportPreview {
  totalClientesSubcartera: number;
  totalDespuesBlacklist: number;
  excluidosPorBlacklist: number;
  excluidosPorPagoCumplido?: number;
  excluidosPorFiltros?: number;
  totalConFiltros: number;
  totalConEstadoCalculado: number;
  porTipoContacto: { [key: string]: number };
  porTipoContactoFiltrado: { [key: string]: number };
}

/** Cruce del Excel de Nueva campaña con la subcartera: los que no están quedan fuera de la campaña. */
export interface RevisionExcelClientes {
  columna: 'DNI' | 'CJ';
  enExcel: number;
  encontrados: number;
  noEncontrados: string[];
}

export interface CampaignStatistics {
  idCampana: number;
  nombre: string;
  descripcion?: string;
  estadoActual: string;
  fechaInicio?: string;
  fechaFinal?: string;
  totalRegistros: number;
  faltaReintentar: number;
  reintentosCompletados: number;
  faltaLlamar: number;
  totalLlamadas: number;
  llamadasExitosas: number;
  llamadasNoContestadas: number;
  llamadasFallidas: number;
  llamadasAbandonadas: number;
  duracionPromedioLlamada: string;
  duracionMaximaLlamada: string;
  duracionPromedioSegundos: number;
  duracionMaximaSegundos: number;
  modoDiscado: string;
  intentosMaximos: number;
  intervaloReintento: number;
  llamadasContestadas: number;
  llamadasCortas: number;
  llamadasBuzonVoz: number;
  llamadasPausadas: number;
}

export interface CampaignCall {
  idLlamada: number;
  fecha: string;
  telefono: string;
  dato: string;
  estado: string;
  causa?: string;
  duracion: string;
  duracionSegundos: number;
  intentos: number;
  agenteNombre?: string;
  agenteExtension?: string;
  uuidLlamada: string;
  idContacto: number;
  estadoContacto: string;
}

export interface CampaignCallsResponse {
  content: CampaignCall[];
  totalElements: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
}

export interface FilterableField {
  id: number;
  fieldCode: string;
  fieldName: string;
  dataType: string;
  format?: string;
}

export interface CampaignFilterRange {
  id?: number;
  campaignId?: number;
  fieldDefinitionId: number;
  fieldCode: string;
  fieldName: string;
  dataType?: string;            // NUMERICO, TEXTO, FECHA
  minValue?: number;
  maxValue?: number;
  selectedValues?: string;      // Para TEXTO: valores separados por coma
  minDate?: string;             // Para FECHA: fecha mínima (YYYY-MM-DD)
  maxDate?: string;             // Para FECHA: fecha máxima (YYYY-MM-DD)
  tipoContacto?: TipoContacto; // CD, CI, PR, NC - null = aplica a todos
  orderDirection?: 'NA' | 'ASC' | 'DESC';
  orderPriority?: number;
}

export interface CampaignOrderField {
  id?: number;
  fieldDefinitionId: number;
  fieldCode: string;
  fieldName: string;
  orderDirection: 'ASC' | 'DESC';
  orderPriority?: number;
}

export interface CampaignPromiseFilter {
  tipo: 'VIGENTE' | 'VENCIDA_MES';
  nivelMonto: 'CUOTA' | 'PROMESA';
  fechaDesde?: string;
  fechaHasta?: string;
  montoDesde?: number;
  montoHasta?: number;
}

@Injectable({
  providedIn: 'root'
})
export class CampaignAdminService {
  private apiUrl = `${environment.gatewayUrl}/campaigns`;

  constructor(private http: HttpClient) {}

  private getHeaders(): HttpHeaders {
    const token = sessionStorage.getItem('callcenter_token');
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': token ? `Bearer ${token}` : ''
    });
  }

  /**
   * Obtiene todas las campañas
   */
  getAllCampaigns(): Observable<Campaign[]> {
    return this.http.get<Campaign[]>(`${this.apiUrl}/list`, { headers: this.getHeaders() });
  }

  /**
   * Obtiene una campaña por ID con estadísticas
   */
  getCampaignById(id: number): Observable<Campaign> {
    return this.http.get<Campaign>(`${this.apiUrl}/${id}`, { headers: this.getHeaders() });
  }

  /**
   * Crea una nueva campaña
   */
  createCampaign(campaign: Campaign): Observable<any> {
    return this.http.post(this.apiUrl, campaign, { headers: this.getHeaders() });
  }

  /**
   * Actualiza una campaña
   */
  updateCampaign(id: number, campaign: Campaign): Observable<any> {
    return this.http.put(`${this.apiUrl}/${id}`, campaign, { headers: this.getHeaders() });
  }

  /**
   * Elimina una campaña
   */
  deleteCampaign(id: number): Observable<any> {
    return this.http.delete(`${this.apiUrl}/${id}`, { headers: this.getHeaders() });
  }

  // ===== Grupos de asesores (montados bajo /campaigns/grupos por el gateway) =====

  /** Grupos especiales de una subcartera (para el selector y la gestión). */
  getGruposBySubcartera(idSubcartera: number): Observable<GrupoAsesor[]> {
    return this.http.get<GrupoAsesor[]>(`${this.apiUrl}/grupos/subcartera/${idSubcartera}`, { headers: this.getHeaders() });
  }

  /** Agentes de una subcartera (para elegir miembros de un grupo). */
  getAsesoresSubcartera(idSubcartera: number): Observable<AsesorMiembro[]> {
    return this.http.get<AsesorMiembro[]>(`${this.apiUrl}/grupos/subcartera/${idSubcartera}/asesores`, { headers: this.getHeaders() });
  }

  getGrupo(id: number): Observable<GrupoAsesor> {
    return this.http.get<GrupoAsesor>(`${this.apiUrl}/grupos/${id}`, { headers: this.getHeaders() });
  }

  crearGrupo(req: { nombre: string; idSubcartera: number; idsUsuarios: number[] }): Observable<GrupoAsesor> {
    return this.http.post<GrupoAsesor>(`${this.apiUrl}/grupos`, req, { headers: this.getHeaders() });
  }

  actualizarGrupo(id: number, req: { nombre?: string; idsUsuarios: number[] }): Observable<GrupoAsesor> {
    return this.http.put<GrupoAsesor>(`${this.apiUrl}/grupos/${id}`, req, { headers: this.getHeaders() });
  }

  eliminarGrupo(id: number): Observable<any> {
    return this.http.delete(`${this.apiUrl}/grupos/${id}`, { headers: this.getHeaders() });
  }

  /**
   * Activa una campaña (inicia discado automático)
   */
  activarCampaign(id: number): Observable<any> {
    return this.http.post(`${this.apiUrl}/${id}/start`, {}, { headers: this.getHeaders() });
  }

  /**
   * Pausa una campaña
   */
  pausarCampaign(id: number): Observable<any> {
    return this.http.post(`${this.apiUrl}/${id}/pause`, {}, { headers: this.getHeaders() });
  }

  /**
   * Detiene una campaña completamente
   */
  detenerCampaign(id: number): Observable<any> {
    return this.http.post(`${this.apiUrl}/${id}/detener`, {}, { headers: this.getHeaders() });
  }

  /**
   * Toggle unificado: activa+disca o pausa según estado actual
   */
  toggleCampaign(id: number): Observable<Campaign> {
    return this.http.post<Campaign>(`${this.apiUrl}/${id}/toggle`, {}, { headers: this.getHeaders() });
  }

  /**
   * Inicia el discado automático para una campaña específica
   */
  startDialing(id: number): Observable<Campaign> {
    return this.http.post<Campaign>(`${this.apiUrl}/${id}/start-dialing`, {}, { headers: this.getHeaders() });
  }

  /**
   * Detiene el discado automático para una campaña específica
   */
  stopDialing(id: number): Observable<Campaign> {
    return this.http.post<Campaign>(`${this.apiUrl}/${id}/stop-dialing`, {}, { headers: this.getHeaders() });
  }

  /**
   * Importa contactos desde cashi_db.clientes (ya no usa límite)
   */
  importarContactos(id: number): Observable<any> {
    return this.http.post(`${this.apiUrl}/${id}/importar-contactos`, {}, { headers: this.getHeaders() });
  }

  /**
   * Obtiene estadísticas de importación disponibles para una campaña
   */
  getImportStats(id: number): Observable<ImportStats> {
    return this.http.get<ImportStats>(`${this.apiUrl}/${id}/import-stats`, { headers: this.getHeaders() });
  }

  /**
   * Helper para obtener el color según el estado
   */
  getStatusColor(status: string): string {
    const colors: Record<string, string> = {
      'DRAFT': '#6B7280',
      'ACTIVE': '#10B981',
      'PAUSED': '#F59E0B',
      'COMPLETED': '#3B82F6'
    };
    return colors[status] || '#6B7280';
  }

  /**
   * Helper para obtener el texto del estado
   */
  getStatusText(status: string): string {
    const texts: Record<string, string> = {
      'DRAFT': 'Borrador',
      'ACTIVE': 'Activa',
      'PAUSED': 'Pausada',
      'COMPLETED': 'Completada'
    };
    return texts[status] || status;
  }

  /**
   * Obtiene estadísticas detalladas de una campaña
   */
  getCampaignStatistics(id: number): Observable<CampaignStatistics> {
    return this.http.get<CampaignStatistics>(`${environment.gatewayUrl}/admin/campaigns/${id}/statistics`, { headers: this.getHeaders() });
  }

  /**
   * Obtiene el historial de llamadas de una campaña con paginación y búsqueda
   */
  getCampaignCalls(id: number, page: number = 0, size: number = 10, search?: string): Observable<CampaignCallsResponse> {
    let url = `${environment.gatewayUrl}/admin/campaigns/${id}/calls?page=${page}&size=${size}`;
    if (search) {
      url += `&search=${encodeURIComponent(search)}`;
    }
    return this.http.get<CampaignCallsResponse>(url, { headers: this.getHeaders() });
  }

  // ========================================
  // FILTROS DE CAMPAÑA
  // ========================================

  /**
   * Obtiene los campos numéricos disponibles para filtrar según la subcartera
   */
  getFilterableFieldsBySubcartera(subcarteraId: number): Observable<FilterableField[]> {
    return this.http.get<FilterableField[]>(
      `${this.apiUrl}/filterable-fields/by-subcartera/${subcarteraId}`,
      { headers: this.getHeaders() }
    );
  }

  /**
   * Obtiene los campos numéricos disponibles para filtrar según la campaña
   */
  getFilterableFields(campaignId: number): Observable<FilterableField[]> {
    return this.http.get<FilterableField[]>(
      `${this.apiUrl}/${campaignId}/filterable-fields`,
      { headers: this.getHeaders() }
    );
  }

  /**
   * Obtiene los filtros actuales de una campaña
   */
  getCampaignFilters(campaignId: number): Observable<CampaignFilterRange[]> {
    return this.http.get<CampaignFilterRange[]>(
      `${this.apiUrl}/${campaignId}/filters`,
      { headers: this.getHeaders() }
    );
  }

  /**
   * Guarda filtros para una campaña (reemplaza los existentes)
   * @param skipImport Si es true, no re-importa contactos (útil para edición)
   */
  saveCampaignFilters(campaignId: number, filters: CampaignFilterRange[], skipImport: boolean = false): Observable<CampaignFilterRange[]> {
    const params = skipImport ? '?skipImport=true' : '';
    return this.http.post<CampaignFilterRange[]>(
      `${this.apiUrl}/${campaignId}/filters${params}`,
      filters,
      { headers: this.getHeaders() }
    );
  }

  getCampaignOrderFields(campaignId: number): Observable<CampaignOrderField[]> {
    return this.http.get<CampaignOrderField[]>(`${this.apiUrl}/${campaignId}/order-fields`, { headers: this.getHeaders() });
  }

  getSubPortfoliosForCampaigns(portfolioId: number): Observable<Array<{ id: number; nombre: string; codigo: string }>> {
    return this.http.get<Array<{ id: number; nombre: string; codigo: string }>>(
      `${environment.apiUrl}/v2/typifications/config/portfolios/${portfolioId}/subportfolios`,
      { headers: this.getHeaders() }
    );
  }

  replaceCampaignOrderFields(campaignId: number, fields: CampaignOrderField[]): Observable<CampaignOrderField[]> {
    return this.http.put<CampaignOrderField[]>(`${this.apiUrl}/${campaignId}/order-fields`, fields, { headers: this.getHeaders() });
  }

  getCampaignPromiseFilter(campaignId: number): Observable<CampaignPromiseFilter | null> {
    return this.http.get<CampaignPromiseFilter | null>(
      `${this.apiUrl}/${campaignId}/promise-filter`, { headers: this.getHeaders() }
    );
  }

  replaceCampaignPromiseFilter(campaignId: number, filter: CampaignPromiseFilter | null): Observable<CampaignPromiseFilter | null> {
    return this.http.put<CampaignPromiseFilter | null>(
      `${this.apiUrl}/${campaignId}/promise-filter`, filter, { headers: this.getHeaders() }
    );
  }

  /**
   * Elimina todos los filtros de una campaña
   */
  deleteAllFilters(campaignId: number): Observable<any> {
    return this.http.delete(`${this.apiUrl}/${campaignId}/filters`, { headers: this.getHeaders() });
  }

  /**
   * Obtiene valores distintos de un campo TEXTO para multiselect
   */
  getDistinctValues(tenantId: number, portfolioId: number, subPortfolioId: number, fieldCode: string): Observable<string[]> {
    return this.http.get<string[]>(
      `${this.apiUrl}/filterable-fields/distinct-values?tenantId=${tenantId}&portfolioId=${portfolioId}&subPortfolioId=${subPortfolioId}&fieldCode=${encodeURIComponent(fieldCode)}`,
      { headers: this.getHeaders() }
    );
  }

  /**
   * Obtiene los valores distintos de rango_antiguedad para una subcartera
   */
  getRangoAntiguedadValues(tenantId: number, portfolioId: number, subPortfolioId: number): Observable<string[]> {
    return this.http.get<string[]>(
      `${environment.gatewayUrl}/admin/campaigns/rango-antiguedad-values?tenantId=${tenantId}&portfolioId=${portfolioId}&subPortfolioId=${subPortfolioId}`,
      { headers: this.getHeaders() }
    );
  }

  /**
   * Preview de importación: obtiene conteos por tipo de contacto SIN crear la campaña
   */
  previewImportacion(
    tenantId: number,
    portfolioId: number,
    subPortfolioId: number,
    tipoFiltroEstado: string,
    filtros: CampaignFilterRange[],
    filtroRangoAntiguedad?: string,
    filtroTipoTelefono?: string
  ): Observable<ImportPreview> {
    return this.http.post<ImportPreview>(
      `${environment.gatewayUrl}/admin/campaigns/preview-import`,
      {
        tenantId,
        portfolioId,
        subPortfolioId,
        tipoFiltroEstado,
        filtroRangoAntiguedad: filtroRangoAntiguedad || null,
        filtroTipoTelefono: filtroTipoTelefono || null,
        filtros: filtros.map(f => ({
          fieldCode: f.fieldCode,
          dataType: f.dataType,
          minValue: f.minValue,
          maxValue: f.maxValue,
          selectedValues: f.selectedValues,
          minDate: f.minDate,
          maxDate: f.maxDate,
          tipoContacto: f.tipoContacto
        }))
      },
      { headers: this.getHeaders() }
    );
  }



  // -------------------------------------------------------
  // Métodos nuevos para el uso del SP de Preview e Importacion de camapañas
  // -------------------------------------------------------

  // metodo para el preview
  /** Cancela en el backend el preview en curso de la campaña draft (al cerrar el modal). */
  cancelarPreviewImportacionSP(campaignId: number): Observable<any> {
    return this.http.delete(`${environment.gatewayUrl}/admin/campaigns/preview-import-sp/${campaignId}`,
      { headers: this.getHeaders() });
  }

  previewImportacionSP(campaignId: number, tenantId: number, portfolioId: number, subPortfolioId: number,
    tipoFiltroEstado: string, filtroRangoAntiguedad?: string, filtroTipoTelefono?: string): Observable<ImportPreview> {
      return this.http.post<any>(
        `${environment.gatewayUrl}/admin/campaigns/preview-import-sp`,
        {
          campaignId,
          tenantId,
          portfolioId,
          subPortfolioId,
          tipoFiltroEstado,
          filtroRangoAntiguedad: filtroRangoAntiguedad || null,
          filtroTipoTelefono: filtroTipoTelefono || null
        },
        { headers: this.getHeaders() }
        ).pipe(
          map((response: any) => ({
            // totalClientesSubcartera: response.total_clientes_subcartera || 0,
            totalClientesSubcartera: response.total_subcartera || 0,
            totalDespuesBlacklist: (response.total_despues_blacklist || 0) - (response.excluidos_por_pago_cumplido || 0),
            excluidosPorBlacklist: 0,
            excluidosPorPagoCumplido: response.excluidos_por_pago_cumplido || 0,
            excluidosPorFiltros: response.excluidos_por_filtros || 0,
            // totalConFiltros: response.total_con_filtros || 0,
            totalConFiltros: response.total_disponible || 0,
            totalConEstadoCalculado: response.total_con_estado_calculado || 0,
            porTipoContacto: {
              CD: response.count_cd || 0,
              CI: response.count_ci || 0,
              PR: response.count_pr || 0,
              NC: response.count_nc || 0
            },
            porTipoContactoFiltrado: {
              CD: response.count_cd || 0,
              CI: response.count_ci || 0,
              PR: response.count_pr || 0,
              NC: response.count_nc || 0
            }
      } as ImportPreview))
    );
  }


  /** Dice cuántos clientes del Excel están en la subcartera, sin guardar nada. */
  revisarClientesExcel(tenantId: number, portfolioId: number, subPortfolioId: number,
    excel: { columnaDni: string[]; columnaCj: string[] }): Observable<RevisionExcelClientes> {
    return this.http.post<RevisionExcelClientes>(`${environment.gatewayUrl}/admin/campaigns/clientes-excel/revisar`,
      { tenantId, portfolioId, subPortfolioId, columnaDni: excel.columnaDni, columnaCj: excel.columnaCj },
      { headers: this.getHeaders() });
  }

  /** Deja la campaña en borrador solo con los clientes del Excel. */
  guardarClientesExcel(campaignId: number, excel: { columnaDni: string[]; columnaCj: string[] }): Observable<RevisionExcelClientes> {
    return this.http.put<RevisionExcelClientes>(`${environment.gatewayUrl}/admin/campaigns/${campaignId}/clientes-excel`,
      { columnaDni: excel.columnaDni, columnaCj: excel.columnaCj }, { headers: this.getHeaders() });
  }

  // metodo para el import
  importarContactosSP(campaignId: number): Observable<any> {
    return this.http.post(`${environment.gatewayUrl}/admin/campaigns/${campaignId}/importar-contactos-sp`,
      {}, { headers: this.getHeaders() });
  }


  // Borrar campaña y datos asociados usando SP
  deleteCampaignSP(campaignId: number): Observable<any> {
    return this.http.delete<any>(
      `${environment.gatewayUrl}/admin/campaigns/${campaignId}`,
      { headers: this.getHeaders() }
    );
  }

  
}
