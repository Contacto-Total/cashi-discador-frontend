import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface FeriadoDia {
  id?: number;
  fecha: string;
  nombre: string;
  horaInicio?: string | null;
  horaFin?: string | null;
  maxLlamadasSimultaneas?: number | null;
  intentosMaximos?: number | null;
  activo?: boolean;
  usuario?: string | null;
}

export interface FeriadoFiltro {
  fieldCode: string;
  fieldName?: string;
  selectedValues: string;
}

export interface FeriadoColaRequest {
  nombre?: string | null;
  idDia?: number | null;
  fecha: string;
  idInquilino: number;
  idCartera: number;
  idSubcartera: number;
  intentosMaximos?: number | null;
  filtros: FeriadoFiltro[];
}

export interface FeriadoCola {
  id: number;
  nombre: string;
  fecha: string;
  idDia?: number | null;
  nombreFeriado: string | null;
  horaInicio?: string | null;
  horaFin?: string | null;
  feriadoActivo: boolean;
  idInquilino: number;
  idCartera: number;
  idSubcartera: number;
  nombreSubcartera: string | null;
  intentosMaximos: number;
  estado: 'ACTIVA' | 'PAUSADA';
  filtros: FeriadoFiltro[];
  usuario: string | null;
  total: number;
  pendientes: number;
  enLlamada: number;
  completadas: number;
}

export interface FeriadoContacto {
  id: number;
  idCliente: number;
  documento: string | null;
  nombreCliente?: string | null;
  telefono: string;
  estado: string;
  intentos: number;
  maxIntentos: number;
  resultado: string | null;
  uuidUltimaLlamada: string | null;
  prueba: boolean;
  proximoIntentoAt: string | null;
  fechaActualizacion: string;
}

export interface FeriadoTurno {
  seg: number;
  quien: 'BOT' | 'CLIENTE' | 'SISTEMA';
  texto: string;
}

export interface FeriadoInteraccion {
  uuidLlamada: string;
  telefono: string | null;
  estado: string;
  amdResultado: string | null;
  identidadConfirmada: boolean;
  opciones: string | null;
  duracionSeg: number | null;
  inicio: string | null;
  fin: string | null;
  transcripcion: FeriadoTurno[];
  tieneAudio: boolean;
}

export interface FeriadoArmado {
  candidatos: number;
  filtrados: number;
  duplicados: number;
  entran: number;
  heredados?: number;
  enHorarioAnterior?: number;
  idCola?: number;
}

export interface FeriadoReporteFila {
  fecha: string;
  nombreFeriado: string | null;
  cartera: string | null;
  subcartera: string | null;
  marcadas: number;
  contestadas: number;
  identidadConfirmada: number;
  opcionDeuda: number;
  opcionFecha: number;
  opcionCanales: number;
  opcionAsesor: number;
  opcionDescuento: number;
  opcionCarta: number;
  solicitudesAsesor: number;
  duracionPromedioSeg: number | null;
}

export interface FeriadoFiltroLlamadas {
  idCola: number | null;
  desde: string;
  hasta: string;
  buscar: string;
  estado?: string | null;
  opcion?: string | null;
  idSubcartera?: number | null;
}

export interface FeriadoOpcionMenu {
  codigo: string;
  etiqueta: string;
}

export interface FeriadoConsultasSubcartera {
  idSubcartera: number | null;
  subcartera: string | null;
  cartera?: string | null;
  proveedor?: string | null;
  total: number;
  deuda: number;
  fecha: number;
  canales: number;
  asesor: number;
  descuento: number;
  carta: number;
  menu: FeriadoOpcionMenu[] | null;
}

export interface FeriadoResumenLlamadas {
  total: number;
  contestadas: number;
  identidad: number;
  usaronMenu: number;
  deuda: number;
  fecha: number;
  canales: number;
  asesor: number;
  descuento: number;
  carta: number;
  duracionProm: number | null;
  porEstado: Record<string, number>;
  porHora: { hora: number; marcadas: number; contestadas: number }[];
  porSubcartera?: FeriadoConsultasSubcartera[];
}

export interface FeriadoLlamadaFila {
  uuidLlamada: string;
  inicio: string | null;
  telefono: string | null;
  documento: string | null;
  idCola: number | null;
  cola: string | null;
  prueba: boolean;
  idSubcartera: number | null;
  estado: string;
  identidadConfirmada: boolean;
  opciones: string | null;
  duracionSeg: number | null;
  pidioAsesor: boolean;
}

export interface FeriadoLlamadaExportada {
  inicio: string | null;
  feriado: string | null;
  cola: string | null;
  prueba: boolean;
  proveedor: string | null;
  cartera: string | null;
  subcartera: string | null;
  documento: string | null;
  cliente: string | null;
  telefono: string | null;
  estado: string;
  contestada: boolean;
  identidadConfirmada: boolean;
  consultas: string | null;
  pidioAsesor: boolean;
  llamarEl: string | null;
  duracionSeg: number | null;
}

export interface FeriadoPaginaLlamadas {
  total: number;
  pagina: number;
  tamano: number;
  filas: FeriadoLlamadaFila[];
}

export interface FeriadoSolicitud {
  id: number;
  fechaFeriado: string;
  fechaLlamada: string;
  idSubcartera: number;
  proveedor?: string | null;
  nombreCartera?: string | null;
  nombreSubcartera?: string | null;
  documento: string | null;
  telefono: string | null;
  estado: 'PENDIENTE' | 'ATENDIDA';
  atendidaPor: string | null;
  atendidaAt: string | null;
}

@Injectable({ providedIn: 'root' })
export class BotFeriadoService {
  private readonly api = `${environment.apiUrl}/bot-feriado`;
  private readonly botAdmin = `${environment.apiUrl}/bot-admin`;

  constructor(private http: HttpClient) {}

  getDias(soloProximos = false): Observable<FeriadoDia[]> {
    return this.http.get<FeriadoDia[]>(`${this.api}/dias`, { params: { soloProximos } });
  }
  guardarDia(d: FeriadoDia): Observable<FeriadoDia> {
    return this.http.post<FeriadoDia>(`${this.api}/dias`, d);
  }
  cargarNacionales(anio: number): Observable<{ anio: number; creados: number; existentes: number }> {
    return this.http.post<{ anio: number; creados: number; existentes: number }>(`${this.api}/dias/nacionales`, null, { params: { anio } });
  }
  eliminarDia(id: number): Observable<void> {
    return this.http.delete<void>(`${this.api}/dias/${id}`);
  }

  getColas(): Observable<FeriadoCola[]> {
    return this.http.get<FeriadoCola[]>(`${this.api}/colas`);
  }
  crearCola(c: FeriadoColaRequest): Observable<FeriadoArmado> {
    return this.http.post<FeriadoArmado>(`${this.api}/colas`, c);
  }
  editarCola(id: number, c: FeriadoColaRequest): Observable<FeriadoArmado> {
    return this.http.put<FeriadoArmado>(`${this.api}/colas/${id}`, c);
  }
  previewCola(c: FeriadoColaRequest, idCola?: number | null): Observable<FeriadoArmado> {
    const params: Record<string, number> = idCola ? { idCola } : {};
    return this.http.post<FeriadoArmado>(`${this.api}/colas/preview`, c, { params });
  }
  rearmarCola(id: number): Observable<FeriadoArmado> {
    return this.http.post<FeriadoArmado>(`${this.api}/colas/${id}/armar`, {});
  }
  iniciarCola(id: number): Observable<unknown> {
    return this.http.post(`${this.api}/colas/${id}/iniciar`, {});
  }
  pausarCola(id: number): Observable<unknown> {
    return this.http.post(`${this.api}/colas/${id}/pausar`, {});
  }
  eliminarCola(id: number): Observable<void> {
    return this.http.delete<void>(`${this.api}/colas/${id}`);
  }
  getContactos(id: number): Observable<FeriadoContacto[]> {
    return this.http.get<FeriadoContacto[]>(`${this.api}/colas/${id}/contactos`);
  }
  llamadaPrueba(id: number, telefono: string, documento?: string | null): Observable<FeriadoContacto> {
    return this.http.post<FeriadoContacto>(`${this.api}/colas/${id}/prueba`, { telefono, documento });
  }

  getInteraccion(uuid: string): Observable<FeriadoInteraccion> {
    return this.http.get<FeriadoInteraccion>(`${this.api}/interacciones/${encodeURIComponent(uuid)}`);
  }
  getAudio(uuid: string): Observable<Blob> {
    return this.http.get(`${this.api}/interacciones/${encodeURIComponent(uuid)}/audio`, { responseType: 'blob' });
  }

  getReporte(desde: string, hasta: string, idCola: number | null): Observable<FeriadoReporteFila[]> {
    const params: Record<string, string> = { desde, hasta };
    if (idCola != null) params['idCola'] = String(idCola);
    return this.http.get<FeriadoReporteFila[]>(`${this.api}/reporte`, { params });
  }
  getResumenLlamadas(f: FeriadoFiltroLlamadas): Observable<FeriadoResumenLlamadas> {
    return this.http.get<FeriadoResumenLlamadas>(`${this.api}/llamadas/resumen`, { params: this.paramsLlamadas(f) });
  }
  getLlamadas(f: FeriadoFiltroLlamadas, pagina: number, tamano: number): Observable<FeriadoPaginaLlamadas> {
    const params = { ...this.paramsLlamadas(f), pagina: String(pagina), tamano: String(tamano) };
    return this.http.get<FeriadoPaginaLlamadas>(`${this.api}/llamadas`, { params });
  }
  exportarLlamadas(f: FeriadoFiltroLlamadas): Observable<FeriadoLlamadaExportada[]> {
    return this.http.get<FeriadoLlamadaExportada[]>(`${this.api}/llamadas/exportar`, { params: this.paramsLlamadas(f) });
  }
  private paramsLlamadas(f: FeriadoFiltroLlamadas): Record<string, string> {
    const p: Record<string, string> = { desde: f.desde, hasta: f.hasta };
    if (f.idCola != null) p['idCola'] = String(f.idCola);
    if (f.buscar.trim()) p['buscar'] = f.buscar.trim();
    if (f.estado) p['estado'] = f.estado;
    if (f.opcion) p['opcion'] = f.opcion;
    if (f.idSubcartera != null) p['idSubcartera'] = String(f.idSubcartera);
    return p;
  }
  getSolicitudes(estado?: string | null): Observable<FeriadoSolicitud[]> {
    return this.http.get<FeriadoSolicitud[]>(`${this.api}/solicitudes`, { params: estado ? { estado } : {} });
  }
  atenderSolicitud(id: number): Observable<FeriadoSolicitud> {
    return this.http.post<FeriadoSolicitud>(`${this.api}/solicitudes/${id}/atender`, {});
  }

  getProveedores(): Observable<any[]> {
    return this.http.get<any[]>(`${environment.gatewayUrl}/comisiones/inquilinos`);
  }
  getCarteras(idInquilino: number): Observable<any[]> {
    return this.http.get<any[]>(`${environment.gatewayUrl}/comisiones/carteras`, { params: { idInquilino } });
  }
  getSubcarteras(idCartera: number): Observable<any[]> {
    return this.http.get<any[]>(`${environment.gatewayUrl}/comisiones/subcarteras`, { params: { idCartera } });
  }
  getCampos(idInquilino: number, idCartera: number, idSubcartera: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.botAdmin}/subcarteras/${idSubcartera}/campos`, { params: { idInquilino, idCartera } });
  }
  getValores(idInquilino: number, idCartera: number, idSubcartera: number, campo: string): Observable<any[]> {
    return this.http.get<any[]>(
      `${this.botAdmin}/subcarteras/${idSubcartera}/campos/${encodeURIComponent(campo)}/valores`,
      { params: { idInquilino, idCartera } });
  }
}
