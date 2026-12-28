import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { timeout } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import {
  HeaderConfiguration,
  CreateHeaderConfigurationRequest,
  UpdateHeaderConfigurationRequest,
  BulkCreateHeaderConfigurationRequest,
  LoadType,
  HeaderAlias,
  AddAliasRequest,
  ResolveHeadersRequest,
  HeaderResolutionResult,
  CreateNewHeaderFromColumnRequest,
  IgnoreColumnRequest,
  HeaderChangeHistory,
  ImportPreviewResult,
  ImportFromSubPortfolioRequest,
  ImportResult
} from '../models/header-configuration.model';

@Injectable({
  providedIn: 'root'
})
export class HeaderConfigurationService {
  private baseUrl = `${environment.tipificacionUrl}/system-config/header-configurations`;

  constructor(private http: HttpClient) {}

  /**
   * Obtiene todas las configuraciones de cabeceras de una subcartera
   */
  getBySubPortfolio(subPortfolioId: number): Observable<HeaderConfiguration[]> {
    return this.http.get<HeaderConfiguration[]>(`${this.baseUrl}/subportfolio/${subPortfolioId}`);
  }

  /**
   * Obtiene todas las configuraciones de cabeceras de una subcartera filtradas por tipo de carga
   */
  getBySubPortfolioAndLoadType(subPortfolioId: number, loadType: LoadType): Observable<HeaderConfiguration[]> {
    return this.http.get<HeaderConfiguration[]>(`${this.baseUrl}/subportfolio/${subPortfolioId}/load-type/${loadType}`);
  }

  /**
   * Obtiene una configuración específica por ID
   */
  getById(id: number): Observable<HeaderConfiguration> {
    return this.http.get<HeaderConfiguration>(`${this.baseUrl}/${id}`);
  }

  /**
   * Crea una nueva configuración de cabecera
   */
  create(request: CreateHeaderConfigurationRequest): Observable<HeaderConfiguration> {
    return this.http.post<HeaderConfiguration>(this.baseUrl, request);
  }

  /**
   * Crea múltiples configuraciones en lote (para importar CSV)
   */
  createBulk(request: BulkCreateHeaderConfigurationRequest): Observable<HeaderConfiguration[]> {
    return this.http.post<HeaderConfiguration[]>(`${this.baseUrl}/bulk`, request);
  }

  /**
   * Actualiza una configuración existente
   */
  update(id: number, request: UpdateHeaderConfigurationRequest): Observable<HeaderConfiguration> {
    return this.http.put<HeaderConfiguration>(`${this.baseUrl}/${id}`, request);
  }

  /**
   * Elimina una configuración
   */
  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }

  /**
   * Elimina todas las configuraciones de una subcartera y tipo de carga específicos
   */
  deleteAllBySubPortfolioAndLoadType(subPortfolioId: number, loadType: LoadType): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/subportfolio/${subPortfolioId}/load-type/${loadType}`);
  }

  /**
   * Cuenta cuántas configuraciones tiene una subcartera
   */
  countBySubPortfolio(subPortfolioId: number): Observable<number> {
    return this.http.get<number>(`${this.baseUrl}/subportfolio/${subPortfolioId}/count`);
  }

  /**
   * Importa datos masivos a la tabla dinámica de una subcartera
   * Timeout de 10 minutos para cargas grandes
   */
  importData(subPortfolioId: number, loadType: LoadType, data: any[]): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/subportfolio/${subPortfolioId}/import-data`, {
      subPortfolioId,
      loadType,
      data
    }).pipe(timeout(600000));
  }

  /**
   * Actualiza datos complementarios en la tabla dinámica existente
   * Usado para archivos como PKM y Facilidades que actualizan columnas específicas
   * de registros existentes basándose en un campo de enlace (linkField)
   * Timeout de 10 minutos para cargas grandes
   */
  updateComplementaryData(subPortfolioId: number, loadType: LoadType, data: any[], linkField: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/subportfolio/${subPortfolioId}/update-complementary`, {
      subPortfolioId,
      loadType,
      data,
      linkField
    }).pipe(timeout(600000));
  }

  /**
   * Importa datos de carga diaria
   * Esta operación:
   * 1. Inserta/Actualiza datos en la tabla ACTUALIZACION (histórico diario)
   * 2. Actualiza los registros correspondientes en la tabla INICIAL (tabla maestra)
   * 3. Sincroniza los clientes SOLO desde la tabla INICIAL
   *
   * @param subPortfolioId ID de la subcartera
   * @param data Datos a importar
   * @param linkField Campo de enlace para vincular con tabla inicial
   */
  importDailyData(subPortfolioId: number, data: any[], linkField: string, fileName: string): Observable<any> {
    // Timeout de 10 minutos para cargas grandes (600000ms)
    return this.http.post<any>(`${this.baseUrl}/subportfolio/${subPortfolioId}/import-daily`, {
      subPortfolioId,
      data,
      linkField,
      fileName
    }).pipe(timeout(600000));
  }

  /**
   * REQ-2026-0049: guarda la copia completa de la cartera subida (todas sus columnas, con el texto
   * de cada celda tal como vino), para descargarla desde Reportes > Cartera actualizada.
   */
  guardarCopiaCartera(subPortfolioId: number, loadType: 'INICIAL' | 'ACTUALIZACION', fileName: string,
                      columnas: string[], filas: string[][]): Observable<{ fechaCartera: string; registros: number }> {
    return this.http.post<{ fechaCartera: string; registros: number }>(
      `${this.baseUrl}/subportfolio/${subPortfolioId}/load-copy`,
      { loadType, fileName, columnas, filas }
    ).pipe(timeout(600000));
  }

  // ==================== Resolución de cabeceras ====================

  /**
   * Resuelve las cabeceras del Excel contra las configuradas
   * Identifica cabeceras coincidentes, no reconocidas e ignoradas
   */
  resolveHeaders(request: ResolveHeadersRequest): Observable<HeaderResolutionResult> {
    return this.http.post<HeaderResolutionResult>(`${this.baseUrl}/resolve-headers`, request);
  }

  // ==================== Gestión de Alias ====================

  /**
   * Obtiene todos los alias de una cabecera específica
   */
  getAliases(headerConfigId: number): Observable<HeaderAlias[]> {
    return this.http.get<HeaderAlias[]>(`${this.baseUrl}/${headerConfigId}/aliases`);
  }

  /**
   * Agrega un nuevo alias a una cabecera
   */
  addAlias(headerConfigId: number, request: AddAliasRequest): Observable<HeaderAlias> {
    return this.http.post<HeaderAlias>(`${this.baseUrl}/${headerConfigId}/aliases`, request);
  }

  /**
   * Elimina un alias
   */
  removeAlias(aliasId: number, username: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/aliases/${aliasId}`, {
      params: { username }
    });
  }

  // ==================== Crear cabecera desde columna ====================

  /**
   * Crea una nueva cabecera desde una columna no reconocida del Excel
   */
  createFromColumn(request: CreateNewHeaderFromColumnRequest): Observable<HeaderConfiguration> {
    return this.http.post<HeaderConfiguration>(`${this.baseUrl}/create-from-column`, request);
  }

  // ==================== Columnas ignoradas ====================

  /**
   * Marca una columna como ignorada
   */
  ignoreColumn(request: IgnoreColumnRequest): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/ignore-column`, request);
  }

  /**
   * Obtiene la lista de columnas ignoradas para una subcartera y tipo de carga
   */
  getIgnoredColumns(subPortfolioId: number, loadType: LoadType): Observable<string[]> {
    return this.http.get<string[]>(`${this.baseUrl}/subportfolio/${subPortfolioId}/load-type/${loadType}/ignored-columns`);
  }

  /**
   * Reactiva una columna previamente ignorada
   */
  reactivateColumn(subPortfolioId: number, loadType: LoadType, columnName: string, username: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/subportfolio/${subPortfolioId}/load-type/${loadType}/ignored-columns/${encodeURIComponent(columnName)}`, {
      params: { username }
    });
  }

  // ==================== Historial de cambios ====================

  /**
   * Obtiene el historial de cambios de cabeceras de una subcartera
   */
  getChangeHistory(subPortfolioId: number): Observable<HeaderChangeHistory[]> {
    return this.http.get<HeaderChangeHistory[]>(`${this.baseUrl}/subportfolio/${subPortfolioId}/change-history`);
  }

  // ==================== Importar desde otra subcartera ====================

  /**
   * Obtiene un preview de la importación de cabeceras desde otra subcartera
   * Muestra qué cabeceras se importarían y cuáles tienen conflictos
   */
  previewImportFromSubPortfolio(
    targetSubPortfolioId: number,
    sourceSubPortfolioId: number,
    loadType: LoadType
  ): Observable<ImportPreviewResult> {
    return this.http.get<ImportPreviewResult>(
      `${this.baseUrl}/subportfolio/${targetSubPortfolioId}/import-preview`,
      {
        params: {
          sourceSubPortfolioId: sourceSubPortfolioId.toString(),
          loadType: loadType
        }
      }
    );
  }

  /**
   * Importa configuraciones de cabeceras desde otra subcartera
   * @param targetSubPortfolioId ID de la subcartera destino
   * @param request Datos de la importación incluyendo resolución de conflictos
   */
  importFromSubPortfolio(
    targetSubPortfolioId: number,
    request: ImportFromSubPortfolioRequest
  ): Observable<ImportResult> {
    return this.http.post<ImportResult>(
      `${this.baseUrl}/subportfolio/${targetSubPortfolioId}/import-from-subportfolio`,
      request
    );
  }
}
