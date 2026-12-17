import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AgregarParticipanteRequest,
  AuditoriaComision,
  BonoAdicional,
  BonoPeriodo,
  NuevoBonoAdicional,
  CandidatoAsesor,
  CruceComision,
  Cartera,
  ClienteContenido,
  ConfiguracionPeriodo,
  DetalleComision,
  GrupoComision,
  Inquilino,
  MesPeriodo,
  MiPeriodoComision,
  NuevoCasoCruce,
  PagoSustento,
  ReportePeriodo,
  RevisionCasoCruce,
  Subcartera,
  SupervisorCashi,
  VistaPeriodo
} from '../models/comision.model';

/** Los endpoints de contenidos devuelven el record de la fuente de datos del backend */
interface ClienteContenidoRespuesta {
  documento: string;
  nombre: string | null;
  capitalAsignado: number | null;
  fechaContencion: string | null;
  celular: string | null;
}

function aClienteContenido(c: ClienteContenidoRespuesta): ClienteContenido {
  return {
    documentoCliente: c.documento,
    nombreCliente: c.nombre,
    celularCliente: c.celular?.trim() || null,
    capitalAsignado: c.capitalAsignado,
    fechaContencion: c.fechaContencion
  };
}

function conGrupo(params: HttpParams, grupo: GrupoComision | null): HttpParams {
  return grupo && grupo !== 'GENERAL' ? params.set('grupo', grupo) : params;
}

@Injectable({
  providedIn: 'root'
})
export class ComisionesService {

  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.gatewayUrl}/comisiones`;

  // ==================== CATÁLOGOS (los usan también otros módulos) ====================

  obtenerInquilinos(): Observable<Inquilino[]> {
    return this.http.get<Inquilino[]>(`${this.baseUrl}/inquilinos`);
  }

  obtenerCarteras(idInquilino: number): Observable<Cartera[]> {
    const params = new HttpParams().set('idInquilino', idInquilino);
    return this.http.get<Cartera[]>(`${this.baseUrl}/carteras`, { params });
  }

  obtenerSubcarteras(idCartera: number): Observable<Subcartera[]> {
    const params = new HttpParams().set('idCartera', idCartera);
    return this.http.get<Subcartera[]>(`${this.baseUrl}/subcarteras`, { params });
  }

  obtenerJerarquiaSubcartera(idSubcartera: number): Observable<{ idInquilino: number; idCartera: number }> {
    return this.http.get<{ idInquilino: number; idCartera: number }>(`${this.baseUrl}/subcarteras/${idSubcartera}/jerarquia`);
  }

  // ==================== PERÍODOS ====================

  /**
   * El período del mes si ya está configurado, y aunque no lo esté: pagos y meta INTERNA.
   * grupo: la cartera de Tramo Propio (ANTIGUA / NUEVA); null en las demás subcarteras.
   */
  obtenerVista(idSubcartera: number, anio: number, mes: number, grupo: GrupoComision | null): Observable<VistaPeriodo> {
    const params = conGrupo(new HttpParams().set('idSubcartera', idSubcartera).set('anio', anio).set('mes', mes), grupo);
    return this.http.get<VistaPeriodo>(`${this.baseUrl}/periodos/vista`, { params });
  }

  /** Los 12 meses del año de una subcartera (y cartera, en Tramo Propio) para el selector de período */
  listarMeses(idSubcartera: number, anio: number, grupo: GrupoComision | null): Observable<MesPeriodo[]> {
    const params = conGrupo(new HttpParams().set('idSubcartera', idSubcartera).set('anio', anio), grupo);
    return this.http.get<MesPeriodo[]>(`${this.baseUrl}/periodos/meses`, { params });
  }

  /** Candidatos a asesor del mes: el personal con la subcartera asignada (en Tramo Propio, marca a quien está en la otra cartera) */
  listarAsesores(idSubcartera: number, anio: number, mes: number, grupo: GrupoComision | null): Observable<CandidatoAsesor[]> {
    const params = conGrupo(new HttpParams().set('idSubcartera', idSubcartera).set('anio', anio).set('mes', mes), grupo);
    return this.http.get<CandidatoAsesor[]>(`${this.baseUrl}/periodos/asesores`, { params });
  }

  /** Candidatos a supervisor */
  listarSupervisores(): Observable<SupervisorCashi[]> {
    return this.http.get<SupervisorCashi[]>(`${this.baseUrl}/supervisores`);
  }

  /** Crea el período del mes si no existe o reemplaza la configuración de uno abierto. No calcula. */
  guardarConfiguracion(config: ConfiguracionPeriodo): Observable<ReportePeriodo> {
    return this.http.put<ReportePeriodo>(`${this.baseUrl}/periodos/configuracion`, config);
  }

  obtenerPeriodo(id: number): Observable<ReportePeriodo> {
    return this.http.get<ReportePeriodo>(`${this.baseUrl}/periodos/${id}`);
  }

  agregarParticipante(id: number, request: AgregarParticipanteRequest): Observable<ReportePeriodo> {
    return this.http.post<ReportePeriodo>(`${this.baseUrl}/periodos/${id}/participantes`, request);
  }

  /** Reemplaza los bonos de un período abierto (se aplican al recalcular) */
  guardarBonos(id: number, bonos: BonoPeriodo[]): Observable<ReportePeriodo> {
    return this.http.put<ReportePeriodo>(`${this.baseUrl}/periodos/${id}/bonos`, bonos);
  }

  /** Select de los pagos conciliados del mes, cálculo y guardado (el cálculo es manual) */
  recalcular(id: number): Observable<ReportePeriodo> {
    return this.http.post<ReportePeriodo>(`${this.baseUrl}/periodos/${id}/recalcular`, null);
  }

  /** Congela el último recálculo; recalcular = true recalcula antes de cerrar */
  cerrar(id: number, recalcular = false): Observable<ReportePeriodo> {
    const params = new HttpParams().set('recalcular', recalcular);
    return this.http.post<ReportePeriodo>(`${this.baseUrl}/periodos/${id}/cerrar`, null, { params });
  }

  reabrir(id: number): Observable<ReportePeriodo> {
    return this.http.post<ReportePeriodo>(`${this.baseUrl}/periodos/${id}/reabrir`, null);
  }

  /** Detalle pago a pago de todos los asesores */
  obtenerDetalle(id: number): Observable<DetalleComision[]> {
    return this.http.get<DetalleComision[]>(`${this.baseUrl}/periodos/${id}/detalle`);
  }

  historial(id: number): Observable<AuditoriaComision[]> {
    return this.http.get<AuditoriaComision[]>(`${this.baseUrl}/periodos/${id}/historial`);
  }

  exportarExcelPeriodo(id: number): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/periodos/${id}/excel`, { responseType: 'blob' });
  }

  /** Bonos: LTD, sobrecumplimiento y PKM con su total y los bonos asignados; con LTD, el detalle por PDP y las cuotas */
  exportarExcelBonos(id: number): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/periodos/${id}/excel-bonos`, { responseType: 'blob' });
  }

  // ==================== CRUCE DE LTD Y PKM (REQ-092) ====================

  obtenerCruce(id: number): Observable<CruceComision> {
    return this.http.get<CruceComision>(`${this.baseUrl}/periodos/${id}/cruce`);
  }

  /** Marca un caso y recalcula */
  /** Bonos adicionales del período (REQ-092) */
  bonosAdicionales(id: number): Observable<BonoAdicional[]> {
    return this.http.get<BonoAdicional[]>(`${this.baseUrl}/periodos/${id}/bonos-adicionales`);
  }

  /** Registra un bono adicional y recalcula */
  agregarBonoAdicional(id: number, bono: NuevoBonoAdicional): Observable<BonoAdicional[]> {
    return this.http.post<BonoAdicional[]>(`${this.baseUrl}/periodos/${id}/bonos-adicionales`, bono);
  }

  /** Quita un bono adicional y recalcula */
  quitarBonoAdicional(id: number, bonoId: number): Observable<BonoAdicional[]> {
    return this.http.delete<BonoAdicional[]>(`${this.baseUrl}/periodos/${id}/bonos-adicionales/${bonoId}`);
  }

  revisarCasoCruce(id: number, casoId: number, revision: RevisionCasoCruce): Observable<CruceComision> {
    return this.http.put<CruceComision>(`${this.baseUrl}/periodos/${id}/cruce/casos/${casoId}`, revision);
  }

  /** Agrega un caso que Cashi no encontró y recalcula */
  agregarCasoCruce(id: number, caso: NuevoCasoCruce): Observable<CruceComision> {
    return this.http.post<CruceComision>(`${this.baseUrl}/periodos/${id}/cruce/casos`, caso);
  }

  aprobarCruce(id: number): Observable<CruceComision> {
    return this.http.post<CruceComision>(`${this.baseUrl}/periodos/${id}/cruce/aprobar`, null);
  }

  reabrirCruce(id: number): Observable<CruceComision> {
    return this.http.post<CruceComision>(`${this.baseUrl}/periodos/${id}/cruce/reabrir`, null);
  }

  /** banco = false: todos los casos para revisión; true: formato del banco (solo con el cruce aprobado) */
  exportarExcelCruce(id: number, banco: boolean): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/periodos/${id}/cruce/${banco ? 'excel-banco' : 'excel-revision'}`, { responseType: 'blob' });
  }

  /** Todos los pagos conciliados del período, sumen o no */
  obtenerPagos(id: number): Observable<PagoSustento[]> {
    return this.http.get<{ pagos: PagoSustento[] }>(`${this.baseUrl}/periodos/${id}/sustento`).pipe(map(s => s.pagos));
  }

  /** Clientes contenidos de la tabla del mes, consultados al abrir el sustento */
  obtenerContenidos(id: number): Observable<ClienteContenido[]> {
    return this.http.get<ClienteContenidoRespuesta[]>(`${this.baseUrl}/periodos/${id}/contenidos`)
      .pipe(map(contenidos => contenidos.map(aClienteContenido)));
  }

  // ==================== MIS COMISIONES (lo del usuario de la sesión; el supervisor, su equipo) ====================

  /** Períodos recalculados en los que participa, del más reciente al más antiguo */
  misPeriodos(): Observable<MiPeriodoComision[]> {
    return this.http.get<MiPeriodoComision[]>(`${this.baseUrl}/mis`);
  }

  /** El período con solo su fila */
  miPeriodo(id: number): Observable<ReportePeriodo> {
    return this.http.get<ReportePeriodo>(`${this.baseUrl}/mis/${id}`);
  }

  /** Su detalle pago a pago (el supervisor, el de sus asesores) */
  miDetalle(id: number): Observable<DetalleComision[]> {
    return this.http.get<DetalleComision[]>(`${this.baseUrl}/mis/${id}/detalle`);
  }

  /** Sus pagos, sumen o no (el supervisor, todos los del período) */
  misPagos(id: number): Observable<PagoSustento[]> {
    return this.http.get<PagoSustento[]>(`${this.baseUrl}/mis/${id}/pagos`);
  }

  /** Clientes contenidos que sustentan su logrado (solo el supervisor del período) */
  misContenidos(id: number): Observable<ClienteContenido[]> {
    return this.http.get<ClienteContenidoRespuesta[]>(`${this.baseUrl}/mis/${id}/contenidos`)
      .pipe(map(contenidos => contenidos.map(aClienteContenido)));
  }
}
