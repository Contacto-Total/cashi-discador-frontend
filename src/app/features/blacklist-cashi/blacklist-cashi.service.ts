import { Injectable } from '@angular/core';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** REQ-043: pantalla Blacklist (cliente, teléfono o correo; entidad o subcartera). */

export type TipoBloqueo = 'CLIENTE' | 'TELEFONO' | 'CORREO';
export type AlcanceBloqueo = 'ENTIDAD' | 'SUBCARTERA';
export type EstadoBloqueo = 'VIGENTE' | 'VENCIDO' | 'LEVANTADO' | 'CERRADO';

export interface SubcarteraOpcion { id: number; nombre: string; }
export interface CarteraOpcion { id: number; nombre: string; subcarteras: SubcarteraOpcion[]; }
export interface EntidadOpcion { id: number; nombre: string; carteras: CarteraOpcion[]; }
export interface Contexto { entidades: EntidadOpcion[]; puedeRegistrar: boolean; puedeEntidad: boolean; }

export interface Bloqueo {
  id: number;
  documento: string;
  nombreCliente: string | null;
  tipo: TipoBloqueo;
  contacto: string | null;
  subtipo: string | null;
  telefonos: number | null;
  correos: number | null;
  alcance: AlcanceBloqueo;
  idInquilino: number;
  nombreInquilino: string | null;
  idCartera: number | null;
  nombreCartera: string | null;
  idSubcartera: number | null;
  nombreSubcartera: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  motivo: string | null;
  estado: EstadoBloqueo;
  fechaRegistro: string | null;
  usuarioRegistra: string | null;
  fechaCierre: string | null;
  motivoCierre: string | null;
  usuarioCierre: string | null;
}

export interface Pagina { items: Bloqueo[]; total: number; vigentes: number; historial: number; pagina: number; tamano: number; }

/** Una persona en la lista, con el resumen de lo que tiene bloqueado hoy. */
export interface Persona {
  documento: string;
  nombreCliente: string | null;
  bloqueos: number;
  vigentes: number;
  cliente: boolean;
  telefonos: number;
  correos: number;
  entidad: boolean;
  sinFecha: boolean;
  hasta: string | null;
  ultimo: string | null;
  usuario: string | null;
}

export interface PaginaPersonas { items: Persona[]; total: number; vigentes: number; historial: number; pagina: number; tamano: number; }

export interface Movimiento {
  accion: 'REGISTRO' | 'CAMBIO_FECHA' | 'LEVANTAMIENTO' | 'CIERRE_AUTOMATICO';
  fechaFinAnterior: string | null;
  fechaFinNueva: string | null;
  motivo: string | null;
  usuario: string | null;
  fecha: string;
}

export interface Detalle { bloqueo: Bloqueo; movimientos: Movimiento[]; otrosBloqueos: Bloqueo[]; puedeModificar: boolean; }

export interface ContactoCliente {
  tipo: 'TELEFONO' | 'CORREO';
  valor: string;
  subtipo: string | null;
  estadoContactabilidad: string | null;
  bloqueado: boolean;
  idBloqueo: number | null;
  motivoBloqueo: string | null;
  alcanceBloqueo: AlcanceBloqueo | null;
  fechaFinBloqueo: string | null;
  /** Está fuera solo por el bloqueo del cliente entero: al levantarlo, queda libre. */
  porCliente: boolean;
}

export interface Ficha {
  idCliente: number;
  documento: string;
  nombre: string;
  idInquilino: number;
  nombreInquilino: string;
  idCartera: number;
  nombreCartera: string;
  idSubcartera: number;
  nombreSubcartera: string;
  idBloqueoCliente: number | null;
  telefonos: ContactoCliente[];
  correos: ContactoCliente[];
  asignaciones: { nombreInquilino: string; nombreCartera: string; nombreSubcartera: string; estado: string; fechaImportacion: string | null }[];
  movimientos: { identificadorDeuda: string; producto: string | null; fechaIngreso: string | null; fechaRetiro: string | null }[];
}

export interface NuevoBloqueo {
  idSubcartera: number;
  documento: string;
  cliente: boolean;
  telefonos: string[];
  correos: string[];
  alcance: AlcanceBloqueo;
  motivo: string;
  fechaFin: string | null;
}

export interface FilaCarga {
  fila: number; dni: string; cliente: string | null; tipo: string; contacto: string; motivo: string; hasta: string;
  seCarga: boolean; observacion: string | null; campoObservado: string | null;
  /** Se carga igual, pero conviene saberlo (p. ej. el número no estaba en su ficha). */
  aviso: string | null;
}

export interface VistaPrevia {
  archivo: string; leidas: number; seCargan: number; noSeCargan: number;
  clientes: number; telefonos: number; correos: number; filas: FilaCarga[];
}

@Injectable({ providedIn: 'root' })
export class BlacklistCashiService {
  private readonly base = `${environment.apiUrl}/admin/blacklist`; // /api/admin ya va al discador por el gateway

  constructor(private readonly http: HttpClient) {}

  contexto(): Observable<Contexto> {
    return this.http.get<Contexto>(`${this.base}/contexto`);
  }

  personas(f: { idSubcartera: number; vista: 'VIGENTES' | 'HISTORIAL'; q?: string; tipo?: string; alcance?: string; pagina: number; tamano: number }): Observable<PaginaPersonas> {
    let params = new HttpParams()
      .set('idSubcartera', f.idSubcartera).set('vista', f.vista).set('pagina', f.pagina).set('tamano', f.tamano);
    if (f.q) params = params.set('q', f.q);
    if (f.tipo) params = params.set('tipo', f.tipo);
    if (f.alcance) params = params.set('alcance', f.alcance);
    return this.http.get<PaginaPersonas>(`${this.base}/personas`, { params });
  }

  /** Todos los bloqueos de una persona en esa subcartera (y los de su entidad). */
  dePersona(idSubcartera: number, dni: string): Observable<Pagina> {
    return this.listar({ idSubcartera, vista: 'HISTORIAL', dni, pagina: 0, tamano: 200 });
  }

  listar(f: { idSubcartera: number; vista: 'VIGENTES' | 'HISTORIAL'; q?: string; dni?: string; tipo?: string; alcance?: string; pagina: number; tamano: number }): Observable<Pagina> {
    let params = new HttpParams()
      .set('idSubcartera', f.idSubcartera).set('vista', f.vista).set('pagina', f.pagina).set('tamano', f.tamano);
    if (f.q) params = params.set('q', f.q);
    if (f.dni) params = params.set('dni', f.dni);
    if (f.tipo) params = params.set('tipo', f.tipo);
    if (f.alcance) params = params.set('alcance', f.alcance);
    return this.http.get<Pagina>(this.base, { params });
  }

  detalle(id: number, idSubcartera: number): Observable<Detalle> {
    return this.http.get<Detalle>(`${this.base}/${id}`, { params: { idSubcartera } });
  }

  buscarClientes(idSubcartera: number, q: string): Observable<Ficha[]> {
    return this.http.get<Ficha[]>(`${this.base}/clientes`, { params: { idSubcartera, q } });
  }

  ficha(idSubcartera: number, dni: string): Observable<Ficha> {
    return this.http.get<Ficha>(`${this.base}/ficha`, { params: { idSubcartera, dni } });
  }

  registrar(req: NuevoBloqueo): Observable<{ registrados: number; omitidos: string[] }> {
    return this.http.post<{ registrados: number; omitidos: string[] }>(this.base, req);
  }

  levantar(id: number, motivo: string): Observable<void> {
    return this.http.post<void>(`${this.base}/${id}/levantar`, { motivo });
  }

  cambiarFechaFin(id: number, fechaFin: string | null): Observable<void> {
    return this.http.post<void>(`${this.base}/${id}/fecha-fin`, { fechaFin });
  }

  plantilla(idSubcartera: number): Observable<HttpResponse<Blob>> {
    return this.http.get(`${this.base}/plantilla`, { params: { idSubcartera }, responseType: 'blob', observe: 'response' });
  }

  vistaPrevia(idSubcartera: number, alcance: AlcanceBloqueo, archivo: File): Observable<VistaPrevia> {
    return this.http.post<VistaPrevia>(`${this.base}/carga/vista-previa`, this.formulario(idSubcartera, alcance, archivo));
  }

  cargar(idSubcartera: number, alcance: AlcanceBloqueo, archivo: File): Observable<{ registrados: number; observadas: number }> {
    return this.http.post<{ registrados: number; observadas: number }>(`${this.base}/carga`, this.formulario(idSubcartera, alcance, archivo));
  }

  private formulario(idSubcartera: number, alcance: AlcanceBloqueo, archivo: File): FormData {
    const fd = new FormData();
    fd.append('idSubcartera', String(idSubcartera));
    fd.append('alcance', alcance);
    fd.append('archivo', archivo, archivo.name);
    return fd;
  }
}
