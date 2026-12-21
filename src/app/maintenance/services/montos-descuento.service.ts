import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Un monto del catálogo de la subcartera. `enFlujo` es si el bot sabe negociar con él. */
export interface MontoCatalogo {
  campo: string;
  etiqueta: string;
  descripcion: string;
  enFlujo: boolean;
}

/** Lo que la subcartera autoriza a ofrecer, tal como se guarda. */
export interface MontosSubcartera {
  /** `capital@1-7:18,importe_cancelacion_minimo:4`: campo, días del mes y tope de cuotas. */
  escalonesCastigo: string | null;
  pagoMinimo: number | null;
  pagoMinimoDolares: number | null;
  montos: MontoCatalogo[];
  enFlujo: string[];
}

/** Subcartera del panel lateral. */
export interface SubcarteraMontos {
  idSubcartera: number;
  idInquilino: number;
  idCartera: number;
  cliente: string;
  cartera: string;
  subcartera: string;
}

@Injectable({ providedIn: 'root' })
export class MontosDescuentoService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/bot`;

  getMontos(idSubcartera: number, idInquilino: number, idCartera: number): Observable<MontosSubcartera> {
    return this.http.get<MontosSubcartera>(`${this.apiUrl}/subcarteras/${idSubcartera}/montos`,
      { params: { idInquilino, idCartera } });
  }

  guardar(idSubcartera: number, cuerpo: { escalonesCastigo: string; pagoMinimo: number | null; pagoMinimoDolares: number | null }): Observable<unknown> {
    return this.http.put(`${this.apiUrl}/subcarteras/${idSubcartera}/montos`, cuerpo);
  }
}
