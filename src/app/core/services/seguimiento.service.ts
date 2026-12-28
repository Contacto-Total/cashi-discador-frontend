import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import {
  AvisoReasignacion,
  CoberturaSeguimiento,
  CorteDelAsesor,
  DiagnosticoReparto,
  InicioSeguimiento,
  MiEstadoSeguimiento,
  MiListaSeguimiento,
  NivelDosDisponible,
  PadronCliente,
  RecalculoReparto,
  SeguimientoPeriodo
} from '../models/seguimiento.model';

/**
 * Seguimiento por periodos: la lista sale de un periodo que el supervisor activa,
 * se guarda en BD y se reparte cada dia.
 *
 * De RecordatoriosService solo quedan dos cosas del flujo del asesor: completar
 * (cerrar el cliente al tipificar) y detener (salir del seguimiento). El resto
 * -iniciar, siguiente, llamar-directo- era el seguimiento antiguo y se borro en el
 * punto 2 del plan del 04/12.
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
   * Los niveles 2 de tipificación que de verdad existen en esa subcartera ese
   * mes, con su conteo de clientes.
   *
   * Va por subcartera y mes, no por período, porque el formulario de nuevo
   * período necesita llenarlo antes de que el período exista.
   *
   * Si el backend todavía no tiene el endpoint devuelve lista vacía en vez de
   * reventar: así la pantalla se puede desplegar antes que el jar.
   */
  nivelesDos(idSubcartera: number, anio: number, mes: number): Observable<NivelDosDisponible[]> {
    const params = `?idSubcartera=${idSubcartera}&anio=${anio}&mes=${mes}`;
    return this.http.get<NivelDosDisponible[]>(`${this.baseUrl}/periodos/niveles-dos${params}`)
      .pipe(catchError(() => of([] as NivelDosDisponible[])));
  }

  /**
   * EL DIA DE UN ASESOR, CORTE POR CORTE (REQ-023).
   *
   * Cuando inicio, cuantas veces pauso, cuanto tiempo estuvo parado y cuando
   * salio, partido por la ventana horaria en la que paso cada cosa.
   *
   * Lista vacia si el backend todavia no tiene el endpoint: el detalle es un
   * extra de la pantalla, no puede tumbarla.
   */
  diaDelAsesor(idAsesor: number, fecha?: string): Observable<CorteDelAsesor[]> {
    const params = fecha ? `?fecha=${fecha}` : '';
    return this.http.get<CorteDelAsesor[]>(`${this.baseUrl}/motor/dia-del-asesor/${idAsesor}${params}`)
      .pipe(catchError(() => of([] as CorteDelAsesor[])));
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
   * INICIAR SEGUIMIENTO: la accion explicita del asesor (punto 1 del plan del
   * 04/12).
   *
   * Entrar a la pantalla no marca nada; esto si. El backend valida periodo ACTIVO,
   * horario vigente y lista con clientes, y responde 400 con el motivo: NO se
   * traga el error, porque el motivo es justo lo que el asesor tiene que leer.
   */
  iniciarSeguimiento(idAsesor: number, idSubcartera?: number | null): Observable<InicioSeguimiento> {
    const params = idSubcartera ? `?idSubcartera=${idSubcartera}` : '';
    return this.http.post<InicioSeguimiento>(
      `${this.baseUrl}/motor/iniciar/${idAsesor}${params}`, {}
    );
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

  // ==================== LISTA DEL ASESOR ====================

  /**
   * Si este asesor recibiria clientes de su subcartera.
   *
   * El reparto sale de Personal, no del permiso de la subcartera: tener el rol no
   * alcanza para que te toque un cliente. La tarjeta de Seguimiento del tablero
   * mira esto ademas de la ventana horaria, porque antes solo miraba la hora y
   * quien tenia el permiso pero no ficha la veia vacia todo el mes.
   *
   * Ante cualquier fallo devuelve false: sin confirmacion de que recibe clientes,
   * la tarjeta no se muestra. Es el lado seguro.
   */
  miFicha(idAsesor: number, idSubcartera: number): Observable<boolean> {
    return this.http.get<{ idSubcartera: number | null; enPersonal: boolean }>(
      `${this.baseUrl}/mi-ficha/${idAsesor}?idSubcartera=${idSubcartera}`
    ).pipe(
      map(r => r?.enPersonal === true),
      catchError(() => of(false))
    );
  }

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
