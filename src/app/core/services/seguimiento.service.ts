import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import {
  AvisoReasignacion,
  CoberturaSeguimiento,
  DiagnosticoReparto,
  EstadoMotor,
  MiEstadoSeguimiento,
  MiListaSeguimiento,
  PadronCliente,
  RecalculoReparto,
  SeguimientoPeriodo
} from '../models/seguimiento.model';

/**
 * Seguimiento por periodos. Reemplaza a la configuracion por subcartera que
 * usaba RecordatoriosService: ahora la lista sale de un periodo que el
 * supervisor activa, se guarda en BD y se reparte por round robin cada dia.
 *
 * RecordatoriosService sigue existiendo porque el flujo de llamada del asesor
 * (iniciar / siguiente / llamar-directo / completar) entra por los endpoints
 * viejos, que ya leen de estas tablas.
 */
@Injectable({ providedIn: 'root' })
export class SeguimientoService {

  private baseUrl = `${environment.apiUrl}/v2/seguimiento`;

  constructor(private http: HttpClient) {}

  // ==================== PERIODOS (supervisor) ====================

  listarPeriodos(idSubcartera?: number): Observable<SeguimientoPeriodo[]> {
    const params = idSubcartera ? `?idSubcartera=${idSubcartera}` : '';
    return this.http.get<SeguimientoPeriodo[]>(`${this.baseUrl}/periodos${params}`);
  }

  obtenerPeriodo(id: number): Observable<SeguimientoPeriodo> {
    return this.http.get<SeguimientoPeriodo>(`${this.baseUrl}/periodos/${id}`);
  }

  /**
   * El periodo que gobierna la subcartera ahora mismo.
   * El backend responde 204 si no hay ninguno activo: eso no es un error, es
   * que el supervisor todavia no lo encendio.
   */
  periodoActivo(idSubcartera: number): Observable<SeguimientoPeriodo | null> {
    return this.http.get<SeguimientoPeriodo>(
      `${this.baseUrl}/periodos/activo?idSubcartera=${idSubcartera}`,
      { observe: 'response' }
    ).pipe(
      map(resp => resp.status === 204 ? null : (resp.body ?? null)),
      catchError(() => of(null))
    );
  }

  crearPeriodo(periodo: SeguimientoPeriodo): Observable<SeguimientoPeriodo> {
    return this.http.post<SeguimientoPeriodo>(`${this.baseUrl}/periodos`, periodo);
  }

  /** Solo se puede editar en BORRADOR: el backend rechaza el resto. */
  actualizarPeriodo(id: number, cambios: SeguimientoPeriodo): Observable<SeguimientoPeriodo> {
    return this.http.put<SeguimientoPeriodo>(`${this.baseUrl}/periodos/${id}`, cambios);
  }

  /** Genera el padron y la lista de hoy. Es lo que enciende el seguimiento. */
  activarPeriodo(id: number): Observable<SeguimientoPeriodo> {
    return this.http.post<SeguimientoPeriodo>(`${this.baseUrl}/periodos/${id}/activar`, {});
  }

  cerrarPeriodo(id: number): Observable<SeguimientoPeriodo> {
    return this.http.post<SeguimientoPeriodo>(`${this.baseUrl}/periodos/${id}/cerrar`, {});
  }

  /** Rearma la lista de hoy a mano (si el job de las 08:00 no corrio). */
  regenerarListaDeHoy(id: number): Observable<any> {
    return this.http.post(`${this.baseUrl}/periodos/${id}/regenerar-lista`, {});
  }

  cobertura(id: number, fecha?: string): Observable<CoberturaSeguimiento> {
    const params = fecha ? `?fecha=${fecha}` : '';
    return this.http.get<CoberturaSeguimiento>(`${this.baseUrl}/periodos/${id}/cobertura${params}`);
  }

  /**
   * El padron del periodo. Sin texto trae los ACTIVOS; con texto busca por
   * documento o nombre e incluye a los que ya estan de baja, para que el
   * supervisor vea el motivo en vez de pensar que la baja no se aplico.
   */
  padron(id: number, q?: string, limite = 100): Observable<PadronCliente[]> {
    const params = new URLSearchParams();
    const texto = (q || '').trim();
    if (texto) params.set('q', texto);
    params.set('limite', String(limite));
    return this.http.get<PadronCliente[]>(
      `${this.baseUrl}/periodos/${id}/padron?${params.toString()}`
    );
  }

  bajaManual(id: number, documentos: string[]): Observable<any> {
    return this.http.post(`${this.baseUrl}/periodos/${id}/baja-manual`, { documentos });
  }

  // ==================== REPARTO: CESE E INGRESO ====================

  /**
   * Quien ceso, quien entro y quien esta fuera de la tolerancia. SOLO SENALA:
   * este endpoint no mueve ni un cliente.
   */
  diagnosticoReparto(idPeriodo: number): Observable<DiagnosticoReparto> {
    return this.http.get<DiagnosticoReparto>(
      `${this.baseUrl}/periodos/${idPeriodo}/reparto/diagnostico`
    );
  }

  /** Quien entrega y quien recibe, sin aplicar nada. */
  vistaPreviaRecalculo(idPeriodo: number): Observable<RecalculoReparto> {
    return this.http.get<RecalculoReparto>(
      `${this.baseUrl}/periodos/${idPeriodo}/reparto/vista-previa`
    );
  }

  /** El boton. Mueve de verdad. */
  recalcularReparto(idPeriodo: number): Observable<RecalculoReparto> {
    return this.http.post<RecalculoReparto>(
      `${this.baseUrl}/periodos/${idPeriodo}/reparto/recalcular`, {}
    );
  }

  // ==================== MINIDISCADOR ====================

  /**
   * El estado del motor, TOLERANTE: devuelve null si falla.
   *
   * Lo usa la tarjeta del tablero, donde un fallo no puede tumbar la pantalla.
   * La pantalla de seguimiento NO lo usa: ahi un null se interpretaba como
   * "motor apagado" y abria el flujo manual, con los dos marcando a la vez al
   * mismo cliente (hallazgo 6.1). Para eso esta estadoMotorEstricto().
   */
  estadoMotor(): Observable<EstadoMotor | null> {
    return this.http.get<EstadoMotor>(`${this.baseUrl}/motor`).pipe(
      catchError(() => of(null))
    );
  }

  /**
   * El estado del motor SIN tragarse el error (hallazgo 6.1).
   *
   * Si la consulta falla, falla: la pantalla del asesor tiene que mostrar el
   * mensaje y un boton de Reintentar, y NO asumir que el motor esta apagado.
   */
  estadoMotorEstricto(): Observable<EstadoMotor> {
    return this.http.get<EstadoMotor>(`${this.baseUrl}/motor`);
  }

  /**
   * TODO lo que pinta la pantalla del asesor en modo motor: el corte y la
   * vuelta, las tres tarjetas, lo que esta en curso, el ultimo resultado y su
   * lista de hoy. Tampoco se traga el error.
   */
  miEstadoDelMotor(idAsesor: number): Observable<MiEstadoSeguimiento> {
    return this.http.get<MiEstadoSeguimiento>(`${this.baseUrl}/motor/mi-estado/${idAsesor}`);
  }

  /**
   * Pausa o reanuda el seguimiento del asesor (decision 2).
   *
   * El asesor SIGUE en SEGUIMIENTO -asi que el predictivo tampoco le entra- pero
   * el motor deja de marcarle y cuelga lo que tenga timbrando. Para irse al
   * predictivo se pasa a DISPONIBLE a mano desde el tablero.
   */
  pausarSeguimiento(idAsesor: number, pausado: boolean): Observable<any> {
    return this.http.post(`${this.baseUrl}/motor/pausa/${idAsesor}`, { pausado });
  }

  /**
   * Prende o apaga el minidiscador en caliente. Solo ADMIN.
   *
   * Apagarlo no cuelga lo que ya esta en vuelo: deja de marcar mas.
   */
  habilitarMotor(habilitado: boolean): Observable<EstadoMotor> {
    return this.http.post<EstadoMotor>(`${this.baseUrl}/motor/habilitar`, { habilitado });
  }

  // ==================== LISTA DEL ASESOR ====================

  /**
   * Lo que le toca hoy al asesor. Devuelve null si su subcartera no tiene
   * periodo activo (204) o si falla la consulta: en los dos casos el dashboard
   * tiene que esconder el boton, no mostrar un error.
   */
  miLista(idAsesor: number, idSubcartera: number, incluirItems = true): Observable<MiListaSeguimiento | null> {
    return this.http.get<MiListaSeguimiento>(
      `${this.baseUrl}/mi-lista/${idAsesor}?idSubcartera=${idSubcartera}&incluirItems=${incluirItems}`,
      { observe: 'response' }
    ).pipe(
      map(resp => resp.status === 204 ? null : (resp.body ?? null)),
      catchError(() => of(null))
    );
  }

  /**
   * Suelta el item que el asesor tenia tomado sin trabajar.
   *
   * Hace falta al cancelar: si no se suelta, el cliente queda bloqueado hasta
   * que lo libere el reaper de los 30 minutos y nadie mas lo puede llamar.
   */
  soltarItem(idItem: number): Observable<any> {
    return this.http.post(`${this.baseUrl}/items/${idItem}/soltar`, {});
  }

  /**
   * Clientes que le cambiaron de manos al asesor y todavia no vio.
   *
   * Devuelve null si falla: el aviso es informativo y no puede tumbar la
   * tarjeta del dashboard, que es la que le deja entrar a trabajar.
   */
  miAviso(idAsesor: number): Observable<AvisoReasignacion | null> {
    return this.http.get<AvisoReasignacion>(`${this.baseUrl}/mi-aviso/${idAsesor}`).pipe(
      catchError(() => of(null))
    );
  }

  /** El asesor ya lo leyo: deja de salir. */
  marcarAvisoVisto(idAsesor: number): Observable<any> {
    return this.http.post(`${this.baseUrl}/mi-aviso/${idAsesor}/visto`, {}).pipe(
      catchError(() => of(null))
    );
  }
}
