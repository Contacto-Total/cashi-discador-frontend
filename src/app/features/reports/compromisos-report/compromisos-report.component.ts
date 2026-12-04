import { Component, OnInit, computed, signal, inject } from '@angular/core';
import { MenuPermissionService } from '../../../core/services/menu-permission.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import {
  ReporteGestionesDTO,
  ResumenMetricas,
  ReporteResponse
} from '../gestiones-report/gestiones-report.service';
import { CompromisosReportService, AgenteCompromiso } from './compromisos-report.service';
import { ComisionesService } from '../../../comisiones/services/comisiones.service';
import { Inquilino, Cartera, Subcartera } from '../../../comisiones/models/comision.model';
import {
  ComprasCarteraService,
  leerOpcionCompra,
  opcionesSubcartera
} from '../../../core/services/compras-cartera.service';
import { forkJoin } from 'rxjs';
import { CargandoComprasComponent, DesgloseCompraComponent, EtiquetaCompraComponent, ValorCompra, VerCompraComponent } from '../../../shared/ui/desglose-compra.component';
import { AppDatePipe, AppNumberPipe } from '@/shared/pipes/format.pipes';

@Component({
  selector: 'app-compromisos-report',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, AppDatePipe, AppNumberPipe, VerCompraComponent, DesgloseCompraComponent, EtiquetaCompraComponent, CargandoComprasComponent],
  template: `
    <div class="min-h-screen bg-gray-100 dark:bg-gray-900 p-4 md:p-6">
      <!-- Header -->
      <div class="mb-6">
        <h1 class="text-2xl font-bold text-gray-800 dark:text-white flex items-center gap-3">
          <lucide-angular name="handshake" [size]="28" class="text-purple-500"></lucide-angular>
          Reporte de Compromisos
        </h1>
        <p class="text-gray-500 dark:text-gray-400 mt-1">
          Compromisos con cuotas que vencen en el rango, con su cronograma y estados completos
        </p>
      </div>

      <!-- Filtros Fila 1 -->
      <div class="bg-white dark:bg-gray-800 rounded-xl shadow-md p-4 mb-4">
        <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <!-- Fecha Desde -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Vencimiento Desde *</label>
            <input type="date" [(ngModel)]="filtros.fechaDesde"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500" />
          </div>

          <!-- Fecha Hasta -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Vencimiento Hasta *</label>
            <input type="date" [(ngModel)]="filtros.fechaHasta"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500" />
          </div>

          <!-- Proveedor -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Proveedor</label>
            <select [(ngModel)]="filtros.idProveedor" (ngModelChange)="onProveedorChange($event)"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500">
              <option [ngValue]="null">Todos</option>
              @for (prov of proveedores(); track prov.id) {
                <option [ngValue]="prov.id">{{ prov.nombreInquilino }}</option>
              }
            </select>
          </div>

          <!-- Cartera -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Cartera</label>
            <select [(ngModel)]="filtros.idCartera" (ngModelChange)="onCarteraChange($event)"
              [disabled]="!filtros.idProveedor"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500
                     disabled:opacity-50 disabled:cursor-not-allowed">
              <option [ngValue]="null">Todas</option>
              @for (cart of carteras(); track cart.id) {
                <option [ngValue]="cart.id">{{ cart.nombreCartera }}</option>
              }
            </select>
          </div>

          <!-- Subcartera -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Subcartera</label>
            <select [(ngModel)]="seleccionSubcartera" (ngModelChange)="onSubcarteraChange($event)" [disabled]="!filtros.idCartera"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500
                     disabled:opacity-50 disabled:cursor-not-allowed">
              <option value="">Todas</option>
              @for (op of opcionesSubcartera(); track op.valor) {
                <option [value]="op.valor">{{ op.etiqueta }}</option>
              }
            </select>
          </div>

          <!-- Asesor -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Asesor</label>
            <select [(ngModel)]="filtros.idAgente"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500">
              <option [ngValue]="null">Todos</option>
              @for (ag of agentes(); track ag.id) {
                <option [ngValue]="ag.id">{{ ag.nombre }}</option>
              }
            </select>
          </div>
        </div>

        <!-- Filtros Fila 2 -->
        <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4 mt-4">
          <!-- Tipo Compromiso -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tipo Compromiso</label>
            <select [(ngModel)]="filtros.rutaNivel2"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500">
              <option value="">Todos</option>
              @for (tipo of tiposCompromiso(); track tipo) {
                <option [value]="tipo">{{ tipo }}</option>
              }
            </select>
          </div>

          <!-- Estado Compromiso -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Estado Compromiso</label>
            <select [(ngModel)]="filtros.estadoPago"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500">
              <option value="">Todos</option>
              @for (est of estadosCompromiso(); track est) {
                <option [value]="est">{{ est }}</option>
              }
            </select>
          </div>

          <!-- Documento -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">N° Documento</label>
            <input type="text" [(ngModel)]="filtros.documento" placeholder="Ej: 12345678"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500" />
          </div>

          <!-- Tipo de Promesa -->
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tipo de Promesa</label>
            <select [(ngModel)]="filtros.tipoPromesa"
              title="Convenios: el cronograma se reparte en 2 o mas meses. Dentro del Mes: todas las cuotas caen en un solo mes."
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:ring-2 focus:ring-purple-500 focus:border-purple-500">
              <option value="">Todos</option>
              <option value="CONVENIO">Convenios</option>
              <option value="DENTRO_MES">Dentro del Mes</option>
            </select>
          </div>

          <!-- Botones -->
          <div class="flex items-end gap-2 lg:col-span-2">
            <button (click)="buscar()"
              [disabled]="loading() || !filtros.fechaDesde || !filtros.fechaHasta"
              class="flex-1 px-4 py-2 bg-purple-500 hover:bg-purple-600 text-white font-semibold
                     rounded-lg transition-colors flex items-center justify-center gap-2
                     disabled:opacity-50 disabled:cursor-not-allowed">
              @if (loading()) {
                <lucide-angular name="loader-2" [size]="18" class="animate-spin"></lucide-angular>
              } @else {
                <lucide-angular name="search" [size]="18"></lucide-angular>
              }
              Buscar
            </button>
            @if (puedeExportar('EXPORTAR')) {
            <button (click)="exportarExcel()"
              [disabled]="loading() || data().length === 0"
              class="px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-semibold
                     rounded-lg transition-colors flex items-center gap-2
                     disabled:opacity-50 disabled:cursor-not-allowed">
              <lucide-angular name="download" [size]="18"></lucide-angular>
              Excel
            </button>
            }
          </div>
        </div>

        <p class="mt-2 text-sm text-gray-500 dark:text-gray-400">
          El rango filtra por <strong>fecha de vencimiento de cuota</strong>, no por la fecha en que se
          registro el compromiso: un acuerdo generado hace meses aparece si alguna de sus cuotas vence
          dentro del rango, y baja con su cronograma completo.
        </p>
        @if (!filtros.fechaDesde || !filtros.fechaHasta) {
          <p class="mt-2 text-sm text-amber-600 dark:text-amber-400">
            * Las fechas son obligatorias para evitar consultas muy grandes
          </p>
        }
      </div>
      @if (hayDesglose()) {
        <div class="mb-3">
          <app-ver-compra [porCompra]="verPorCompra()" (porCompraChange)="cambiarVista($event)" [cargando]="cargandoCompras()" />
        </div>
      }

      <div class="relative">
      @if (cargandoCompras()) { <app-cargando-compras [compras]="comprasDesglose()" /> }
      <!-- Metricas -->
      @if (metricas()) {
        <div class="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 mb-6 [&>*]:min-w-0">
          <div class="@container bg-white dark:bg-gray-800 rounded-xl shadow-md p-4">
            <div class="flex flex-col items-start gap-2 @min-[13rem]:flex-row @min-[13rem]:items-center @min-[13rem]:gap-3">
              <div class="shrink-0 p-1.5 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
                <lucide-angular name="handshake" [size]="18" class="text-purple-600 dark:text-purple-400"></lucide-angular>
              </div>
              <div class="min-w-0">
                <p class="text-2xl font-bold leading-tight tabular-nums text-purple-600 dark:text-purple-400">{{ metricas()!.totalPromesas | appNumber }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">Total Compromisos</p>
              </div>
            </div>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('totalPromesas', false)" /> }
          </div>

          <div class="@container bg-white dark:bg-gray-800 rounded-xl shadow-md p-4">
            <div class="flex flex-col items-start gap-2 @min-[13rem]:flex-row @min-[13rem]:items-center @min-[13rem]:gap-3">
              <div class="shrink-0 p-1.5 bg-green-100 dark:bg-green-900/30 rounded-lg">
                <lucide-angular name="badge-check" [size]="18" class="text-green-600 dark:text-green-400"></lucide-angular>
              </div>
              <div class="min-w-0">
                <p class="text-2xl font-bold leading-tight tabular-nums text-green-600 dark:text-green-400">{{ metricas()!.promesasPagadas | appNumber }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">Cuotas Pagadas</p>
              </div>
            </div>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('promesasPagadas', false)" /> }
          </div>

          <div class="@container bg-white dark:bg-gray-800 rounded-xl shadow-md p-4">
            <div class="flex flex-col items-start gap-2 @min-[13rem]:flex-row @min-[13rem]:items-center @min-[13rem]:gap-3">
              <div class="shrink-0 p-1.5 bg-yellow-100 dark:bg-yellow-900/30 rounded-lg">
                <lucide-angular name="clock" [size]="18" class="text-yellow-600 dark:text-yellow-400"></lucide-angular>
              </div>
              <div class="min-w-0">
                <p class="text-2xl font-bold leading-tight tabular-nums text-yellow-600 dark:text-yellow-400">{{ metricas()!.promesasPendientes | appNumber }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">Cuotas Pendientes</p>
              </div>
            </div>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('promesasPendientes', false)" /> }
          </div>

          <div class="@container bg-white dark:bg-gray-800 rounded-xl shadow-md p-4">
            <div class="flex flex-col items-start gap-2 @min-[13rem]:flex-row @min-[13rem]:items-center @min-[13rem]:gap-3">
              <div class="shrink-0 p-1.5 bg-red-100 dark:bg-red-900/30 rounded-lg">
                <lucide-angular name="alert-triangle" [size]="18" class="text-red-600 dark:text-red-400"></lucide-angular>
              </div>
              <div class="min-w-0">
                <p class="text-2xl font-bold leading-tight tabular-nums text-red-600 dark:text-red-400">{{ metricas()!.promesasVencidas | appNumber }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">Cuotas Vencidas</p>
              </div>
            </div>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('promesasVencidas', false)" /> }
          </div>

          <div class="@container bg-white dark:bg-gray-800 rounded-xl shadow-md p-4">
            <div class="flex flex-col items-start gap-2 @min-[13rem]:flex-row @min-[13rem]:items-center @min-[13rem]:gap-3">
              <div class="shrink-0 p-1.5 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                <lucide-angular name="clipboard-list" [size]="18" class="text-blue-600 dark:text-blue-400"></lucide-angular>
              </div>
              <div class="min-w-0">
                <p class="text-2xl font-bold leading-tight tabular-nums text-blue-600 dark:text-blue-400">{{ metricas()!.gestionesCompletadas | appNumber }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">Gestiones</p>
              </div>
            </div>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('gestionesCompletadas', false)" /> }
          </div>

          <div class="@container bg-white dark:bg-gray-800 rounded-xl shadow-md p-4">
            <div class="flex flex-col items-start gap-2 @min-[13rem]:flex-row @min-[13rem]:items-center @min-[13rem]:gap-3">
              <div class="shrink-0 p-1.5 bg-gray-100 dark:bg-gray-700 rounded-lg">
                <lucide-angular name="x-circle" [size]="18" class="text-gray-600 dark:text-gray-400"></lucide-angular>
              </div>
              <div class="min-w-0">
                <p class="text-2xl font-bold leading-tight tabular-nums text-gray-600 dark:text-gray-400">{{ metricas()!.gestionesAnuladas | appNumber }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">Anuladas</p>
              </div>
            </div>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('gestionesAnuladas', false)" /> }
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6 [&>*]:min-w-0">
          <div class="bg-linear-to-r from-purple-500 to-purple-600 rounded-xl shadow-md p-4 text-white">
            <p class="text-xs text-purple-100 uppercase">Monto Cuotas del Rango</p>
            <p class="text-xl font-bold">S/ {{ metricas()!.montoTotalPromesas | appNumber:'1.2-2' }}</p>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('montoTotalPromesas', true)" [sobreColor]="true" /> }
          </div>
          <div class="bg-linear-to-r from-green-500 to-green-600 rounded-xl shadow-md p-4 text-white">
            <p class="text-xs text-green-100 uppercase">Monto Pagado</p>
            <p class="text-xl font-bold">S/ {{ metricas()!.montoTotalPagado | appNumber:'1.2-2' }}</p>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('montoTotalPagado', true)" [sobreColor]="true" /> }
          </div>
          <div class="bg-linear-to-r from-red-500 to-red-600 rounded-xl shadow-md p-4 text-white">
            <p class="text-xs text-red-100 uppercase">Monto Pendiente</p>
            <p class="text-xl font-bold">S/ {{ metricas()!.montoTotalPendiente | appNumber:'1.2-2' }}</p>
            @if (porCompra() || cargandoCompras()) { <app-desglose-compra [cargando]="cargandoCompras()" [valores]="desgloseTarjeta('montoTotalPendiente', true)" [sobreColor]="true" /> }
          </div>
        </div>
      }
      </div>

      <!-- Tabla -->
      <div class="bg-white dark:bg-gray-800 rounded-xl shadow-md overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">ID</th>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Fecha</th>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Documento</th>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Cliente</th>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Agente</th>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Cartera</th>
                @if (porCompra()) { <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Compra</th> }
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Telefono</th>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Tipo</th>
                <th class="px-3 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Variable PDP</th>
                <th class="px-3 py-3 text-right text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Monto Acuerdo</th>
                <th class="px-3 py-3 text-center text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Cuotas</th>
                <th class="px-3 py-3 text-center text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Estado Pago</th>
                <th class="px-3 py-3 text-right text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Pagado</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
              @if (loading()) {
                <tr>
                  <td [attr.colspan]="porCompra() ? 14 : 13" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                    <lucide-angular name="loader-2" [size]="32" class="animate-spin mx-auto mb-2"></lucide-angular>
                    <p>Cargando datos...</p>
                  </td>
                </tr>
              } @else if (data().length === 0) {
                <tr>
                  <td [attr.colspan]="porCompra() ? 14 : 13" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                    <lucide-angular name="inbox" [size]="48" class="mx-auto mb-2 text-gray-400"></lucide-angular>
                    <p>No hay compromisos para mostrar</p>
                    <p class="text-xs mt-1">Selecciona las fechas y presiona "Buscar"</p>
                  </td>
                </tr>
              } @else {
                @for (item of data(); track item.id) {
                  <tr class="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                    <td class="px-3 py-2 text-gray-900 dark:text-white font-medium">{{ item.id }}</td>
                    <td class="px-3 py-2 text-gray-600 dark:text-gray-400 text-xs">{{ item.fechaGestion | appDate:'short' }}</td>
                    <td class="px-3 py-2 text-gray-900 dark:text-white font-mono text-xs">{{ item.documentoCliente }}</td>
                    <td class="px-3 py-2 text-gray-900 dark:text-white">{{ item.nombreCliente | slice:0:20 }}</td>
                    <td class="px-3 py-2 text-gray-600 dark:text-gray-400 text-xs">{{ item.nombreAgente | slice:0:15 }}</td>
                    <td class="px-3 py-2 text-gray-600 dark:text-gray-400 text-xs">{{ item.nombreCartera | slice:0:15 }}</td>
                    @if (porCompra()) {
                      <td class="px-3 py-2">
                        @if (cargandoCompras()) {
                          <span class="block h-2.5 w-14 animate-pulse rounded-full bg-slate-200 motion-reduce:animate-none dark:bg-slate-700"></span>
                        } @else {
                          <app-etiqueta-compra [compra]="compraDe(item.id)" [indice]="indiceCompra(item.id)" />
                        }
                      </td>
                    }
                    <td class="px-3 py-2 text-gray-600 dark:text-gray-400 text-xs font-mono">{{ item.telefonoContacto || '-' }}</td>
                    <td class="px-3 py-2 text-gray-600 dark:text-gray-400 text-xs">{{ item.rutaNivel2 || '-' }}</td>
                    <td class="px-3 py-2 text-gray-600 dark:text-gray-400 text-xs">{{ item.campoMontoOrigen || '-' }}</td>
                    <td class="px-3 py-2 text-right text-gray-900 dark:text-white">
                      @if (item.montoPromesa) {
                        S/ {{ item.montoPromesa | appNumber:'1.2-2' }}
                      } @else { - }
                    </td>
                    <td class="px-3 py-2 text-center text-gray-900 dark:text-white">{{ item.totalCuotas || '-' }}</td>
                    <td class="px-3 py-2 text-center">
                      @if (item.estadoPago) {
                        <span [class]="getEstadoPagoClass(item.estadoPago)">{{ item.estadoPago }}</span>
                      } @else { - }
                    </td>
                    <td class="px-3 py-2 text-right text-green-600 dark:text-green-400">
                      @if (item.montoPagadoReal) {
                        S/ {{ item.montoPagadoReal | appNumber:'1.2-2' }}
                      } @else { - }
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>

        <!-- Paginacion -->
        @if (totalRecords() > 0) {
          <div class="px-4 py-3 bg-gray-50 dark:bg-gray-700 border-t border-gray-200 dark:border-gray-600
                      flex flex-col sm:flex-row items-center justify-between gap-3">
            <p class="text-sm text-gray-600 dark:text-gray-400">
              Mostrando <span class="font-semibold">{{ currentPage() * pageSize + 1 }}</span>
              - <span class="font-semibold">{{ Math.min((currentPage() + 1) * pageSize, totalRecords()) }}</span>
              de <span class="font-semibold">{{ totalRecords() }}</span> registros
            </p>
            <div class="flex items-center gap-1">
              <button (click)="goToPage(0)" [disabled]="currentPage() === 0 || loading()"
                class="px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600
                       hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed
                       text-gray-700 dark:text-gray-300">&laquo;</button>
              <button (click)="goToPage(currentPage() - 1)" [disabled]="currentPage() === 0 || loading()"
                class="px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600
                       hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed
                       text-gray-700 dark:text-gray-300">&lsaquo;</button>
              @for (p of getVisiblePages(); track p) {
                <button (click)="goToPage(p)" [disabled]="loading()"
                  [class]="p === currentPage()
                    ? 'px-3 py-1 text-sm rounded border font-bold bg-purple-500 text-white border-purple-500'
                    : 'px-3 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300'">
                  {{ p + 1 }}
                </button>
              }
              <button (click)="goToPage(currentPage() + 1)" [disabled]="currentPage() >= totalPages() - 1 || loading()"
                class="px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600
                       hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed
                       text-gray-700 dark:text-gray-300">&rsaquo;</button>
              <button (click)="goToPage(totalPages() - 1)" [disabled]="currentPage() >= totalPages() - 1 || loading()"
                class="px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600
                       hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed
                       text-gray-700 dark:text-gray-300">&raquo;</button>
            </div>
          </div>
        }
      </div>
    </div>
  `,
  styles: []
})
export class CompromisosReportComponent implements OnInit {

  private readonly menusAcc = inject(MenuPermissionService);

  /** REQ-058: estas acciones se dan por rol en Configuración Menú › Acciones. */
  puedeExportar(accion: 'EXPORTAR'): boolean {
    return this.menusAcc.puede('REPORTE_COMPROMISOS', accion);
  }
  loading = signal(false);
  data = signal<ReporteGestionesDTO[]>([]);
  metricas = signal<ResumenMetricas | null>(null);

  currentPage = signal(0);
  pageSize = 50;
  totalRecords = signal(0);
  totalPages = signal(0);

  Math = Math;

  // Dropdown data
  proveedores = signal<Inquilino[]>([]);
  carteras = signal<Cartera[]>([]);
  subcarteras = signal<Subcartera[]>([]);
  /** Cada subcartera y sus compras («TRAMO PROPIO · PRIMERA»). Valor '21' o '21:PRIMERA'. */
  opcionesSubcartera = computed(() => opcionesSubcartera(this.subcarteras(), this.comprasCartera.compras()));
  seleccionSubcartera = '';
  tiposCompromiso = signal<string[]>([]);
  estadosCompromiso = signal<string[]>([]);
  agentes = signal<AgenteCompromiso[]>([]);

  filtros = {
    fechaDesde: '',
    fechaHasta: '',
    idProveedor: null as number | null,
    idCartera: null as number | null,
    idSubcartera: null as number | null,
    compra: null as string | null,
    idAgente: null as number | null,
    estadoPago: '',
    rutaNivel2: '',
    documento: '',
    tipoPromesa: ''
  };

  constructor(
    private compromisosService: CompromisosReportService,
    private comisionesService: ComisionesService,
    private comprasCartera: ComprasCarteraService
  ) {}

  ngOnInit(): void {
    // El rango filtra por vencimiento de cuota, no por la fecha de registro del compromiso.
    // Un default de hoy/hoy devolveria casi nada (solo lo que vence justo hoy), asi que se
    // arranca con el mes en curso, que es la lectura habitual: "que me vence este mes".
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    this.filtros.fechaDesde = `${yyyy}-${mm}-01`;
    this.filtros.fechaHasta = `${yyyy}-${mm}-${dd}`;

    // Cargar dropdowns en paralelo
    this.comprasCartera.cargar();
    this.comisionesService.obtenerInquilinos().subscribe({
      next: (data) => this.proveedores.set(data),
      error: (err) => console.error('Error cargando proveedores:', err)
    });

    this.compromisosService.getTiposCompromiso().subscribe({
      next: (data) => this.tiposCompromiso.set(data),
      error: (err) => console.error('Error cargando tipos:', err)
    });

    this.compromisosService.getEstadosCompromiso().subscribe({
      next: (data) => this.estadosCompromiso.set(data),
      error: (err) => console.error('Error cargando estados:', err)
    });

    this.compromisosService.getAgentesCompromiso().subscribe({
      next: (data) => this.agentes.set(data),
      error: (err) => console.error('Error cargando agentes:', err)
    });
  }

  onProveedorChange(idProveedor: number | null): void {
    this.filtros.idCartera = null;
    this.limpiarSubcartera();
    this.carteras.set([]);
    this.subcarteras.set([]);

    if (idProveedor) {
      this.comisionesService.obtenerCarteras(idProveedor).subscribe({
        next: (data) => this.carteras.set(data),
        error: (err) => console.error('Error cargando carteras:', err)
      });
    }
  }

  private limpiarSubcartera(): void {
    this.seleccionSubcartera = '';
    this.filtros.idSubcartera = null;
    this.filtros.compra = null;
  }

  onSubcarteraChange(seleccion: string): void {
    const { idSubcartera, compra } = leerOpcionCompra(seleccion);
    this.filtros.idSubcartera = idSubcartera;
    this.filtros.compra = compra;
    this.metricasCompra.set(null);
  }

  // ==================== DESGLOSE POR COMPRA ====================
  verPorCompra = signal(false);
  cargandoCompras = signal(false);
  metricasCompra = signal<ResumenMetricas[] | null>(null);
  /** Subcartera y compra de la última búsqueda */
  private consultado = { idSubcartera: null as number | null, compra: null as string | null };

  comprasDesglose(): string[] {
    const { idSubcartera, compra } = this.consultado;
    if (compra || idSubcartera === null) return [];
    return this.comprasCartera.compras()[idSubcartera] ?? [];
  }

  hayDesglose(): boolean {
    return this.comprasDesglose().length > 0 && !!this.metricas();
  }

  porCompra(): boolean {
    return this.hayDesglose() && this.verPorCompra() && this.metricasCompra()?.length === this.comprasDesglose().length;
  }

  /** Compra de cada fila de la página mostrada (id → índice de compra) */
  private compraFilas = signal<Map<number, number>>(new Map());

  compraDe(id: number): string | null {
    const k = this.compraFilas().get(id);
    return k === undefined ? null : this.comprasDesglose()[k];
  }

  indiceCompra(id: number): number {
    return this.compraFilas().get(id) ?? 0;
  }

  cambiarVista(porCompra: boolean): void {
    this.verPorCompra.set(porCompra);
    if (porCompra && !this.metricasCompra()) this.cargarCompras();
  }

  /**
   * Trae cada compra hasta la página mostrada: con el mismo orden, toda fila de esta
   * página aparece en las primeras (página + 1) × tamaño filas de su compra.
   */
  private cargarCompras(): void {
    const compras = this.comprasDesglose();
    if (!compras.length) return;
    const f = this.filtros;
    const hasta = (this.currentPage() + 1) * this.pageSize;
    this.cargandoCompras.set(true);
    forkJoin(compras.map(compra => this.compromisosService.getReporte(
      f.fechaDesde, f.fechaHasta, f.idCartera || undefined, this.consultado.idSubcartera || undefined, f.idAgente || undefined,
      f.estadoPago || undefined, f.rutaNivel2 || undefined, f.documento || undefined, f.tipoPromesa || undefined, compra, 0, hasta
    ))).subscribe({
      next: r => {
        const mapa = new Map<number, number>();
        r.forEach((x, k) => x.data.forEach(d => mapa.set(d.id, k)));
        this.compraFilas.set(mapa);
        this.metricasCompra.set(r.map(x => x.metricas));
        this.cargandoCompras.set(false);
      },
      error: err => {
        console.error('Error cargando el desglose por compra:', err);
        this.cargandoCompras.set(false);
        this.verPorCompra.set(false);
        alert('Error al cargar el desglose por compra');
      }
    });
  }

  desgloseTarjeta(campo: keyof ResumenMetricas, soles: boolean): ValorCompra[] {
    return this.comprasDesglose().map((compra, k) => {
      const v = Number(this.metricasCompra()?.[k]?.[campo] ?? 0);
      return {
        compra,
        valor: soles ? 'S/ ' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                     : v.toLocaleString('en-US')
      };
    });
  }

  onCarteraChange(idCartera: number | null): void {
    this.limpiarSubcartera();
    this.subcarteras.set([]);

    if (idCartera) {
      this.comisionesService.obtenerSubcarteras(idCartera).subscribe({
        next: (data) => this.subcarteras.set(data),
        error: (err) => console.error('Error cargando subcarteras:', err)
      });
    }
  }

  buscar(): void {
    if (!this.filtros.fechaDesde || !this.filtros.fechaHasta) {
      alert('Las fechas son obligatorias');
      return;
    }
    this.currentPage.set(0);
    this.consultado = { idSubcartera: this.filtros.idSubcartera, compra: this.filtros.compra };
    this.metricasCompra.set(null);
    this.loadPage(0);
    this.verPorCompra.set(false);
  }

  goToPage(page: number): void {
    if (page < 0 || page >= this.totalPages()) return;
    this.loadPage(page);
  }

  private loadPage(page: number): void {
    this.loading.set(true);

    this.compromisosService.getReporte(
      this.filtros.fechaDesde,
      this.filtros.fechaHasta,
      this.filtros.idCartera || undefined,
      this.filtros.idSubcartera || undefined,
      this.filtros.idAgente || undefined,
      this.filtros.estadoPago || undefined,
      this.filtros.rutaNivel2 || undefined,
      this.filtros.documento || undefined,
      this.filtros.tipoPromesa || undefined,
      this.filtros.compra || undefined,
      page,
      this.pageSize
    ).subscribe({
      next: (response) => {
        this.data.set(response.data);
        this.metricas.set(response.metricas);
        this.totalRecords.set(response.total);
        this.totalPages.set(response.totalPages);
        this.currentPage.set(response.page);
        this.loading.set(false);
        // Al cambiar de página en «Por compra», se ubica la compra de las filas nuevas
        if (this.porCompra()) this.cargarCompras();
      },
      error: (error) => {
        console.error('Error cargando reporte:', error);
        this.loading.set(false);
        alert('Error al cargar el reporte de compromisos');
      }
    });
  }

  getVisiblePages(): number[] {
    const total = this.totalPages();
    const current = this.currentPage();
    const pages: number[] = [];
    const start = Math.max(0, current - 2);
    const end = Math.min(total - 1, current + 2);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }

  exportarExcel(): void {
    if (!this.filtros.fechaDesde || !this.filtros.fechaHasta) {
      alert('Las fechas son obligatorias');
      return;
    }

    this.loading.set(true);

    this.compromisosService.exportarExcel(
      this.filtros.fechaDesde,
      this.filtros.fechaHasta,
      this.filtros.idCartera || undefined,
      this.filtros.idSubcartera || undefined,
      this.filtros.idAgente || undefined,
      this.filtros.estadoPago || undefined,
      this.filtros.rutaNivel2 || undefined,
      this.filtros.documento || undefined,
      this.filtros.tipoPromesa || undefined,
      this.filtros.compra || undefined
    ).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Reporte_Compromisos_${new Date().toISOString().split('T')[0]}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        this.loading.set(false);
      },
      error: (error) => {
        console.error('Error exportando Excel:', error);
        this.loading.set(false);
        alert('Error al exportar el reporte a Excel');
      }
    });
  }

  getEstadoPagoClass(estado: string): string {
    const base = 'px-2 py-1 rounded-full text-xs font-semibold';
    switch (estado) {
      case 'PAGADA':
        return `${base} bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400`;
      case 'PENDIENTE':
      case 'PARCIAL':
        return `${base} bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400`;
      case 'VENCIDA':
        return `${base} bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400`;
      case 'EN_EVALUACION':
        return `${base} bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400`;
      case 'CANCELADA':
        return `${base} bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-400`;
      default:
        return `${base} bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-400`;
    }
  }
}
