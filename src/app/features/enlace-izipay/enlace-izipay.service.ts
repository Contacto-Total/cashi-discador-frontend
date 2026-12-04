import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface DatosIzipay {
  estudio: string;
  dni: string;
  nombreCompleto: string;
  numCuentaPmcp: string;
  facilidad: string;
  fechaVencimiento: string;
  importe: string;
  celular: string;
  correo: string;
}

@Injectable({ providedIn: 'root' })
export class EnlaceIzipayService {
  private readonly baseUrl = `${environment.gatewayUrl}/v2/enlace-izipay`;

  constructor(private http: HttpClient) {}

  private headers(): HttpHeaders {
    const token = sessionStorage.getItem('callcenter_token');
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': token ? `Bearer ${token}` : ''
    });
  }

  buscarPorDni(dni: string): Observable<DatosIzipay> {
    return this.http.get<DatosIzipay>(`${this.baseUrl}/${dni}`, { headers: this.headers() });
  }
}
