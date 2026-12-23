import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ExcepcionesService, ExcepcionPendiente } from './excepciones.service';
import { ExcepcionesReportService, ReporteExcepcionDTO, ResumenMetricas } from '../reports/excepciones-report/excepciones-report.service';
import { FormatService } from '@/shared/services/format.service';
import { AuthService } from '../../core/services/auth.service';
import { MenuPermissionService } from '../../core/services/menu-permission.service';
import { FiltroSubcarteraComponent, SeleccionSubcartera } from '../reports/entregables-report/filtro-subcartera.component';

@Component({
  selector: 'app-excepciones',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, FiltroSubcarteraComponent],
  template: `
    <div class="min-h-screen bg-gray-100 dark:bg-gray-900 p-6">
      <!-- Header -->
      <div class="mb-6">
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-3">
          <lucide-angular name="alert-triangle" [size]="28" class="text-amber-500"></lucide-angular>
          Excepciones
        </h1>
        <p class="text-gray-600 dark:text-gray-400 mt-1">
          Gestion de promesas con montos personalizados
        </p>
      </div>

      <!-- Tabs -->
      <div class="mb-6">
        <div class="border-b border-gray-200 dark:border-gray-700">
          <nav class="flex gap-4">
            <button
              (click)="tabActivo.set('pendientes')"
              [class]="tabActivo() === 'pendientes'
                ? 'border-b-2 border-amber-500 text-amber-600 dark:text-amber-400 font-semibold'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'"
              class="px-4 py-3 text-sm flex items-center gap-2 transition-colors"
            >
              <lucide-angular name="clock" [size]="18"></lucide-angular>
              Pendientes
              @if (excepcionesService.totalExcepciones() > 0) {
                <span class="bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-400 px-2 py-0.5 rounded-full text-xs font-bold">
                  {{ excepcionesService.totalExcepciones() }}
                </span>
              }
            </button>
            <button
              (click)="tabActivo.set('historial'); cargarHistorial()"
              [class]="tabActivo() === 'historial'
                ? 'border-b-2 border-blue-500 text-blue-600 dark:text-blue-400 font-semibold'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'"
              class="px-4 py-3 text-sm flex items-center gap-2 transition-colors"
            >
              <lucide-angular name="file-text" [size]="18"></lucide-angular>
              Historial / Reporte
            </button>
            <button
              (click)="tabActivo.set('correos'); cargarCorreos()"
              [class]="tabActivo() === 'correos'
                ? 'border-b-2 border-indigo-500 text-indigo-600 dark:text-indigo-400 font-semibold'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'"
              class="px-4 py-3 text-sm flex items-center gap-2 transition-colors"
            >
              <lucide-angular name="mail" [size]="18"></lucide-angular>
              Preview correos
            </button>
          </nav>
        </div>
      </div>

      <!-- ============== TAB PENDIENTES ============== -->
      @if (tabActivo() === 'pendientes') {
        <!-- Stats -->
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div class="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border border-gray-200 dark:border-gray-700">
            <div class="flex items-center gap-3">
              <div class="p-3 bg-amber-100 dark:bg-amber-900/30 rounded-lg">
                <lucide-angular name="clock" [size]="24" class="text-amber-600 dark:text-amber-400"></lucide-angular>
              </div>
              <div>
                <p class="text-sm text-gray-500 dark:text-gray-400">Pendientes</p>
                <p class="text-2xl font-bold text-gray-900 dark:text-white">{{ excepcionesService.totalExcepciones() }}</p>
              </div>
            </div>
          </div>
        </div>

        <!-- Loading -->
        @if (excepcionesService.cargando()) {
          <div class="flex justify-center items-center py-12">
            <lucide-angular name="loader" [size]="40" class="animate-spin text-blue-600"></lucide-angular>
            <span class="ml-3 text-gray-600 dark:text-gray-400">Cargando excepciones...</span>
          </div>
        } @else if (excepcionesService.excepciones().length === 0) {
          <!-- Empty state -->
          <div class="bg-white dark:bg-gray-800 rounded-xl p-12 text-center shadow-sm border border-gray-200 dark:border-gray-700">
            <lucide-angular name="check-circle" [size]="64" class="mx-auto text-green-500 mb-4"></lucide-angular>
            <h3 class="text-xl font-semibold text-gray-900 dark:text-white mb-2">No hay excepciones pendientes</h3>
            <p class="text-gray-500 dark:text-gray-400">Todas las excepciones han sido procesadas</p>
          </div>
        } @else {
          <!-- Table Pendientes -->
          <div class="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div class="overflow-x-auto">
              <table class="w-full">
                <thead class="bg-gray-50 dark:bg-gray-700">
                  <tr>
                    <th class="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Cliente</th>
                    <th class="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Asesor</th>
                    <th class="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Monto</th>
                    <th class="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Cuotas</th>
                    <th class="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Fecha</th>
                    <th class="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Cartera</th>
                    <th class="px-4 py-3 text-center text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Acciones</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                  @for (excepcion of excepcionesService.excepciones(); track excepcion.id) {
                    <tr class="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                      <td class="px-4 py-3">
                        <div class="font-medium text-gray-900 dark:text-white">{{ excepcion.nombreCliente }}</div>
                        <div class="text-sm text-gray-500 dark:text-gray-400">{{ excepcion.documentoCliente }}</div>
                      </td>
                      <td class="px-4 py-3 text-sm text-gray-700 dark:text-gray-300">{{ excepcion.nombreAgente }}</td>
                      <td class="px-4 py-3">
                        <div class="font-bold text-lg text-amber-600 dark:text-amber-400">{{ formatCurrency(excepcion.montoPromesa) }}</div>
                        @if (excepcion.montoBase) {
                          <div class="text-xs text-gray-500 dark:text-gray-400">Base: {{ formatCurrency(excepcion.montoBase) }}</div>
                        } @else {
                          <div class="text-xs text-purple-600 dark:text-purple-400 font-medium">Monto libre</div>
                        }
                      </td>
                      <td class="px-4 py-3 text-sm text-gray-700 dark:text-gray-300">{{ excepcion.totalCuotas }} cuota(s)</td>
                      <td class="px-4 py-3 text-sm text-gray-700 dark:text-gray-300">{{ formatDate(excepcion.fechaGestion) }}</td>
                      <td class="px-4 py-3">
                        <div class="text-sm text-gray-700 dark:text-gray-300">{{ excepcion.nombreTenant }}</div>
                        <div class="text-xs text-gray-500 dark:text-gray-400">{{ carteraDe(excepcion) }}</div>
                      </td>
                      <td class="px-4 py-3">
                        <div class="flex items-center justify-center gap-2">
                          <button (click)="verDetalle(excepcion)" class="p-2 text-blue-600 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded-lg transition-colors" title="Ver detalle">
                            <lucide-angular name="eye" [size]="18"></lucide-angular>
                          </button>
                          @if (puede('APROBAR')) {
                            <button (click)="aprobar(excepcion)" [disabled]="procesando()" class="p-2 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/30 rounded-lg transition-colors disabled:opacity-50" title="Aprobar">
                              <lucide-angular name="check" [size]="18"></lucide-angular>
                            </button>
                            <button (click)="rechazar(excepcion)" [disabled]="procesando()" class="p-2 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-lg transition-colors disabled:opacity-50" title="Rechazar">
                              <lucide-angular name="x" [size]="18"></lucide-angular>
                            </button>
                          }
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <!-- Pagination -->
            @if (totalPages() > 1) {
              <div class="px-4 py-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between">
                <div class="text-sm text-gray-500 dark:text-gray-400">Pagina {{ currentPage() + 1 }} de {{ totalPages() }}</div>
                <div class="flex gap-2">
                  <button (click)="previousPage()" [disabled]="currentPage() === 0" class="px-3 py-1 border border-gray-300 dark:border-gray-600 rounded-lg text-sm disabled:opacity-50 hover:bg-gray-100 dark:hover:bg-gray-700">Anterior</button>
                  <button (click)="nextPage()" [disabled]="currentPage() >= totalPages() - 1" class="px-3 py-1 border border-gray-300 dark:border-gray-600 rounded-lg text-sm disabled:opacity-50 hover:bg-gray-100 dark:hover:bg-gray-700">Siguiente</button>
                </div>
              </div>
            }
          </div>
        }
      }

      <!-- ============== TAB HISTORIAL ============== -->
      @if (tabActivo() === 'historial') {
        <!-- Filtros -->
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-md p-4 mb-6">
          <div class="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Desde</label>
              <input type="date" [(ngModel)]="filtroFechaDesde" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Hasta</label>
              <input type="date" [(ngModel)]="filtroFechaHasta" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Estado</label>
              <select [(ngModel)]="filtroEstado" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                <option value="">Todos</option>
                <option value="EN_EVALUACION">Pendientes</option>
                <option value="PENDIENTE">Aprobadas</option>
                <option value="CANCELADA">Rechazadas</option>
              </select>
            </div>
            <div class="flex items-end">
              <button (click)="cargarHistorial()" [disabled]="cargandoHistorial()" class="w-full bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium flex items-center justify-center gap-2 disabled:opacity-50">
                <lucide-angular name="search" [size]="18"></lucide-angular>
                Buscar
              </button>
            </div>
            <div class="flex items-end">
              @if (puede('EXPORTAR')) {
              <button (click)="exportarExcel()" [disabled]="cargandoHistorial() || historialData().length === 0" class="w-full bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium flex items-center justify-center gap-2 disabled:opacity-50">
                <lucide-angular name="download" [size]="18"></lucide-angular>
                Exportar Excel
              </button>
              }
            </div>
          </div>
        </div>

        <!-- Metricas -->
        @if (historialMetricas()) {
          <div class="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
            <div class="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border border-gray-200 dark:border-gray-700">
              <div class="text-sm text-gray-500 dark:text-gray-400">Total</div>
              <div class="text-2xl font-bold text-gray-900 dark:text-white">{{ historialMetricas()!.totalExcepciones }}</div>
            </div>
            <div class="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border-l-4 border-amber-500">
              <div class="text-sm text-gray-500 dark:text-gray-400">Pendientes</div>
              <div class="text-2xl font-bold text-amber-600">{{ historialMetricas()!.excepcionesPendientes }}</div>
            </div>
            <div class="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border-l-4 border-green-500">
              <div class="text-sm text-gray-500 dark:text-gray-400">Aprobadas</div>
              <div class="text-2xl font-bold text-green-600">{{ historialMetricas()!.excepcionesAprobadas }}</div>
            </div>
            <div class="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border-l-4 border-red-500">
              <div class="text-sm text-gray-500 dark:text-gray-400">Rechazadas</div>
              <div class="text-2xl font-bold text-red-600">{{ historialMetricas()!.excepcionesRechazadas }}</div>
            </div>
            <div class="bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border border-gray-200 dark:border-gray-700">
              <div class="text-sm text-gray-500 dark:text-gray-400">Monto Total</div>
              <div class="text-xl font-bold text-gray-900 dark:text-white">{{ formatCurrency(historialMetricas()!.montoTotalSolicitado) }}</div>
            </div>
          </div>
        }

        <!-- Loading o Tabla Historial -->
        @if (cargandoHistorial()) {
          <div class="flex justify-center items-center py-12">
            <lucide-angular name="loader" [size]="40" class="animate-spin text-blue-600"></lucide-angular>
            <span class="ml-3 text-gray-600 dark:text-gray-400">Cargando historial...</span>
          </div>
        } @else if (historialData().length === 0) {
          <div class="bg-white dark:bg-gray-800 rounded-xl p-12 text-center shadow-sm">
            <lucide-angular name="file-search" [size]="64" class="mx-auto text-gray-400 mb-4"></lucide-angular>
            <h3 class="text-xl font-semibold text-gray-700 dark:text-gray-300 mb-2">Sin resultados</h3>
            <p class="text-gray-500 dark:text-gray-400">Ajusta los filtros y haz clic en Buscar</p>
          </div>
        } @else {
          <div class="bg-white dark:bg-gray-800 rounded-xl shadow-sm overflow-hidden">
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead class="bg-gray-50 dark:bg-gray-700">
                  <tr>
                    <th class="px-4 py-3 text-left font-semibold text-gray-600 dark:text-gray-300">Cliente</th>
                    <th class="px-4 py-3 text-left font-semibold text-gray-600 dark:text-gray-300">Asesor</th>
                    <th class="px-4 py-3 text-right font-semibold text-gray-600 dark:text-gray-300">Monto Base</th>
                    <th class="px-4 py-3 text-right font-semibold text-gray-600 dark:text-gray-300">Solicitado</th>
                    <th class="px-4 py-3 text-right font-semibold text-gray-600 dark:text-gray-300">Diferencia</th>
                    <th class="px-4 py-3 text-center font-semibold text-gray-600 dark:text-gray-300">Fecha</th>
                    <th class="px-4 py-3 text-center font-semibold text-gray-600 dark:text-gray-300">Estado</th>
                    <th class="px-4 py-3 text-left font-semibold text-gray-600 dark:text-gray-300">Aprobador</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                  @for (item of historialData(); track item.id) {
                    <tr class="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                      <td class="px-4 py-3">
                        <div class="font-medium text-gray-900 dark:text-white">{{ item.nombreCliente }}</div>
                        <div class="text-xs text-gray-500">{{ item.documentoCliente }}</div>
                      </td>
                      <td class="px-4 py-3 text-gray-700 dark:text-gray-300">{{ item.nombreAgente }}</td>
                      <td class="px-4 py-3 text-right text-gray-600 dark:text-gray-400">{{ item.montoBase ? formatCurrency(item.montoBase) : 'Libre' }}</td>
                      <td class="px-4 py-3 text-right font-bold text-amber-600">{{ formatCurrency(item.montoPromesa) }}</td>
                      <td class="px-4 py-3 text-right" [class]="item.diferencia > 0 ? 'text-green-600' : 'text-red-600'">
                        {{ item.diferencia > 0 ? '+' : '' }}{{ formatCurrency(item.diferencia) }}
                      </td>
                      <td class="px-4 py-3 text-center text-gray-700 dark:text-gray-300">{{ formatDate(item.fechaGestion) }}</td>
                      <td class="px-4 py-3 text-center">
                        <span [class]="getEstadoClass(item.estadoPago, item.motivoRechazo)" class="px-2 py-1 rounded-full text-xs font-medium">
                          {{ getEstadoLabel(item.estadoPago, item.motivoRechazo) }}
                        </span>
                      </td>
                      <td class="px-4 py-3">
                        @if (item.nombreAprobador) {
                          <div class="text-gray-700 dark:text-gray-300">{{ item.nombreAprobador }}</div>
                          @if (item.motivoRechazo) {
                            <div class="text-xs text-red-500 truncate max-w-[150px]" [title]="item.motivoRechazo">{{ item.motivoRechazo }}</div>
                          }
                        } @else {
                          <span class="text-gray-400">-</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="px-4 py-3 border-t border-gray-200 dark:border-gray-700">
              <span class="text-sm text-gray-500">{{ historialData().length }} registros encontrados</span>
            </div>
          </div>
        }
      }

      @if (tabActivo() === 'correos') {
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-md p-4 mb-6">
          <div class="mb-4">
            <app-filtro-subcartera clave="excepciones.filtro" (seleccion)="onJerarquia($event)"></app-filtro-subcartera>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Desde</label>
              <input type="date" [ngModel]="correoDesde()" (ngModelChange)="correoDesde.set($event)" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Hasta</label>
              <input type="date" [ngModel]="correoHasta()" (ngModelChange)="correoHasta.set($event)" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Cartera</label>
              <select [ngModel]="correoCartera()" (ngModelChange)="correoCartera.set($event)" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                <option value="">Todas</option>
                @for (cartera of correoCarteras(); track cartera) {
                  <option [value]="cartera">{{ cartera }}</option>
                }
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Autorizador</label>
              <select [ngModel]="correoAutorizador()" (ngModelChange)="correoAutorizador.set($event)" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                <option value="">Todos</option>
                @for (autorizador of correoAutorizadores(); track autorizador) {
                  <option [value]="autorizador">{{ autorizador }}</option>
                }
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Buscar</label>
              <input type="text" placeholder="Cliente o DNI" [ngModel]="correoBusqueda()" (ngModelChange)="correoBusqueda.set($event)" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            </div>
          </div>
        </div>

        @if (cargandoCorreos()) {
          <div class="flex justify-center items-center py-12">
            <lucide-angular name="loader" [size]="40" class="animate-spin text-blue-600"></lucide-angular>
            <span class="ml-3 text-gray-600 dark:text-gray-400">Cargando excepciones...</span>
          </div>
        } @else if (correosFiltrados().length === 0) {
          <div class="bg-white dark:bg-gray-800 rounded-xl p-12 text-center shadow-sm border border-gray-200 dark:border-gray-700">
            <lucide-angular name="file-search" [size]="64" class="mx-auto text-gray-400 mb-4"></lucide-angular>
            <h3 class="text-xl font-semibold text-gray-700 dark:text-gray-300 mb-2">No hay excepciones para mostrar</h3>
            <p class="text-gray-500 dark:text-gray-400">Ajusta los filtros para ver el correo de una excepcion pendiente</p>
          </div>
        } @else {
          <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div class="space-y-3">
              @for (excepcion of correosFiltrados(); track excepcion.id) {
                <button
                  (click)="correoSelId.set(excepcion.id)"
                  [class]="correoSeleccionado()?.id === excepcion.id
                    ? 'border-indigo-500 ring-2 ring-indigo-200 dark:ring-indigo-900/50'
                    : 'border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-700'"
                  class="w-full text-left bg-white dark:bg-gray-800 rounded-xl p-4 shadow-sm border transition-colors"
                >
                  <div class="font-medium text-gray-900 dark:text-white">{{ excepcion.nombreCliente }}</div>
                  <div class="text-sm text-gray-500 dark:text-gray-400">{{ excepcion.documentoCliente }} · {{ ambitoDe(excepcion) }}</div>
                  <div class="flex items-center justify-between mt-2 gap-2">
                    <span class="font-bold text-amber-600 dark:text-amber-400">{{ formatCurrency(excepcion.montoPromesa) }}</span>
                    <span class="text-xs text-gray-500 dark:text-gray-400 truncate">{{ excepcion.nombreAutorizador ? 'Para ' + excepcion.nombreAutorizador : 'Sin autorizador' }}</span>
                  </div>
                </button>
              }
            </div>

            @if (correoActual(); as correo) {
              <div class="lg:col-span-2 bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div class="p-4 border-b border-gray-200 dark:border-gray-700 grid grid-cols-[80px_1fr] gap-y-2 text-sm">
                  <span class="text-gray-500 dark:text-gray-400">Para</span>
                  <span class="text-gray-900 dark:text-white">{{ correo.para }}</span>
                  <span class="text-gray-500 dark:text-gray-400">Asunto</span>
                  <span class="text-gray-900 dark:text-white break-words">{{ correo.asunto }}</span>
                </div>
                <div class="px-4 py-3 bg-indigo-50 dark:bg-indigo-900/20 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center gap-3">
                  <button (click)="copiarCorreo()" class="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-medium flex items-center gap-2">
                    <lucide-angular name="copy" [size]="18"></lucide-angular>
                    Copiar correo
                  </button>
                  <button (click)="copiarAsunto()" class="border border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 px-4 py-2 rounded-lg font-medium">
                    Copiar asunto
                  </button>
                  @if (correoMensaje()) {
                    <span class="text-sm font-medium text-green-600 dark:text-green-400">{{ correoMensaje() }}</span>
                  }
                </div>
                <div class="p-6 bg-white text-gray-900 overflow-x-auto" [innerHTML]="correo.safeHtml"></div>
              </div>
            }
          </div>
        }
      }

      <!-- Modal Detalle -->
      @if (showDetalleModal()) {
        <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div class="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div class="p-6 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <h2 class="text-xl font-bold text-gray-900 dark:text-white">Detalle de Excepcion</h2>
              <button (click)="cerrarDetalle()" class="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <lucide-angular name="x" [size]="24"></lucide-angular>
              </button>
            </div>
            @if (excepcionSeleccionada()) {
              <div class="p-6 space-y-4">
                <div class="grid gap-4" [class]="grupoScore(excepcionSeleccionada()!) ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'">
                  <div>
                    <label class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Cliente</label>
                    <p class="text-gray-900 dark:text-white font-medium">{{ excepcionSeleccionada()!.nombreCliente }}</p>
                    <p class="text-sm text-gray-500 dark:text-gray-400">{{ excepcionSeleccionada()!.documentoCliente }}</p>
                  </div>
                  @if (grupoScore(excepcionSeleccionada()!); as grupo) {
                    <div>
                      <label class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Grupo Score</label>
                      <p class="text-gray-900 dark:text-white font-medium">{{ grupo }}</p>
                    </div>
                  }
                  <div>
                    <label class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Asesor</label>
                    <p class="text-gray-900 dark:text-white">{{ excepcionSeleccionada()!.nombreAgente }}</p>
                  </div>
                </div>
                <div class="bg-amber-50 dark:bg-amber-900/20 rounded-lg p-4">
                  <div class="grid grid-cols-2 gap-4">
                    <div>
                      <label class="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase">Monto Solicitado</label>
                      <p class="text-2xl font-bold text-amber-600 dark:text-amber-400">{{ formatCurrency(excepcionSeleccionada()!.montoPromesa) }}</p>
                    </div>
                    <div>
                      <label class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Monto Base</label>
                      @if (excepcionSeleccionada()!.montoBase) {
                        <p class="text-xl text-gray-700 dark:text-gray-300">{{ formatCurrency(excepcionSeleccionada()!.montoBase) }}</p>
                      } @else {
                        <p class="text-purple-600 dark:text-purple-400 font-medium">Monto libre (sin base)</p>
                      }
                    </div>
                  </div>
                </div>
                @if (excepcionSeleccionada()!.cuotas && excepcionSeleccionada()!.cuotas.length > 0) {
                  <div>
                    <label class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2 block">Cronograma de Cuotas</label>
                    <div class="bg-gray-50 dark:bg-gray-700 rounded-lg overflow-hidden">
                      <table class="w-full text-sm">
                        <thead class="bg-gray-100 dark:bg-gray-600">
                          <tr>
                            <th class="px-3 py-2 text-left">#</th>
                            <th class="px-3 py-2 text-left">Monto</th>
                            <th class="px-3 py-2 text-left">Fecha</th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-gray-200 dark:divide-gray-600">
                          @for (cuota of excepcionSeleccionada()!.cuotas; track cuota.numeroCuota) {
                            <tr>
                              <td class="px-3 py-2">{{ cuota.numeroCuota }}</td>
                              <td class="px-3 py-2 font-medium">{{ formatCurrency(cuota.monto) }}</td>
                              <td class="px-3 py-2">{{ formatDate(cuota.fechaPago) }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>
                }
                @if (excepcionSeleccionada()!.observaciones) {
                  <div>
                    <label class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Observaciones</label>
                    <p class="text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-gray-700 rounded-lg p-3 mt-1">{{ excepcionSeleccionada()!.observaciones }}</p>
                  </div>
                }
                <div class="flex gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
                  @if (puede('APROBAR')) {
                    <button (click)="aprobar(excepcionSeleccionada()!)" [disabled]="procesando()" class="flex-1 bg-green-600 hover:bg-green-700 text-white py-2.5 px-4 rounded-lg font-medium flex items-center justify-center gap-2 disabled:opacity-50">
                      <lucide-angular name="check" [size]="18"></lucide-angular>
                      Aprobar
                    </button>
                    <button (click)="rechazar(excepcionSeleccionada()!)" [disabled]="procesando()" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 px-4 rounded-lg font-medium flex items-center justify-center gap-2 disabled:opacity-50">
                      <lucide-angular name="x" [size]="18"></lucide-angular>
                      Rechazar
                    </button>
                  }
                </div>
              </div>
            }
          </div>
        </div>
      }

      <!-- Modal Rechazo -->
      @if (showRechazoModal()) {
        <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div class="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-md w-full">
            <div class="p-6 border-b border-gray-200 dark:border-gray-700">
              <h2 class="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <lucide-angular name="x-circle" [size]="24" class="text-red-500"></lucide-angular>
                Rechazar Excepcion
              </h2>
            </div>
            <div class="p-6">
              <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Motivo del rechazo (obligatorio)</label>
              <textarea [(ngModel)]="motivoRechazo" rows="4" class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-red-500" placeholder="Ingrese el motivo del rechazo..."></textarea>
            </div>
            <div class="p-6 border-t border-gray-200 dark:border-gray-700 flex gap-3">
              <button (click)="cancelarRechazo()" class="flex-1 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 py-2 px-4 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">Cancelar</button>
              <button (click)="confirmarRechazo()" [disabled]="!motivoRechazo.trim() || procesando()" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-2 px-4 rounded-lg font-medium disabled:opacity-50">Confirmar Rechazo</button>
            </div>
          </div>
        </div>
      }
    </div>
  `
})
export class ExcepcionesComponent implements OnInit {
  excepcionesService = inject(ExcepcionesService);
  reporteService = inject(ExcepcionesReportService);
  private fmt = inject(FormatService);

  // Tab activo
  tabActivo = signal<'pendientes' | 'historial' | 'correos'>('pendientes');

  // Paginacion (pendientes)
  currentPage = signal(0);
  totalPages = signal(0);
  pageSize = 20;

  // Modales
  showDetalleModal = signal(false);
  showRechazoModal = signal(false);
  excepcionSeleccionada = signal<ExcepcionPendiente | null>(null);
  excepcionParaRechazar = signal<ExcepcionPendiente | null>(null);
  motivoRechazo = '';

  // Estado
  procesando = signal(false);

  // Historial
  filtroFechaDesde = '';
  filtroFechaHasta = '';
  filtroEstado = '';
  cargandoHistorial = signal(false);
  historialData = signal<ReporteExcepcionDTO[]>([]);
  historialMetricas = signal<ResumenMetricas | null>(null);

  private sanitizer = inject(DomSanitizer);
  private auth = inject(AuthService);
  private menus = inject(MenuPermissionService);

  /** REQ-058: aprobar/rechazar y exportar se dan por rol en Configuración Menú › Acciones. */
  puede(accion: 'APROBAR' | 'EXPORTAR'): boolean {
    return this.menus.puede('EXCEPCIONES', accion);
  }
  correoDesde = signal('');
  correoHasta = signal('');
  correoCartera = signal('');
  correoAutorizador = signal('');
  correoBusqueda = signal('');
  correoSelId = signal<number | null>(null);
  correoMensaje = signal('');

  jerarquia = signal<{ idTenant: number | null; idCartera: number | null; idSubcartera: number | null }>(
    { idTenant: null, idCartera: null, idSubcartera: null });
  correoExcepciones = signal<ExcepcionPendiente[]>([]);
  cargandoCorreos = signal(false);

  correoCarteras = computed(() =>
    [...new Set(this.correoExcepciones().map(e => this.ambitoDe(e)).filter(n => !!n))]);

  correoAutorizadores = computed(() =>
    [...new Set(this.correoExcepciones().map(e => e.nombreAutorizador).filter((n): n is string => !!n))]);

  correosFiltrados = computed(() => {
    const desde = this.correoDesde();
    const hasta = this.correoHasta();
    const cartera = this.correoCartera();
    const autorizador = this.correoAutorizador();
    const texto = this.correoBusqueda().trim().toLowerCase();
    return this.correoExcepciones().filter(e => {
      const dia = (e.fechaGestion || '').substring(0, 10);
      return (!desde || dia >= desde)
        && (!hasta || dia <= hasta)
        && (!cartera || this.ambitoDe(e) === cartera)
        && (!autorizador || e.nombreAutorizador === autorizador)
        && (!texto || (e.nombreCliente || '').toLowerCase().includes(texto) || (e.documentoCliente || '').includes(texto));
    });
  });

  correoSeleccionado = computed<ExcepcionPendiente | null>(() => {
    const lista = this.correosFiltrados();
    return lista.find(e => e.id === this.correoSelId()) ?? lista[0] ?? null;
  });

  correoActual = computed(() => {
    const excepcion = this.correoSeleccionado();
    return excepcion ? this.armarCorreo(excepcion) : null;
  });

  ngOnInit(): void {
    this.cargarExcepciones();

    // Fechas por defecto para historial
    const hoy = new Date();
    const hace30Dias = new Date();
    hace30Dias.setDate(hace30Dias.getDate() - 30);
    this.filtroFechaDesde = hace30Dias.toISOString().split('T')[0];
    this.filtroFechaHasta = hoy.toISOString().split('T')[0];
  }

  cargarExcepciones(): void {
    this.excepcionesService.getExcepcionesPendientes(this.currentPage(), this.pageSize)
      .subscribe({
        next: (response) => {
          this.totalPages.set(response.totalPages);
        },
        error: (error) => {
          console.error('Error cargando excepciones:', error);
          alert('Error al cargar las excepciones pendientes');
        }
      });
  }

  onJerarquia(s: SeleccionSubcartera): void {
    this.jerarquia.set({ idTenant: s.idProveedor, idCartera: s.idCartera, idSubcartera: s.idSubcartera });
    this.cargarCorreos();
  }

  cargarCorreos(): void {
    this.cargandoCorreos.set(true);
    this.excepcionesService.getTodasPendientes(this.jerarquia()).subscribe({
      next: (lista) => {
        this.correoExcepciones.set(lista);
        this.cargandoCorreos.set(false);
      },
      error: () => {
        this.cargandoCorreos.set(false);
        this.avisarCorreo('No se pudieron cargar las excepciones pendientes.');
      }
    });
  }

  cargarHistorial(): void {
    this.cargandoHistorial.set(true);
    this.reporteService.getReporte(
      this.filtroFechaDesde || undefined,
      this.filtroFechaHasta || undefined,
      undefined,
      undefined,
      this.filtroEstado || undefined
    ).subscribe({
      next: (response) => {
        this.historialData.set(response.data);
        this.historialMetricas.set(response.metricas);
        this.cargandoHistorial.set(false);
      },
      error: (error) => {
        console.error('Error cargando historial:', error);
        this.cargandoHistorial.set(false);
        alert('Error al cargar el historial');
      }
    });
  }

  exportarExcel(): void {
    this.cargandoHistorial.set(true);
    this.reporteService.exportarExcel(
      this.filtroFechaDesde || undefined,
      this.filtroFechaHasta || undefined,
      undefined,
      undefined,
      this.filtroEstado || undefined
    ).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Reporte_Excepciones_${new Date().toISOString().split('T')[0]}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        this.cargandoHistorial.set(false);
      },
      error: (error) => {
        console.error('Error exportando Excel:', error);
        this.cargandoHistorial.set(false);
        alert('Error al exportar el reporte');
      }
    });
  }

  verDetalle(excepcion: ExcepcionPendiente): void {
    this.excepcionSeleccionada.set(excepcion);
    this.showDetalleModal.set(true);
  }

  cerrarDetalle(): void {
    this.showDetalleModal.set(false);
    this.excepcionSeleccionada.set(null);
  }

  aprobar(excepcion: ExcepcionPendiente): void {
    if (!confirm(`¿Esta seguro de APROBAR esta excepcion?\n\nCliente: ${excepcion.nombreCliente}\nMonto: ${this.formatCurrency(excepcion.montoPromesa)}`)) {
      return;
    }
    this.procesando.set(true);
    this.excepcionesService.aprobarExcepcion(excepcion.id).subscribe({
      next: () => {
        alert('Excepcion aprobada exitosamente');
        this.cerrarDetalle();
        this.procesando.set(false);
      },
      error: (error) => {
        console.error('Error aprobando:', error);
        alert('Error al aprobar la excepcion');
        this.procesando.set(false);
      }
    });
  }

  rechazar(excepcion: ExcepcionPendiente): void {
    this.excepcionParaRechazar.set(excepcion);
    this.motivoRechazo = '';
    this.showRechazoModal.set(true);
  }

  cancelarRechazo(): void {
    this.showRechazoModal.set(false);
    this.excepcionParaRechazar.set(null);
    this.motivoRechazo = '';
  }

  confirmarRechazo(): void {
    const excepcion = this.excepcionParaRechazar();
    if (!excepcion || !this.motivoRechazo.trim()) return;
    this.procesando.set(true);
    this.excepcionesService.rechazarExcepcion(excepcion.id, this.motivoRechazo.trim()).subscribe({
      next: () => {
        alert('Excepcion rechazada exitosamente');
        this.showRechazoModal.set(false);
        this.cerrarDetalle();
        this.excepcionParaRechazar.set(null);
        this.motivoRechazo = '';
        this.procesando.set(false);
      },
      error: (error) => {
        console.error('Error rechazando:', error);
        alert('Error al rechazar la excepcion');
        this.procesando.set(false);
      }
    });
  }

  previousPage(): void {
    if (this.currentPage() > 0) {
      this.currentPage.update(p => p - 1);
      this.cargarExcepciones();
    }
  }

  nextPage(): void {
    if (this.currentPage() < this.totalPages() - 1) {
      this.currentPage.update(p => p + 1);
      this.cargarExcepciones();
    }
  }

  getEstadoClass(estado: string, motivoRechazo: string | null): string {
    if (estado === 'EN_EVALUACION') {
      return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400';
    }
    if (estado === 'CANCELADA' || motivoRechazo) {
      return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400';
    }
    return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
  }

  getEstadoLabel(estado: string, motivoRechazo: string | null): string {
    if (estado === 'EN_EVALUACION') return 'Pendiente';
    if (estado === 'CANCELADA' || motivoRechazo) return 'Rechazada';
    return 'Aprobada';
  }

  async copiarCorreo(): Promise<void> {
    const correo = this.correoActual();
    if (!correo) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([correo.html], { type: 'text/html' }),
        'text/plain': new Blob([correo.texto], { type: 'text/plain' })
      })]);
      this.avisarCorreo('Correo copiado. Pegalo en tu correo.');
    } catch {
      try {
        await navigator.clipboard.writeText(correo.texto);
        this.avisarCorreo('Correo copiado como texto.');
      } catch {
        this.avisarCorreo('No se pudo copiar. Selecciona el texto y usa Ctrl+C.');
      }
    }
  }

  async copiarAsunto(): Promise<void> {
    const correo = this.correoActual();
    if (!correo) return;
    try {
      await navigator.clipboard.writeText(correo.asunto);
      this.avisarCorreo('Asunto copiado.');
    } catch {
      this.avisarCorreo('No se pudo copiar el asunto.');
    }
  }

  private avisarCorreo(mensaje: string): void {
    this.correoMensaje.set(mensaje);
    setTimeout(() => this.correoMensaje.set(''), 3500);
  }

  private armarCorreo(e: ExcepcionPendiente) {
    const castigo = `${e.nombreCartera} ${e.nombreSubcartera}`.toUpperCase().includes('CASTIGO');
    const interbank = (e.nombreTenant || '').toUpperCase().includes('INTERBANK');
    const contenido: { html: string; texto: string; motivo?: string } =
      interbank ? this.correoIbk(e) : castigo ? this.correoCastigo(e) : this.correoTramo(e);
    const tramo = interbank ? (e.nombreSubcartera || e.nombreCartera) : castigo ? 'Castigo' : e.nombreCartera;
    return {
      para: e.nombreAutorizador
        ? e.nombreAutorizador + (e.correoAutorizador ? ` <${e.correoAutorizador}>` : '')
        : 'Sin autorizador asignado',
      asunto: `[Excepción] ${tramo}${contenido.motivo ? ' – ' + contenido.motivo : ''} – ${e.nombreCliente} – ${e.documentoCliente}`,
      html: contenido.html,
      texto: contenido.texto,
      safeHtml: this.sanitizer.bypassSecurityTrustHtml(contenido.html)
    };
  }

  private esc(valor: string | number | null | undefined): string {
    return String(valor ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private fechaCorta(fecha: string): string {
    const [anio, mes, dia] = (fecha || '').substring(0, 10).split('-');
    return dia ? `${dia}/${mes}/${anio.slice(2)}` : '-';
  }

  private plazoDeCuotas(e: ExcepcionPendiente): string {
    const total = e.totalCuotas || e.cuotas?.length || 1;
    return total === 1 ? '1 cuota' : `${total} cuotas`;
  }

  private correoTramo(e: ExcepcionPendiente): { html: string; texto: string } {
    const estilo = 'font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1f1f1f;';
    const saludo = (e.nombreAutorizador || '').trim().split(/\s+/)[0] || 'Estimado(a)';
    const solicitud = `Cliente: ${e.nombreCliente} DNI: ${e.documentoCliente} indica que desea cancelar su deuda con nuestra entidad, se le brinda Deuda Total pero indica que podría liquidar con ${this.formatCurrency(e.montoPromesa)} en ${this.plazoDeCuotas(e)}, por ello solicita que aceptemos su solicitud.`;
    const motivo = (e.observaciones || '').trim();
    const datos: [string, string][] = [];
    if (e.montoBase) datos.push(['MONTO BASE', this.formatCurrency(e.montoBase)]);
    datos.push(['MONTO PROMESA', this.formatCurrency(e.montoPromesa)]);
    const cuotas: [string, string][] = (e.cuotas || []).map(c => [this.fechaCorta(c.fechaPago), this.formatCurrency(c.monto)]);
    const tabla = (filas: [string, string][]) => `<table border="0" cellpadding="1" cellspacing="0" style="${estilo}border-collapse:collapse;margin:0 0 14px">${filas.map(f =>
      `<tr><td style="padding:1px 28px 1px 0;white-space:nowrap">${this.esc(f[0])}</td><td style="padding:1px 0">${this.esc(f[1])}</td></tr>`).join('')}</table>`;
    const html = `<div style="${estilo}">`
      + `<p style="margin:0 0 12px">${this.esc(saludo)},</p>`
      + `<p style="margin:0 0 14px">${this.esc(solicitud)}</p>`
      + (motivo ? `<p style="margin:0 0 14px">Motivo: ${this.esc(motivo)}</p>` : '')
      + tabla(datos)
      + (cuotas.length ? `<p style="margin:0 0 4px">Fecha de pago:</p>${tabla(cuotas)}` : '')
      + `<p style="margin:0">${this.esc((e.nombreCartera || '').toUpperCase())}</p></div>`;
    const texto = [`${saludo},`, '', solicitud, ...(motivo ? ['', `Motivo: ${motivo}`] : []), '',
      ...datos.map(f => `${f[0]}: ${f[1]}`),
      ...(cuotas.length ? ['', 'Fecha de pago:', ...cuotas.map(f => `${f[0]}  ${f[1]}`)] : []),
      '', (e.nombreCartera || '').toUpperCase()].join('\n');
    return { html, texto };
  }

  private numeroCastigo(valor: string | number | null | undefined): number | null {
    if (valor === null || valor === undefined || String(valor).trim() === '') return null;
    const n = Number(String(valor).trim().replace(',', '.'));
    return isNaN(n) ? null : n;
  }

  private importeCastigo(valor: string | number | null | undefined): string {
    const n = this.numeroCastigo(valor);
    if (n === null) return '0,00';
    const [entero, decimales] = n.toFixed(2).split('.');
    return `${entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimales}`;
  }

  private enteroCastigo(valor: string | number | null | undefined): string {
    const n = this.numeroCastigo(valor);
    return n === null ? String(valor ?? '').trim() : String(Math.trunc(n));
  }

  private textoCastigo(valor: string | number | null | undefined): string {
    const t = String(valor ?? '').trim();
    return t === t.toUpperCase() && t.length > 1 ? t.charAt(0) + t.slice(1).toLowerCase() : t;
  }

  grupoScore(e: ExcepcionPendiente): string {
    return this.textoCastigo(e.datosCastigo?.['grupo_score']);
  }

  private correoCastigo(e: ExcepcionPendiente): { html: string; texto: string } {
    const estilo = 'font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1f1f1f;';
    const saludo = (e.nombreAutorizador || '').trim().split(/\s+/)[0] || 'Estimado(a)';
    const aviso = 'Se le informa que su solicitud será enviada a evaluación y de contar con el VB tiene que cancelar hoy lo acordado.';
    const motivo = (e.observaciones || '').trim();
    const d = e.datosCastigo || {};
    const capital = this.numeroCastigo(d['sld_capital_asig']);
    const fechaCastigo = this.enteroCastigo(d['periodo_castigo']);
    const grupoScore = this.grupoScore(e);
    const nuevoLtd = this.numeroCastigo(d['nuevo_ltd']) !== null ? d['nuevo_ltd'] : d['nuevo_monto_ltd'];
    const propuesta = `S/${Number(e.montoPromesa || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const usuario = this.auth.getCurrentUser();
    const remitente = [usuario?.firstName, usuario?.lastName].filter(n => !!n).join(' ').trim() || usuario?.username || '';
    const filas: { etiqueta: string; valor: string; resaltar?: boolean }[] = [
      { etiqueta: 'ESTUDIO', valor: 'INNOVAG' },
      { etiqueta: 'TRAMO', valor: 'CASTIGO' },
      { etiqueta: 'DNI', valor: e.documentoCliente },
      { etiqueta: 'CLIENTE', valor: e.nombreCliente },
      { etiqueta: 'DEUDA TOTAL', valor: this.importeCastigo(d['sld_total_asig']) },
      { etiqueta: 'CAPITAL', valor: this.importeCastigo(d['sld_capital_asig']), resaltar: true },
      { etiqueta: 'FECHA DE CASTIGO', valor: fechaCastigo },
      { etiqueta: 'Tipo de Cartera', valor: String(d['tipo_cartera'] ?? '').trim() },
      { etiqueta: 'LTD', valor: this.importeCastigo(d['ltd']) },
      { etiqueta: 'LTD ESPECIAL FERIA', valor: this.importeCastigo(d['ltd_especial_feria']) },
      { etiqueta: 'LTD PLUS', valor: this.importeCastigo(d['ltd_plus']) },
      { etiqueta: 'NUEVO LTD', valor: this.importeCastigo(nuevoLtd) },
      { etiqueta: 'PROPUESTA', valor: this.importeCastigo(e.montoPromesa), resaltar: true },
      { etiqueta: '% capital pagado', valor: capital ? `${Math.round(Number(e.montoPromesa || 0) / capital * 100)}%` : '0%' },
      { etiqueta: 'Entidades reportantes', valor: this.enteroCastigo(d['n_entidades_sbs']) || '0' },
      { etiqueta: 'Tipo de actividad', valor: this.textoCastigo(d['tipo_actividad']) },
      { etiqueta: 'EDAD', valor: this.enteroCastigo(d['edad']) || '0' }
    ];
    const contorno = 'border:1px solid #000000;border-style:solid;border-width:1px;border-color:#000000;';
    const etiquetaCelda = `background-color:#ff4b4b;color:#ffffff;font-size:11px;text-align:right;padding:3px 6px;width:130px;${contorno}`;
    const valorCelda = `text-align:right;padding:3px 6px;font-size:12px;${contorno}`;
    const celdaEtiqueta = (texto: string, extra = '') =>
      `<td bgcolor="#ff4b4b" width="130" align="right" style="${etiquetaCelda}${extra}"><font color="#ffffff">${this.esc(texto)}</font></td>`;
    const tabla = `<table border="1" cellpadding="3" cellspacing="0" width="435" bordercolor="#000000" style="border-collapse:collapse;width:435px;font-family:Calibri,Arial,sans-serif;margin:0 0 14px;${contorno}">`
      + filas.map(f => `<tr>${celdaEtiqueta(f.etiqueta)}<td align="right"${f.resaltar ? ' bgcolor="#ffff00"' : ''} style="${valorCelda}${f.resaltar ? 'background-color:#ffff00;' : ''}">${this.esc(f.valor) || '&nbsp;'}</td></tr>`).join('')
      + `<tr>${celdaEtiqueta('MOTIVO', 'vertical-align:middle;text-align:center;').replace('align="right"', 'align="center"')}<td style="padding:4px 6px;font-size:12px;line-height:1.6;${contorno}">${motivo ? this.esc(motivo) + '<br>' : ''}${this.esc(aviso)}</td></tr></table>`;
    const html = `<div style="${estilo}">`
      + `<p style="margin:0 0 12px">${this.esc(saludo)}</p>`
      + `<p style="margin:0 0 12px">Favor tu apoyo con la evaluación de la propuesta adjunta:</p>`
      + `<p style="margin:0 0 12px">Cliente: ${this.esc(e.nombreCliente)}<br>DNI: ${this.esc(e.documentoCliente)}`
      + (grupoScore ? `<br>Grupo Score: ${this.esc(grupoScore)}` : '')
      + `<br>Propuesta: ${this.esc(propuesta)}`
      + (fechaCastigo ? `<br>Fecha Castigo ${this.esc(fechaCastigo)}` : '') + `</p>`
      + (motivo ? `<p style="margin:0 0 12px">Motivo excepción: ${this.esc(motivo)}<br>${this.esc(aviso)}</p>` : `<p style="margin:0 0 12px">${this.esc(aviso)}</p>`)
      + tabla
      + `<p style="margin:0 0 12px">Gracias</p>`
      + `<p style="margin:0 0 12px">Saludos cordiales</p>`
      + (remitente ? `<p style="margin:0">${this.esc(remitente)}</p>` : '')
      + `</div>`;
    const texto = [saludo, '', 'Favor tu apoyo con la evaluación de la propuesta adjunta:', '',
      `Cliente: ${e.nombreCliente}`, `DNI: ${e.documentoCliente}`,
      ...(grupoScore ? [`Grupo Score: ${grupoScore}`] : []), `Propuesta: ${propuesta}`,
      ...(fechaCastigo ? [`Fecha Castigo ${fechaCastigo}`] : []), '',
      ...(motivo ? [`Motivo excepción: ${motivo}`] : []), aviso, '',
      ...filas.map(f => `${f.etiqueta}: ${f.valor}`), `MOTIVO: ${motivo ? motivo + ' ' : ''}${aviso}`, '',
      'Gracias', '', 'Saludos cordiales', ...(remitente ? ['', remitente] : [])].join('\n');
    return { html, texto };
  }

  private miles(n: number): string {
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  private fechaLarga(fecha: string | null | undefined): string {
    const [anio, mes, dia] = (fecha || '').substring(0, 10).split('-');
    return dia ? `${dia}/${mes}/${anio}` : '';
  }

  private textoPlano(valor: string | number | null | undefined): string {
    return String(valor ?? '').trim();
  }

  private fechaCastigoIbk(valor: string | number | null | undefined): string {
    const t = this.textoPlano(valor);
    return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.substring(0, 10).replace(/-/g, '') : this.enteroCastigo(valor);
  }

  private saludoPorHora(): string {
    const hora = new Date().getHours();
    return hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';
  }

  private casoIbk(e: ExcepcionPendiente, promesa: number, capital: number | null, fraccionado: boolean) {
    const d = e.datosCastigo || {};
    const origen = (e.campoMontoOrigen || '').toLowerCase();
    const campanas = [
      { clave: 'minimo', nombre: 'mínima' },
      { clave: 'optimo', nombre: 'óptima' },
      { clave: 'maximo', nombre: 'máxima' }
    ].map(c => ({ ...c, monto: this.numeroCastigo(d['importe_cancelacion_' + c.clave]) }));
    const iguales = campanas.filter(c => c.monto !== null && Math.abs(promesa - c.monto) < 1);
    const coincide = iguales.find(c => origen.includes(c.clave)) ?? iguales[0];
    const base = this.numeroCastigo(e.montoBase) ?? this.numeroCastigo(d['importe_cancelacion']);
    const encima = campanas
      .filter(c => c.monto !== null && c.monto > promesa)
      .sort((x, y) => (x.monto as number) - (y.monto as number))[0];
    const deBase = encima
      ?? campanas.find(c => origen.includes(c.clave))
      ?? campanas.find(c => c.monto !== null && base !== null && Math.abs(base - c.monto) < 1);

    if (fraccionado && capital !== null && promesa >= capital - 1) {
      return { tipo: 'FRACCIONAMIENTO_SIN_DESCUENTO' as const, motivo: 'Fraccionamiento sin descuento', campana: '', referencia: capital };
    }
    if (fraccionado && coincide) {
      return { tipo: 'FRACCIONAMIENTO_CON_DESCUENTO' as const, motivo: 'Fraccionamiento con descuento', campana: coincide.nombre, referencia: coincide.monto };
    }
    if (!fraccionado && coincide?.clave === 'maximo') {
      return { tipo: 'CAMPANA_MAXIMA' as const, motivo: 'Campaña máxima', campana: coincide.nombre, referencia: coincide.monto };
    }
    const comparado = deBase ? `su campaña ${deBase.nombre}` : origen.includes('capital') ? 'su capital' : 'su campaña aprobada';
    return { tipo: 'MONTO_PROPUESTO' as const, motivo: 'Monto propuesto por el cliente', campana: comparado, referencia: deBase?.monto ?? base };
  }

  private correoIbk(e: ExcepcionPendiente): { html: string; texto: string; motivo: string } {
    const estilo = 'font-family:Calibri,Arial,sans-serif;font-size:14px;color:#1f1f1f;';
    const d = e.datosCastigo || {};
    const nombre = (e.nombreAutorizador || '').trim().split(/\s+/)[0] || '';
    const saludo = `${this.saludoPorHora()}${nombre ? ', ' + nombre : ''}:`;
    const cuotas = [...(e.cuotas || [])].sort((a, b) => a.numeroCuota - b.numeroCuota);
    const promesa = Number(e.montoPromesa || 0);
    const capital = this.numeroCastigo(d['capital_mn']) ?? this.numeroCastigo(d['capital']);
    const caso = this.casoIbk(e, promesa, capital, cuotas.length > 1);
    const importe = caso.referencia;
    const conPropuesta = caso.tipo === 'MONTO_PROPUESTO';
    const pct = (n: number | null) => n !== null && capital ? `${(n / capital * 100).toFixed(2)}%` : '';
    const total = cuotas.reduce((s, c) => s + Number(c.monto || 0), 0);
    const mesInicial = (cuotas[0]?.fechaPago || '').substring(0, 7);
    const pagoMes = cuotas.length
      ? cuotas.filter(c => (c.fechaPago || '').startsWith(mesInicial)).reduce((s, c) => s + Number(c.monto || 0), 0)
      : null;
    const numeroCuotas = cuotas.length > 1 ? cuotas.length - 1 : cuotas.length;
    const tipoModelo = this.textoPlano(d['tipo_modelo']);
    const edad = (tipoModelo.match(/EDAD:\s*(\d+)/i) || [])[1] || '';

    const monto = `S/ ${promesa.toLocaleString('en-US', {
      minimumFractionDigits: Number.isInteger(promesa) ? 0 : 2, maximumFractionDigits: 2
    })}`;
    const mensuales = cuotas.slice(1).map(c => (c.fechaPago || '').substring(0, 10).split('-').map(Number));
    const diaVence = Math.max(0, ...mensuales.map(f => f[2] || 0));
    const mismoDia = mensuales.length > 0 && mensuales.every(([anio, mes, dia]) =>
      dia === Math.min(diaVence, new Date(anio, mes, 0).getDate()));
    const vence = mismoDia ? `, con vencimiento el día ${diaVence} de cada mes` : '';
    const plazo = cuotas.length > 1
      ? ` con una inicial de S/ ${this.miles(Number(cuotas[0].monto || 0))} y ${numeroCuotas} ${numeroCuotas === 1 ? 'cuota mensual' : 'cuotas mensuales'}${vence}, según el siguiente cronograma:`
      : cuotas.length === 1 ? ` el ${this.fechaLarga(cuotas[0].fechaPago)}.` : '.';
    const intro = {
      MONTO_PROPUESTO: 'Por favor, su apoyo con la autorización del monto propuesto por el cliente, quien ofrece pagar ',
      FRACCIONAMIENTO_SIN_DESCUENTO: 'Por favor, su apoyo con la autorización del fraccionamiento sin descuento que solicita el cliente, quien propone pagar su capital de ',
      FRACCIONAMIENTO_CON_DESCUENTO: `Por favor, su apoyo con la autorización del fraccionamiento con descuento que solicita el cliente, quien propone pagar en cuotas su campaña ${caso.campana} de `,
      CAMPANA_MAXIMA: 'Por favor, su apoyo con la autorización para aplicar la campaña máxima al cliente, quien propone pagar '
    }[caso.tipo];
    const referencia = conPropuesta && importe !== null
      ? `, por debajo de ${caso.campana} de S/ ${this.miles(importe)},`
      : '';
    const detalle = `${referencia}${plazo}`;

    const verde = '#c6efce';
    const celda = 'padding:1px 10px;font-size:14px;';
    const encabezado = `${celda}background-color:${verde};font-weight:bold;`;
    const cronograma = cuotas.length > 1
      ? `<table border="0" cellpadding="1" cellspacing="0" style="${estilo}border-collapse:collapse;margin:0 0 16px">`
        + `<tr><th bgcolor="${verde}" style="${encabezado}text-align:center">Cuota</th><th bgcolor="${verde}" style="${encabezado}text-align:center">Fecha de pago</th><th bgcolor="${verde}" style="${encabezado}text-align:right">Importe</th></tr>`
        + cuotas.map((c, i) => `<tr><td style="${celda}text-align:right">${i + 1}</td><td style="${celda}text-align:center">${this.esc(this.fechaLarga(c.fechaPago))}</td><td style="${celda}text-align:right">S/ ${this.esc(this.miles(Number(c.monto || 0)))}</td></tr>`).join('')
        + `<tr><td style="${celda}font-weight:bold">Total</td><td></td><td style="${celda}text-align:right;font-weight:bold">S/ ${this.esc(this.miles(total))}</td></tr></table>`
      : '';

    const columnas: { titulo: string; valor: string; resalte?: string }[] = [
      { titulo: 'Fecha', valor: this.fechaLarga(e.fechaGestion) },
      { titulo: 'CU', valor: this.textoPlano(d['cu']), resalte: '#e2efda' },
      { titulo: 'CJ', valor: this.textoPlano(d['cj']) },
      { titulo: 'Estudio', valor: this.textoCastigo(d['estudio']) || 'Holistico' },
      { titulo: 'Nombre_Cliente', valor: e.nombreCliente },
      { titulo: 'Grupo_Producto', valor: this.textoPlano(d['grupo_producto']) },
      { titulo: 'Saldo_Capital', valor: capital === null ? '' : this.miles(capital) },
      { titulo: 'Importe_Cancelacion', valor: importe === null ? '' : this.miles(importe), resalte: '#fff2cc' },
      { titulo: 'Campaña %', valor: pct(importe), resalte: '#f8cbad' },
      { titulo: 'Propuesta', valor: conPropuesta ? this.miles(promesa) : '' },
      { titulo: '%_Capital_Pagado', valor: conPropuesta ? pct(promesa) : '' },
      { titulo: 'Fecha_de_Pago', valor: this.fechaLarga(cuotas[0]?.fechaPago) },
      { titulo: 'Fecha_castigo', valor: this.fechaCastigoIbk(d['fecha_castigo']) },
      { titulo: 'Entidades', valor: this.enteroCastigo(d['entidades_reportantes']) },
      { titulo: 'Prioridad', valor: this.enteroCastigo(d['prioridad_gestion']) },
      { titulo: 'Tipo_Modelo', valor: tipoModelo },
      { titulo: 'Edad', valor: edad },
      { titulo: 'Zona', valor: this.textoPlano(d['zona_cliente']) },
      { titulo: 'N° CUOTAS', valor: String(numeroCuotas), resalte: '#fff2cc' },
      { titulo: 'Pago del mes', valor: pagoMes === null ? '' : `S/ ${this.miles(pagoMes)}`, resalte: '#fff2cc' }
    ];
    const contorno = 'border:1px solid #000000;';
    const tabla = `<table border="1" cellpadding="3" cellspacing="0" bordercolor="#000000" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;margin:0 0 16px;${contorno}">`
      + `<tr>${columnas.map(c => `<td bgcolor="${verde}" align="center" style="background-color:${verde};color:#1f1f1f;font-size:10px;font-weight:bold;text-align:center;padding:4px;min-width:60px;${contorno}">${this.esc(c.titulo)}</td>`).join('')}</tr>`
      + `<tr>${columnas.map(c => `<td align="center"${c.resalte ? ` bgcolor="${c.resalte}"` : ''} style="font-size:11px;text-align:center;padding:4px;${c.resalte ? `background-color:${c.resalte};` : ''}${contorno}">${this.esc(c.valor) || '&nbsp;'}</td>`).join('')}</tr></table>`;

    const usuario = this.auth.getCurrentUser();
    const remitente = [usuario?.firstName, usuario?.lastName].filter(n => !!n).join(' ').trim() || usuario?.username || '';
    const html = `<div style="${estilo}">`
      + `<p style="margin:0 0 14px">${this.esc(saludo)}</p>`
      + `<p style="margin:0 0 14px">${this.esc(intro)}<b>${this.esc(monto)}</b>${this.esc(detalle)}</p>`
      + cronograma
      + tabla
      + `<p style="margin:0">Saludos,</p>`
      + (remitente ? `<p style="margin:0"><b>${this.esc(remitente)}</b></p>` : '')
      + `</div>`;
    const texto = [saludo, '', `${intro}${monto}${detalle}`,
      ...(cuotas.length > 1 ? ['', 'Cuota  Fecha de pago  Importe',
        ...cuotas.map((c, i) => `${i + 1}  ${this.fechaLarga(c.fechaPago)}  S/ ${this.miles(Number(c.monto || 0))}`),
        `Total  S/ ${this.miles(total)}`] : []),
      '', ...columnas.map(c => `${c.titulo}: ${c.valor}`),
      '', 'Saludos,', ...(remitente ? [remitente] : [])].join('\n');
    return { html, texto, motivo: caso.motivo };
  }

  formatCurrency(value: number | null): string {
    if (value === null || value === undefined) return '-';
    return this.fmt.currency(value);
  }

  /** Castigo de FOH y Castigo de Interbank se llaman igual: el cliente los separa. */
  ambitoDe(e: ExcepcionPendiente): string {
    return [e.nombreTenant, e.nombreCartera, e.nombreSubcartera].filter(n => !!n).join(' › ');
  }

  carteraDe(e: ExcepcionPendiente): string {
    return [e.nombreCartera, e.nombreSubcartera].filter(n => !!n).join(' › ');
  }

  formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    return this.fmt.date(dateStr);
  }
}
