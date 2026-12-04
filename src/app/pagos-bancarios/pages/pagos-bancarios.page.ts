import { Component, signal, computed, OnInit, inject } from '@angular/core';
import { MenuPermissionService } from '../../core/services/menu-permission.service';
import { FormatService } from '@/shared/services/format.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BcpPagosService } from '../services/bcp-pagos.service';
import { AuthService } from '../../core/services/auth.service';
import { AlcanceService } from '../../core/services/alcance.service';
import { TenantService } from '../../maintenance/services/tenant.service';
import { PortfolioService } from '../../maintenance/services/portfolio.service';
import { Tenant } from '../../maintenance/models/tenant.model';
import { Portfolio, SubPortfolio } from '../../maintenance/models/portfolio.model';
import {
  BcpArchivoResultado,
  BcpPagoManualRequest,
  BcpPagoManualResponse,
  BcpPagoManual,
  BcpPagoManualFiltros,
  AprobarArchivoBcpResponse,
  PagoBancoPendiente,
  PagoBancoPorResolver,
  PrevalidacionArchivoBcp,
  ResumenConciliacionCliente
} from '../models/bcp-archivo.model';
import { aFechaIso, esClienteInterbank, infoCategoria, montoMoneda } from '../models/categoria-pago';
import { ArchivoDropzoneWidget } from '../widgets/archivo-dropzone.widget';
import { BcpPagosPendientesWidget } from '../widgets/bcp-pagos-pendientes.widget';
import { PagoPendienteControlesDialogWidget } from '../widgets/pago-pendiente-controles-dialog.widget';
import { BcpPrevalidacionArchivoWidget } from '../widgets/bcp-prevalidacion-archivo.widget';
import { BcpPagosDuplicadosWidget } from '../widgets/bcp-pagos-duplicados.widget';
import { BcpNoProcesadosWidget } from '../widgets/bcp-no-procesados.widget';
import { ClienteResumenConciliacionDrawerWidget } from '../widgets/cliente-resumen-conciliacion-drawer.widget';
import { CorreccionClienteDialogWidget, CorreccionClienteSolicitud } from '../widgets/correccion-cliente-dialog.widget';
import { HistorialCambiosWidget } from '../widgets/historial-cambios.widget';
import { HistorialCargasBcpWidget } from '../widgets/historial-cargas-bcp.widget';
import { ConsolidadoBancoWidget } from '../widgets/consolidado-banco.widget';
import { SeparadorExcelTramoWidget } from '../widgets/separador-excel-tramo.widget';
import { PagosInterbankPage } from './pagos-interbank/pagos-interbank.page';

@Component({
  selector: 'app-pagos-bancarios',
  standalone: true,
  host: { '[class]': "vista() === 'interbank' ? 'cashi-pantalla flex min-h-0 flex-1 flex-col' : ''" },
  imports: [PagosInterbankPage, CommonModule, FormsModule, RouterLink, BcpPrevalidacionArchivoWidget, BcpPagosDuplicadosWidget, BcpNoProcesadosWidget, ClienteResumenConciliacionDrawerWidget, HistorialCargasBcpWidget, ConsolidadoBancoWidget, SeparadorExcelTramoWidget, ArchivoDropzoneWidget, BcpPagosPendientesWidget, PagoPendienteControlesDialogWidget, CorreccionClienteDialogWidget, HistorialCambiosWidget],
  template: `
    @if (vista() === 'interbank') {
      <app-pagos-interbank (salir)="vista.set('general')"></app-pagos-interbank>
    } @else if (vista() === 'general') {
    <!-- relative: contiene los elementos sr-only de la página para que no estiren el scroll -->
    <div class="relative min-h-screen bg-slate-50 dark:bg-slate-900 px-6 pb-6 pt-4">
      <!-- Header compacto: título y acciones en una sola línea -->
      <div class="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div class="min-w-0">
          <h1 class="text-xl font-bold leading-tight text-slate-800 dark:text-white">
            Pagos Bancarios
          </h1>
          <p class="text-xs text-slate-600 dark:text-slate-400">
            Carga los pagos que entrega el banco: CREP de BCP (.txt), archivo XLS de Financiera OH y archivo de Interbank
          </p>
        </div>
        <div class="flex flex-wrap justify-end gap-2">
          <a routerLink="/reportes-pagos-bancarios" class="inline-flex h-9 items-center gap-2 rounded-lg border border-blue-300 bg-white px-3.5 text-sm font-bold text-blue-700 shadow-sm transition-colors hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:border-blue-700 dark:bg-slate-800 dark:text-blue-300 dark:hover:bg-slate-700 dark:focus:ring-offset-slate-900">
            <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
            </svg>
            Descargar en Excel
          </a>
          <a
            routerLink="/correccion-pagos"
            class="inline-flex h-9 items-center gap-2 rounded-lg bg-green-700 px-3.5 text-sm font-bold !text-white shadow-sm transition-colors hover:bg-green-800 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 dark:bg-green-600 dark:hover:bg-green-700 dark:focus:ring-offset-slate-900"
          >
          <svg class="h-4 w-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
          </svg>
          Corrección de pagos
          </a>
        </div>
      </div>

      <!-- Tabs: CREP BCP, XLS OH, consolidado y, al extremo derecho, el historial -->
      <div class="mb-6">
        <div class="border-b border-slate-200 dark:border-slate-700">
          <nav class="-mb-px flex gap-8 overflow-x-auto">
            <button
              (click)="activeTab.set('masiva')"
              [class]="activeTab() === 'masiva'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300 hover:border-slate-300'"
              class="whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
              </svg>
              Carga CREP · BCP
            </button>
            <!--
              DEPRECADO (22/10/2026): "Ingreso manual" ya no se usará y queda oculto. Los pagos entran solo
              por archivo (CREP de BCP, XLS de OH) y por la regularización del consolidado mensual.
              No se borra el bloque del tab ni su lógica por si se retoma más adelante.
            <button
              (click)="activeTab.set('manual'); cargarPagosManuales()"
              [class]="activeTab() === 'manual'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300 hover:border-slate-300'"
              class="whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
              </svg>
              Ingreso Manual
            </button>
            -->
            <button
              (click)="seleccionarExcel('OH')"
              [class]="activeTab() === 'oh' && excelBanco() === 'OH'
                ? 'border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300 hover:border-slate-300'"
              class="whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
              </svg>
              Carga XLS · OH
            </button>
            @if (tieneInterbank()) {
            <button
              (click)="vista.set('interbank')"
              class="border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300 hover:border-slate-300 whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
              </svg>
              Archivo Interbank
            </button>
            }
            <button
              (click)="activeTab.set('consolidado')"
              [class]="activeTab() === 'consolidado'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300 hover:border-slate-300'"
              class="whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
              </svg>
              Consolidado mensual
            </button>
            <button
              (click)="activeTab.set('separador')"
              [class]="activeTab() === 'separador'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300 hover:border-slate-300'"
              class="ml-auto whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"/>
              </svg>
              Separar por tramo
            </button>
            <button
              (click)="activeTab.set('historial')"
              [class]="activeTab() === 'historial'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300 hover:border-slate-300'"
              class="whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors flex items-center gap-2"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
              </svg>
              Historial
            </button>
          </nav>
        </div>
      </div>

      <!-- Tab: Carga Masiva -->
      @if (activeTab() === 'masiva') {
        <div class="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 mb-6">
          <h2 class="text-lg font-semibold text-slate-800 dark:text-white mb-4">
            Cargar Archivo BCP (formato CREP)
          </h2>

          <div class="mb-5 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Proveedor</label>
              <select
                [(ngModel)]="selectedTenantId"
                (ngModelChange)="onTenantChange($event)"
                class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              >
                <option [ngValue]="0">Seleccione proveedor...</option>
                @for (tenant of tenants(); track tenant.id) {
                  <option [ngValue]="tenant.id">{{ tenant.tenantCode }} - {{ tenant.tenantName }}</option>
                }
              </select>
            </div>

            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Cartera</label>
              <select
                [(ngModel)]="selectedPortfolioId"
                (ngModelChange)="onPortfolioChange($event)"
                [disabled]="selectedTenantId === 0"
                class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400"
              >
                <option [ngValue]="0">Seleccione cartera...</option>
                @for (portfolio of portfolios(); track portfolio.id) {
                  <option [ngValue]="portfolio.id">{{ portfolio.portfolioCode }} - {{ portfolio.portfolioName }}</option>
                }
              </select>
            </div>

            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Subcartera</label>
              <select
                [(ngModel)]="selectedSubPortfolioId"
                (ngModelChange)="onSubPortfolioChange($event)"
                [disabled]="selectedPortfolioId === 0"
                class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400"
              >
                <option [ngValue]="0">Seleccione subcartera...</option>
                @for (subPortfolio of subPortfolios(); track subPortfolio.id) {
                  <option [ngValue]="subPortfolio.id">{{ subPortfolio.subPortfolioCode }} - {{ subPortfolio.subPortfolioName }}</option>
                }
              </select>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
            <div class="flex-1 w-full">
              <app-archivo-dropzone
                inputId="file-upload"
                [extensiones]="['.txt']"
                descripcion="Solo archivos TXT"
                [file]="selectedFile()"
                tono="blue"
                [disabled]="isLoading()"
                (fileSelected)="onArchivoSeleccionado($event)"
                (rejected)="onArchivoRechazado($event)"
              ></app-archivo-dropzone>
            </div>

            @if (puede('CARGAR_BCP')) {
            <button
              type="button"
              (click)="procesarArchivo()"
              [disabled]="!selectedFile() || isLoading() || !hasRequiredBcpContext()"
              class="px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:bg-slate-400 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
            >
              @if (isLoading()) {
                <svg class="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                  <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                  <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
                </svg>
                Procesando...
              } @else {
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                </svg>
                Procesar Archivo
              }
            </button>
            }
          </div>

          @if (errorMessage()) {
            <div role="alert" class="mt-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
              <p class="text-red-700 dark:text-red-400">{{ errorMessage() }}</p>
            </div>
          }
        </div>

        <!-- Resultados de carga masiva -->
        @if (resultado()) {
          @if (resultado()?.exitoso && resultado()?.archivoId) {
            <div class="mb-6 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg flex items-center gap-3">
              <svg class="w-6 h-6 text-green-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
              </svg>
              <div>
                <p class="font-medium text-green-800 dark:text-green-300">Archivo guardado correctamente</p>
                <p class="text-sm text-green-700 dark:text-green-400">
                  ID: <span class="font-mono font-bold">{{ resultado()?.archivoId }}</span> - {{ resultado()?.registrosProcesados }} registros
                  @if (resultado()?.duplicadosOmitidos && resultado()!.duplicadosOmitidos > 0) {
                    <span class="text-amber-600 dark:text-amber-400">({{ resultado()?.duplicadosOmitidos }} duplicados)</span>
                  }
                </p>
              </div>
            </div>
          }

          @if (!resultado()?.exitoso && resultado()?.duplicadosOmitidos && resultado()!.duplicadosOmitidos > 0) {
            <div class="mb-6 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg flex items-center gap-3">
              <svg class="w-6 h-6 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
              </svg>
              <div>
                <p class="font-medium text-amber-800 dark:text-amber-300">Archivo ya procesado</p>
                <p class="text-sm text-amber-700 dark:text-amber-400">{{ resultado()?.duplicadosOmitidos }} registros ya existen</p>
              </div>
            </div>
          }

          @if (getPrevalidacionProcesada().length > 0) {
            <app-bcp-prevalidacion-archivo
              [data]="getPrevalidacionProcesadaFiltrada()"
              [approvalEnabled]="canAprobarArchivo()"
              [showGuardar]="puede('APROBAR')"
              [isSaving]="isApprovingArchivo()"
              [pagosDuplicados]="resultado()?.pagosDuplicados || []"
              [completed]="archivoAprobado()"
              (guardar)="aprobarArchivo($event)"
              (documentoClick)="abrirResumenConciliacionBcp($event)"
              (resolver)="resolverFila($event, 'bcp')"
            ></app-bcp-prevalidacion-archivo>
          }

          @if (hasPagosDuplicados()) {
            <app-bcp-pagos-duplicados
              [pagos]="resultado()?.pagosDuplicados || []"
              [estadoCarga]="resultado()?.estadoCarga"
            ></app-bcp-pagos-duplicados>
          }

          @if (getPagosYaConciliados().length > 0) {
            <app-bcp-no-procesados
              [data]="getPagosYaConciliados()"
              title="Pagos ya conciliados previamente"
              description="Este pago ya fue conciliado previamente. Estos registros no se aprueban ni se envían a conciliación."
            ></app-bcp-no-procesados>
          }

          @if (getOmitidosPorFecha().length > 0) {
            <app-bcp-no-procesados
              [data]="getOmitidosPorFecha()"
              title="Pagos omitidos por fecha"
              description="El pago es anterior a la fecha en que el cliente entró a la subcartera. Estos registros se muestran como referencia: no se guardan ni se envían a conciliación."
            ></app-bcp-no-procesados>
          }

          @if (resultado()?.prevalidacionNoProcesados && resultado()!.prevalidacionNoProcesados!.length > 0) {
            <app-bcp-no-procesados [data]="resultado()!.prevalidacionNoProcesados!"></app-bcp-no-procesados>
          }

          @if (resultadoAprobacion(); as aprobacion) {
            <div [attr.role]="aprobacion.exitoso ? 'status' : 'alert'" class="mb-6 rounded-lg border p-4" [class]="aprobacion.exitoso ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-900/20 dark:border-emerald-800 dark:text-emerald-300' : 'bg-red-50 border-red-200 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300'">
              <p class="font-semibold">{{ aprobacion.mensaje }}</p>
              @if (aprobacion.exitoso) {
                <p class="mt-1 text-sm">Archivo ID: {{ aprobacion.archivoId }} · Pagos guardados: {{ aprobacion.pagosInsertados }} · Conciliaciones: {{ aprobacion.conciliacionesAprobadas }} · Pendientes: {{ aprobacion.pagosPendientes ?? 0 }}</p>
                @if (resumenAprobacion(aprobacion).length > 0) {
                  <p class="mt-1 text-sm">{{ resumenAprobacion(aprobacion).join(' · ') }}</p>
                }
              }
              @if (aprobacion.errores && aprobacion.errores.length > 0) {
                <ul class="mt-2 list-disc pl-5 text-sm">
                  @for (error of aprobacion.errores; track error) {
                    <li>{{ error }}</li>
                  }
                </ul>
              }
            </div>
          }

        }

        @if (hasRequiredBcpContext()) {
          <app-bcp-pagos-pendientes
            idPrefix="pendientes-bcp"
            [tenantId]="selectedTenantId"
            [carteraId]="selectedPortfolioId"
            [subcarteraId]="selectedSubPortfolioId"
            [refresco]="refrescoPendientes()"
            (resolver)="resolverPendiente($event, 'bcp')"
            (documentoClick)="abrirResumenPendiente($event, 'bcp')"
          ></app-bcp-pagos-pendientes>
        }
      }

      <!-- Tab: Ingreso Manual. DEPRECADO (22/10/2026): su botón está oculto, así que este bloque no se
           muestra. Se conserva por si el ingreso manual se retoma más adelante. -->
      @if (activeTab() === 'manual') {
        <!-- Formulario de registro (colapsable) -->
        <div class="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 mb-6 overflow-hidden">
          <!-- Header colapsable -->
          <button
            type="button"
            (click)="toggleFormulario()"
            class="w-full px-6 py-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors"
          >
            <div class="flex items-center gap-3">
              <div class="p-2 rounded-lg" [class]="editingPago() ? 'bg-amber-100 dark:bg-amber-900/30' : 'bg-blue-100 dark:bg-blue-900/30'">
                <svg class="w-5 h-5" [class]="editingPago() ? 'text-amber-600' : 'text-blue-600'" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                </svg>
              </div>
              <div class="text-left">
                <h2 class="text-lg font-semibold text-slate-800 dark:text-white">
                  {{ editingPago() ? 'Editar Pago Manual' : 'Registrar Pago Manual' }}
                </h2>
                <p class="text-sm text-slate-600 dark:text-slate-400">
                  {{ formExpanded() ? 'Clic para minimizar' : 'Clic para expandir' }}
                </p>
              </div>
            </div>
            <svg
              class="w-5 h-5 text-slate-400 transition-transform duration-200"
              [class.rotate-180]="formExpanded()"
              fill="none" stroke="currentColor" viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/>
            </svg>
          </button>

          <!-- Contenido del formulario -->
          @if (formExpanded()) {
            <div class="px-6 pb-6 border-t border-slate-200 dark:border-slate-700">
              <form (ngSubmit)="editingPago() ? actualizarPago() : registrarPagoManual()" class="space-y-4 pt-4">
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <!-- Contexto del pago -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Proveedor <span class="text-red-500">*</span></label>
                <select [(ngModel)]="pagoManual.tenantId" (ngModelChange)="onManualTenantChange($event)" name="manualTenant" required class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent">
                  <option [ngValue]="0">Seleccionar...</option>
                  @for (tenant of tenants(); track tenant.id) {
                    <option [ngValue]="tenant.id">{{ tenant.tenantCode }} - {{ tenant.tenantName }}</option>
                  }
                </select>
              </div>

              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Cartera <span class="text-red-500">*</span></label>
                <select [(ngModel)]="pagoManual.carteraId" (ngModelChange)="onManualPortfolioChange($event)" [disabled]="pagoManual.tenantId === 0" name="manualCartera" required class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800">
                  <option [ngValue]="0">Seleccionar...</option>
                  @for (portfolio of manualPortfolios(); track portfolio.id) {
                    <option [ngValue]="portfolio.id">{{ portfolio.portfolioCode }} - {{ portfolio.portfolioName }}</option>
                  }
                </select>
              </div>

              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Subcartera <span class="text-red-500">*</span></label>
                <select [(ngModel)]="pagoManual.subcarteraId" [disabled]="pagoManual.carteraId === 0" name="manualSubcartera" required class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800">
                  <option [ngValue]="0">Seleccionar...</option>
                  @for (subPortfolio of manualSubPortfolios(); track subPortfolio.id) {
                    <option [ngValue]="subPortfolio.id">{{ subPortfolio.subPortfolioCode }} - {{ subPortfolio.subPortfolioName }}</option>
                  }
                </select>
              </div>

              <!-- Documento -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Documento (DNI) <span class="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  [(ngModel)]="pagoManual.documento"
                  name="documento"
                  required
                  maxlength="8"
                  placeholder="12345678"
                  class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <!-- Fecha de Pago -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Fecha de Pago <span class="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  [(ngModel)]="pagoManual.fechaPago"
                  name="fechaPago"
                  required
                  class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <!-- Monto -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Monto (S/) <span class="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  [(ngModel)]="pagoManual.monto"
                  name="monto"
                  required
                  min="0.01"
                  step="0.01"
                  placeholder="100.00"
                  class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <!-- Número de Operación -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nro. Operación <span class="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  [(ngModel)]="pagoManual.numeroOperacion"
                  name="numeroOperacion"
                  required
                  placeholder="123456"
                  class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <!-- Banco -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Banco <span class="text-red-500">*</span>
                </label>
                <select
                  [(ngModel)]="pagoManual.banco"
                  name="banco"
                  required
                  class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="BCP">BCP - Banco de Crédito</option>
                  <option value="INTERBANK">Interbank</option>
                  <option value="BBVA">BBVA Continental</option>
                  <option value="SCOTIABANK">Scotiabank</option>
                  <option value="BANBIF">BanBif</option>
                  <option value="BANCO DE LA NACION">Banco de la Nación</option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>

              <!-- Medio de Atención -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Medio de Atención
                </label>
                <select
                  [(ngModel)]="pagoManual.medioAtencion"
                  name="medioAtencion"
                  class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="">Seleccionar...</option>
                  <option value="VENTANILLA">Ventanilla</option>
                  <option value="AGENTE BCP">Agente BCP</option>
                  <option value="APP">App Móvil</option>
                  <option value="BANCA POR INTERNET">Banca por Internet</option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>

              <!-- Observaciones -->
              <div class="md:col-span-2 lg:col-span-3">
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Observaciones
                </label>
                <textarea
                  [(ngModel)]="pagoManual.observaciones"
                  name="observaciones"
                  rows="2"
                  placeholder="Notas adicionales..."
                  class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                ></textarea>
              </div>
            </div>

            <!-- Botones -->
            <div class="flex justify-end gap-3 pt-4">
              @if (editingPago()) {
                <button
                  type="button"
                  (click)="cancelarEdicion()"
                  class="px-4 py-2 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  Cancelar
                </button>
              }
              <button
                type="submit"
                [disabled]="isLoadingManual() || !pagoManual.documento || !pagoManual.fechaPago || !pagoManual.monto || !pagoManual.numeroOperacion || !pagoManual.tenantId || !pagoManual.carteraId || !pagoManual.subcarteraId"
                class="px-6 py-2.5 text-white rounded-lg font-medium disabled:bg-slate-400 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
                [class]="editingPago() ? 'bg-amber-600 hover:bg-amber-700' : 'bg-green-600 hover:bg-green-700'"
              >
                @if (isLoadingManual()) {
                  <svg class="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
                  </svg>
                  {{ editingPago() ? 'Actualizando...' : 'Guardando...' }}
                } @else {
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
                  </svg>
                  {{ editingPago() ? 'Actualizar Pago' : 'Registrar Pago' }}
                }
              </button>
            </div>
          </form>

          <!-- Resultado del registro manual -->
          @if (resultadoManual()) {
            <div class="mt-4 p-4 rounded-lg flex items-center gap-3"
                 [class]="resultadoManual()?.exitoso
                   ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800'
                   : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800'">
              @if (resultadoManual()?.exitoso) {
                <svg class="w-6 h-6 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
                </svg>
                <div>
                  <p class="font-medium text-green-800 dark:text-green-300">{{ resultadoManual()?.mensaje }}</p>
                  @if (resultadoManual()?.pagoId) {
                    <p class="text-sm text-green-700 dark:text-green-400">
                      ID: <span class="font-mono font-bold">{{ resultadoManual()?.pagoId }}</span> -
                      Doc: {{ resultadoManual()?.documento }} -
                      S/ {{ formatMonto(resultadoManual()?.monto) }}
                    </p>
                  }
                </div>
              } @else {
                <svg class="w-6 h-6 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                </svg>
                <p class="font-medium text-red-800 dark:text-red-300">{{ resultadoManual()?.mensaje }}</p>
              }
            </div>
          }
            </div>
          }
        </div>

        <!-- Historial de Pagos Manuales -->
        <div class="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div class="p-4 border-b border-slate-200 dark:border-slate-700">
            <h2 class="text-lg font-semibold text-slate-800 dark:text-white mb-4">
              Historial de Pagos Manuales
            </h2>

            <!-- Filtros -->
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Documento</label>
                <input
                  type="text"
                  [(ngModel)]="filtros.documento"
                  placeholder="Buscar DNI..."
                  class="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white placeholder-slate-400"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Desde</label>
                <input
                  type="date"
                  [(ngModel)]="filtros.fechaDesde"
                  class="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Hasta</label>
                <input
                  type="date"
                  [(ngModel)]="filtros.fechaHasta"
                  class="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Banco</label>
                <select
                  [(ngModel)]="filtros.banco"
                  class="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white"
                >
                  <option value="">Todos</option>
                  <option value="BCP">BCP</option>
                  <option value="INTERBANK">Interbank</option>
                  <option value="BBVA">BBVA</option>
                  <option value="SCOTIABANK">Scotiabank</option>
                  <option value="BANBIF">BanBif</option>
                  <option value="BANCO DE LA NACION">Banco de la Nación</option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Medio</label>
                <select
                  [(ngModel)]="filtros.medioAtencion"
                  class="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white"
                >
                  <option value="">Todos</option>
                  <option value="VENTANILLA">Ventanilla</option>
                  <option value="AGENTE BCP">Agente BCP</option>
                  <option value="APP">App Móvil</option>
                  <option value="BANCA POR INTERNET">Banca por Internet</option>
                  <option value="MANUAL">Manual</option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>
            </div>

            <!-- Botones de filtro -->
            <div class="flex gap-2 mt-4">
              <button
                (click)="cargarPagosManuales()"
                class="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                </svg>
                Buscar
              </button>
              <button
                (click)="limpiarFiltros()"
                class="px-4 py-2 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 text-sm rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                Limpiar
              </button>
            </div>
          </div>

          <!-- Contador de registros -->
          <div class="px-4 py-2 bg-slate-100 dark:bg-slate-700/30 border-b border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-400">
            Mostrando {{ pagosManuales().length }} de {{ totalRegistros() }} registros
          </div>

          <!-- Tabla -->
          @if (isLoadingList()) {
            <div class="p-8 text-center">
              <svg class="animate-spin h-8 w-8 mx-auto text-blue-500" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
              </svg>
              <p class="mt-2 text-slate-600 dark:text-slate-400">Cargando...</p>
            </div>
          } @else if (pagosManuales().length === 0) {
            <div class="p-8 text-center text-slate-600 dark:text-slate-400">
              <svg class="w-12 h-12 mx-auto mb-3 text-slate-400 dark:text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
              </svg>
              No hay pagos manuales registrados
            </div>
          } @else {
            <div class="overflow-x-auto">
              <table class="min-w-full divide-y divide-slate-200 dark:divide-slate-700">
                <thead class="bg-slate-100 dark:bg-slate-700/50">
                  <tr>
                    <th class="px-3 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Documento</th>
                    <th class="px-3 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Fecha</th>
                    <th class="px-3 py-3 text-right text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Monto</th>
                    <th class="px-3 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Nro. Op.</th>
                    <th class="px-3 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Banco</th>
                    <th class="px-3 py-3 text-left text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Medio</th>
                    <th class="px-3 py-3 text-center text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Estado</th>
                    <th class="px-3 py-3 text-center text-xs font-medium text-slate-600 dark:text-slate-400 uppercase">Acciones</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-700">
                  @for (pago of pagosManuales(); track pago.id) {
                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-700/50">
                      <td class="px-3 py-2 text-sm font-medium text-slate-800 dark:text-white">{{ pago.documento }}</td>
                      <td class="px-3 py-2 text-sm text-slate-700 dark:text-slate-300">{{ pago.fechaBanco }}</td>
                      <td class="px-3 py-2 text-sm font-medium text-green-600 dark:text-green-400 text-right">S/ {{ formatMonto(pago.montoBanco) }}</td>
                      <td class="px-3 py-2 text-sm text-slate-700 dark:text-slate-300">{{ pago.numeroOperacion }}</td>
                      <td class="px-3 py-2 text-sm text-slate-700 dark:text-slate-300">{{ pago.banco }}</td>
                      <td class="px-3 py-2 text-sm text-slate-700 dark:text-slate-300">{{ pago.medioAtencion || '-' }}</td>
                      <td class="px-3 py-2 text-center">
                        @if (pago.cuotaAplicadaId) {
                          <span class="px-2 py-1 text-xs font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 rounded-full">
                            Conciliado
                          </span>
                        } @else if (pago.procesado) {
                          <span class="px-2 py-1 text-xs font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 rounded-full">
                            Procesado
                          </span>
                        } @else {
                          <span class="px-2 py-1 text-xs font-medium bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-400 rounded-full">
                            Pendiente
                          </span>
                        }
                      </td>
                      <td class="px-3 py-2 text-center">
                        <div class="flex justify-center gap-1">
                          <button
                            (click)="editarPago(pago)"
                            class="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                            title="Editar"
                          >
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                            </svg>
                          </button>
                          <button
                            (click)="confirmarEliminar(pago)"
                            [disabled]="pago.cuotaAplicadaId !== null && pago.cuotaAplicadaId !== undefined"
                            class="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Eliminar"
                          >
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <!-- Paginación -->
            @if (totalPages() > 1) {
              <div class="px-4 py-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <button
                  (click)="cambiarPagina(currentPage() - 1)"
                  [disabled]="currentPage() <= 1"
                  class="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Anterior
                </button>
                <span class="text-sm text-slate-600 dark:text-slate-400">
                  Página {{ currentPage() }} de {{ totalPages() }}
                </span>
                <button
                  (click)="cambiarPagina(currentPage() + 1)"
                  [disabled]="currentPage() >= totalPages()"
                  class="px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Siguiente
                </button>
              </div>
            }
          }
        </div>
      }

      <!-- Tab: Carga OH -->
      @if (activeTab() === 'oh') {
        <div class="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 mb-6">
          <h2 class="text-lg font-semibold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
            @if (excelBanco() === 'IBK') {
              <span class="px-2 py-1 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium rounded">
                Interbank
              </span>
              Cargar archivo de pagos (hoja HOLISTICO_PAGOS)
            } @else {
              <span class="px-2 py-1 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 text-xs font-medium rounded">
                Financiera OH
              </span>
              Cargar Archivo Excel de Pagos
            }
          </h2>

          <div class="mb-5 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Proveedor</label>
              <select
                [(ngModel)]="selectedTenantIdOh"
                (ngModelChange)="onTenantChangeOh($event)"
                class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              >
                <option [ngValue]="0">Seleccione proveedor...</option>
                @for (tenant of tenants(); track tenant.id) {
                  <option [ngValue]="tenant.id">{{ tenant.tenantCode }} - {{ tenant.tenantName }}</option>
                }
              </select>
            </div>

            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Cartera</label>
              <select
                [(ngModel)]="selectedPortfolioIdOh"
                (ngModelChange)="onPortfolioChangeOh($event)"
                [disabled]="selectedTenantIdOh === 0"
                class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400"
              >
                <option [ngValue]="0">Seleccione cartera...</option>
                @for (portfolio of portfoliosOh(); track portfolio.id) {
                  <option [ngValue]="portfolio.id">{{ portfolio.portfolioCode }} - {{ portfolio.portfolioName }}</option>
                }
              </select>
            </div>

            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Subcartera</label>
              <select
                [(ngModel)]="selectedSubPortfolioIdOh"
                (ngModelChange)="onSubPortfolioChangeOh($event)"
                [disabled]="selectedPortfolioIdOh === 0"
                class="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-800 dark:text-white focus:ring-2 focus:ring-purple-500 focus:border-transparent disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400"
              >
                <option [ngValue]="0">Seleccione subcartera...</option>
                @for (subPortfolio of subPortfoliosOh(); track subPortfolio.id) {
                  <option [ngValue]="subPortfolio.id">{{ subPortfolio.subPortfolioCode }} - {{ subPortfolio.subPortfolioName }}</option>
                }
              </select>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
            <div class="flex-1 w-full">
              <app-archivo-dropzone
                inputId="file-upload-oh"
                [extensiones]="['.xlsx', '.xls']"
                [descripcion]="excelBanco() === 'IBK' ? 'TRD_CASTIGO_AAAAMMDD.xlsx · hoja HOLISTICO_PAGOS' : 'Archivos Excel (.xlsx, .xls)'"
                [file]="selectedFileOh()"
                tono="purple"
                [disabled]="isLoadingOh()"
                (fileSelected)="onArchivoSeleccionadoOh($event)"
                (rejected)="onArchivoRechazadoOh($event)"
              ></app-archivo-dropzone>
            </div>

            @if (puede('CARGAR_IBK')) {
            <button
              type="button"
              (click)="procesarArchivoOh()"
              [disabled]="!selectedFileOh() || !hasRequiredOhContext() || isLoadingOh()"
              class="px-6 py-3 bg-purple-600 text-white rounded-lg font-medium hover:bg-purple-700 disabled:bg-slate-400 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
            >
              @if (isLoadingOh()) {
                <svg class="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                  <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                  <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
                </svg>
                Procesando...
              } @else {
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                </svg>
                Procesar Archivo
              }
            </button>
            }
          </div>

          @if (errorMessageOh()) {
            <div role="alert" class="mt-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
              <p class="text-red-700 dark:text-red-400">{{ errorMessageOh() }}</p>
            </div>
          }
        </div>

        <!-- Resultados de carga OH -->
        @if (resultadoOh()) {
          @if (resultadoOh()?.duplicadosOmitidos && resultadoOh()!.duplicadosOmitidos > 0) {
            <div class="mb-6 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg flex items-center gap-3">
              <svg class="w-6 h-6 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
              </svg>
              <div>
                <p class="font-medium text-amber-800 dark:text-amber-300">Se omitieron {{ resultadoOh()?.duplicadosOmitidos }} pagos ya cargados</p>
                <p class="text-sm text-amber-700 dark:text-amber-400">La prevalidación muestra solo los pagos nuevos devueltos por el servicio.</p>
              </div>
            </div>
          }

          @if (resultadoOh()?.reversas?.length) {
            <div class="mb-6 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
              <p class="font-medium text-amber-800 dark:text-amber-300">{{ resultadoOh()!.reversas!.length }} {{ resultadoOh()!.reversas!.length === 1 ? 'reversa no se carga' : 'reversas no se cargan' }}: se revisan caso por caso</p>
              <div class="mt-3 overflow-x-auto">
                <table class="min-w-full text-sm">
                  <thead>
                    <tr class="text-left text-xs text-amber-800 dark:text-amber-300">
                      <th class="px-2 py-1 font-medium">Fila</th>
                      <th class="px-2 py-1 font-medium">CJ</th>
                      <th class="px-2 py-1 font-medium">Producto</th>
                      <th class="px-2 py-1 font-medium">Documento</th>
                      <th class="px-2 py-1 font-medium">Fecha</th>
                      <th class="px-2 py-1 font-medium text-right">Monto</th>
                      <th class="px-2 py-1 font-medium">Reversa</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of resultadoOh()!.reversas!; track r.numeroFila) {
                      <tr class="border-t border-amber-200 dark:border-amber-800 text-slate-800 dark:text-slate-200">
                        <td class="px-2 py-1">{{ r.numeroFila }}</td>
                        <td class="px-2 py-1">{{ r.cuenta || '-' }}</td>
                        <td class="px-2 py-1">{{ r.producto || '-' }}{{ r.moneda ? ' · ' + r.moneda : '' }}</td>
                        <td class="px-2 py-1">{{ r.documento || 'Fuera de la cartera' }}</td>
                        <td class="px-2 py-1 whitespace-nowrap">{{ r.fechaPago || '-' }}</td>
                        <td class="px-2 py-1 text-right whitespace-nowrap">{{ montoReversa(r.montoPagado, r.moneda) }}</td>
                        <td class="px-2 py-1">{{ r.reversa || 'Monto negativo' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }

          @if (resultadoOh()?.exitoso && resultadoOh()?.archivoId) {
            <div class="mb-6 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg flex items-center gap-3">
              <svg class="w-6 h-6 text-green-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
              </svg>
              <div>
                <p class="font-medium text-green-800 dark:text-green-300">Archivo procesado correctamente</p>
                <p class="text-sm text-green-700 dark:text-green-400">
                  ID: <span class="font-mono font-bold">{{ resultadoOh()?.archivoId }}</span> - {{ resultadoOh()?.registrosProcesados }} registros
                  @if (resultadoOh()?.duplicadosOmitidos && resultadoOh()!.duplicadosOmitidos > 0) {
                    <span class="text-amber-600 dark:text-amber-400">({{ resultadoOh()?.duplicadosOmitidos }} duplicados omitidos)</span>
                  }
                </p>
              </div>
            </div>
          }

          @if (getPrevalidacionOhProcesadaFiltrada().length > 0) {
            <app-bcp-prevalidacion-archivo
              [data]="getPrevalidacionOhProcesadaFiltrada()"
              [approvalEnabled]="canAprobarArchivoOh()"
              [showGuardar]="puede('APROBAR')"
              [isSaving]="isApprovingArchivoOh()"
              [pagosDuplicados]="resultadoOh()?.pagosDuplicados || []"
              [completed]="archivoOhAprobado()"
              (guardar)="aprobarArchivoOh($event)"
              (documentoClick)="abrirResumenConciliacionOh($event)"
              (resolver)="resolverFila($event, 'oh')"
            ></app-bcp-prevalidacion-archivo>
          }

          @if (hasPagosDuplicadosOh()) {
            <app-bcp-pagos-duplicados
              [pagos]="resultadoOh()?.pagosDuplicados || []"
              [estadoCarga]="resultadoOh()?.estadoCarga"
            ></app-bcp-pagos-duplicados>
          }

          @if (getPagosYaConciliadosOh().length > 0) {
            <app-bcp-no-procesados
              [data]="getPagosYaConciliadosOh()"
              title="Pagos ya conciliados previamente"
              description="Este pago ya fue conciliado previamente. Estos registros no se aprueban ni se envían a conciliación."
            ></app-bcp-no-procesados>
          }

          @if (getOmitidosPorFechaOh().length > 0) {
            <app-bcp-no-procesados
              [data]="getOmitidosPorFechaOh()"
              title="Pagos omitidos por fecha"
              description="El pago es anterior a la fecha en que el cliente entró a la subcartera. Estos registros se muestran como referencia: no se guardan ni se envían a conciliación."
            ></app-bcp-no-procesados>
          }

          @if (getNoProcesadosOh().length > 0) {
            <app-bcp-no-procesados [data]="getNoProcesadosOh()"></app-bcp-no-procesados>
          }

          @if (resultadoAprobacionOh(); as aprobacionOh) {
            <div [attr.role]="aprobacionOh.exitoso ? 'status' : 'alert'" class="mb-6 rounded-lg border p-4" [class]="aprobacionOh.exitoso ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-900/20 dark:border-emerald-800 dark:text-emerald-300' : 'bg-red-50 border-red-200 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300'">
              <p class="font-semibold">{{ aprobacionOh.mensaje }}</p>
              @if (aprobacionOh.exitoso) {
                <p class="mt-1 text-sm">Archivo ID: {{ aprobacionOh.archivoId }} · Pagos guardados: {{ aprobacionOh.pagosInsertados }} · Conciliaciones: {{ aprobacionOh.conciliacionesAprobadas }} · Pendientes: {{ aprobacionOh.pagosPendientes ?? 0 }}</p>
                @if (resumenAprobacion(aprobacionOh).length > 0) {
                  <p class="mt-1 text-sm">{{ resumenAprobacion(aprobacionOh).join(' · ') }}</p>
                }
              }
              @if (aprobacionOh.errores && aprobacionOh.errores.length > 0) {
                <ul class="mt-2 list-disc pl-5 text-sm">
                  @for (error of aprobacionOh.errores; track error) {
                    <li>{{ error }}</li>
                  }
                </ul>
              }
            </div>
          }
        }

        @if (hasRequiredOhContext()) {
          <app-bcp-pagos-pendientes
            idPrefix="pendientes-oh"
            [tenantId]="selectedTenantIdOh"
            [carteraId]="selectedPortfolioIdOh"
            [subcarteraId]="selectedSubPortfolioIdOh"
            [refresco]="refrescoPendientes()"
            (resolver)="resolverPendiente($event, 'oh')"
            (documentoClick)="abrirResumenPendiente($event, 'oh')"
          ></app-bcp-pagos-pendientes>
        }
      }

      @if (activeTab() === 'separador') {
        <app-separador-excel-tramo></app-separador-excel-tramo>
      }

      @if (activeTab() === 'historial') {
        <div role="tablist" aria-label="Tipo de historial" class="mb-3 flex gap-1 border-b border-slate-200 dark:border-slate-700">
          @for (vista of vistasHistorial; track vista.id) {
            <button
              type="button"
              role="tab"
              [attr.aria-selected]="vistaHistorial() === vista.id"
              (click)="vistaHistorial.set(vista.id)"
              class="-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              [class]="vistaHistorial() === vista.id ? 'border-blue-600 text-blue-800 dark:border-blue-400 dark:text-blue-300' : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'"
            >
              {{ vista.label }}
            </button>
          }
        </div>
        @if (vistaHistorial() === 'cargas') {
          <app-historial-cargas-bcp></app-historial-cargas-bcp>
        } @else {
          <app-historial-cambios></app-historial-cambios>
        }
      }

      @if (activeTab() === 'consolidado') {
        <app-consolidado-banco></app-consolidado-banco>
      }

      <!-- Modal de confirmación de eliminación -->
      @if (showDeleteModal()) {
        <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-[1100]">
          <div class="bg-white dark:bg-slate-800 rounded-xl shadow-xl max-w-md w-full mx-4 p-6">
            <div class="flex items-center gap-3 mb-4">
              <div class="p-2 bg-red-100 dark:bg-red-900/30 rounded-full">
                <svg class="w-6 h-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
                </svg>
              </div>
              <h3 class="text-lg font-semibold text-slate-800 dark:text-white">Confirmar eliminación</h3>
            </div>
            <p class="text-slate-700 dark:text-slate-300 mb-6">
              ¿Estás seguro de eliminar el pago de <strong>{{ pagoAEliminar()?.documento }}</strong> por <strong>S/ {{ formatMonto(pagoAEliminar()?.montoBanco) }}</strong>?
              Esta acción no se puede deshacer.
            </p>
            <div class="flex justify-end gap-3">
              <button
                (click)="cancelarEliminar()"
                class="px-4 py-2 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                Cancelar
              </button>
              <button
                (click)="eliminarPago()"
                [disabled]="isDeleting()"
                class="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:bg-red-400 transition-colors flex items-center gap-2"
              >
                @if (isDeleting()) {
                  <svg class="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
                  </svg>
                }
                Eliminar
              </button>
            </div>
          </div>
        </div>
      }

      <app-cliente-resumen-conciliacion-drawer
        [open]="resumenDrawerOpen()"
        [loading]="isLoadingResumenCliente()"
        [error]="resumenClienteError()"
        [documento]="resumenClienteDocumento()"
        [resumen]="resumenCliente()"
        [tenantId]="resumenCliente()?.tenantId || selectedTenantId || selectedTenantIdOh"
        [carteraId]="resumenCliente()?.carteraId || selectedPortfolioId || selectedPortfolioIdOh"
        [subcarteraId]="resumenCliente()?.subcarteraId || selectedSubPortfolioId || selectedSubPortfolioIdOh"
        (close)="cerrarResumenConciliacion()"
        (ajustado)="onAjusteResumen()"
        (corregir)="correccionCliente.set($event)"
      ></app-cliente-resumen-conciliacion-drawer>

      <app-correccion-cliente-dialog [solicitud]="correccionCliente()" (cerrado)="onCorreccionClienteCerrada($event)"></app-correccion-cliente-dialog>

      <app-pago-pendiente-controles-dialog
        [pago]="pagoPorResolver()"
        [tenantId]="contextoResolver().tenantId"
        [carteraId]="contextoResolver().carteraId"
        [subcarteraId]="contextoResolver().subcarteraId"
        (cerrado)="onResolverCerrado($event)"
      ></app-pago-pendiente-controles-dialog>
    </div>
    }
  `
})
export class PagosBancariosPage implements OnInit {

  private readonly menusAcc = inject(MenuPermissionService);

  /** REQ-058: estas acciones se dan por rol en Configuración Menú › Acciones. */
  puede(accion: 'CARGAR_BCP' | 'CARGAR_IBK' | 'APROBAR' | 'MANUAL' | 'NO_CORRESPONDE' | 'REEVALUAR' | 'PAGO_CUMPLIDO' | 'CORREGIR' | 'CONSOLIDADO' | 'AJUSTES'): boolean {
    return this.menusAcc.puede('PAGOS_BANCARIOS', accion);
  }
  // Tab activa. 'manual' está deprecado: su botón está oculto y no se usa (ver nota en el template).
  activeTab = signal<'masiva' | 'manual' | 'oh' | 'consolidado' | 'separador' | 'historial'>('masiva');

  // Carga Masiva BCP
  selectedFile = signal<File | null>(null);
  isLoading = signal(false);
  errorMessage = signal<string | null>(null);
  resultado = signal<BcpArchivoResultado | null>(null);
  isApprovingArchivo = signal(false);
  resultadoAprobacion = signal<AprobarArchivoBcpResponse | null>(null);
  archivoAprobado = signal(false);

  // Carga OH
  selectedFileOh = signal<File | null>(null);
  isLoadingOh = signal(false);
  errorMessageOh = signal<string | null>(null);
  resultadoOh = signal<BcpArchivoResultado | null>(null);
  isApprovingArchivoOh = signal(false);
  resultadoAprobacionOh = signal<AprobarArchivoBcpResponse | null>(null);
  archivoOhAprobado = signal(false);

  // Ingreso Manual. DEPRECADO (22/10/2026): no se usará; se deja la lógica por si se retoma.
  pagoManual: BcpPagoManualRequest = {
    documento: '',
    fechaPago: '',
    monto: 0,
    numeroOperacion: '',
    medioAtencion: '',
    observaciones: '',
    banco: 'BCP',
    tenantId: 0,
    carteraId: 0,
    subcarteraId: 0
  };
  isLoadingManual = signal(false);
  resultadoManual = signal<BcpPagoManualResponse | null>(null);
  editingPago = signal<BcpPagoManual | null>(null);
  formExpanded = signal(false);

  // Listado de pagos manuales
  pagosManuales = signal<BcpPagoManual[]>([]);
  isLoadingList = signal(false);
  totalRegistros = signal(0);
  currentPage = signal(1);
  totalPages = signal(1);
  pageSize = 25;

  // Filtros
  filtros: BcpPagoManualFiltros = {
    documento: '',
    banco: '',
    medioAtencion: '',
    fechaDesde: '',
    fechaHasta: ''
  };

  // Modal de eliminación
  showDeleteModal = signal(false);
  pagoAEliminar = signal<BcpPagoManual | null>(null);
  isDeleting = signal(false);

  resumenDrawerOpen = signal(false);
  isLoadingResumenCliente = signal(false);
  resumenClienteError = signal<string | null>(null);
  resumenClienteDocumento = signal<string | null>(null);
  resumenCliente = signal<ResumenConciliacionCliente | null>(null);

  // Diálogo para resolver un pago pendiente
  pagoPorResolver = signal<PagoBancoPorResolver | null>(null);
  refrescoPendientes = signal(0);
  private origenResolver: 'bcp' | 'oh' = 'bcp';
  // true si el pago ya está guardado; false si viene de la vista previa del archivo.
  private resolverPagoGuardado = false;

  tenants = signal<Tenant[]>([]);
  portfolios = signal<Portfolio[]>([]);
  subPortfolios = signal<SubPortfolio[]>([]);
  selectedTenantId = 0;
  selectedPortfolioId = 0;
  selectedSubPortfolioId = 0;
  portfoliosOh = signal<Portfolio[]>([]);
  subPortfoliosOh = signal<SubPortfolio[]>([]);
  selectedTenantIdOh = 0;
  selectedPortfolioIdOh = 0;
  selectedSubPortfolioIdOh = 0;
  manualPortfolios = signal<Portfolio[]>([]);
  manualSubPortfolios = signal<SubPortfolio[]>([]);

  private fmt = inject(FormatService);
  private alcance = inject(AlcanceService);

  /** Qué se muestra en Pagos Bancarios: se decide con las asignaciones del usuario. */
  vista = signal<'pendiente' | 'general' | 'interbank'>('pendiente');
  tieneInterbank = signal(false);

  constructor(
    private bcpService: BcpPagosService,
    private authService: AuthService,
    private tenantService: TenantService,
    private portfolioService: PortfolioService
  ) {}

  ngOnInit(): void {
    // Cargar lista si estamos en el tab manual
    if (this.activeTab() === 'manual') {
      this.cargarPagosManuales();
    }
    this.cargarTenants();
  }

  cargarTenants(): void {
    this.tenantService.getAllTenants().subscribe({
      next: (tenants) => {
        this.tenants.set(tenants);
        this.decidirVista(tenants);
      },
      error: (error) => {
        console.error('Error cargando proveedores:', error);
        this.vista.set('general');
      }
    });
  }

  /**
   * Con solo Interbank asignado se abre su vista. Con otras carteras además, esta pantalla con la pestaña
   * de Interbank, para que ninguna cartera quede sin acceso. Sin Interbank, la pestaña no aparece.
   */
  private decidirVista(tenants: Tenant[]): void {
    this.alcance.mio().subscribe(alcance => {
      const asignados = alcance.todo ? tenants : tenants.filter(t => alcance.clientes.has(t.id));
      this.tieneInterbank.set(asignados.some(t => esClienteInterbank(t)));
      this.vista.set(asignados.length > 0 && asignados.every(t => esClienteInterbank(t)) ? 'interbank' : 'general');
    });
  }

  onTenantChange(tenantId: number): void {
    this.selectedTenantId = Number(tenantId) || 0;
    this.selectedPortfolioId = 0;
    this.selectedSubPortfolioId = 0;
    this.portfolios.set([]);
    this.subPortfolios.set([]);
    this.clearBcpCargaResult();

    if (this.selectedTenantId > 0) {
      this.portfolioService.getPortfoliosByTenant(this.selectedTenantId).subscribe({
        next: (portfolios) => this.portfolios.set(portfolios),
        error: (error) => console.error('Error cargando carteras:', error)
      });
    }
  }

  onPortfolioChange(portfolioId: number): void {
    this.selectedPortfolioId = Number(portfolioId) || 0;
    this.selectedSubPortfolioId = 0;
    this.subPortfolios.set([]);
    this.clearBcpCargaResult();

    if (this.selectedPortfolioId > 0) {
      this.portfolioService.getSubPortfoliosByPortfolio(this.selectedPortfolioId).subscribe({
        next: (subPortfolios) => this.subPortfolios.set(subPortfolios),
        error: (error) => console.error('Error cargando subcarteras:', error)
      });
    }
  }

  onSubPortfolioChange(subPortfolioId: number): void {
    this.selectedSubPortfolioId = Number(subPortfolioId) || 0;
    this.clearBcpCargaResult();
  }

  private clearBcpCargaResult(): void {
    this.resultado.set(null);
    this.resultadoAprobacion.set(null);
    this.errorMessage.set(null);
    this.archivoAprobado.set(false);
  }

  onTenantChangeOh(tenantId: number): void {
    this.selectedTenantIdOh = Number(tenantId) || 0;
    this.selectedPortfolioIdOh = 0;
    this.selectedSubPortfolioIdOh = 0;
    this.portfoliosOh.set([]);
    this.subPortfoliosOh.set([]);
    this.clearOhCargaResult();

    if (this.selectedTenantIdOh > 0) {
      this.portfolioService.getPortfoliosByTenant(this.selectedTenantIdOh).subscribe({
        next: (portfolios) => this.portfoliosOh.set(portfolios),
        error: (error) => console.error('Error cargando carteras OH:', error)
      });
    }
  }

  onPortfolioChangeOh(portfolioId: number): void {
    this.selectedPortfolioIdOh = Number(portfolioId) || 0;
    this.selectedSubPortfolioIdOh = 0;
    this.subPortfoliosOh.set([]);
    this.clearOhCargaResult();

    if (this.selectedPortfolioIdOh > 0) {
      this.portfolioService.getSubPortfoliosByPortfolio(this.selectedPortfolioIdOh).subscribe({
        next: (subPortfolios) => this.subPortfoliosOh.set(subPortfolios),
        error: (error) => console.error('Error cargando subcarteras OH:', error)
      });
    }
  }

  onSubPortfolioChangeOh(subPortfolioId: number): void {
    this.selectedSubPortfolioIdOh = Number(subPortfolioId) || 0;
    this.clearOhCargaResult();
  }

  onManualTenantChange(tenantId: number): void {
    this.pagoManual.tenantId = Number(tenantId) || 0;
    this.pagoManual.carteraId = 0;
    this.pagoManual.subcarteraId = 0;
    this.manualPortfolios.set([]);
    this.manualSubPortfolios.set([]);

    if (this.pagoManual.tenantId > 0) {
      this.portfolioService.getPortfoliosByTenant(this.pagoManual.tenantId).subscribe({
        next: (portfolios) => this.manualPortfolios.set(portfolios),
        error: (error) => console.error('Error cargando carteras manuales:', error)
      });
    }
  }

  onManualPortfolioChange(carteraId: number): void {
    this.pagoManual.carteraId = Number(carteraId) || 0;
    this.pagoManual.subcarteraId = 0;
    this.manualSubPortfolios.set([]);

    if (this.pagoManual.carteraId > 0) {
      this.portfolioService.getSubPortfoliosByPortfolio(this.pagoManual.carteraId).subscribe({
        next: (subPortfolios) => this.manualSubPortfolios.set(subPortfolios),
        error: (error) => console.error('Error cargando subcarteras manuales:', error)
      });
    }
  }

  hasRequiredOhContext(): boolean {
    return this.selectedTenantIdOh > 0 && this.selectedPortfolioIdOh > 0 && this.selectedSubPortfolioIdOh > 0;
  }

  private clearOhCargaResult(): void {
    this.resultadoOh.set(null);
    this.resultadoAprobacionOh.set(null);
    this.errorMessageOh.set(null);
    this.archivoOhAprobado.set(false);
  }

  abrirResumenConciliacionBcp(row: PrevalidacionArchivoBcp): void {
    this.abrirResumenConciliacion(row, 'bcp');
  }

  abrirResumenConciliacionOh(row: PrevalidacionArchivoBcp): void {
    this.abrirResumenConciliacion(row, 'oh');
  }

  private abrirResumenConciliacion(row: PrevalidacionArchivoBcp, origen: 'bcp' | 'oh'): void {
    const documento = String((row as any).documentoBanco || (row as any).documento_banco || '').trim();
    if (!documento) return;

    const request = origen === 'bcp'
      ? {
        tenantId: this.selectedTenantId,
        carteraId: this.selectedPortfolioId,
        subcarteraId: this.selectedSubPortfolioId
      }
      : {
        tenantId: this.selectedTenantIdOh,
        carteraId: this.selectedPortfolioIdOh,
        subcarteraId: this.selectedSubPortfolioIdOh
      };

    if (!request.tenantId || !request.carteraId || !request.subcarteraId) return;

    this.resumenDrawerOpen.set(true);
    this.isLoadingResumenCliente.set(true);
    this.resumenClienteError.set(null);
    this.resumenClienteDocumento.set(documento);
    this.resumenCliente.set(null);

    this.bcpService.obtenerResumenConciliacionCliente(documento, request).subscribe({
      next: (resumen) => {
        this.resumenCliente.set(resumen);
        this.isLoadingResumenCliente.set(false);
      },
      error: (error) => {
        this.resumenClienteError.set(error.error?.mensaje || error.error?.message || error.message || 'No se pudo cargar el resumen de conciliación.');
        this.isLoadingResumenCliente.set(false);
      }
    });
  }

  cerrarResumenConciliacion(): void {
    this.resumenDrawerOpen.set(false);
  }

  /** Historial: cargas de archivos o cambios hechos por los usuarios. */
  readonly vistasHistorial: { id: 'cargas' | 'cambios'; label: string }[] = [
    { id: 'cargas', label: 'Cargas de archivos' },
    { id: 'cambios', label: 'Historial de cambios' }
  ];
  vistaHistorial = signal<'cargas' | 'cambios'>('cargas');

  /** Corrección de pagos abierta en un diálogo encima de la pantalla (no se pierde la vista previa de la carga). */
  correccionCliente = signal<CorreccionClienteSolicitud | null>(null);

  onCorreccionClienteCerrada(evento: { documento: string; huboCambios: boolean }): void {
    this.correccionCliente.set(null);
    if (evento.huboCambios) this.onAjusteResumen();
  }

  /** Un ajuste fino (desconciliar, eliminar pago voluntario) cambió el cliente y puede mover pagos a pendientes. */
  onAjusteResumen(): void {
    this.refrescarResumenConciliacion();
    this.refrescoPendientes.update(valor => valor + 1);
  }

  refrescarResumenConciliacion(): void {
    const documento = this.resumenClienteDocumento();
    const resumen = this.resumenCliente();
    if (!documento || !resumen) return;

    this.isLoadingResumenCliente.set(true);
    this.resumenClienteError.set(null);

    this.bcpService.obtenerResumenConciliacionCliente(documento, {
      tenantId: resumen.tenantId,
      carteraId: resumen.carteraId,
      subcarteraId: resumen.subcarteraId
    }).subscribe({
      next: (nuevoResumen) => {
        this.resumenCliente.set(nuevoResumen);
        this.isLoadingResumenCliente.set(false);
      },
      error: (error) => {
        this.resumenClienteError.set(error.error?.mensaje || error.error?.message || error.message || 'No se pudo refrescar el resumen de conciliación.');
        this.isLoadingResumenCliente.set(false);
      }
    });
  }

  // === Resolver pagos pendientes ===
  resolverFila(row: PrevalidacionArchivoBcp, origen: 'bcp' | 'oh'): void {
    const fila: any = row;
    const documento = String(fila.documentoBanco || fila.documento_banco || '').trim();
    if (!documento) return;

    this.abrirResolver({
      documento,
      fechaBanco: aFechaIso(fila.fechaBanco ?? fila.fecha_banco),
      montoBanco: Number(fila.montoBanco ?? fila.monto_banco ?? 0),
      numeroOperacion: fila.numeroOperacion ?? fila.numero_operacion ?? null,
      categoria: fila.categoria ?? null,
      motivo: fila.motivo ?? fila.estadoPrevalidacion ?? null
    }, origen, false);
  }

  resolverPendiente(pago: PagoBancoPendiente, origen: 'bcp' | 'oh'): void {
    this.abrirResolver({
      documento: pago.documento,
      fechaBanco: aFechaIso(pago.fechaBanco),
      montoBanco: Number(pago.montoBanco),
      numeroOperacion: pago.numeroOperacion,
      categoria: pago.categoria,
      motivo: pago.motivo
    }, origen, true);
  }

  abrirResumenPendiente(pago: PagoBancoPendiente, origen: 'bcp' | 'oh'): void {
    this.abrirResumenConciliacion({ documentoBanco: pago.documento } as PrevalidacionArchivoBcp, origen);
  }

  contextoResolver(): { tenantId: number; carteraId: number; subcarteraId: number } {
    return this.origenResolver === 'bcp'
      ? { tenantId: this.selectedTenantId, carteraId: this.selectedPortfolioId, subcarteraId: this.selectedSubPortfolioId }
      : { tenantId: this.selectedTenantIdOh, carteraId: this.selectedPortfolioIdOh, subcarteraId: this.selectedSubPortfolioIdOh };
  }

  onResolverCerrado(evento: { documento: string; huboCambios: boolean }): void {
    const origen = this.origenResolver;
    const pagoGuardado = this.resolverPagoGuardado;
    this.pagoPorResolver.set(null);
    if (!evento.huboCambios) return;

    // La corrección cambió los pagos del asesor: la vista previa en pantalla ya no es válida.
    this.recargarVistaPrevia(origen);

    if (!pagoGuardado) {
      this.refrescoPendientes.update(valor => valor + 1);
      return;
    }
    this.bcpService.reevaluarPendientesCliente(evento.documento, this.contextoDe(origen)).subscribe({
      next: () => this.refrescoPendientes.update(valor => valor + 1),
      error: () => this.refrescoPendientes.update(valor => valor + 1)
    });
  }

  private abrirResolver(pago: PagoBancoPorResolver, origen: 'bcp' | 'oh', pagoGuardado: boolean): void {
    this.origenResolver = origen;
    this.resolverPagoGuardado = pagoGuardado;
    this.pagoPorResolver.set(pago);
  }

  private recargarVistaPrevia(origen: 'bcp' | 'oh'): void {
    if (origen === 'bcp' && this.selectedFile() && this.resultado() && !this.archivoAprobado()) {
      this.procesarArchivo();
    }
    if (origen === 'oh' && this.selectedFileOh() && this.resultadoOh() && !this.archivoOhAprobado()) {
      this.procesarArchivoOh();
    }
  }

  private contextoDe(origen: 'bcp' | 'oh'): { tenantId: number; carteraId: number; subcarteraId: number } {
    return origen === 'bcp'
      ? { tenantId: this.selectedTenantId, carteraId: this.selectedPortfolioId, subcarteraId: this.selectedSubPortfolioId }
      : { tenantId: this.selectedTenantIdOh, carteraId: this.selectedPortfolioIdOh, subcarteraId: this.selectedSubPortfolioIdOh };
  }

  /** Categorías con su cantidad, para el resumen que se muestra después de guardar. */
  resumenAprobacion(aprobacion: AprobarArchivoBcpResponse): string[] {
    return Object.entries(aprobacion.resumenCategorias || {})
      .map(([categoria, total]) => `${infoCategoria(categoria).label}: ${total}`);
  }

  // === Carga Masiva ===
  onArchivoSeleccionado(file: File): void {
    this.selectedFile.set(file);
    this.errorMessage.set(null);
    this.resultado.set(null);
    this.resultadoAprobacion.set(null);
    this.archivoAprobado.set(false);
  }

  onArchivoRechazado(mensaje: string): void {
    this.errorMessage.set(mensaje);
  }

  procesarArchivo(): void {
    const file = this.selectedFile();
    if (!file) return;

    if (!this.hasRequiredBcpContext()) {
      this.errorMessage.set('Seleccione proveedor, cartera y subcartera para prevalidar el archivo.');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.resultadoAprobacion.set(null);
    this.archivoAprobado.set(false);

    this.bcpService.cargarArchivo(file, {
      tenantId: this.selectedTenantId,
      carteraId: this.selectedPortfolioId,
      subcarteraId: this.selectedSubPortfolioId
    }).subscribe({
      next: (resultado) => {
        this.resultado.set(resultado);
        if (!resultado.exitoso) {
          this.errorMessage.set(resultado.mensaje);
        }
        this.isLoading.set(false);
      },
      error: (error) => {
        this.errorMessage.set('Error: ' + (error.error?.message || error.message));
        this.isLoading.set(false);
      }
    });
  }

  getPrevalidacionProcesada(): PrevalidacionArchivoBcp[] {
    const resultado: any = this.resultado();
    const rows = resultado?.prevalidacion || resultado?.prevalidacionProcesados || resultado?.prevalidacion_procesados || [];
    return rows.filter((row: any) => !this.isFueraDeContexto(row) && !this.isOmitidoPorFecha(row) && !this.isPagoYaConciliado(row));
  }

  /**
   * Pagos con fecha anterior a la creación del cliente en la subcartera: no corresponden
   * a la gestión de la empresa, así que no se aprueban ni se guardan.
   */
  private isOmitidoPorFecha(row: any): boolean {
    return row?.categoria === 'OMITIDO_POR_FECHA';
  }

  getOmitidosPorFecha(): PrevalidacionArchivoBcp[] {
    return this.getPrevalidacionOriginal().filter(row => this.isOmitidoPorFecha(row));
  }

  /**
   * Pagos de clientes que no están en la subcartera elegida. No se guardan aquí:
   * el mismo archivo se carga después en la subcartera a la que pertenecen.
   */
  private isFueraDeContexto(row: any): boolean {
    const estado = row?.estadoPrevalidacion || row?.estado_prevalidacion;
    return row?.categoria === 'CLIENTE_NO_ENCONTRADO'
      || estado === 'CLIENTE_NO_PERTENECE_A_CONTEXTO'
      || estado === 'DOCUMENTO_NO_EXISTE_EN_CLIENTES';
  }

  getPrevalidacionProcesadaFiltrada(): PrevalidacionArchivoBcp[] {
    const rows = this.getPrevalidacionProcesada();
    return rows.filter(row => {
      return this.matchesContextFilter(row, 'tenantId', 'tenant_id', this.selectedTenantId)
        && this.matchesContextFilter(row, 'carteraId', 'cartera_id', this.selectedPortfolioId)
        && this.matchesContextFilter(row, 'subcarteraId', 'subcartera_id', this.selectedSubPortfolioId)
        && !this.isPrevalidacionDuplicada(row);
    });
  }

  getPrevalidacionOriginal(): PrevalidacionArchivoBcp[] {
    const resultado: any = this.resultado();
    return resultado?.prevalidacion || resultado?.prevalidacionProcesados || resultado?.prevalidacion_procesados || [];
  }

  getPagosYaConciliados(): PrevalidacionArchivoBcp[] {
    return this.getPrevalidacionOriginal().filter(row => this.isPagoYaConciliado(row));
  }

  hasRequiredBcpContext(): boolean {
    return this.selectedTenantId > 0 && this.selectedPortfolioId > 0 && this.selectedSubPortfolioId > 0;
  }

  hasPagosDuplicados(): boolean {
    const resultado = this.resultado();
    const estadoCarga = resultado?.estadoCarga;

    return estadoCarga === 'PREVALIDADO_CON_DUPLICADOS_CONTEXTO'
      || estadoCarga === 'ARCHIVO_CON_PAGOS_DUPLICADOS'
      || estadoCarga === 'TODOS_PAGOS_YA_REGISTRADOS'
      || (resultado?.pagosDuplicados?.length ?? 0) > 0
      || (resultado?.duplicadosOmitidos ?? 0) > 0;
  }

  canAprobarArchivo(): boolean {
    // Se guarda todo: un pago en revisión ya no bloquea el archivo.
    return !this.archivoAprobado() && this.getPrevalidacionProcesadaFiltrada().length > 0;
  }

  aprobarArchivo(filasAprobadas: PrevalidacionArchivoBcp[]): void {
    const resultado = this.resultado();
    const user = this.authService.getCurrentUser();

    if (!resultado || !this.canAprobarArchivo() || !user || !filasAprobadas || filasAprobadas.length === 0) return;

    const paresAprobados = this.getParesAprobados(filasAprobadas);
    if (paresAprobados.length === 0) return;

    this.isApprovingArchivo.set(true);
    this.resultadoAprobacion.set(null);
    this.errorMessage.set(null);

    this.bcpService.aprobarArchivo({
      nombreArchivo: resultado.nombreArchivo,
      cabecera: resultado.cabecera,
      // Los pagos con alerta que el supervisor retuvo se guardan pendientes, sin aplicarse.
      detalles: paresAprobados.map(par => ({ ...par.detalle, retenerRevision: !!par.prevalidacion.retenerRevision })),
      tenantId: this.selectedTenantId,
      carteraId: this.selectedPortfolioId,
      subcarteraId: this.selectedSubPortfolioId,
      aprobadoPorId: user.id,
      aprobadoPorNombre: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username
    }).subscribe({
      next: (response) => {
        const aprobacion = this.normalizeAprobacionResponse(response);
        this.resultadoAprobacion.set(aprobacion);
        this.isApprovingArchivo.set(false);

        if (aprobacion.exitoso) {
          this.selectedFile.set(null);
          this.archivoAprobado.set(true);
          this.refrescoPendientes.update(valor => valor + 1);
        }
      },
      error: (error) => {
        this.resultadoAprobacion.set(this.normalizeAprobacionResponse(this.getAprobacionErrorBody(error)));
        this.isApprovingArchivo.set(false);
      }
    });
  }

  private getAprobacionErrorBody(error: any): Partial<AprobarArchivoBcpResponse> | undefined {
    const body = error?.error;

    if (!body) return undefined;
    if (typeof body !== 'string') return body;

    try {
      return JSON.parse(body);
    } catch {
      return { exitoso: false, mensaje: body };
    }
  }

  private normalizeAprobacionResponse(response?: Partial<AprobarArchivoBcpResponse> | null): AprobarArchivoBcpResponse {
    const errores = Array.isArray(response?.errores) ? response.errores : [];
    const mensaje = response?.mensaje || errores[0] || 'No se pudo aprobar el archivo';

    return {
      exitoso: response?.exitoso === true,
      mensaje,
      archivoId: response?.archivoId,
      pagosInsertados: response?.pagosInsertados ?? 0,
      pagosVerificados: response?.pagosVerificados ?? 0,
      conciliacionesAprobadas: response?.conciliacionesAprobadas ?? 0,
      pagosPendientes: response?.pagosPendientes ?? 0,
      resumenCategorias: response?.resumenCategorias ?? {},
      errores
    };
  }

  private matchesContextFilter(row: any, camelKey: string, snakeKey: string, selectedId: number): boolean {
    if (!selectedId) return true;
    const value = row?.[camelKey] ?? row?.[snakeKey];
    if (value === null || value === undefined || value === '') return true;
    return Number(value) === Number(selectedId);
  }

  private isPagoYaConciliado(row: any): boolean {
    return row?.estadoPrevalidacion === 'PAGO_YA_CONCILIADO_PREVIAMENTE'
      || row?.estado_prevalidacion === 'PAGO_YA_CONCILIADO_PREVIAMENTE';
  }

  private isPrevalidacionDuplicada(row: PrevalidacionArchivoBcp): boolean {
    const operacionesDuplicadas = new Set(
      (this.resultado()?.pagosDuplicados || [])
        .map(pago => pago.numeroOperacion?.trim())
        .filter(Boolean)
    );

    if (operacionesDuplicadas.size === 0) return false;

    const operacion = ((row as any).numeroOperacion || (row as any).numero_operacion || '').trim();
    return !!operacion && operacionesDuplicadas.has(operacion);
  }

  private getParesAprobados(filasAprobadas: PrevalidacionArchivoBcp[]): Array<{ detalle: any; prevalidacion: PrevalidacionArchivoBcp }> {
    const detalles = this.resultado()?.detalles || [];
    const prevalidacion = this.getPrevalidacionOriginal();
    const aprobadas = new Set(filasAprobadas);

    return detalles
      .map((detalle: any, index: number) => ({ detalle, prevalidacion: prevalidacion[index] }))
      .filter(par => !!par.prevalidacion
        && aprobadas.has(par.prevalidacion)
        && !this.isOmitidoPorFecha(par.prevalidacion)
        && !this.isPagoYaConciliado(par.prevalidacion)
        && !this.isPrevalidacionDuplicada(par.prevalidacion));
  }

  // === Carga OH e Interbank (la misma pestaña; cambia el archivo y el endpoint) ===
  /** Banco del archivo Excel que se carga en la pestaña: Financiera OH o Interbank. */
  excelBanco = signal<'OH' | 'IBK'>('OH');

  seleccionarExcel(banco: 'OH' | 'IBK'): void {
    if (this.excelBanco() !== banco) {
      this.excelBanco.set(banco);
      this.selectedFileOh.set(null);
      this.resultadoOh.set(null);
      this.resultadoAprobacionOh.set(null);
      this.errorMessageOh.set(null);
      this.archivoOhAprobado.set(false);
    }
    this.activeTab.set('oh');
  }

  montoReversa(value: number | null, moneda: string | null): string {
    return montoMoneda(value, moneda);
  }

  onArchivoSeleccionadoOh(file: File): void {
    this.selectedFileOh.set(file);
    this.errorMessageOh.set(null);
    this.resultadoOh.set(null);
    this.resultadoAprobacionOh.set(null);
    this.archivoOhAprobado.set(false);
  }

  onArchivoRechazadoOh(mensaje: string): void {
    this.errorMessageOh.set(mensaje);
  }

  procesarArchivoOh(): void {
    const file = this.selectedFileOh();
    if (!file) return;

    if (!this.hasRequiredOhContext()) {
      this.errorMessageOh.set('Seleccione proveedor, cartera y subcartera para prevalidar el archivo.');
      return;
    }

    this.isLoadingOh.set(true);
    this.errorMessageOh.set(null);
    this.resultadoAprobacionOh.set(null);
    this.archivoOhAprobado.set(false);

    const cargar = this.excelBanco() === 'IBK'
      ? this.bcpService.cargarArchivoIbk.bind(this.bcpService)
      : this.bcpService.cargarArchivoOh.bind(this.bcpService);
    cargar(file, {
      tenantId: this.selectedTenantIdOh,
      carteraId: this.selectedPortfolioIdOh,
      subcarteraId: this.selectedSubPortfolioIdOh
    }).subscribe({
      next: (resultado) => {
        this.resultadoOh.set(resultado);
        if (!resultado.exitoso) {
          this.errorMessageOh.set(resultado.mensaje);
        }
        this.isLoadingOh.set(false);
      },
      error: (error) => {
        this.errorMessageOh.set('Error: ' + (error.error?.message || error.message));
        this.isLoadingOh.set(false);
      }
    });
  }

  getPrevalidacionOhProcesada(): PrevalidacionArchivoBcp[] {
    return this.getPrevalidacionOhConDetalle()
      .filter((row: any) => !this.isFueraDeContexto(row) && !this.isOmitidoPorFecha(row) && !this.isPagoYaConciliado(row));
  }

  getOmitidosPorFechaOh(): PrevalidacionArchivoBcp[] {
    return this.getPrevalidacionOhConDetalle().filter(row => this.isOmitidoPorFecha(row));
  }

  getNoProcesadosOh(): PrevalidacionArchivoBcp[] {
    return this.getPrevalidacionOhConDetalle().filter(row => this.isFueraDeContexto(row));
  }

  private getPrevalidacionOhConDetalle(): PrevalidacionArchivoBcp[] {
    return this.prevalidacionOhConDetalle();
  }

  /**
   * Filas de la prevalidación OH completadas con el detalle del archivo. Se calculan una vez por resultado:
   * si se rearmaran en cada detección de cambios, la tabla recibiría filas nuevas cada vez y perdería la marca
   * "Retener para revisión" y la confirmación de alertas (el botón Guardar no se habilitaba).
   */
  private readonly prevalidacionOhConDetalle = computed<PrevalidacionArchivoBcp[]>(() => {
    const resultado: any = this.resultadoOh();
    const detalles = resultado?.detalles || [];
    const prevalidacion = this.getPrevalidacionOhOriginal();

    return prevalidacion.map((row: any, index: number) => {
      const detalle = detalles[index] || {};
      return {
        ...row,
        documentoBanco: row.documentoBanco ?? row.documento_banco ?? detalle.documento,
        fechaBanco: row.fechaBanco ?? row.fecha_banco ?? detalle.fechaPago,
        montoBanco: row.montoBanco ?? row.monto_banco ?? detalle.montoPagado,
        numeroOperacion: row.numeroOperacion ?? row.numero_operacion ?? detalle.numeroOperacion,
        banco: row.banco ?? detalle.banco,
        __prevalidacionIndex: index
      };
    });
  });

  getPrevalidacionOhOriginal(): PrevalidacionArchivoBcp[] {
    const resultado: any = this.resultadoOh();
    return resultado?.prevalidacion || resultado?.prevalidacionProcesados || resultado?.prevalidacion_procesados || [];
  }

  getPrevalidacionOhProcesadaFiltrada(): PrevalidacionArchivoBcp[] {
    const rows = this.getPrevalidacionOhProcesada();
    return rows.filter(row => {
      return this.matchesContextFilter(row, 'tenantId', 'tenant_id', this.selectedTenantIdOh)
        && this.matchesContextFilter(row, 'carteraId', 'cartera_id', this.selectedPortfolioIdOh)
        && this.matchesContextFilter(row, 'subcarteraId', 'subcartera_id', this.selectedSubPortfolioIdOh);
    });
  }

  getPagosYaConciliadosOh(): PrevalidacionArchivoBcp[] {
    return this.getPrevalidacionOhConDetalle().filter(row => this.isPagoYaConciliado(row));
  }

  hasPagosDuplicadosOh(): boolean {
    return (this.resultadoOh()?.pagosDuplicados?.length ?? 0) > 0;
  }

  canAprobarArchivoOh(): boolean {
    return !this.archivoOhAprobado() && this.getPrevalidacionOhProcesadaFiltrada().length > 0;
  }

  aprobarArchivoOh(filasAprobadas: PrevalidacionArchivoBcp[]): void {
    const resultado = this.resultadoOh();
    const user = this.authService.getCurrentUser();

    if (!resultado || !this.canAprobarArchivoOh() || !user || !filasAprobadas || filasAprobadas.length === 0) return;

    const paresAprobados = this.getParesAprobadosOh(filasAprobadas);
    if (paresAprobados.length === 0) return;

    this.isApprovingArchivoOh.set(true);
    this.resultadoAprobacionOh.set(null);
    this.errorMessageOh.set(null);

    this.bcpService.aprobarArchivo({
      nombreArchivo: resultado.nombreArchivo,
      cabecera: resultado.cabecera,
      // Los pagos con alerta que el supervisor retuvo se guardan pendientes, sin aplicarse.
      detalles: paresAprobados.map(par => ({ ...par.detalle, retenerRevision: !!par.prevalidacion.retenerRevision })),
      tenantId: this.selectedTenantIdOh,
      carteraId: this.selectedPortfolioIdOh,
      subcarteraId: this.selectedSubPortfolioIdOh,
      aprobadoPorId: user.id,
      aprobadoPorNombre: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.username
    }).subscribe({
      next: (response) => {
        const aprobacion = this.normalizeAprobacionResponse(response);
        this.resultadoAprobacionOh.set(aprobacion);
        this.isApprovingArchivoOh.set(false);

        if (aprobacion.exitoso) {
          this.selectedFileOh.set(null);
          this.archivoOhAprobado.set(true);
          this.refrescoPendientes.update(valor => valor + 1);
        }
      },
      error: (error) => {
        this.resultadoAprobacionOh.set(this.normalizeAprobacionResponse(this.getAprobacionErrorBody(error)));
        this.isApprovingArchivoOh.set(false);
      }
    });
  }

  private getParesAprobadosOh(filasAprobadas: PrevalidacionArchivoBcp[]): Array<{ detalle: any; prevalidacion: PrevalidacionArchivoBcp }> {
    const detalles = this.resultadoOh()?.detalles || [];
    const prevalidacion = this.getPrevalidacionOhOriginal();
    const aprobadas = new Set(filasAprobadas);

    return filasAprobadas
      .filter(row => aprobadas.has(row) && !this.isOmitidoPorFecha(row) && !this.isPagoYaConciliado(row))
      .map((row: any) => {
        const index = Number(row.__prevalidacionIndex);
        const original = prevalidacion[index];
        // La fila mostrada puede ser una copia: la marca de retener viene de ella.
        return {
          detalle: detalles[index],
          prevalidacion: original ? { ...original, retenerRevision: !!row.retenerRevision } : original
        };
      })
      .filter(par => !!par.detalle && !!par.prevalidacion);
  }

  // === Ingreso Manual (DEPRECADO: tab oculto, no se usará; la lógica se conserva) ===
  toggleFormulario(): void {
    this.formExpanded.set(!this.formExpanded());
  }

  registrarPagoManual(): void {
    if (!this.pagoManual.documento || !this.pagoManual.fechaPago || !this.pagoManual.monto || !this.pagoManual.numeroOperacion
      || !this.pagoManual.tenantId || !this.pagoManual.carteraId || !this.pagoManual.subcarteraId) {
      return;
    }

    this.isLoadingManual.set(true);
    this.resultadoManual.set(null);

    // Convertir fecha de yyyy-mm-dd a dd/mm/yyyy
    const fechaParts = this.pagoManual.fechaPago.split('-');
    const fechaFormateada = `${fechaParts[2]}/${fechaParts[1]}/${fechaParts[0]}`;

    const request: BcpPagoManualRequest = {
      ...this.pagoManual,
      fechaPago: fechaFormateada
    };

    this.bcpService.registrarPagoManual(request).subscribe({
      next: (resultado) => {
        this.resultadoManual.set(resultado);
        if (resultado.exitoso) {
          this.limpiarFormulario();
          this.cargarPagosManuales();
          this.formExpanded.set(false);
        }
        this.isLoadingManual.set(false);
      },
      error: (error) => {
        this.resultadoManual.set({
          exitoso: false,
          mensaje: error.error?.mensaje || error.message || 'Error al registrar pago'
        });
        this.isLoadingManual.set(false);
      }
    });
  }

  // === Listado de pagos manuales ===
  cargarPagosManuales(): void {
    this.isLoadingList.set(true);

    const filtros: BcpPagoManualFiltros = {
      ...this.filtros,
      page: this.currentPage(),
      size: this.pageSize
    };

    // Limpiar filtros vacíos
    if (!filtros.documento) delete filtros.documento;
    if (!filtros.banco) delete filtros.banco;
    if (!filtros.medioAtencion) delete filtros.medioAtencion;
    if (!filtros.fechaDesde) delete filtros.fechaDesde;
    if (!filtros.fechaHasta) delete filtros.fechaHasta;

    this.bcpService.listarPagosManuales(filtros).subscribe({
      next: (response) => {
        this.pagosManuales.set(response.data);
        this.totalRegistros.set(response.total);
        this.totalPages.set(response.totalPages);
        this.isLoadingList.set(false);
      },
      error: (error) => {
        console.error('Error cargando pagos manuales:', error);
        this.isLoadingList.set(false);
      }
    });
  }

  limpiarFiltros(): void {
    this.filtros = {
      documento: '',
      banco: '',
      medioAtencion: '',
      fechaDesde: '',
      fechaHasta: ''
    };
    this.currentPage.set(1);
    this.cargarPagosManuales();
  }

  cambiarPagina(page: number): void {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
      this.cargarPagosManuales();
    }
  }

  // === Edición ===
  editarPago(pago: BcpPagoManual): void {
    this.editingPago.set(pago);
    this.formExpanded.set(true);

    // Convertir fecha de dd/mm/yyyy a yyyy-mm-dd para el input date
    let fechaFormateada = '';
    if (pago.fechaBanco) {
      const parts = pago.fechaBanco.split('/');
      if (parts.length === 3) {
        fechaFormateada = `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
    }

    this.pagoManual = {
      documento: pago.documento,
      fechaPago: fechaFormateada,
      monto: pago.montoBanco,
      numeroOperacion: pago.numeroOperacion,
      banco: pago.banco || 'BCP',
      medioAtencion: pago.medioAtencion || '',
      observaciones: pago.referencia || '',
      tenantId: pago.tenantId || 0,
      carteraId: pago.carteraId || 0,
      subcarteraId: pago.subcarteraId || 0
    };

    this.manualPortfolios.set([]);
    this.manualSubPortfolios.set([]);
    if (this.pagoManual.tenantId > 0) {
      this.portfolioService.getPortfoliosByTenant(this.pagoManual.tenantId).subscribe({
        next: (portfolios) => this.manualPortfolios.set(portfolios)
      });
    }
    if (this.pagoManual.carteraId > 0) {
      this.portfolioService.getSubPortfoliosByPortfolio(this.pagoManual.carteraId).subscribe({
        next: (subPortfolios) => this.manualSubPortfolios.set(subPortfolios)
      });
    }

    this.resultadoManual.set(null);

    // Scroll al formulario
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  actualizarPago(): void {
    const pago = this.editingPago();
    if (!pago) return;

    this.isLoadingManual.set(true);
    this.resultadoManual.set(null);

    // Convertir fecha de yyyy-mm-dd a dd/mm/yyyy
    const fechaParts = this.pagoManual.fechaPago.split('-');
    const fechaFormateada = `${fechaParts[2]}/${fechaParts[1]}/${fechaParts[0]}`;

    const request: BcpPagoManualRequest = {
      ...this.pagoManual,
      fechaPago: fechaFormateada
    };

    this.bcpService.actualizarPagoManual(pago.id, request).subscribe({
      next: (resultado) => {
        this.resultadoManual.set(resultado);
        if (resultado.exitoso) {
          this.cancelarEdicion();
          this.cargarPagosManuales();
        }
        this.isLoadingManual.set(false);
      },
      error: (error) => {
        this.resultadoManual.set({
          exitoso: false,
          mensaje: error.error?.mensaje || error.message || 'Error al actualizar pago'
        });
        this.isLoadingManual.set(false);
      }
    });
  }

  cancelarEdicion(): void {
    this.editingPago.set(null);
    this.limpiarFormulario();
    this.formExpanded.set(false);
  }

  limpiarFormulario(): void {
    this.pagoManual = {
      documento: '',
      fechaPago: '',
      monto: 0,
      numeroOperacion: '',
      medioAtencion: '',
      observaciones: '',
      banco: 'BCP',
      tenantId: 0,
      carteraId: 0,
      subcarteraId: 0
    };
    this.manualPortfolios.set([]);
    this.manualSubPortfolios.set([]);
  }

  // === Eliminación ===
  confirmarEliminar(pago: BcpPagoManual): void {
    this.pagoAEliminar.set(pago);
    this.showDeleteModal.set(true);
  }

  cancelarEliminar(): void {
    this.pagoAEliminar.set(null);
    this.showDeleteModal.set(false);
  }

  eliminarPago(): void {
    const pago = this.pagoAEliminar();
    if (!pago) return;

    this.isDeleting.set(true);

    this.bcpService.eliminarPagoManual(pago.id).subscribe({
      next: (resultado) => {
        if (resultado.exitoso) {
          this.cargarPagosManuales();
          this.resultadoManual.set({ exitoso: true, mensaje: 'Pago eliminado correctamente' });
        } else {
          this.resultadoManual.set(resultado);
        }
        this.isDeleting.set(false);
        this.cancelarEliminar();
      },
      error: (error) => {
        this.resultadoManual.set({
          exitoso: false,
          mensaje: error.error?.mensaje || error.message || 'Error al eliminar pago'
        });
        this.isDeleting.set(false);
        this.cancelarEliminar();
      }
    });
  }

  // === Utilidades ===
  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  formatMonto(monto: number | undefined): string {
    if (monto === undefined || monto === null) return '0.00';
    return this.fmt.number(monto, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }
}
