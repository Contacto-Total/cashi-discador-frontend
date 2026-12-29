import { Injectable } from '@angular/core';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** Una cartera subida (inicial o diaria) con su copia completa guardada. */
export interface CargaCartera {
  id: number;
  tipo: 'INICIAL' | 'ACTUALIZACION';
  fechaCartera: string;      // yyyy-MM-dd
  nombreArchivo: string | null;
  fechaSubida: string;       // yyyy-MM-ddTHH:mm:ss
  registros: number;
}

/** Qué se descarga de cada día: carga inicial, carga diaria (tal como se subieron) o la cartera con gestión. */
export type OpcionDescarga = 'ASIGNACION' | 'DIARIA' | 'GESTION';

export interface EstadoDescarga {
  id: string;
  estado: 'PROCESANDO' | 'LISTO' | 'ERROR';
  mensaje: string;
  avisos: string[];
  nombreArchivo: string | null;
}

/** REQ-2026-0049: Reportes > Cartera actualizada. */
@Injectable({ providedIn: 'root' })
export class CarteraActualizadaReportService {
  private readonly baseUrl = `${environment.gatewayUrl}/reportes/cartera-actualizada`;

  constructor(private http: HttpClient) {}

  /** La última cartera subida de la subcartera; null si todavía no hay ninguna. */
  ultima(idSubcartera: number): Observable<CargaCartera | null> {
    return this.http.get<CargaCartera | null>(`${this.baseUrl}/ultima`, {
      params: new HttpParams().set('idSubcartera', idSubcartera)
    });
  }

  cargas(idSubcartera: number, desde: string, hasta: string): Observable<CargaCartera[]> {
    return this.http.get<CargaCartera[]>(`${this.baseUrl}/cargas`, {
      params: new HttpParams().set('idSubcartera', idSubcartera).set('desde', desde).set('hasta', hasta)
    });
  }

  iniciarDescarga(idSubcartera: number, ids: number[], opciones: OpcionDescarga[]): Observable<EstadoDescarga> {
    return this.http.post<EstadoDescarga>(`${this.baseUrl}/descargas`, { idSubcartera, ids, opciones });
  }

  estadoDescarga(id: string): Observable<EstadoDescarga> {
    return this.http.get<EstadoDescarga>(`${this.baseUrl}/descargas/${id}`);
  }

  archivo(id: string): Observable<HttpResponse<Blob>> {
    return this.http.get(`${this.baseUrl}/descargas/${id}/archivo`, { responseType: 'blob', observe: 'response' });
  }
}
