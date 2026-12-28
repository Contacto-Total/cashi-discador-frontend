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

/** Las reglas de negociación de una subcartera: qué ofrece y cómo se fracciona. */
export interface ReglasSubcartera {
  /** `capital@1-7:18,importe_cancelacion_minimo:4`: campo, días del mes y tope de cuotas. */
  escalonesCastigo: string | null;
  pagoMinimo: number | null;
  pagoMinimoDolares: number | null;
  montos: MontoCatalogo[];
  enFlujo: string[];
  /** Cuántas veces la primera cuota supera a cada una de las siguientes. */
  vecesPrimeraCuota: number | null;
  diasPrimeraCuota: number | null;
  /** `SOL` trunca al sol y deja los céntimos en la primera cuota. */
  reparto: string | null;
  /** `ANTERIOR_HABIL` adelanta la fecha que cae en día no hábil. */
  calendario: string | null;
  diasPorDefecto: number;
}

/** Lo que se guarda de una vez. */
export interface CambiosReglas {
  escalonesCastigo: string;
  pagoMinimo: number | null;
  pagoMinimoDolares: number | null;
  vecesPrimeraCuota: number | null;
  diasPrimeraCuota: number | null;
  reparto: string | null;
  calendario: string | null;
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
export class ReglasNegociacionService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/bot-admin`;

  /** Las subcarteras que se trabajan: con asesores vigentes o con regla propia. */
  getSubcarterasConReglas(): Observable<number[]> {
    return this.http.get<number[]>(`${this.apiUrl}/subcarteras/reglas-negociacion`);
  }

  getReglas(idSubcartera: number, idInquilino: number, idCartera: number): Observable<ReglasSubcartera> {
    return this.http.get<ReglasSubcartera>(`${this.apiUrl}/subcarteras/${idSubcartera}/reglas-negociacion`,
      { params: { idInquilino, idCartera } });
  }

  guardar(idSubcartera: number, cuerpo: CambiosReglas): Observable<unknown> {
    return this.http.put(`${this.apiUrl}/subcarteras/${idSubcartera}/reglas-negociacion`, cuerpo);
  }
}
