import { Component, OnInit, OnDestroy, signal, computed, effect, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { catchError, finalize, firstValueFrom, forkJoin, map, of, Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';

import { SystemConfigService } from '../services/system-config.service';
import { ManagementService, CreateManagementRequest, StartCallRequest, EndCallRequest, RegisterPaymentRequest, PaymentScheduleRequest, ConfiguracionCabecera, ContinuidadPromesaResponse, PromesaVencidaGraciaResponse } from '../services/management.service';
import { PaymentScheduleService, InstallmentResource } from '../services/payment-schedule.service';
import { ThemeService } from '../../shared/services/theme.service';
import { ManagementClassification } from '../models/system-config.model';
import { CustomerData, TelefonoMetodo } from '../models/customer.model';
import { ManagementForm, ValidationErrors } from '../models/management.model';
import { Tenant } from '../../maintenance/models/tenant.model';
import { Portfolio } from '../../maintenance/models/portfolio.model';
import { TypificationService } from '../../maintenance/services/typification.service';
import { TypificationV2Service } from '../../maintenance/services/typification-v2.service';
import { CampoOpcionDTO, CanalPagoDTO } from '../../maintenance/models/typification-v2.model';
import { ApiSystemConfigService } from '../services/api-system-config.service';
import { DynamicFieldRendererComponent } from '../components/dynamic-field-renderer/dynamic-field-renderer.component';
import { MetadataSchema, FieldConfig } from '../../maintenance/models/field-config.model';
import { AmountOption } from '../../shared/components/payment-schedule/payment-schedule.component';
import { CustomerOutputConfigService } from '../../maintenance/services/customer-output-config.service';
import { PaymentScheduleViewComponent } from '../components/payment-schedule-view/payment-schedule-view.component';
import { CustomerService } from '../../customers/services/customer.service';
import { SipService, CallState } from '../../core/services/sip.service';
import { WebsocketService } from '../../core/services/websocket.service';
import { AgentService } from '../../core/services/agent.service';
import { AgentState, AgentStatus, AGENT_STATE_LABELS, AGENT_STATE_UI, AGENT_STATE_UI_FALLBACK } from '../../core/models/agent-status.model';
import { AgentStatusService } from '../../core/services/agent-status.service';
import { AuthService } from '../../core/services/auth.service';
import { StatusAlarmClockComponent } from '../../shared/components/status-alarm-clock/status-alarm-clock.component';
import { AutorizacionService } from '../../core/services/autorizacion.service';
import { RecordatoriosService } from '../../core/services/recordatorios.service';
import { MatDialog } from '@angular/material/dialog';
import { ComprobanteService } from '../services/comprobante.service';
import { ComprobanteUploadDialogComponent, ComprobanteUploadDialogData, ComprobanteUploadDialogResult } from '../components/comprobante-upload-dialog/comprobante-upload-dialog.component';
import { VoucherPaymentDialogComponent, VoucherPaymentDialogData, VoucherPaymentDialogResult } from '../components/voucher-payment-dialog/voucher-payment-dialog.component';
import { ComprobanteUploadResponse } from '../models/comprobante.model';
import { CartaAcuerdoService } from '../../core/services/carta-acuerdo.service';
import { ConfirmCartaDialogComponent } from '../../features/dialer/call-notes/confirm-carta-dialog/confirm-carta-dialog.component';
import { FirstInstallmentConfigService } from '../../maintenance/services/first-installment-config.service';
import { CallService } from '../../core/services/call.service';
import { ToastService } from '../../shared/services/toast.service';
import { GestionLockService } from '../../core/services/gestion-lock.service';
import { PuedeBloquearSalida } from '../../core/guards/gestion-pendiente.guard';
import { FormatService } from '@/shared/services/format.service';
import { AppCurrencyPipe } from '@/shared/pipes/format.pipes';
import { CustomerPaymentsWidget } from '../widgets/customer-payments.widget';

interface ActiveCallContext {
  llamadaId: number | null;
  uuid: string | null;
  telefono: string;
  clienteId: number | null;
  contactoId: number | null;
}

const EMPTY_CALL_CONTEXT: ActiveCallContext = {
  llamadaId: null,
  uuid: null,
  telefono: '',
  clienteId: null,
  contactoId: null
};
/**
 * Cuota de la última promesa de tipo convenio, ya normalizada para pintarla.
 */
interface CuotaUltimoConvenio {
  numeroCuota: number;
  monto: number;
  fechaPromesa: string;
  estado: string;
}

/**
 * Última promesa de pago de tipo convenio del cliente, cerrada en CUMPLIDO o VENCIDO.
 * Es informativa: nunca bloquea el registro de una nueva promesa.
 */
interface UltimoConvenio {
  estado: 'CUMPLIDO' | 'VENCIDO';
  montoTotal: number;
  totalCuotas: number;
  cuotasPagadas: number;
  nombreAgente: string;
  cuotas: CuotaUltimoConvenio[];
}

/**
 * Resultado de evaluar una gestión del historial como candidata a "último convenio".
 * NO_ES_CONVENIO deja seguir buscando hacia atrás; OTRO_ESTADO corta la búsqueda,
 * porque esa ya era la última promesa de tipo convenio del cliente.
 */
type EvaluacionConvenio =
  | { tipo: 'NO_ES_CONVENIO' }
  | { tipo: 'OTRO_ESTADO' }
  | { tipo: 'MOSTRAR'; convenio: UltimoConvenio };

/** Tipificación lista de una o varias deudas, todavía sin grabar (cliente con varias deudas) */
interface BorradorDeuda {
  tipo: 'gestion' | 'cronograma';
  requests: any[];
  cuentas: string[];
  resumenProductos: string;
  resumen: string;
  generaCarta: boolean;
  etiquetas: [string, string];
  /** Pago de una cancelación: se registra antes que la gestión */
  pago?: any;
  pagoRegistrado?: boolean;
}

@Component({
  selector: 'app-collection-management',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideAngularModule,
    DynamicFieldRendererComponent,
    PaymentScheduleViewComponent,
    StatusAlarmClockComponent,
    AppCurrencyPipe,
    CustomerPaymentsWidget
  ],
  template: `
    <div class="collection-management-container h-[100dvh] flex flex-col overflow-hidden">
      <!-- Notificación de éxito -->
      @if (showSuccess()) {
        <div class="fixed top-4 right-4 z-50 animate-[slideInRight_0.5s_ease-out]">
          <div class="bg-gradient-to-r from-green-500 to-emerald-600 text-white px-6 py-4 rounded-lg shadow-2xl flex items-center gap-3">
            <div>
              <div class="font-bold">¡Gestión Guardada!</div>
              <div class="text-sm opacity-90">Los datos se registraron correctamente</div>
            </div>
          </div>
        </div>
      }

      @if (showPhoneDuplicateCard()) {
        <div class="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/50 px-4">
          <div class="w-full max-w-md rounded-xl border border-amber-300 bg-white shadow-2xl dark:border-amber-800 dark:bg-slate-900 animate-[slideInUp_0.25s_ease-out]">
            <div class="border-b border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/60 dark:bg-amber-950/40">
              <h3 class="text-sm font-bold text-amber-800 dark:text-amber-300">{{ phoneDuplicateTitle() }}</h3>
            </div>
            <div class="px-4 py-3">
              <p class="text-sm text-slate-700 dark:text-slate-200">{{ phoneDuplicateMessage() }}</p>
            </div>
            <div class="flex justify-end border-t border-slate-200 px-4 py-3 dark:border-slate-800">
              <button
                (click)="closePhoneDuplicateCard()"
                class="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-amber-700"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      }


      <!-- Header Principal -->
      <div class="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div class="px-5 py-3.5">
          <div class="flex items-center justify-between">
            <!-- Lado Izquierdo: Título -->
            <div class="flex items-center gap-2">
              <h1 class="text-lg font-bold text-slate-800 dark:text-white">Gestión de Cobranza</h1>
            </div>

            <!-- Lado Derecho: Estado, Indicador de Tiempo y Cronómetro -->
            <div class="flex items-center gap-4">
              <!-- Jerarquía del cliente (inquilino / cartera / subcartera) -->
              @if (clientHierarchy(); as h) {
                <div class="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 max-w-[42rem]"
                     [title]="h.inquilino + ' / ' + h.cartera + ' / ' + h.subcartera">
                  <span class="block text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">{{ h.inquilino }} / {{ h.cartera }} / {{ h.subcartera }}</span>
                </div>
              }
              <!-- Estado del asesor: lo que diga agente_estado.estado_actual, nada armado aca -->
              <div [class]="'px-3.5 py-1.5 rounded-full text-sm font-bold transition-all duration-300 ' + (estadoAsesorLatiendo() ? 'animate-pulse' : '')"
                   [style.color]="estadoAsesorColor()"
                   [style.backgroundColor]="estadoAsesorColor() + '26'">
                {{ estadoAsesorTexto() }}
              </div>
              @if (showDialerDataRefreshButton()) {
                <button
                  type="button"
                  (click)="refreshDialerCustomerData()"
                  [disabled]="isLoadingCustomer()"
                  class="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-300 dark:hover:bg-blue-950/50"
                  title="Recargar datos del cliente sin cortar la llamada"
                >
                  <lucide-angular name="refresh-cw" [size]="14" [class]="isLoadingCustomer() ? 'animate-spin' : ''"></lucide-angular>
                  {{ isLoadingCustomer() ? 'Cargando...' : 'Recargar cliente' }}
                </button>
              }
              <!-- Indicador de umbral de tiempo (reloj de alarma) -->
              <app-status-alarm-clock
                [color]="colorIndicador()"
                [excedido]="excedeTiempoMaximo()"
                [size]="22">
              </app-status-alarm-clock>
              <div [class]="'px-4 py-1.5 rounded-lg font-mono text-lg font-bold transition-all duration-300 ' + (callActive() ? 'bg-red-600 text-white animate-pulse shadow-md shadow-red-500/20' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300')">
                {{ formatTime(callDuration()) }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Contenido Principal - LAYOUT 3 COLUMNAS + HISTORIAL -->
      <div class="flex-1 flex flex-col overflow-hidden">
        <!-- Upper section with 3 columns -->
        <div class="flex-1 flex overflow-hidden min-h-0">
          <!-- PANEL IZQUIERDO - Info Cliente -->
        <div class="w-72 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden flex flex-col transition-colors duration-300">
          <!-- Tabs -->
          <div class="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            @for (tab of tabs; track tab.id) {
              <button
                (click)="activeTab.set(tab.id)"
                [class]="'flex-1 px-2 py-1.5 text-xs font-semibold transition-all relative ' +
                  (activeTab() === tab.id ? 'text-blue-700 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/50' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800')"
              >
                {{ tab.label }}
                @if (activeTab() === tab.id) {
                  <div class="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-700 dark:bg-blue-500"></div>
                }
              </button>
            }
          </div>

          <!-- Contenido de tabs -->
          <div class="flex-1 overflow-y-auto p-2">
            <div>
              @if (activeTab() === 'cliente') {
                @if (isLoadingCustomer()) {
                  <div class="flex flex-col items-center justify-center py-8 gap-3">
                    <div class="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                    <span class="text-xs text-slate-400">Cargando datos del cliente...</span>
                  </div>
                } @else {
                <div class="space-y-2">
                  <!-- Lista vertical de campos (excluyendo contacto que va abajo) -->
                  @for (field of customerOutputFields(); track field.id) {
                    @if (!isContactField(field.field)) {
                      <div class="pb-1.5 border-b border-slate-100 dark:border-slate-800">
                        <div class="text-xs text-slate-500 dark:text-slate-400 uppercase font-medium">{{ field.label }}</div>
                        <div class="text-xs font-semibold text-slate-800 dark:text-white break-words">
                          {{ formatFieldValue(getFieldValue(field.field), field.format) }}
                        </div>
                      </div>
                    }
                  }
                  @if (customerOutputFields().length === 0) {
                    <div class="text-center py-2 text-slate-400 text-xs">
                      Sin campos configurados
                    </div>
                  }

                  <!-- Edad del cliente -->
                  @if (customerAge()) {
                    <div class="flex items-center gap-2 p-1.5 bg-violet-50 dark:bg-violet-950/30 rounded border border-violet-200 dark:border-violet-800">
                      <lucide-angular name="cake" [size]="14" class="text-violet-500 dark:text-violet-400"></lucide-angular>
                      <div class="flex-1 min-w-0">
                        <div class="text-xs text-violet-500 dark:text-violet-400">Edad</div>
                        <div class="text-xs font-bold text-violet-700 dark:text-violet-300">{{ customerAge() }} años</div>
                      </div>
                    </div>
                  }

                  <!-- Información de Contacto -->
                  @if (customerData()?.contacto) {
                  <div class="space-y-1.5 mt-1">
                    <div class="flex items-center justify-between">
                      <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">Métodos de contacto</span>
                      @if (customerData()?.id) {
                        <button
                          (click)="toggleAddContactForm()"
                          class="flex items-center gap-0.5 px-1.5 py-0.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors"
                          title="Agregar contacto"
                        >
                          <lucide-angular [name]="showAddContactForm() ? 'x' : 'plus-circle'" [size]="13"></lucide-angular>
                          {{ showAddContactForm() ? 'Cancelar' : 'Agregar' }}
                        </button>
                      }
                    </div>

                    @if (showAddContactForm()) {
                      <div class="p-2 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/30 rounded-lg border border-blue-200 dark:border-blue-800 space-y-1.5 shadow-sm">
                        <div class="flex items-center gap-2">
                          <div class="text-[10px] font-bold text-blue-700 dark:text-blue-300 uppercase tracking-wide">Nuevo contacto</div>
                          <select
                            [(ngModel)]="newContactType"
                            class="flex-1 min-w-0 px-2 py-1 border border-blue-200 dark:border-blue-800 rounded-md text-xs bg-white dark:bg-gray-900 text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                          >
                            <option value="telefono">Teléfono</option>
                            <option value="email">Correo</option>
                          </select>
                        </div>

                        @if (newContactType === 'telefono') {
                          <input
                            type="text"
                            [(ngModel)]="newPhoneNumber"
                            placeholder="Agregar numero aqui"
                            maxlength="9"
                            class="w-full px-2 py-1 border border-blue-200 dark:border-blue-800 rounded-md text-xs bg-white dark:bg-gray-900 text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                          <select
                            [(ngModel)]="newPhoneSubtipo"
                            class="w-full px-2 py-1 border border-blue-200 dark:border-blue-800 rounded-md text-xs bg-white dark:bg-gray-900 text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                          >
                            <option value="telefono_referencia_1">Referencia 1</option>
                            <option value="telefono_referencia_2">Referencia 2</option>
                            <option value="telefono_secundario">Secundario</option>
                          </select>
                        } @else {
                          <input
                            type="email"
                            [(ngModel)]="newEmail"
                            placeholder="Agregar correo aqui"
                            class="w-full px-2 py-1 border border-blue-200 dark:border-blue-800 rounded-md text-xs bg-white dark:bg-gray-900 text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                          <select
                            [(ngModel)]="newEmailSubtipo"
                            class="w-full px-2 py-1 border border-blue-200 dark:border-blue-800 rounded-md text-xs bg-white dark:bg-gray-900 text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                          >
                            <option value="email_principal">Principal</option>
                            <option value="email_secundario">Secundario</option>
                            <option value="email_trabajo">Trabajo</option>
                          </select>
                        }

                        <div class="flex gap-1.5">
                          <button
                            (click)="guardarNuevoContacto()"
                            [disabled]="newContactType === 'telefono' ? (!isValidCellphone(newPhoneNumber) || savingPhone()) : (!isValidEmail(newEmail) || savingEmail())"
                            class="flex-1 px-2 py-1 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed !text-white rounded-md text-xs font-bold transition-colors shadow-sm"
                            style="color: #ffffff;"
                          >
                            {{ (newContactType === 'telefono' ? savingPhone() : savingEmail()) ? 'Guardando...' : 'Guardar' }}
                          </button>
                          <button
                            (click)="cancelAddContactForm()"
                            class="px-2 py-1 bg-white dark:bg-gray-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-md text-xs font-bold transition-colors"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    }

                    @if (isManualSource() && !callActive() && !rellamadaCallActive() && telefonosMetodo().length > 0) {
                      <div id="phone-selector-panel">
                        <div [class]="'text-xs font-semibold mt-1 ' + (errors()['phone'] && !selectedManualPhone() ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400')">
                          {{ errors()['phone'] && !selectedManualPhone() ? '⚠ Seleccione un teléfono' : 'Teléfonos' }}
                        </div>

                        @for (tel of telefonosMetodo(); track tel.numero; let i = $index) {
                          <button
                            type="button"
                            [disabled]="telefonoContactadoBloqueado()"
                            (click)="!telefonoContactadoBloqueado() && selectedManualPhone.set(tel.numero)"
                            [class]="'w-full flex items-center gap-2 px-1.5 py-1 rounded border text-left transition-all duration-200 mt-1 ' +
                              (telefonoContactadoBloqueado() ? 'cursor-not-allowed opacity-60 ' : 'cursor-pointer ') +
                              (selectedManualPhone() === tel.numero
                                ? 'bg-green-50 dark:bg-green-950/30 border-green-300 dark:border-green-700 ring-1 ring-green-300 dark:ring-green-800'
                                : (!tel.activo || tel.estadoContactabilidad === 'INVALIDO_CONFIRMADO'
                                  ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800 hover:border-red-300 opacity-80'
                                  : i === 0
                                    ? 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 hover:border-green-300'
                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-green-300 dark:hover:border-green-700'))"
                          >
                            <lucide-angular
                              [name]="!tel.activo || tel.estadoContactabilidad === 'INVALIDO_CONFIRMADO' ? 'phone-off' : selectedManualPhone() === tel.numero ? 'check-circle' : i === 0 ? 'smartphone' : 'phone'"
                              [size]="14"
                              [class]="!tel.activo || tel.estadoContactabilidad === 'INVALIDO_CONFIRMADO' ? 'text-red-400 dark:text-red-500' : selectedManualPhone() === tel.numero || i === 0 ? 'text-green-600 dark:text-green-400' : 'text-slate-500 dark:text-slate-400'">
                            </lucide-angular>
                            <div class="flex-1 min-w-0">
                              <div class="flex items-center gap-1">
                                <span class="text-xs" [class]="!tel.activo || tel.estadoContactabilidad === 'INVALIDO_CONFIRMADO' ? 'text-red-400 dark:text-red-500' : selectedManualPhone() === tel.numero || i === 0 ? 'text-green-600 dark:text-green-400' : 'text-slate-500 dark:text-slate-400'">{{ subtipoLabel(tel.subtipo) }}</span>
                                @if (contactabilidadBadge(tel.estadoContactabilidad, tel.activo).text) {
                                  <span class="text-[10px] px-1 py-0 rounded-full font-medium" [class]="contactabilidadBadge(tel.estadoContactabilidad, tel.activo).class">{{ contactabilidadBadge(tel.estadoContactabilidad, tel.activo).text }}</span>
                                }
                                @if (osiptelBadge(tel.estadoOsiptel).icon) {
                                  <span [title]="osiptelBadge(tel.estadoOsiptel).title" class="inline-flex items-center">
                                    <lucide-angular [name]="osiptelBadge(tel.estadoOsiptel).icon" [size]="13"
                                                    [class]="osiptelBadge(tel.estadoOsiptel).class"></lucide-angular>
                                  </span>
                                }
                                @if (whatsappBadge(tel.estadoWhatsapp).show) {
                                  <span [title]="whatsappBadge(tel.estadoWhatsapp).title" class="inline-flex items-center">
                                    <svg [attr.class]="whatsappBadge(tel.estadoWhatsapp).class" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                      <path [attr.d]="whatsappIconPath"></path>
                                    </svg>
                                  </span>
                                }
                              </div>
                              <div class="text-xs font-bold truncate" [class]="!tel.activo || tel.estadoContactabilidad === 'INVALIDO_CONFIRMADO' ? 'text-red-400' : selectedManualPhone() === tel.numero || i === 0 ? 'text-green-700 dark:text-green-300' : 'text-slate-700 dark:text-slate-300'">{{ tel.numero }}</div>
                            </div>
                          </button>
                        }
                      </div>
                    } @else {
                      <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-2">Teléfonos</div>

                      <!-- Teléfonos desde metodos_contacto -->
                      @if (telefonosMetodo().length > 0) {
                        @for (tel of telefonosMetodo(); track tel.numero; let i = $index) {
                          <div class="flex items-center gap-2 p-1.5 rounded border"
                               [class]="!tel.activo ? 'bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800 opacity-60' : i === 0 ? 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'">
                            <lucide-angular [name]="!tel.activo ? 'phone-off' : i === 0 ? 'smartphone' : 'phone'" [size]="14"
                                           [class]="!tel.activo ? 'text-red-400 dark:text-red-500' : i === 0 ? 'text-green-600 dark:text-green-400' : 'text-slate-500 dark:text-slate-400'"></lucide-angular>
                            <div class="flex-1 min-w-0">
                              <div class="flex items-center gap-1">
                                <span class="text-xs" [class]="!tel.activo ? 'text-red-400 dark:text-red-500' : i === 0 ? 'text-green-600 dark:text-green-400' : 'text-slate-500 dark:text-slate-400'">{{ subtipoLabel(tel.subtipo) }}</span>
                                @if (contactabilidadBadge(tel.estadoContactabilidad, tel.activo).text) {
                                  <span class="text-[10px] px-1 py-0 rounded-full font-medium" [class]="contactabilidadBadge(tel.estadoContactabilidad, tel.activo).class">{{ contactabilidadBadge(tel.estadoContactabilidad, tel.activo).text }}</span>
                                }
                                @if (osiptelBadge(tel.estadoOsiptel).icon) {
                                  <span [title]="osiptelBadge(tel.estadoOsiptel).title" class="inline-flex items-center">
                                    <lucide-angular [name]="osiptelBadge(tel.estadoOsiptel).icon" [size]="13"
                                                    [class]="osiptelBadge(tel.estadoOsiptel).class"></lucide-angular>
                                  </span>
                                }
                                @if (whatsappBadge(tel.estadoWhatsapp).show) {
                                  <span [title]="whatsappBadge(tel.estadoWhatsapp).title" class="inline-flex items-center">
                                    <svg [attr.class]="whatsappBadge(tel.estadoWhatsapp).class" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                      <path [attr.d]="whatsappIconPath"></path>
                                    </svg>
                                  </span>
                                }
                              </div>
                              <div class="text-xs font-bold truncate" [class]="!tel.activo ? 'text-red-400' : i === 0 ? 'text-green-700 dark:text-green-300' : 'text-slate-700 dark:text-slate-300'">{{ tel.numero }}</div>
                            </div>
                          </div>
                        }
                      } @else if (customerData().contacto.telefono_principal) {
                        <!-- Fallback: mostrar teléfono de la tabla dinámica si metodos_contacto no tiene datos -->
                        <div class="flex items-center gap-2 p-1.5 bg-green-50 dark:bg-green-950/30 rounded border border-green-200 dark:border-green-800">
                          <lucide-angular name="smartphone" [size]="14" class="text-green-600 dark:text-green-400"></lucide-angular>
                          <div class="flex-1 min-w-0">
                            <div class="text-xs text-green-600 dark:text-green-400">Principal</div>
                            <div class="text-xs font-bold text-green-700 dark:text-green-300 truncate">{{ customerData().contacto.telefono_principal }}</div>
                          </div>
                        </div>
                      }
                    }
                    <!-- Emails -->
                    <div class="mt-2 space-y-1.5">
                      <div class="text-xs font-semibold text-slate-500 dark:text-slate-400">Correos</div>
                      @if (emailsMetodo().length > 0) {
                        @for (email of emailsMetodo(); track email.valor) {
                          <div class="flex items-center gap-2 p-1.5 bg-blue-50 dark:bg-blue-950/30 rounded border border-blue-200 dark:border-blue-800">
                            <lucide-angular name="mail" [size]="14" class="text-blue-500 dark:text-blue-400"></lucide-angular>
                            <div class="flex-1 min-w-0">
                              <div class="text-xs text-blue-500 dark:text-blue-400">{{ emailSubtipoLabel(email.subtipo) }}</div>
                              <div class="text-xs font-semibold text-blue-700 dark:text-blue-300 truncate">{{ email.valor }}</div>
                            </div>
                          </div>
                        }
                      } @else if (customerData().contacto.email) {
                        <div class="flex items-center gap-2 p-1.5 bg-blue-50 dark:bg-blue-950/30 rounded border border-blue-200 dark:border-blue-800">
                          <lucide-angular name="mail" [size]="14" class="text-blue-500 dark:text-blue-400"></lucide-angular>
                          <div class="flex-1 min-w-0">
                            <div class="text-xs text-blue-500 dark:text-blue-400">Principal</div>
                            <div class="text-xs font-semibold text-blue-700 dark:text-blue-300 truncate">{{ customerData().contacto.email }}</div>
                          </div>
                        </div>
                      }
                    </div>
                    <!-- Dirección -->
                    @if (customerData().contacto.direccion) {
                      <div class="flex items-center gap-2 p-1.5 bg-orange-50 dark:bg-orange-950/30 rounded border border-orange-200 dark:border-orange-800">
                        <lucide-angular name="map-pin" [size]="14" class="text-orange-500 dark:text-orange-400 flex-shrink-0"></lucide-angular>
                        <div class="flex-1 min-w-0">
                          <div class="text-xs text-orange-500 dark:text-orange-400">Dirección</div>
                          <div class="text-xs font-semibold text-orange-700 dark:text-orange-300 break-words">{{ customerData().contacto.direccion }}</div>
                        </div>
                      </div>
                    }
                  </div>
                  }

                  <!-- Columnas que la subcartera eligió en Ficha del cliente, debajo de los datos de contacto -->
                  @if (camposCliente().length) {
                    <div class="mt-2 space-y-2">
                      @for (campo of camposCliente(); track campo.codigo) {
                        <div class="pb-1.5 border-b border-slate-100 dark:border-slate-800">
                          <div class="text-xs text-slate-500 dark:text-slate-400 uppercase font-medium">{{ campo.etiqueta }}</div>
                          <div class="text-xs font-semibold text-slate-800 dark:text-white break-words">{{ campo.valor }}</div>
                        </div>
                      }
                    </div>
                  }
                </div>
                }
              }

              @if (activeTab() === 'pagos') {
                <app-customer-payments-widget
                  [documento]="customerData()?.numero_documento ?? null"
                  [tenantId]="selectedTenantId"
                  [carteraId]="selectedPortfolioId"
                  [subcarteraId]="selectedSubPortfolioId">
                </app-customer-payments-widget>
              }
            </div>
          </div>
        </div>

        <!-- Panel Central - ULTRA COMPACTO -->
        <div class="flex-1 overflow-y-auto bg-gradient-to-br from-gray-50 via-slate-50 to-blue-50 dark:from-slate-900 dark:via-gray-900 dark:to-slate-900 transition-colors duration-300">
          <div class="p-3 space-y-2">
            <!-- Control de Llamada - COMPACTO -->
            <div [class]="'bg-white dark:bg-gray-800 rounded-lg shadow-md border p-2 transition-colors duration-300 ' + (callActive() ? 'border-green-400 dark:border-green-500' : 'border-gray-200 dark:border-gray-700')">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="font-bold text-gray-800 dark:text-white flex items-center gap-2 text-xs flex-shrink-0">
                  <div [class]="'p-1 rounded transition-all duration-300 ' + (callActive() ? 'bg-green-100 dark:bg-green-900/30 animate-pulse' : 'bg-blue-100 dark:bg-blue-900/30')">
                  </div>
                  Control de Llamada
                  @if (activeCallPhone()) {
                    <span class="ml-2 px-2 py-0.5 bg-green-100 dark:bg-green-900/40 text-green-800 dark:text-green-300 rounded font-mono text-xs">
                      {{ activeCallPhone() }}
                    </span>
                  }
                </h3>
                <div class="flex flex-wrap justify-end gap-2 flex-1 min-w-0">
                  <button
                    (click)="toggleMute()"
                    [disabled]="!callActive() && !rellamadaCallActive()"
                    [class]="'px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all duration-300 text-xs shadow-md hover:shadow-lg whitespace-nowrap ' +
                      ((callActive() || rellamadaCallActive())
                        ? (isMuted()
                          ? 'bg-gradient-to-r from-yellow-600 to-yellow-700 hover:from-yellow-700 hover:to-yellow-800 text-white'
                          : 'bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white')
                        : 'bg-gray-400 text-gray-200 cursor-not-allowed')"
                  >
                    {{ isMuted() ? '🔇 Activar' : '🔊 Silenciar' }}
                  </button>
                  <button
                    (click)="toggleHold()"
                    [disabled]="!callActive() && !rellamadaCallActive()"
                    [class]="'px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all duration-300 text-xs shadow-md hover:shadow-lg whitespace-nowrap ' +
                      ((callActive() || rellamadaCallActive())
                        ? (isOnHold()
                          ? 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white animate-pulse'
                          : 'bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 text-white')
                        : 'bg-gray-400 text-gray-200 cursor-not-allowed')"
                  >
                    {{ isOnHold() ? '▶ Reanudar' : '⏸ Espera' }}
                  </button>
                  <button
                    (click)="endCall()"
                    [disabled]="!callActive()"
                    class="px-3 py-1.5 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 disabled:from-gray-400 disabled:to-gray-500 text-white dark:text-white disabled:text-gray-200 rounded-lg font-bold flex items-center gap-1.5 transition-all duration-300 text-xs shadow-md hover:shadow-lg whitespace-nowrap"
                  >
                    Finalizar
                  </button>
                  <!-- Botón WhatsApp -->
                  <div class="relative">
                    <button
                      (click)="showWhatsappDropdown.set(!showWhatsappDropdown())"
                      class="px-3 py-1.5 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-lg font-bold flex items-center gap-1.5 transition-all duration-300 text-xs shadow-md hover:shadow-lg whitespace-nowrap"
                    >
                      <lucide-angular name="message-circle" [size]="14"></lucide-angular>
                      WhatsApp
                    </button>
                    <!-- Dropdown WhatsApp -->
                    @if (showWhatsappDropdown()) {
                      <div class="fixed inset-0 z-40" (click)="showWhatsappDropdown.set(false)"></div>
                      <div class="absolute right-0 top-full mt-1 w-72 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-600 z-50 p-3">
                        <div class="text-xs font-bold text-gray-700 dark:text-gray-200 mb-2">Enviar mensaje por WhatsApp</div>
                        <!-- Números del cliente -->
                        @for (num of whatsappNumbers(); track num.label) {
                          <button
                            (click)="sendWhatsapp(num.number)"
                            class="w-full text-left px-3 py-2 rounded-md hover:bg-green-50 dark:hover:bg-green-900/30 flex items-center gap-2 mb-1 transition-colors"
                          >
                            <lucide-angular name="smartphone" [size]="14" class="text-green-600 dark:text-green-400"></lucide-angular>
                            <div>
                              <div class="text-xs font-semibold text-gray-800 dark:text-gray-200">{{ num.number }}</div>
                              <div class="text-xs text-gray-500 dark:text-gray-400">{{ num.label }}</div>
                            </div>
                          </button>
                        }
                        @if (whatsappNumbers().length === 0) {
                          <div class="text-xs text-gray-400 dark:text-gray-500 py-1 mb-1">No hay celulares registrados</div>
                        }
                        <!-- Input manual -->
                        <div class="border-t border-gray-200 dark:border-gray-600 pt-2 mt-1">
                          <div class="text-xs text-gray-500 dark:text-gray-400 mb-1">Otro número:</div>
                          <div class="flex gap-1.5">
                            <input
                              type="text"
                              [(ngModel)]="whatsappManualNumber"
                              placeholder="987654321"
                              maxlength="9"
                              class="flex-1 px-2.5 py-1.5 border border-gray-300 dark:border-gray-600 rounded-md text-xs bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-400"
                            />
                            <button
                              (click)="sendWhatsapp(whatsappManualNumber)"
                              [disabled]="!isValidCellphone(whatsappManualNumber)"
                              class="px-3 py-1.5 bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white rounded-md text-xs font-bold transition-colors"
                            >
                              Enviar
                            </button>
                          </div>
                        </div>
                      </div>
                    }
                  </div>
                  <!-- Botón Rellamar -->
                  <div class="relative">
                    @if (!rellamadaCallActive()) {
                      <button
                        (click)="canRellamar() && (activeCallPhone() ? iniciarRellamada(activeCallPhone()) : showRellamadaDropdown.set(!showRellamadaDropdown()))"
                        [disabled]="!canRellamar()"
                        [class]="'px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all duration-300 text-xs shadow-md hover:shadow-lg whitespace-nowrap ' +
                          (canRellamar()
                            ? 'bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white'
                            : 'bg-gray-400 text-gray-200 cursor-not-allowed')"
                      >
                        <lucide-angular name="phone-outgoing" [size]="14"></lucide-angular>
                        {{ activeCallPhone() ? 'Rellamar ' + activeCallPhone() : 'Rellamar' }}
                      </button>
                    } @else {
                      <div class="flex items-center gap-2">
                        <div class="px-3 py-1.5 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400 rounded-lg text-xs font-bold animate-pulse">
                          RELLAMADA
                        </div>
                        <button
                          (click)="colgarRellamada()"
                          class="px-3 py-1.5 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white rounded-lg font-bold flex items-center gap-1.5 transition-all duration-300 text-xs shadow-md hover:shadow-lg whitespace-nowrap"
                        >
                          <lucide-angular name="phone-off" [size]="14"></lucide-angular>
                          Colgar
                        </button>
                      </div>
                    }
                    @if (showRellamadaDropdown()) {
                      <div class="fixed inset-0 z-40" (click)="showRellamadaDropdown.set(false)"></div>
                      <div class="absolute right-0 top-full mt-1 w-64 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-600 z-50 p-3">
                        <div class="text-xs font-bold text-gray-700 dark:text-gray-200 mb-2">Seleccionar número</div>
                        @for (num of rellamadaPhoneNumbers(); track num.label) {
                          <button
                            (click)="iniciarRellamada(num.number)"
                            class="w-full text-left px-3 py-2 rounded-md hover:bg-blue-50 dark:hover:bg-blue-900/30 flex items-center gap-2 mb-1 transition-colors"
                          >
                            <lucide-angular name="phone" [size]="14" class="text-blue-600 dark:text-blue-400"></lucide-angular>
                            <div>
                              <div class="text-xs font-semibold text-gray-800 dark:text-gray-200">{{ num.number }}</div>
                              <div class="text-xs text-gray-500 dark:text-gray-400">{{ num.label }}</div>
                            </div>
                          </button>
                        }
                        @if (rellamadaPhoneNumbers().length === 0) {
                          <div class="text-xs text-gray-400 dark:text-gray-500 py-1">No hay teléfonos registrados</div>
                        }
                      </div>
                    }
                  </div>
                </div>
              </div>
            </div>

            @if (!usesHierarchicalClassifications()) {
            <!-- Resultado de Contacto - COMPACTO -->
            <div class="bg-white dark:bg-gray-800 rounded-lg shadow-md border border-gray-200 dark:border-gray-700 p-2 hover:border-blue-300 dark:hover:border-blue-600 transition-colors duration-300">
              <label class="block font-bold text-gray-800 dark:text-white mb-1 text-xs flex items-center gap-1">
                <div class="w-1.5 h-1.5 bg-red-500 rounded-full"></div>
                Resultado de Contacto *
              </label>
              <div class="relative">
                <select
                  [(ngModel)]="managementForm.resultadoContacto"
                  (ngModelChange)="onContactResultChange()"
                  [class]="'w-full p-2 pr-8 border rounded-lg font-semibold text-gray-700 dark:text-white appearance-none cursor-pointer transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-blue-200 dark:focus:ring-blue-800 hover:border-blue-400 dark:hover:border-blue-600 text-xs ' +
                    (errors().resultadoContacto ? 'border-red-500 bg-red-50 dark:bg-red-950/30 dark:border-red-600' : 'border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900') + ' ' +
                    (managementForm.resultadoContacto ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-400 dark:border-blue-600' : '')"
                >
                  <option value="">-- Seleccionar resultado --</option>
                  @for (tip of contactClassifications(); track tip.id) {
                    <option [value]="tip.id">[{{ tip.codigo }}] {{ tip.label }}</option>
                  }
                </select>
              </div>
              @if (errors().resultadoContacto) {
                <div class="text-red-600 text-xs mt-1 flex items-center gap-1">
                  Requerido
                </div>
              }
            </div>
            }

            <!-- Alerta de Promesa de Pago Activa - Solo cuando hay cuotas realmente pendientes -->
            @if (hasActivePromiseWithPending()) {
              <div class="animate-[slideInDown_0.3s_ease-out]">
                @for (schedule of promesasActivasDeLaCuenta(); track schedule.id) {
                  <div [class]="hasScheduleEnEvaluacion(schedule)
                    ? 'bg-gradient-to-r from-purple-500 via-violet-500 to-purple-600 dark:from-purple-600 dark:via-violet-600 dark:to-purple-700 text-white rounded-md shadow-md mb-1.5 overflow-hidden border border-purple-400 dark:border-purple-500'
                    : 'bg-gradient-to-r from-amber-500 via-yellow-500 to-orange-500 dark:from-amber-600 dark:via-yellow-600 dark:to-orange-600 text-gray-900 dark:text-white rounded-md shadow-md mb-1.5 overflow-hidden border border-amber-400 dark:border-amber-500'">
                    <!-- Header -->
                    <div class="px-3 py-2 bg-black/10 flex items-center justify-between">
                      <div class="flex items-center gap-2">
                        <div class="w-6 h-6 bg-black/20 dark:bg-white/20 rounded flex items-center justify-center">
                          <lucide-angular [name]="hasScheduleEnEvaluacion(schedule) ? 'clock' : 'alert-triangle'" [size]="14" class="text-white"></lucide-angular>
                        </div>
                        <div>
                          @if (hasScheduleEnEvaluacion(schedule)) {
                            <div class="font-bold text-xs">PROMESA EN EVALUACION</div>
                            <div class="text-xs text-white/80">Pendiente de aprobacion por supervisor</div>
                          } @else {
                            <div class="font-bold text-xs">PROMESA DE PAGO ACTIVA</div>
                            <div class="text-xs text-gray-700 dark:text-white/80">{{ esCuotaBalon(schedule) && !showPromesaActivaBlocking() ? 'Cuota balón: se puede renovar' : 'No puede registrar otra promesa' }}</div>
                          }
                        </div>
                      </div>
                      <div class="flex items-center gap-2">
                        @if (!hasScheduleEnEvaluacion(schedule)) {
                        @if (cartaPlantillaDisponible()) {
                        <button
                          (click)="generarCartaDesdeBanner(schedule)"
                          [disabled]="generandoCartaGestionId() === schedule.id"
                          class="px-2.5 py-1 bg-black/20 dark:bg-white/20 hover:bg-black/30 dark:hover:bg-white/30 rounded text-xs font-semibold transition-all flex items-center gap-1 border border-black/30 dark:border-white/30 disabled:opacity-60 disabled:cursor-not-allowed"
                          [title]="cartasGeneradasGestionIds().has(schedule.id) ? 'Volver a generar la carta de acuerdo con los datos actuales de la promesa' : 'Generar la carta de acuerdo de pago'">
                          <lucide-angular name="file-text" [size]="12"></lucide-angular>
                          {{ generandoCartaGestionId() === schedule.id ? 'Generando...' : (cartasGeneradasGestionIds().has(schedule.id) ? 'Regenerar acuerdo' : 'Generar acuerdo') }}
                        </button>
                        @if (esSubcarteraCastigoSip()) {
                        <button
                          (click)="generarConstanciaDesdeBanner(schedule)"
                          [disabled]="generandoConstanciaGestionId() === schedule.id"
                          class="px-2.5 py-1 bg-black/20 dark:bg-white/20 hover:bg-black/30 dark:hover:bg-white/30 rounded text-xs font-semibold transition-all flex items-center gap-1 border border-black/30 dark:border-white/30 disabled:opacity-60 disabled:cursor-not-allowed"
                          title="Generar la constancia de atención con el número de tarjeta del cliente">
                          <lucide-angular name="file-text" [size]="12"></lucide-angular>
                          {{ generandoConstanciaGestionId() === schedule.id ? 'Generando...' : 'Generar constancia' }}
                        </button>
                        }
                        }
                        <button
                          (click)="openVoucherPaymentDialog(schedule)"
                          class="px-2.5 py-1 bg-black/20 dark:bg-white/20 hover:bg-black/30 dark:hover:bg-white/30 rounded text-xs font-semibold transition-all flex items-center gap-1 border border-black/30 dark:border-white/30"
                          title="Validar voucher con IA">
                          <lucide-angular name="scan-line" [size]="12"></lucide-angular>
                          Voucher
                        </button>
                        }
                        <div class="text-right">
                          <div class="text-base font-bold">S/ {{ schedule.totalAmount?.toFixed(2) || '0.00' }}</div>
                          <div class="text-xs text-white/80">Total</div>
                        </div>
                      </div>
                    </div>
                    <!-- Detalle de cuotas -->
                    <div class="px-3 py-2 bg-black/5">
                      <div class="text-xs font-semibold mb-1.5 text-gray-800 dark:text-white/90">DETALLE DE CUOTAS:</div>
                      <div class="flex flex-wrap gap-1.5">
                        @for (cuota of schedule.installments; track cuota.numeroCuota) {
                          <div class="flex items-center gap-1.5 text-xs bg-black/10 dark:bg-white/20 rounded px-2 py-1">
                            <span class="font-bold">C{{ cuota.numeroCuota }}</span>
                            <span class="text-gray-600 dark:text-white/70">|</span>
                            @if (tienePagoParcial(cuota)) {
                              <span class="text-xs text-gray-600 dark:text-white/70">S/ {{ cuota.monto?.toFixed(2) }}</span>
                              <span class="font-bold text-xs">S/ {{ getSaldoPendienteCuota(cuota).toFixed(2) }}</span>
                            } @else {
                              <span class="font-bold text-xs">S/ {{ cuota.monto?.toFixed(2) || '0.00' }}</span>
                            }
                            <span class="text-gray-600 dark:text-white/70">|</span>
                            <span class="font-medium flex items-center gap-0.5">
                              <lucide-angular name="calendar" [size]="11"></lucide-angular>
                              {{ formatDate(cuota.dueDate) }}
                            </span>
                            @if (cuota.status === 'PAGADA' || cuota.status === 'PAGADO' || cuota.status === 'CUMPLIDO') {
                              <span class="bg-green-700 text-white text-xs dark:bg-green-600 px-1 py-0.5 rounded font-semibold flex items-center"><lucide-angular name="check" [size]="10"></lucide-angular></span>
                            } @else if (cuota.status === 'PARCIAL') {
                              <span class="bg-amber-600 text-white text-xs dark:bg-amber-500 px-1 py-0.5 rounded font-semibold">Parcial</span>
                            } @else if (cuota.status === 'VENCIDA' || cuota.status === 'VENCIDO') {
                              <span class="bg-red-700 text-white text-xs dark:bg-red-600 px-1 py-0.5 rounded font-semibold flex items-center"><lucide-angular name="alert-triangle" [size]="10"></lucide-angular></span>
                            } @else if (cuota.status === 'CANCELADA' || cuota.status === 'CANCELADO') {
                              <span class="bg-gray-600 text-white text-xs px-1 py-0.5 rounded font-semibold flex items-center"><lucide-angular name="x" [size]="10"></lucide-angular></span>
                            } @else if (cuota.status === 'EN_EVALUACION') {
                              <span class="bg-purple-600 text-white text-xs dark:bg-purple-500 px-1 py-0.5 rounded font-semibold flex items-center gap-0.5"><lucide-angular name="clock" [size]="10"></lucide-angular> Evaluacion</span>
                            } @else {
                              <span class="bg-blue-700 text-white text-xs dark:bg-blue-600 px-1 py-0.5 rounded font-semibold flex items-center"><lucide-angular name="clock" [size]="10"></lucide-angular></span>
                            }
                          </div>
                        }
                      </div>
                      @if (hasScheduleEnEvaluacion(schedule)) {
                        <div class="mt-1.5 text-xs text-white/80">
                          <span class="font-semibold text-white">{{ schedule.cuotasPendientes }}</span> cuota(s) en evaluacion · Esperando aprobacion de supervisor
                        </div>
                      } @else if (schedule.cuotasPendientes > 0 && schedule.nextDueDate) {
                        <div class="mt-1.5 text-xs text-gray-700 dark:text-white/80">
                          <span class="font-semibold text-gray-900 dark:text-white">{{ schedule.cuotasPendientes }}</span> pendiente(s) · Próx: <span class="font-semibold text-gray-900 dark:text-white">{{ formatDate(schedule.nextDueDate) }}</span>
                        </div>
                      }
                    </div>
                  </div>
                }
              </div>
            }

            <!-- ULTIMO CONVENIO - Última promesa de tipo convenio cerrada en CUMPLIDO o VENCIDO.
                 Es informativa: no bloquea registrar una nueva promesa. Se oculta cuando el
                 cliente tiene una promesa Pendiente / Parcial / En Evaluación, porque en ese
                 caso manda la tarjeta de promesa activa. -->
            @if (!hasActivePromiseWithPending()) {
              @if (ultimoConvenio(); as convenio) {
                <div [class]="'mb-1.5 overflow-hidden rounded-md border border-l-4 border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm ' +
                  (convenio.estado === 'CUMPLIDO' ? 'border-l-green-600 dark:border-l-green-500' : 'border-l-red-600 dark:border-l-red-500')">

                  <!-- Fila compacta -->
                  <div class="flex items-center gap-2.5 px-2.5 py-1.5">
                    <div [class]="'w-6 h-6 flex-none rounded flex items-center justify-center border ' +
                      (convenio.estado === 'CUMPLIDO'
                        ? 'bg-green-50 dark:bg-green-900/30 border-green-200 dark:border-green-800 text-green-700 dark:text-green-400'
                        : 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400')">
                      <lucide-angular [name]="convenio.estado === 'CUMPLIDO' ? 'check' : 'alert-triangle'" [size]="12"></lucide-angular>
                    </div>

                    <div class="flex-1 min-w-0">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="text-[9px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-gray-400">Ultimo Convenio</span>
                        <span [class]="'text-[9px] font-extrabold uppercase tracking-wide px-1.5 py-px rounded border ' +
                          (convenio.estado === 'CUMPLIDO'
                            ? 'bg-green-50 dark:bg-green-900/30 border-green-200 dark:border-green-800 text-green-700 dark:text-green-400'
                            : 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400')">
                          {{ convenio.estado === 'CUMPLIDO' ? 'Cumplido' : 'Vencido' }}
                        </span>
                      </div>
                      <div class="flex items-center gap-1.5 flex-wrap text-xs text-gray-900 dark:text-gray-100">
                        <span class="font-bold">S/ {{ convenio.montoTotal.toFixed(2) }}</span>
                        <span class="text-gray-300 dark:text-gray-600">·</span>
                        <span>{{ convenio.totalCuotas }} cuota{{ convenio.totalCuotas === 1 ? '' : 's' }}</span>
                        <span class="text-gray-300 dark:text-gray-600">·</span>
                        <span class="text-gray-500 dark:text-gray-400 truncate" [title]="convenio.nombreAgente">{{ convenio.nombreAgente }}</span>
                      </div>
                    </div>

                    <div class="flex items-center gap-2 flex-none">
                      <div class="flex flex-col items-end gap-0.5">
                        <div class="text-[9px] font-bold tracking-wide text-gray-500 dark:text-gray-400">
                          {{ convenio.cuotasPagadas }}/{{ convenio.totalCuotas }} PAGADAS
                        </div>
                        <div class="flex gap-px">
                          @for (cuota of convenio.cuotas; track cuota.numeroCuota) {
                            <span [class]="'block w-3 h-1 rounded-sm ' + getBarraCuotaConvenio(cuota.estado)"></span>
                          }
                        </div>
                      </div>
                      <button
                        type="button"
                        (click)="toggleUltimoConvenio()"
                        [attr.aria-expanded]="ultimoConvenioExpandido()"
                        class="inline-flex items-center gap-1 rounded border border-gray-200 dark:border-gray-600 bg-gray-100 dark:bg-gray-700 px-1.5 py-1 text-[10px] font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
                        {{ ultimoConvenioExpandido() ? 'Ocultar cuotas' : 'Ver cuotas' }}
                        <lucide-angular [name]="ultimoConvenioExpandido() ? 'chevron-up' : 'chevron-down'" [size]="10"></lucide-angular>
                      </button>
                    </div>
                  </div>

                  <!-- Detalle de cuotas -->
                  @if (ultimoConvenioExpandido()) {
                    <div class="border-t border-dashed border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 px-2.5 pt-1.5 pb-2">
                      <div class="mb-1.5 text-[9px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        Detalle de cuotas
                      </div>
                      <div class="flex flex-wrap gap-1.5">
                        @for (cuota of convenio.cuotas; track cuota.numeroCuota) {
                          <div [class]="'inline-flex items-center gap-1.5 rounded border px-1.5 py-1 text-[11px] ' + getChipCuotaConvenio(cuota.estado)">
                            <span class="font-extrabold">C{{ cuota.numeroCuota }}</span>
                            <span class="text-gray-300 dark:text-gray-600">|</span>
                            <span class="font-bold">S/ {{ cuota.monto.toFixed(2) }}</span>
                            <span class="text-gray-300 dark:text-gray-600">|</span>
                            <span class="inline-flex items-center gap-1 text-gray-500 dark:text-gray-400">
                              <lucide-angular name="calendar" [size]="10"></lucide-angular>{{ formatDate(cuota.fechaPromesa) }}
                            </span>
                            <span [class]="'inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm text-white ' + getIconoCuotaConvenio(cuota.estado)">
                              <lucide-angular [name]="getNombreIconoCuotaConvenio(cuota.estado)" [size]="8"></lucide-angular>
                            </span>
                          </div>
                        }
                      </div>
                    </div>
                  }
                </div>
              }
            }

            <!-- Tipo de Gestión - DROPDOWNS EN LÍNEA -->
            @if (usesHierarchicalClassifications()) {
              <div class="bg-white dark:bg-gray-800 rounded-lg shadow-md border border-gray-200 dark:border-gray-700 p-3">
                <div class="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-2">Clasificación</div>
                <div class="flex flex-wrap gap-2">
                  @for (level of hierarchyLevels(); track $index) {
                    @if (shouldShowLevel($index)) {
                      <div class="flex-1 min-w-[140px]">
                        <label class="block text-xs text-gray-500 dark:text-gray-400 mb-0.5">
                          {{ getDynamicLevelLabel($index) }}{{ $index === 0 ? ' *' : '' }}
                        </label>
                        <select
                          [ngModel]="selectedClassifications()[$index] || ''"
                          (ngModelChange)="onClassificationLevelChange($index, $event)"
                          [class]="'w-full p-1.5 border rounded text-xs font-medium transition-all focus:outline-none focus:ring-1 focus:ring-blue-400 ' +
                            (errors().tipoGestion && $index === 0 ? 'border-red-400 bg-red-50 dark:bg-red-950/30' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-700 dark:text-white') + ' ' +
                            (selectedClassifications()[$index] ? 'border-green-400 bg-green-50 dark:bg-green-950/30' : '')"
                        >
                          <option value="">Seleccionar...</option>
                          @for (option of level; track option.id) {
                            <option [value]="option.id" [disabled]="opcionSoloUnProducto(option)">[{{ option.codigo }}] {{ option.label }}{{ opcionSoloUnProducto(option) ? ' (un solo producto)' : '' }}</option>
                          }
                        </select>
                      </div>
                    }
                  }
                  <!-- Lista que un nivel pasa a sus descendientes (motivo de no pago): va después de la opción final,
                       en el mismo lugar que ocupa en la ruta guardada -->
                  @for (campo of camposDeRama(); track campo.id) {
                    <div class="flex-1 min-w-[140px]">
                      <label class="block text-xs text-gray-500 dark:text-gray-400 mb-0.5">{{ campo.label }}{{ campo.required ? ' *' : '' }}</label>
                      <select
                        [ngModel]="valoresDeRama()[campo.id] || ''"
                        (ngModelChange)="elegirValorDeRama(campo.id, $event)"
                        [class]="'w-full p-1.5 border rounded text-xs font-medium transition-all focus:outline-none focus:ring-1 focus:ring-blue-400 border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-700 dark:text-white ' +
                          (valoresDeRama()[campo.id] ? 'border-green-400 bg-green-50 dark:bg-green-950/30' : '')"
                      >
                        <option value="">Seleccionar...</option>
                        @for (op of campo.options || []; track op.value) {
                          <option [value]="op.value">{{ op.label }}</option>
                        }
                      </select>
                    </div>
                  }
                </div>
                @if (errors().tipoGestion) {
                  <div class="text-red-500 text-xs mt-1">Seleccione una clasificación</div>
                }
              </div>
            }

            <!-- Cliente con varias deudas: productos a los que va esta tipificación (contacto directo) -->
            @if (mostrarProductosTipificacion()) {
              <div class="bg-white dark:bg-gray-800 rounded-lg shadow-md border border-purple-200 dark:border-purple-800 p-3">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div class="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase">Productos de esta tipificación</div>
                  <label class="flex items-center gap-1.5 text-xs font-bold text-purple-800 dark:text-purple-300 cursor-pointer">
                    <input type="checkbox" class="accent-blue-600" [checked]="todasMarcadas()" [disabled]="acuerdoElegido()" (change)="marcarTodas($any($event.target).checked)">
                    Todos
                  </label>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  @for (p of productosCliente(); track p.cuenta) {
                    <div [class]="'flex items-start gap-2 px-3 py-1.5 rounded-md border text-xs ' + clasesProducto(p)">
                      <input type="checkbox" class="accent-blue-600 mt-0.5" [checked]="cuentasMarcadas().includes(p.cuenta)" [disabled]="p.tipificada || acuerdoElegido()"
                             (change)="marcarCuenta(p.cuenta, $any($event.target).checked)" [attr.aria-label]="'Incluir ' + p.producto + ' en esta tipificación'">
                      <button type="button" class="flex flex-col items-start gap-0.5 text-left disabled:cursor-not-allowed" [disabled]="p.tipificada" (click)="seleccionarCuenta(p.cuenta)">
                        <span class="font-bold">{{ p.producto }}</span>
                        <span class="text-[10px] text-slate-500 dark:text-slate-400">{{ etiquetaCuenta() }} {{ p.cuenta }}</span>
                        <span [class]="p.tipificada ? 'text-[10px] font-bold text-green-700 dark:text-green-400' : 'text-[10px] font-bold text-amber-700 dark:text-amber-400'">{{ p.tipificada ? 'Listo' : 'Pendiente' }}</span>
                        @if (p.tipificada) {
                          <span class="text-[10px] text-slate-600 dark:text-slate-300 max-w-[16rem] truncate" [title]="resumenDeCuenta(p.cuenta)">{{ resumenDeCuenta(p.cuenta) }}</span>
                        }
                      </button>
                      @if (p.tipificada) {
                        <button type="button" class="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline self-center" (click)="rehacerCuenta(p.cuenta)">Rehacer</button>
                      }
                    </div>
                  }
                </div>
                @if (acuerdoElegido()) {
                  <p class="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-2 mb-0">El acuerdo va por un solo producto. Para negociar otro, elíjalo arriba o en Producto.</p>
                } @else if (cuentasMarcadas().length > 1) {
                  <p class="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-2 mb-0">La misma tipificación se guarda para los productos marcados. Promesa de pago y fraccionamiento van por un solo producto.</p>
                }
              </div>
            }

            <!-- CONTINUIDAD DE PROMESA - Información cuando se selecciona CONTINUIDAD -->
            @if (esContinuidad()) {
              <!-- Cargando verificación -->
              @if (isLoadingContinuidad()) {
                <div class="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-lg shadow-md p-3 animate-pulse">
                  <div class="flex items-center justify-center gap-2 text-amber-600 dark:text-amber-400">
                    <lucide-angular name="loader-2" [size]="16" class="animate-spin"></lucide-angular>
                    <span class="text-xs font-semibold">Verificando continuidad de promesa...</span>
                  </div>
                </div>
              }

              <!-- Error: No aplica continuidad -->
              @if (!isLoadingContinuidad() && continuidadError()) {
                <div class="bg-red-50 dark:bg-red-950/20 border-2 border-red-300 dark:border-red-700 rounded-lg shadow-lg p-4">
                  <div class="flex items-center gap-3">
                    <div class="p-2 bg-red-100 dark:bg-red-900/30 rounded-lg">
                      <lucide-angular name="alert-circle" [size]="20" class="text-red-600 dark:text-red-400"></lucide-angular>
                    </div>
                    <div>
                      <h4 class="text-sm font-bold text-red-900 dark:text-red-100">No Aplica Continuidad</h4>
                      <p class="text-xs text-red-600 dark:text-red-300">{{ continuidadError() }}</p>
                    </div>
                  </div>
                </div>
              }

              <!-- Éxito: Aplica continuidad -->
              @if (!isLoadingContinuidad() && continuidadData()) {
                <div class="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 border-2 border-amber-400 dark:border-amber-600 rounded-lg shadow-lg p-4 space-y-3">
                  <!-- Header -->
                  <div class="flex items-center justify-between">
                    <div class="flex items-center gap-3">
                      <div class="p-2 bg-amber-500 dark:bg-amber-600 rounded-lg">
                        <lucide-angular name="refresh-cw" [size]="20" class="text-white"></lucide-angular>
                      </div>
                      <div>
                        <h4 class="text-sm font-bold text-amber-900 dark:text-amber-100">Continuidad de Promesa</h4>
                        <p class="text-xs text-amber-600 dark:text-amber-300">El cliente tiene una promesa caída con pagos parciales</p>
                      </div>
                    </div>
                    <div class="px-3 py-1 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded-full text-xs font-bold">
                      APLICA
                    </div>
                  </div>

                  <!-- Detalle de la promesa original -->
                  <div class="bg-white dark:bg-gray-800 rounded-lg border border-amber-200 dark:border-amber-700 p-3 space-y-2">
                    <div class="grid grid-cols-3 gap-3 text-center">
                      <div class="bg-gray-50 dark:bg-gray-900/50 rounded-lg p-2">
                        <div class="text-xs text-gray-500 dark:text-gray-400 uppercase font-medium">Monto Original</div>
                        <div class="text-sm font-bold text-gray-800 dark:text-gray-100">
                          {{ continuidadData()!.montoOriginal | appCurrency }}
                        </div>
                      </div>
                      <div class="bg-green-50 dark:bg-green-900/30 rounded-lg p-2">
                        <div class="text-xs text-green-600 dark:text-green-400 uppercase font-medium">Ya Pagado</div>
                        <div class="text-sm font-bold text-green-700 dark:text-green-300">
                          {{ continuidadData()!.montoPagado | appCurrency }}
                        </div>
                      </div>
                      <div class="bg-amber-100 dark:bg-amber-900/50 rounded-lg p-2 ring-2 ring-amber-400 dark:ring-amber-500">
                        <div class="text-xs text-amber-700 dark:text-amber-300 uppercase font-medium">Saldo Restante</div>
                        <div class="text-lg font-bold text-amber-800 dark:text-amber-200">
                          {{ continuidadData()!.saldoRestante | appCurrency }}
                        </div>
                      </div>
                    </div>
                    @if ((continuidadData()!.montoPagadoVoluntario ?? 0) > 0) {
                      <div class="text-xs text-green-700 dark:text-green-300 text-center">
                        Incluye <span class="font-semibold">{{ continuidadData()!.montoPagadoVoluntario | appCurrency }}</span> de pago voluntario
                      </div>
                    }
                    @if (continuidadData()!.fechaVencimiento) {
                      <div class="text-xs text-gray-500 dark:text-gray-400 text-center">
                        Promesa venció el: <span class="font-semibold">{{ continuidadData()!.fechaVencimiento }}</span>
                      </div>
                    }
                  </div>

                  <!-- Instrucción -->
                  <div class="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-100/50 dark:bg-amber-900/20 rounded-lg p-2">
                    <lucide-angular name="info" [size]="14"></lucide-angular>
                    <span>La nueva promesa debe ser por el saldo restante de <strong>{{ continuidadData()!.saldoRestante | appCurrency }}</strong></span>
                  </div>
                </div>
              }
            }

            <!-- RENOVACIÓN DE CUOTA BALÓN - Qué pasa con el acuerdo vigente al guardar el nuevo -->
            @if (renovacionBalon(); as r) {
              <div class="bg-white dark:bg-gray-800 rounded-lg border border-amber-300 dark:border-amber-600 border-l-4 border-l-amber-500 p-3 text-xs text-gray-700 dark:text-gray-200">
                <div class="text-sm font-bold text-gray-900 dark:text-white mb-1">Renovación de Cuota Balón</div>
                <p class="mb-2">El cliente tiene un acuerdo vigente de <strong>{{ r.totalAmount | appCurrency }}</strong> con <strong>{{ r.cuotasPendientes }} {{ r.cuotasPendientes === 1 ? 'cuota' : 'cuotas' }} sin pagar</strong>. Al guardar, esas cuotas quedarán vencidas y el acuerdo anterior contará como promesa rota.</p>
                <p class="mb-0">El nuevo acuerdo se calcula sobre el capital actual del cliente.</p>
              </div>
            }

            <!-- BLOQUEO PROMESA DE PAGO ACTIVA - Mensaje cuando cliente tiene promesa activa -->
            @if (showPromesaActivaBlocking() || (isCancellationTypification() && hasEvaluacionPromise())) {
              @if (hasEvaluacionPromise()) {
              <!-- Versión EN_EVALUACION -->
              <div class="bg-gradient-to-r from-purple-50 via-violet-50 to-purple-50 dark:from-purple-950/40 dark:via-violet-950/30 dark:to-purple-950/40 border-2 border-purple-400 dark:border-purple-600 rounded-xl shadow-xl p-5 animate-[slideInDown_0.3s_ease-out]">
                <div class="flex items-center gap-4">
                  <div class="relative">
                    <div class="p-3 bg-purple-500 dark:bg-purple-600 rounded-xl shadow-lg">
                      <lucide-angular name="clock" [size]="28" class="text-white animate-pulse"></lucide-angular>
                    </div>
                  </div>
                  <div class="flex-1">
                    <h3 class="text-base font-bold text-purple-800 dark:text-purple-200">
                      No puede registrar una nueva Promesa de Pago
                    </h3>
                    <p class="text-sm text-purple-600 dark:text-purple-300 mt-1">
                      Este cliente ya tiene una promesa
                      <span class="font-bold text-purple-700 dark:text-purple-200 bg-purple-100 dark:bg-purple-900/50 px-2 py-0.5 rounded-full">
                        en evaluacion
                      </span>
                      pendiente de aprobacion por supervisor
                    </p>
                  </div>
                </div>
                <div class="mt-4 bg-white/80 dark:bg-gray-800/80 rounded-lg border border-purple-200 dark:border-purple-700 p-3">
                  <div class="flex items-start gap-3">
                    <lucide-angular name="info" [size]="18" class="text-purple-500 dark:text-purple-400 mt-0.5 flex-shrink-0"></lucide-angular>
                    <div class="text-sm text-purple-700 dark:text-purple-300">
                      <p class="font-medium">Debe esperar a que el supervisor apruebe o rechace la promesa actual antes de registrar una nueva.</p>
                    </div>
                  </div>
                </div>
                <div class="mt-3 flex justify-center">
                  <span class="inline-flex items-center gap-2 px-4 py-1.5 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 rounded-full text-xs font-semibold border border-purple-300 dark:border-purple-600">
                    <lucide-angular name="lock" [size]="14"></lucide-angular>
                    Seleccione otra tipificacion para continuar
                  </span>
                </div>
              </div>
              } @else {
              <!-- Versión normal: promesa activa con cuotas pendientes -->
              <div class="bg-gradient-to-r from-red-50 via-orange-50 to-red-50 dark:from-red-950/40 dark:via-orange-950/30 dark:to-red-950/40 border-2 border-red-400 dark:border-red-600 rounded-xl shadow-xl p-5 animate-[slideInDown_0.3s_ease-out]">
                <div class="flex items-center gap-4">
                  <div class="relative">
                    <div class="p-3 bg-red-500 dark:bg-red-600 rounded-xl shadow-lg">
                      <lucide-angular name="shield-alert" [size]="28" class="text-white animate-pulse"></lucide-angular>
                    </div>
                    <div class="absolute -top-1 -right-1 w-4 h-4 bg-orange-400 rounded-full animate-bounce"></div>
                  </div>
                  <div class="flex-1">
                    <h3 class="text-base font-bold text-red-800 dark:text-red-200">
                      No puede registrar una nueva Promesa de Pago
                    </h3>
                    <p class="text-sm text-red-600 dark:text-red-300 mt-1">
                      Este cliente ya tiene una promesa de pago activa con
                      <span class="font-bold text-red-700 dark:text-red-200 bg-red-100 dark:bg-red-900/50 px-2 py-0.5 rounded-full">
                        {{ promesaActivaPendingCount() }} cuota{{ promesaActivaPendingCount() > 1 ? 's' : '' }} pendiente{{ promesaActivaPendingCount() > 1 ? 's' : '' }}
                      </span>
                    </p>
                  </div>
                </div>
                <div class="mt-4 bg-white/80 dark:bg-gray-800/80 rounded-lg border border-red-200 dark:border-red-700 p-3">
                  <div class="flex items-start gap-3">
                    <lucide-angular name="info" [size]="18" class="text-red-500 dark:text-red-400 mt-0.5 flex-shrink-0"></lucide-angular>
                    <div class="text-sm text-red-700 dark:text-red-300">
                      <p class="font-medium mb-2">Para continuar, puede:</p>
                      <ul class="space-y-1.5 text-xs">
                        <li class="flex items-center gap-2">
                          <lucide-angular name="check-circle" [size]="14" class="text-green-500"></lucide-angular>
                          <span>Registrar el <strong>pago</strong> de las cuotas pendientes</span>
                        </li>
                        <li class="flex items-center gap-2">
                          <lucide-angular name="x-circle" [size]="14" class="text-orange-500"></lucide-angular>
                          <span>Cancelar la promesa activa si el cliente no cumplirá</span>
                        </li>
                        <li class="flex items-center gap-2">
                          <lucide-angular name="arrow-right" [size]="14" class="text-blue-500"></lucide-angular>
                          <span>Esperar a que venzan las cuotas actuales</span>
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
                <div class="mt-3 flex justify-center">
                  <span class="inline-flex items-center gap-2 px-4 py-1.5 bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 rounded-full text-xs font-semibold border border-red-300 dark:border-red-600">
                    <lucide-angular name="lock" [size]="14"></lucide-angular>
                    Seleccione otra tipificación para continuar
                  </span>
                </div>
              </div>
              }
            }

            <!-- BLOQUEO PERIODO DE GRACIA - Promesa vencida reciente registrada por otro asesor -->
            @if (showPromesaVencidaGraciaBlocking()) {
              <div class="bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 dark:from-amber-950/40 dark:via-orange-950/30 dark:to-amber-950/40 border-2 border-amber-400 dark:border-amber-600 rounded-xl shadow-xl p-5 animate-[slideInDown_0.3s_ease-out]">
                <div class="flex items-center gap-4">
                  <div class="relative">
                    <div class="p-3 bg-amber-500 dark:bg-amber-600 rounded-xl shadow-lg">
                      <lucide-angular name="shield-alert" [size]="28" class="text-white animate-pulse"></lucide-angular>
                    </div>
                    <div class="absolute -top-1 -right-1 w-4 h-4 bg-orange-400 rounded-full animate-bounce"></div>
                  </div>
                  <div class="flex-1">
                    <h3 class="text-base font-bold text-amber-800 dark:text-amber-200">
                      No puede registrar una nueva Promesa de Pago
                    </h3>
                    <p class="text-sm text-amber-600 dark:text-amber-300 mt-1">
                      Este cliente tiene una promesa vencida recientemente registrada por
                      <span class="font-bold text-amber-700 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/50 px-2 py-0.5 rounded-full">
                        {{ promesaVencidaGracia()?.nombreAgente }}
                      </span>
                    </p>
                  </div>
                </div>
                <div class="mt-4 bg-white/80 dark:bg-gray-800/80 rounded-lg border border-amber-200 dark:border-amber-700 p-3">
                  <div class="flex items-start gap-3">
                    <lucide-angular name="info" [size]="18" class="text-amber-500 dark:text-amber-400 mt-0.5 flex-shrink-0"></lucide-angular>
                    <div class="text-sm text-amber-700 dark:text-amber-300">
                      <p class="font-medium">
                        Solo {{ promesaVencidaGracia()?.nombreAgente }} puede registrar la nueva promesa con este cliente
                        hasta el {{ promesaVencidaGracia()?.finGracia }} (período de gracia).
                      </p>
                    </div>
                  </div>
                </div>
                <div class="mt-3 flex justify-center">
                  <span class="inline-flex items-center gap-2 px-4 py-1.5 bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 rounded-full text-xs font-semibold border border-amber-300 dark:border-amber-600">
                    <lucide-angular name="lock" [size]="14"></lucide-angular>
                    Seleccione otra tipificación para continuar
                  </span>
                </div>
              </div>
            }

            <!-- Schedule Helper - Payment Schedule Information -->
            @if (isLoadingSchedules()) {
              <div class="bg-purple-50 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900/50 rounded-lg shadow-md p-3 animate-pulse">
                <div class="flex items-center justify-center gap-2 text-purple-600 dark:text-purple-400">
                  <span class="text-xs font-semibold">Cargando cronogramas pendientes...</span>
                </div>
              </div>
            }

            @if (!isLoadingSchedules() && showScheduleHelper() && activeSchedules().length > 0) {
              <div class="bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-950/30 dark:to-indigo-950/30 border-2 border-purple-300 dark:border-purple-700 rounded-lg shadow-lg p-3 space-y-2">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2">
                    <div class="p-1.5 bg-purple-700 dark:bg-purple-500 rounded">
                    </div>
                    <div>
                      <h4 class="text-xs font-bold text-purple-900 dark:text-purple-100">Cronograma Activo Detectado</h4>
                      <p class="text-xs text-purple-600 dark:text-purple-300">Cliente tiene {{ activeSchedules().length }} cronograma(s) pendiente(s)</p>
                    </div>
                  </div>
                </div>

                @for (schedule of activeSchedules(); track schedule.id) {
                  <div class="bg-white dark:bg-gray-800 rounded-lg border border-purple-200 dark:border-purple-700 p-2 space-y-2">
                    <!-- Schedule Summary -->
                    <div class="flex items-center justify-between">
                      <div class="flex items-center gap-2">
                        <div class="text-xs font-bold text-purple-900 dark:text-purple-100">
                          {{ schedule.scheduleType || 'CRONOGRAMA' }}
                        </div>
                        <div class="text-xs px-1.5 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 rounded font-semibold">
                          ACTIVO
                        </div>
                      </div>
                      <div class="text-xs font-bold text-purple-900 dark:text-purple-100">
                        {{ schedule.totalAmount | appCurrency }}
                      </div>
                    </div>

                    <!-- Pending Installments -->
                    <div class="space-y-1">
                      <div class="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase">Cuotas Pendientes</div>
                      @for (installment of getPendingInstallments(schedule); track installment.id; let idx = $index) {
                        @if (idx < 3) {
                          <div class="flex items-center justify-between text-xs bg-gray-50 dark:bg-gray-900 p-1.5 rounded">
                            <div class="flex items-center gap-2">
                              <span class="font-semibold text-gray-700 dark:text-gray-300">Cuota #{{ installment.installmentNumber }}</span>
                              <span class="text-gray-500 dark:text-gray-400">Vence: {{ formatDate(installment.dueDate) }}</span>
                            </div>
                            <span class="font-bold text-purple-700 dark:text-purple-300">{{ installment.amount | appCurrency }}</span>
                          </div>
                        }
                      }
                      @if (getPendingInstallments(schedule).length > 3) {
                        <div class="text-xs text-center text-gray-500 dark:text-gray-400 italic">
                          + {{ getPendingInstallments(schedule).length - 3 }} cuotas más
                        </div>
                      }
                    </div>

                    <!-- Quick Actions -->
                    <div class="flex gap-2 pt-1">
                      <!-- Botón Usar Próxima Cuota - Mostrar si allowsInstallmentSelection es true -->
                      @if (selectedClassification()?.allowsInstallmentSelection === true) {
                        <button
                          type="button"
                          (click)="applyNextInstallmentPayment()"
                          class="flex-1 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 dark:bg-purple-700 dark:hover:bg-purple-600 text-white text-xs font-bold rounded transition-colors flex items-center justify-center gap-1">
                          Usar Próxima Cuota
                        </button>
                      }

                      <!-- Botón Pagar Todo - Mostrar si suggestsFullAmount es true -->
                      @if (selectedClassification()?.suggestsFullAmount === true) {
                        <button
                          type="button"
                          (click)="applyFullSchedulePayment()"
                          class="flex-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-700 dark:hover:bg-indigo-600 text-white text-xs font-bold rounded transition-colors flex items-center justify-center gap-1">
                          Pagar Todo ({{ calculatePendingAmount(schedule) | appCurrency }})
                        </button>
                      }
                    </div>

                    <!-- Info Note -->
                    <div class="text-xs text-purple-600 dark:text-purple-400 bg-purple-100 dark:bg-purple-900/20 p-1.5 rounded flex items-start gap-1">
                      <span>El pago se aplicará automáticamente a las cuotas pendientes en orden de vencimiento</span>
                    </div>
                  </div>
                }
              </div>
            }

            <!-- Selector de Cuota para Cancelación -->
            @if (isCancellationTypification() && !isCancellationBlockedByEvaluacion() && hasInstallmentsForCancellation()) {
              <div class="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950/30 dark:to-emerald-950/30 border border-green-200 dark:border-green-800 rounded-lg p-3 space-y-2">
                <div class="flex items-center gap-2">
                  <span class="text-lg">💰</span>
                  <div>
                    <h4 class="text-xs font-bold text-green-900 dark:text-green-100">Seleccionar Cuota a Cancelar</h4>
                    <p class="text-xs text-green-600 dark:text-green-300">Elija qué cuota de la promesa de pago está cancelando</p>
                  </div>
                </div>

                <!-- Cuotas disponibles para cancelar -->
                @if (pendingInstallmentsForCancellation().length > 0) {
                  <div class="space-y-1.5">
                    @for (cuota of pendingInstallmentsForCancellation(); track cuota.numeroCuota) {
                      <label
                        class="flex items-center justify-between p-2 rounded-lg cursor-pointer transition-all"
                        [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota
                          ? 'bg-green-700 text-white shadow-md dark:bg-green-500'
                          : 'bg-white dark:bg-gray-800 hover:bg-green-100 dark:hover:bg-green-900/30 border border-green-200 dark:border-green-700'"
                      >
                        <div class="flex items-center gap-3">
                          <input
                            type="radio"
                            name="cuotaCancelacion"
                            [value]="cuota"
                            [checked]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota"
                            (change)="onSelectCuotaForCancellation(cuota)"
                            class="w-4 h-4 text-green-600"
                          />
                          <div>
                            <span class="font-bold text-xs">Cuota {{ cuota.numeroCuota }}</span>
                            <span class="text-xs ml-2 font-medium" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'text-white' : 'text-gray-500 dark:text-gray-400'">
                              Vence: {{ formatDate(cuota.dueDate) }}
                            </span>
                            @if (tienePagoParcial(cuota)) {
                              <span class="text-xs ml-1 px-1 py-0.5 rounded" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'bg-green-400 text-white' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'">Parcial</span>
                            }
                          </div>
                        </div>
                        <div class="text-right">
                          @if (tienePagoParcial(cuota)) {
                            <span class="text-xs opacity-70 mr-1">S/ {{ cuota.monto?.toFixed(2) }}</span>
                            <span class="font-bold text-sm">S/ {{ getSaldoPendienteCuota(cuota).toFixed(2) }}</span>
                          } @else {
                            <span class="font-bold text-sm">S/ {{ cuota.monto?.toFixed(2) || '0.00' }}</span>
                          }
                        </div>
                      </label>
                    }
                  </div>
                }

                <!-- Cuotas VENCIDAS (seleccionables para pago retroactivo) -->
                @if (overdueInstallments().length > 0) {
                  <div class="mt-3 pt-3 border-t border-amber-200 dark:border-amber-800">
                    <div class="flex items-center gap-2 mb-2">
                      <span class="text-sm">⚠️</span>
                      <span class="text-xs font-bold text-amber-700 dark:text-amber-400">CUOTAS VENCIDAS - Pago retroactivo</span>
                    </div>
                    <div class="space-y-1.5">
                      @for (cuota of overdueInstallments(); track cuota.numeroCuota) {
                        <label
                          class="flex items-center justify-between p-2 rounded-lg cursor-pointer transition-all"
                          [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota
                            ? 'bg-amber-200 text-slate-950 shadow-md border border-amber-500 dark:bg-amber-300 dark:text-slate-950'
                            : 'bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-300 dark:border-amber-700'"
                        >
                          <div class="flex items-center gap-3">
                            <input
                              type="radio"
                              name="cuotaCancelacion"
                              [value]="cuota"
                              [checked]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota"
                              (change)="onSelectCuotaForCancellation(cuota)"
                              class="w-4 h-4 text-amber-600"
                            />
                            <div>
                              <span class="font-bold text-xs" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'text-slate-950' : 'text-slate-900 dark:text-slate-100'">Cuota {{ cuota.numeroCuota }}</span>
                              <span class="text-xs ml-2 font-medium" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'text-amber-900' : 'text-amber-700 dark:text-amber-300'">
                                Venció: {{ formatDate(cuota.dueDate) }}
                              </span>
                              @if (tienePagoParcial(cuota)) {
                                <span class="text-xs ml-1 px-1 py-0.5 rounded" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'bg-amber-500 text-slate-950' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'">Parcial</span>
                              }
                            </div>
                          </div>
                          <div class="text-right">
                            @if (tienePagoParcial(cuota)) {
                              <span class="text-xs opacity-70 mr-1" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'text-slate-800' : 'text-slate-700 dark:text-slate-300'">S/ {{ cuota.monto?.toFixed(2) }}</span>
                              <span class="font-bold text-sm" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'text-slate-950' : 'text-slate-950 dark:text-white'">S/ {{ getSaldoPendienteCuota(cuota).toFixed(2) }}</span>
                            } @else {
                              <span class="font-bold text-sm" [class]="selectedInstallmentForCancellation()?.numeroCuota === cuota.numeroCuota ? 'text-slate-950' : 'text-slate-950 dark:text-white'">S/ {{ cuota.monto?.toFixed(2) || '0.00' }}</span>
                            }
                          </div>
                        </label>
                      }
                    </div>
                    <div class="text-xs text-amber-600 dark:text-amber-400 mt-2">
                      Cliente pagó a tiempo pero envió comprobante después del vencimiento. Al registrar el pago completo, las cuotas siguientes se reactivarán.
                    </div>
                  </div>
                }

                <!-- Mensaje cuando no hay cuota seleccionada -->
                @if (!selectedInstallmentForCancellation() && (pendingInstallmentsForCancellation().length > 0 || overdueInstallments().length > 0)) {
                  <div class="text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 p-2 rounded flex items-center gap-1">
                    <lucide-angular name="alert-triangle" [size]="14"></lucide-angular>
                    <span>Debe seleccionar una cuota para registrar la cancelación</span>
                  </div>
                }

                <!-- Campos editables de monto y fecha cuando hay cuota seleccionada -->
                @if (selectedInstallmentForCancellation()) {
                  <div class="mt-3 pt-3 border-t border-green-200 dark:border-green-700">
                    <div class="flex items-center gap-2 mb-2">
                      <lucide-angular name="edit" [size]="14"></lucide-angular>
                      <span class="text-xs font-bold text-green-800 dark:text-green-300">Datos del Pago (editables)</span>
                    </div>
                    <div class="grid grid-cols-2 gap-3">
                      <!-- Monto pagado -->
                      <div>
                        <label class="block text-xs font-semibold text-green-700 dark:text-green-300 mb-1">Monto Pagado</label>
                        <div class="relative">
                          <span class="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-gray-500 dark:text-gray-400">S/</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            [value]="montoPagoEditable()"
                            (input)="onMontoPagoChange($event)"
                            class="w-full pl-7 pr-2 py-1.5 text-sm font-semibold rounded-lg border border-green-300 dark:border-green-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-green-500"
                          />
                        </div>
                        <p class="text-xs text-green-700 dark:text-green-300 mt-0.5 font-medium">
                          Pendiente: S/ {{ tienePagoParcial(selectedInstallmentForCancellation()) ? getSaldoPendienteCuota(selectedInstallmentForCancellation()).toFixed(2) : selectedInstallmentForCancellation()?.monto?.toFixed(2) }}
                        </p>
                      </div>
                      <!-- Fecha del pago -->
                      <div>
                        <label class="block text-xs font-semibold text-green-700 dark:text-green-300 mb-1">Fecha del Pago</label>
                        <input
                          type="date"
                          [value]="fechaPagoEditable()"
                          [min]="cancellationPaymentMinDate()"
                          [max]="cancellationPaymentMaxDate()"
                          (input)="onFechaPagoChange($event)"
                          class="w-full px-2 py-1.5 text-sm rounded-lg border border-green-300 dark:border-green-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-green-500"
                        />
                        <p class="text-xs text-green-600 dark:text-green-400 mt-0.5">
                          Rango: {{ cancellationPaymentMinDateLabel() }} - {{ cancellationPaymentMaxDateLabel() }}
                        </p>
                        @if (!isCancellationPaymentDateValid()) {
                          <p class="text-xs text-red-600 dark:text-red-400 mt-0.5 font-semibold">
                            La fecha de pago no es válida para la cuota seleccionada.
                          </p>
                        }
                      </div>
                    </div>
                    <!-- Canal de pago (REQ-074): dónde pagó el cliente; la lista la mantienen los supervisores -->
                    @if (pideCanalPago()) {
                      <div class="mt-3">
                        <label for="cm-canal-pago" class="block text-xs font-semibold text-green-700 dark:text-green-300 mb-1">Canal de Pago *</label>
                        <select
                          id="cm-canal-pago"
                          [ngModel]="canalPagoId() ?? ''"
                          (ngModelChange)="elegirCanalPago($event)"
                          [disabled]="!canalesPago().length"
                          [class]="'w-full px-2 py-1.5 text-sm rounded-lg border bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-green-500 focus:border-green-500 ' +
                            (errors()['canalPago'] && !canalPagoId() ? 'border-red-400' : 'border-green-300 dark:border-green-600')"
                        >
                          <option value="">{{ canalesPago().length ? 'Seleccionar...' : 'Cargando...' }}</option>
                          @for (c of canalesPago(); track c.id) {
                            <option [value]="c.id">{{ c.nombre }}</option>
                          }
                        </select>
                      </div>
                    }
                    <!-- Info de distribución si el monto es diferente -->
                    @if (montoPagoEditable() !== selectedInstallmentForCancellation()?.monto) {
                      <div class="mt-2 p-2 rounded-lg text-xs"
                           [class]="montoPagoEditable() < selectedInstallmentForCancellation()?.monto
                             ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700'
                             : 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700'">
                        @if (montoPagoEditable() < selectedInstallmentForCancellation()?.monto) {
                          <span class="flex items-center gap-1">
                            <lucide-angular name="alert-triangle" [size]="14"></lucide-angular>
                            <span><strong>Pago parcial:</strong> La cuota quedará con saldo pendiente de S/ {{ (selectedInstallmentForCancellation()?.monto - montoPagoEditable()).toFixed(2) }}</span>
                          </span>
                        } @else {
                          <span class="flex items-center gap-1">
                            <span>ℹ️</span>
                            <span><strong>Pago mayor:</strong> El excedente de S/ {{ (montoPagoEditable() - selectedInstallmentForCancellation()?.monto).toFixed(2) }} se aplicará a las siguientes cuotas</span>
                          </span>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }

            @if (isCancellationTypification() && !isCancellationBlockedByEvaluacion() && !hasInstallmentsForCancellation()) {
              <div class="mt-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <lucide-angular name="alert-triangle" [size]="14"></lucide-angular>
                <span>Cliente no cuenta con promesa.</span>
              </div>
            }

            <!-- Botón para subir comprobante (opcional) - Sin OCR -->
            @if (isCancellationTypification() && !isCancellationBlockedByEvaluacion() && selectedInstallmentForCancellation()) {
              <div class="bg-gradient-to-br from-purple-50 to-indigo-50 dark:from-purple-950/30 dark:to-indigo-950/30 border border-purple-200 dark:border-purple-800 rounded-lg p-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2">
                    <span class="text-lg">📎</span>
                    <div>
                      <h4 class="text-xs font-bold text-purple-900 dark:text-purple-100">Comprobante de Pago</h4>
                      <p class="text-xs text-purple-600 dark:text-purple-300">Opcional: Adjunta una imagen del voucher</p>
                    </div>
                  </div>
                  <!-- Input file oculto -->
                  <input
                    #comprobanteFileInput
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    class="hidden"
                    (change)="onComprobanteFileSelected($event)"
                  />
                  <button
                    type="button"
                    (click)="comprobanteFileInput.click()"
                    [disabled]="isUploadingComprobante()"
                    class="px-3 py-1.5 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5"
                    [class]="uploadedComprobante()
                      ? 'bg-green-600 hover:bg-green-700 text-white'
                      : 'bg-purple-600 hover:bg-purple-700 text-white'"
                  >
                    @if (isUploadingComprobante()) {
                      <lucide-angular name="loader-2" [size]="14" class="animate-spin"></lucide-angular>
                      Subiendo...
                    } @else if (uploadedComprobante()) {
                      <lucide-angular name="check-circle" [size]="14"></lucide-angular>
                      Comprobante Adjunto
                    } @else {
                      <lucide-angular name="upload" [size]="14"></lucide-angular>
                      Subir Comprobante
                    }
                  </button>
                </div>
                @if (uploadedComprobante()) {
                  <div class="mt-2 p-2 bg-white dark:bg-gray-800 rounded-lg text-xs flex items-center justify-between">
                    <div class="flex items-center gap-2 text-green-700 dark:text-green-400">
                      <lucide-angular name="image" [size]="16"></lucide-angular>
                      <span>Comprobante guardado correctamente</span>
                    </div>
                    <button
                      type="button"
                      (click)="uploadedComprobante.set(null)"
                      class="text-red-500 hover:text-red-700 text-xs flex items-center gap-1"
                    >
                      <lucide-angular name="x" [size]="12"></lucide-angular>
                      Quitar
                    </button>
                  </div>
                }
              </div>
            }

            <!-- Sección de Campos Dinámicos / Adicionales -->
            @if (isLoadingDynamicFields() && shouldShowDynamicForm()) {
              <div class="bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/50 rounded-lg shadow-md p-3">
                <div class="flex items-center justify-center gap-2 text-indigo-600 dark:text-indigo-400">
                  <span class="text-xs">Cargando campos adicionales...</span>
                </div>
              </div>
            }

            <!-- Fallo al cargar: NO depende de isLeafClassification(), porque cuando la
                 carga falla el backend no llega a decir si es hoja y el aviso quedaría oculto. -->
            @if (!isLoadingDynamicFields() && dynamicFieldsError() && shouldShowDynamicForm()) {
              <div class="bg-red-50 dark:bg-red-950/20 border border-red-300 dark:border-red-900/50 rounded-lg shadow-md p-3">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs text-red-700 dark:text-red-300">
                    No se pudieron cargar los campos adicionales. No guardes la gestión hasta reintentar.
                  </span>
                  <button
                    type="button"
                    (click)="reintentarCamposDinamicos()"
                    class="px-3 py-1 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded transition-colors">
                    Reintentar
                  </button>
                </div>
              </div>
            }

            @if (!isLoadingDynamicFields() && !dynamicFieldsError() && isLeafClassification() && dynamicFields().length === 0 && shouldShowDynamicForm()) {
              <div class="bg-gray-50 dark:bg-gray-900/20 border border-gray-200 dark:border-gray-700 rounded-lg shadow-md p-3">
                <div class="flex items-center justify-center gap-2 text-gray-500 dark:text-gray-400">
                  <span class="text-xs">Esta clasificación no tiene campos adicionales configurados</span>
                </div>
              </div>
            }

            @if (!isLoadingDynamicFields() && isLeafClassification() && dynamicFieldsSchema() && shouldShowDynamicForm()) {
              <app-dynamic-field-renderer
                #dynamicFieldRendererComponent
                [schema]="dynamicFieldsSchema()"
                [externalUpdates]="externalFieldUpdates()"
                [selectedClassification]="selectedClassification()"
                [customerAmounts]="finalPaymentAmounts()"
                [simboloMoneda]="simboloMoneda()"
                [deuda]="cuentaSeleccionada()"
                [canalesPago]="pideCanalPago() ? canalesPago() : []"
                [canalPagoId]="canalPagoId()"
                (canalPagoChange)="canalPagoId.set($event)"
                (dataChange)="onDynamicFieldsChange($event)"
                (customAmountDetected)="onCustomAmountDetected($event)"
              />
            }

            <!-- Botones de Acción - COMPACTOS -->
            <div class="flex gap-2 pt-2">
              <!-- Botón de Guardar (las excepciones se guardan con estado EN_EVALUACION) -->
              <button
                (click)="saveManagement()"
                [disabled]="saving() || !isFormValid() || rellamadaCallActive() || isCancellationBlockedByEvaluacion() || (isCancellationTypification() && !hasInstallmentsForCancellation()) || (isCancellationTypification() && hasInstallmentsForCancellation() && !selectedInstallmentForCancellation()) || !isCancellationPaymentDateValid()"
                [title]="'Guardando: ' + saving() + ' | Válido: ' + isFormValid() + ' | Fecha pago válida: ' + isCancellationPaymentDateValid()"
                class="flex-1 bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 disabled:from-gray-400 disabled:to-gray-500 text-white disabled:text-gray-200 py-2 px-4 rounded-lg font-bold text-xs flex items-center justify-center gap-2 transition-all duration-300 shadow-lg hover:shadow-xl disabled:cursor-not-allowed"
              >
                @if (saving()) {
                  Guardando...
                } @else {
                  {{ textoBotonGuardar() }}
                }
              </button>
              <!-- Botón Cancelar oculto para forzar que el agente siempre guarde una tipificación -->
            </div>
          </div>
        </div>

        <!-- PANEL DERECHO - Resumen Deuda y Montos -->
        <div [class]="'w-72 border-l border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden flex flex-col transition-colors duration-300 ' + purchaseColumnClass()">
          @if (!hasRightPanelClientData()) {
            <div class="flex flex-1 items-center justify-center px-4 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
              Cargando datos del cliente...
            </div>
          } @else {
            @if (purchaseOrder() || purchasePeriod()) {
              <div>
                <div [class]="'px-1 pt-2 pb-0.5 text-sm leading-tight font-bold uppercase text-center ' + purchaseBlockClass()">
                  @if (purchaseOrder()) {
                    <div>LOTE: {{ purchaseOrder() }} COMPRA</div>
                  }
                  @if (purchasePeriod()) {
                    <div>PERIODO DE COMPRA: {{ purchasePeriod() }}</div>
                  }
                </div>
              </div>
            }

             <!-- Resumen Rápido Deuda -->
             <div [class]="'p-2 ' + purchaseSummaryClass()">
               <div class="text-center">
                 @if (esMultiproducto()) {
                   <div class="text-xs uppercase font-bold" [ngClass]="purchaseTextClass()">{{ primaryAmountField().label }} · {{ productosCliente().length }} productos</div>
                   @for (total of totalesPorMoneda(); track total; let primero = $first) {
                     <div [class]="primero ? 'text-xl font-black' : 'text-sm font-black'" [ngClass]="purchaseTextClass()">{{ total }}</div>
                   }
                 } @else {
                   <div class="text-xs uppercase font-bold" [ngClass]="purchaseTextClass()">{{ primaryAmountField().label }}</div>
                   <div class="text-xl font-black" [ngClass]="purchaseTextClass()">{{ formatCurrency(primaryAmountField().value) }}</div>
                 }
                 @if (clientHeaderFields().length > 0) {
                    <div class="mx-auto mt-2 max-w-[230px] space-y-1 text-[10px] leading-tight text-red-600 dark:text-red-400">
                      @for (field of clientHeaderFields(); track field.field) {
                        <div
                          class="flex min-w-0 items-baseline justify-between gap-2"
                          [style.font-size]="field.field === 'dias_mora' || field.field === 'dias_mora_asig' ? 'calc(var(--app-font-size) * 0.9375)' : null"
                        >
                          <span class="whitespace-nowrap font-semibold uppercase">{{ field.label }}:</span>
                          <span class="min-w-0 truncate text-right font-bold" [title]="field.value">{{ field.value }}</span>
                        </div>
                     }
                   </div>
                 }
               </div>
             </div>

            <!-- Montos de la Cuenta (click para seleccionar como base de cálculo) -->
            <div class="p-2 flex-1 overflow-y-auto">
              @if (esMultiproducto()) {
                <div class="mb-2">
                  <label for="selector-producto" class="block text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 mb-1">Producto</label>
                  <select id="selector-producto" [ngModel]="cuentaSeleccionada()" (ngModelChange)="seleccionarCuenta($event)"
                          class="w-full p-1.5 border rounded text-xs font-bold focus:outline-none focus:ring-1 focus:ring-red-400 border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                    @for (p of productosCliente(); track p.cuenta) {
                      <option [value]="p.cuenta">{{ p.producto }} · {{ etiquetaCuenta() }} {{ p.cuenta }} · {{ p.montoTexto }}{{ p.tipificada ? ' · Listo' : '' }}</option>
                    }
                  </select>
                </div>
              }
              @if (clientAmountFields().length > 0) {
                <div class="space-y-1.5">
                  @for (field of clientAmountFields(); track field.field; let i = $index) {
                    <div class="flex justify-between items-center py-1 px-2 rounded text-xs cursor-pointer transition-all"
                         [class]="(calcCampoSeleccionado() === field.field)
                           ? purchaseSelectedRowClass()
                           : getAmountRowClass(i)"
                         (click)="calcCampoSeleccionado.set(field.field)">
                      <span class="truncate mr-2 font-medium"
                             [ngClass]="calcCampoSeleccionado() === field.field
                               ? purchaseSelectedTextClass()
                               : purchaseTextClass()">{{ field.label }}</span>
                       <span class="font-bold whitespace-nowrap text-sm"
                             [ngClass]="calcCampoSeleccionado() === field.field
                               ? purchaseSelectedTextClass()
                               : purchaseTextClass()">
                        {{ formatByType(field) }}
                      </span>
                    </div>
                  }
                </div>
              }

              <!-- Calculadora de Oferta - Compacta -->
              @if (clientAmountFields().length > 0) {
                <div class="mt-3 border-t border-slate-200 dark:border-slate-700 pt-2">
                  <div class="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500 mb-1">Calcular oferta</div>
                  <!-- Fila: [% dcto] + S/[transf] -->
                  <div class="flex items-center gap-1">
                    <input type="number" [ngModel]="calcDescuento() ?? ''" (ngModelChange)="calcDescuento.set($event === '' ? null : +$event)"
                           placeholder="% dcto" min="0" max="100" step="1"
                           class="w-14 px-1 py-1 text-xs text-center font-bold rounded border border-slate-300 dark:border-slate-600
                                  bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200
                                  focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none">
                    <span class="text-[10px] text-slate-400">% dcto</span>
                    <span class="text-[10px] text-slate-400 mx-0.5">+</span>
                    <input type="number" [ngModel]="calcCostoTransferencia()" (ngModelChange)="calcCostoTransferencia.set(+$event)"
                           min="0" step="1"
                           class="w-12 px-1 py-1 text-xs text-center font-bold rounded border border-slate-300 dark:border-slate-600
                                  bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200
                                  focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none">
                    <span class="text-[10px] text-slate-400">transf.</span>
                  </div>
                  <!-- Resultado -->
                  @if (calcResultado(); as r) {
                    <div class="mt-2 bg-green-50 dark:bg-green-950/30 rounded px-2 py-1.5">
                      <div class="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                        <span>{{ r.campoLabel }} -{{ calcDescuento() }}% +S/{{ calcCostoTransferencia() }}</span>
                      </div>
                      <div class="flex justify-between items-center mt-0.5">
                        <span class="text-[10px] font-bold text-green-700 dark:text-green-400">COBRAR</span>
                        <span class="text-sm font-black text-green-700 dark:text-green-400">{{ formatCurrency(r.total) }}</span>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>
          }
        </div>
        </div>

        <!-- SECCION DE HISTORIAL DE GESTIONES - Compacto -->
         <div [class]="(historialExpanded() ? 'h-[50vh]' : 'h-[7.7rem]') + ' bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 flex flex-col transition-all duration-300'">
          <div class="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
            <div class="flex items-center gap-2">
              <h3 class="text-xs font-bold text-slate-700 dark:text-slate-200">Historial de Gestiones</h3>
              <!-- Tabs Actual / Histórico -->
              <div class="flex items-center border border-slate-300 dark:border-slate-600 rounded overflow-hidden">
                <button
                  (click)="cambiarTabHistorial('actual')"
                  [class]="'px-2 py-0.5 text-xs font-medium transition-colors ' +
                    (historialTabActivo() === 'actual'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700')">
                  Actual
                </button>
                <button
                  (click)="cambiarTabHistorial('historico')"
                  [class]="'px-2 py-0.5 text-xs font-medium transition-colors border-l border-slate-300 dark:border-slate-600 ' +
                    (historialTabActivo() === 'historico'
                      ? 'bg-purple-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700')">
                  Histórico
                </button>
              </div>
              @if (historialTabActivo() === 'actual') {
                <span class="text-xs text-slate-500 dark:text-slate-400">({{ historialGestionesFiltrado().length }}/{{ historialGestiones().length }})</span>
              } @else {
                <span class="text-xs text-slate-500 dark:text-slate-400">({{ historialHistorico().length }}/{{ historialHistoricoTotalElements() }})</span>
              }
            </div>
            <!-- Botón de expandir/contraer - Centro -->
            <button
              (click)="historialExpanded.set(!historialExpanded())"
              class="w-6 h-6 flex items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              [title]="historialExpanded() ? 'Contraer historial' : 'Expandir historial'">
              <lucide-angular [name]="historialExpanded() ? 'chevron-down' : 'chevron-up'" [size]="16"></lucide-angular>
            </button>
            <!-- Filtros de tipificación (solo para tab Actual) -->
            @if (historialTabActivo() === 'actual') {
              <div class="flex items-center gap-1">
                <button
                  (click)="historialFilter.set('TODOS')"
                  [class]="'px-2 py-0.5 text-xs rounded transition-colors ' +
                    (historialFilter() === 'TODOS'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600')">
                  Todos
                </button>
                <button
                  (click)="historialFilter.set('CD')"
                  [class]="'px-2 py-0.5 text-xs rounded transition-colors ' +
                    (historialFilter() === 'CD'
                      ? 'bg-green-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600')">
                  [CD]
                </button>
                <button
                  (click)="historialFilter.set('CI')"
                  [class]="'px-2 py-0.5 text-xs rounded transition-colors ' +
                    (historialFilter() === 'CI'
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600')">
                  [CI]
                </button>
                <button (click)="loadManagementHistory()" class="ml-2 text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1">
                  <span>↻</span>
                </button>
              </div>
            } @else {
              <!-- Paginación para tab Histórico -->
              <div class="flex items-center gap-2">
                <button
                  (click)="cambiarPaginaHistorico('anterior')"
                  [disabled]="historialHistoricoPage() === 0 || historialHistoricoLoading()"
                  [class]="'px-2 py-0.5 text-xs rounded transition-colors ' +
                    (historialHistoricoPage() === 0 || historialHistoricoLoading()
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600')">
                  ← Ant
                </button>
                <span class="text-xs text-slate-500 dark:text-slate-400">
                  Pág {{ historialHistoricoPage() + 1 }} de {{ historialHistoricoTotalPages() }}
                </span>
                <button
                  (click)="cambiarPaginaHistorico('siguiente')"
                  [disabled]="historialHistoricoPage() >= historialHistoricoTotalPages() - 1 || historialHistoricoLoading()"
                  [class]="'px-2 py-0.5 text-xs rounded transition-colors ' +
                    (historialHistoricoPage() >= historialHistoricoTotalPages() - 1 || historialHistoricoLoading()
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600')">
                  Sig →
                </button>
                <button (click)="loadHistorialHistorico(historialHistoricoPage())" class="ml-1 text-xs text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1">
                  <span>↻</span>
                </button>
              </div>
            }
          </div>
          <div class="flex-1 overflow-hidden">
            <!-- TAB ACTUAL -->
            @if (historialTabActivo() === 'actual') {
              @if (historialGestiones().length === 0) {
                <div class="flex items-center justify-center h-full text-slate-400 dark:text-slate-500 text-xs">
                  Sin gestiones registradas para este cliente
                </div>
              } @else if (historialGestionesFiltrado().length === 0) {
                <div class="flex items-center justify-center h-full text-slate-400 dark:text-slate-500 text-xs">
                  No hay gestiones con el filtro seleccionado
                </div>
              } @else {
                <div class="flex h-full overflow-hidden">
                  <div class="min-w-0 flex-1 overflow-auto">
                    <table class="text-xs table-auto" style="min-width: max-content;">
                      <thead class="bg-slate-100 dark:bg-slate-800 sticky top-0">
                        <tr class="text-left text-slate-600 dark:text-slate-300">
                          @for (col of ['Fecha','Asesor','Tipificación','Teléfono','Promesa','Observación','Estado','Vía']; track col; let i = $index) {
                            <th class="px-2 py-1 font-semibold relative select-none" [style.width.px]="historialColWidths()[i]"
                                [class.text-center]="col === 'Estado'">
                              {{ col }}
                              <div class="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-400/50"
                                   (mousedown)="onResizeStart($event, i)"></div>
                            </th>
                          }
                        </tr>
                      </thead>
                      <tbody>
                        @for (gestion of historialGestionesFiltrado(); track gestion.id) {
                          <tr
                            (click)="toggleHistorialPromesaDetalle(gestion)"
                            [class]="'border-b border-slate-100 dark:border-slate-700/50 transition-colors ' +
                              (isHistorialPromesaSelected(gestion)
                                ? 'bg-blue-100 dark:bg-blue-950/40'
                                : gestion.hasSchedule
                                  ? 'cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-900/20'
                                  : 'hover:bg-blue-50 dark:hover:bg-blue-900/20')"
                          >
                            <td class="px-2 py-1.5 text-slate-600 dark:text-slate-300 whitespace-nowrap overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[0]">{{ gestion.fecha }}</td>
                            <td class="px-2 py-1.5 text-slate-700 dark:text-slate-200 font-medium overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[1]" [title]="gestion.nombreAgente">{{ gestion.nombreAgente }}</td>
                            <td class="px-2 py-1.5 overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[2]">
                              <span class="text-blue-600 dark:text-blue-400 font-medium truncate block" [title]="(gestion.producto ? gestion.producto + ' · ' : '') + gestion.tipificacionCompleta">
                                @if (gestion.producto) {
                                  <span class="font-semibold text-slate-600 dark:text-slate-300">{{ gestion.producto }} ·</span>
                                }
                                {{ gestion.tipificacionCompleta }}
                              </span>
                            </td>
                            <td class="px-2 py-1.5 text-slate-600 dark:text-slate-300 font-mono overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[3]">{{ gestion.telefono || '-' }}</td>
                            <td class="px-2 py-1.5 overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[4]" [title]="gestion.promesaCompacta">
                              @if (gestion.promesaCompacta) {
                                <span class="block truncate text-green-600 dark:text-green-400 font-semibold">{{ gestion.promesaCompacta }}</span>
                              } @else {
                                <span class="text-slate-400 dark:text-slate-600">-</span>
                              }
                            </td>
                            <td class="px-2 py-1.5 text-slate-500 dark:text-slate-400 overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[5]" [title]="gestion.observacion">
                              {{ gestion.observacion || '-' }}
                            </td>
                            <td class="px-2 py-1.5 text-center overflow-hidden" [style.width.px]="historialColWidths()[6]">
                              @if (gestion.estadoPago) {
                                <span [class]="'px-1.5 py-0.5 rounded text-xs font-semibold ' +
                                  (gestion.estadoPago === 'PAGADA' ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300' :
                                   gestion.estadoPago === 'PENDIENTE' ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300' :
                                   gestion.estadoPago === 'VENCIDA' ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300' :
                                   gestion.estadoPago === 'PARCIAL' ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300' :
                                   'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300')">
                                  {{ gestion.estadoPagoDisplay }}
                                </span>
                              } @else {
                                <span class="text-slate-400 dark:text-slate-600">-</span>
                              }
                            </td>
                            <td class="px-2 py-1.5 overflow-hidden" [style.width.px]="historialColWidths()[7]">
                              <span [class]="'px-1.5 py-0.5 rounded text-xs font-semibold ' + gestion.viaClass">
                                {{ gestion.via }}
                              </span>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>

                  @if (selectedHistorialPromesaGestion(); as promesaSeleccionada) {
                    <aside class="w-[248px] shrink-0 border-l border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/40 flex flex-col">
                      <div class="px-2.5 py-2 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-2">
                        <div class="min-w-0">
                          <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Detalle de cuotas</div>
                          <div class="mt-0.5 truncate text-[13px] font-semibold text-green-700 dark:text-green-400">{{ getSelectedHistorialPromesaResumen(promesaSeleccionada.promesaCompacta) || 'Promesa seleccionada' }}</div>
                          <div class="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400" [title]="promesaSeleccionada.nombreAgente">{{ truncateText(promesaSeleccionada.nombreAgente, 50) }}</div>
                        </div>
                        <button
                          type="button"
                          (click)="cerrarHistorialPromesaDetalle()"
                          class="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
                          title="Cerrar detalle"
                        >
                          <lucide-angular name="x" [size]="14"></lucide-angular>
                        </button>
                      </div>

                      @if (isSelectedHistorialPromesaLoading()) {
                        <div class="flex-1 flex items-center justify-center px-4 text-xs text-slate-500 dark:text-slate-400">
                          Cargando cuotas...
                        </div>
                      } @else if (getSelectedHistorialPromesaInstallments().length > 0) {
                        <div class="historial-promesa-scroll flex-1 overflow-y-auto px-1.5 py-1.5">
                          <div class="grid gap-1" [style.gridTemplateColumns]="getSelectedHistorialPromesaGridTemplate()">
                            @for (cuota of getSelectedHistorialPromesaInstallments(); track cuota.id) {
                              <div [class]="'rounded-md border px-2 py-1.5 ' + getHistorialPromesaItemClass(cuota.status, $index)">
                                <div class="flex items-center justify-between gap-1">
                                  <span class="font-semibold text-slate-700 dark:text-slate-200">Cuota {{ cuota.installmentNumber }}</span>
                                  <span class="font-bold text-slate-900 dark:text-slate-100">{{ cuota.amount | appCurrency }}</span>
                                </div>
                                <div class="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                                  <span>{{ formatDate(cuota.dueDate) }}</span>
                                  <span class="font-medium">{{ cuota.statusDescription || cuota.status }}</span>
                                </div>
                              </div>
                            }
                          </div>
                        </div>
                      } @else {
                        <div class="flex-1 flex items-center justify-center px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                          No hay cuotas disponibles para esta promesa.
                        </div>
                      }
                    </aside>
                  }
                </div>
              }
            } @else {
              <!-- TAB HISTÓRICO -->
              @if (historialHistoricoLoading()) {
                <div class="flex items-center justify-center h-full text-slate-400 dark:text-slate-500 text-xs">
                  <span class="animate-pulse">Cargando historial histórico...</span>
                </div>
              } @else if (historialHistorico().length === 0) {
                <div class="flex items-center justify-center h-full text-slate-400 dark:text-slate-500 text-xs">
                  Sin gestiones históricas para este cliente
                </div>
              } @else {
                <table class="text-xs table-auto" style="min-width: max-content;">
                  <thead class="bg-purple-50 dark:bg-purple-900/20 sticky top-0">
                    <tr class="text-left text-slate-600 dark:text-slate-300">
                      @for (col of ['Fecha','Asesor','Tipificación','Teléfono','Promesa','Observación','Estado','Vía']; track col; let i = $index) {
                        <th class="px-2 py-1 font-semibold relative select-none" [style.width.px]="historialColWidths()[i]"
                            [class.text-center]="col === 'Estado'">
                          {{ col }}
                          <div class="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-purple-400/50"
                               (mousedown)="onResizeStart($event, i)"></div>
                        </th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (gestion of historialHistorico(); track gestion.id) {
                      <tr class="border-b border-slate-100 dark:border-slate-700/50 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors">
                        <td class="px-2 py-1.5 text-slate-600 dark:text-slate-300 whitespace-nowrap overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[0]">{{ gestion.fecha }}</td>
                        <td class="px-2 py-1.5 text-slate-700 dark:text-slate-200 font-medium overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[1]" [title]="gestion.nombreAgente">{{ gestion.nombreAgente }}</td>
                        <td class="px-2 py-1.5 overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[2]">
                          <span class="text-purple-600 dark:text-purple-400 font-medium truncate block" [title]="gestion.tipificacionCompleta">
                            {{ gestion.tipificacionCompleta }}
                          </span>
                        </td>
                        <td class="px-2 py-1.5 text-slate-600 dark:text-slate-300 font-mono overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[3]">{{ gestion.telefono || '-' }}</td>
                        <td class="px-2 py-1.5 overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[4]" [title]="gestion.promesaCompacta">
                          @if (gestion.promesaCompacta) {
                            <span class="text-green-600 dark:text-green-400 font-semibold">{{ gestion.promesaCompacta }}</span>
                          } @else {
                            <span class="text-slate-400 dark:text-slate-600">-</span>
                          }
                        </td>
                        <td class="px-2 py-1.5 text-slate-500 dark:text-slate-400 overflow-hidden text-ellipsis" [style.width.px]="historialColWidths()[5]" [title]="gestion.observacion">
                          {{ gestion.observacion || '-' }}
                        </td>
                        <td class="px-2 py-1.5 text-center overflow-hidden" [style.width.px]="historialColWidths()[6]">
                          @if (gestion.estadoPago) {
                            <span [class]="'px-1.5 py-0.5 rounded text-xs font-semibold ' +
                              (gestion.estadoPago === 'PAGADA' ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300' :
                               gestion.estadoPago === 'PENDIENTE' ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300' :
                               gestion.estadoPago === 'VENCIDA' ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300' :
                               gestion.estadoPago === 'PARCIAL' ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300' :
                               'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300')">
                              {{ gestion.estadoPagoDisplay }}
                            </span>
                          } @else {
                            <span class="text-slate-400 dark:text-slate-600">-</span>
                          }
                        </td>
                        <td class="px-2 py-1.5 overflow-hidden" [style.width.px]="historialColWidths()[7]">
                          <span [class]="'px-1.5 py-0.5 rounded text-xs font-semibold ' + gestion.viaClass">
                            {{ gestion.via }}
                          </span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            }
          </div>
        </div>
      </div>

      <!-- Modal de Cronograma Detallado -->
      @if (showScheduleDetail() && scheduleManagementId()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fadeIn">
          <div class="bg-white dark:bg-slate-900 rounded-xl shadow-2xl max-w-6xl w-full max-h-[90vh] overflow-hidden flex flex-col animate-slideInUp">
            <!-- Header del modal -->
            <div class="bg-gradient-to-r from-purple-600 to-purple-700 dark:from-purple-700 dark:to-purple-800 text-white px-6 py-4 flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div>
                  <h2 class="text-lg font-bold">Cronograma de Pagos</h2>
                  <p class="text-sm opacity-90">Gestión {{ scheduleManagementId() }}</p>
                </div>
              </div>
              <button
                type="button"
                (click)="closeScheduleDetail()"
                class="p-2 hover:bg-white/20 rounded-lg transition-colors">
              </button>
            </div>

            <!-- Contenido del modal -->
            <div class="flex-1 overflow-y-auto p-6">
              <app-payment-schedule-view [managementId]="scheduleManagementId()!" />
            </div>

            <!-- Footer del modal -->
            <div class="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-700 flex justify-end">
              <button
                type="button"
                (click)="closeScheduleDetail()"
                class="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-300
                       hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors">
                Cerrar
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    @keyframes slideInRight {
      from {
        transform: translateX(100%);
        opacity: 0;
      }
      to {
        transform: translateX(0);
        opacity: 1;
      }
    }

    @keyframes fadeIn {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    @keyframes slideInUp {
      from {
        opacity: 0;
        transform: translateY(20px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .historial-promesa-scroll {
      scrollbar-width: none;
      -ms-overflow-style: none;
    }

    .historial-promesa-scroll::-webkit-scrollbar {
      display: none;
    }
  `]
})
export class CollectionManagementPage implements OnInit, OnDestroy, PuedeBloquearSalida {
  protected callActive = signal(false);
  // El contexto se actualiza como una unidad para no mezclar ficha, teléfono e ID de llamadas distintas.
  protected activeCallContext = signal<ActiveCallContext>({ ...EMPTY_CALL_CONTEXT });
  protected activeCallPhone = computed(() => this.activeCallContext().telefono);
  protected activeCallClientId = computed(() => this.activeCallContext().clienteId);
  protected activeCallId = computed(() => this.activeCallContext().llamadaId);
  protected isManualSource = signal(false); // true solo cuando viene desde /manual-management con source=manual
  protected callDuration = signal(0);
  protected saving = signal(false);
  protected showScheduleDetail = signal(false);
  protected scheduleManagementId = signal<number | null>(null);
  protected showOutputSelector = false; // Para el dropdown de campos del cliente
  protected errors = signal<ValidationErrors>({});
  protected showSuccess = signal(false);
  protected showPhoneDuplicateCard = signal(false);
  protected phoneDuplicateTitle = signal('Contacto duplicado');
  protected phoneDuplicateMessage = signal('El contacto ya existe para este cliente.');
  protected animateEntry = signal(true);
  protected activeTab = signal('cliente');
  protected isTipifying = signal(false); // Bloquea llamadas entrantes durante tipificación

  // Rellamada signals
  protected isRellamada = signal(false);          // Flag: rellamada en progreso
  protected rellamadaCallActive = signal(false);  // Flag: SIP de rellamada conectado
  protected showRellamadaDropdown = signal(false); // UI: dropdown de números
  // Ultimo estado que publico el backend para este asesor (WS y, de respaldo, el polling).
  // Es el unico que sabe si el cliente contesto: el ACTIVE del SIP es el 200 OK de la pata
  // del ASESOR, que su softphone descuelga solo apenas FreeSWITCH origina, con el cliente
  // todavia timbrando. El backend recien marca EN_LLAMADA en el CHANNEL_ANSWER del cliente.
  protected estadoBackend = signal<string | null>(null);
  /**
   * El cartel de estado, tal cual esta en agente_estado.estado_actual.
   *
   * No se arma con los flags del front (callActive, rellamadaCallActive, isTipifying):
   * esos cuelgan del SIP, y el ACTIVE del SIP es el 200 OK de la pata del ASESOR, que su
   * softphone descuelga solo apenas FreeSWITCH origina, con el cliente todavia timbrando.
   * Por eso el cartel saltaba a "en llamada" mientras el telefono aun sonaba. El unico que
   * sabe si contestaron es el backend, que marca EN_LLAMADA en el CHANNEL_ANSWER del
   * cliente y TIPIFICANDO en el CHANNEL_HANGUP.
   *
   * Los textos y colores salen de AGENT_STATE_LABELS / AGENT_STATE_UI, el mismo mapa que
   * usan las pantallas de supervisor, para que el asesor y su supervisor nunca vean dos
   * cosas distintas del mismo estado.
   */
  protected estadoAsesor = computed<AgentState | null>(() => {
    const estado = this.estadoBackend();
    return estado && estado in AGENT_STATE_LABELS ? (estado as AgentState) : null;
  });

  protected estadoAsesorTexto = computed(() => {
    const estado = this.estadoAsesor();
    // Sin respuesta del backend todavia (primera carga o WS caido) no se inventa un
    // estado: se muestra vacio hasta que llegue el real.
    return estado ? AGENT_STATE_LABELS[estado].toUpperCase() : '···';
  });

  protected estadoAsesorColor = computed(() => {
    const estado = this.estadoAsesor();
    return estado ? AGENT_STATE_UI[estado].color : AGENT_STATE_UI_FALLBACK.color;
  });

  /** Late mientras el asesor esta hablando, para que se note de reojo. */
  protected estadoAsesorLatiendo = computed(() => this.estadoAsesor() === AgentState.EN_LLAMADA);
  protected dialerContactId = signal<number | null>(null); // contacto_id de la llamada del discador (para rellamadas)
  // De donde salio ESTA ficha. Se fija al cargarla (el discador la empuja, o el asesor la
  // abre buscando) y no se vuelve a tocar: al momento de marcar ya no se puede deducir,
  // porque iniciarRellamada resetea el contexto de la llamada antes de marcar. Tampoco
  // sirve dialerContactId: ese sobrevive hasta que se guarda la gestion, asi que una
  // llamada del discador sin guardar se le pegaba a todas las fichas que el asesor
  // abriera despues y las hacia pasar por rellamadas del discador.
  protected fichaDelDiscador = signal(false);
  // "Ya marco una manual en esta ficha". No sirve llamadaRealizada: startCall tambien lo
  // prende con las del discador, y entonces la primera manual de una ficha buscada
  // quedaria como rellamada. Se resetea al guardar, con el resto del contexto.
  protected manualYaMarcada = signal(false);
  // Evita hacer muchos clicks en rellamada y saturar el SIP
  protected canRellamar = computed(() => !this.callActive() && !this.rellamadaCallActive() && !this.isRellamada() && !!this.customerData()?.id);

  // "Teléfono Contactado" queda BLOQUEADO cuando el número proviene de una llamada/rellamada
  // (activeCallPhone) y pertenece al cliente: el asesor ya no puede cambiarlo manualmente.
  protected telefonoContactadoBloqueado = computed(() =>
    !!this.activeCallPhone() && this.telefonosMetodo().some(t => t.numero === this.activeCallPhone()));

  // Signals para indicador de umbral de tiempo (reloj de alarma)
  protected colorIndicador = signal<'verde' | 'amarillo' | 'rojo'>('verde');
  protected excedeTiempoMaximo = signal(false);
  private agentStatusSubscription?: Subscription;
  private estadoBackendSubscription?: Subscription;

  // [DESACTIVADO] Signals para autorización de montos personalizados en tiempo real
  // Las excepciones ahora se guardan con estado EN_EVALUACION y se aprueban después
  // protected requiresAuthorization = signal(false);
  // protected waitingForAuthorization = signal(false);
  // showSupervisorModal = false;
  // private currentAuthorizationData: CrearSolicitudRequest | null = null;

  protected historialGestiones = signal<Array<{
    id: number;
    fecha: string;
    nombreAgente: string;
    tipificacionCompleta: string;
    telefono: string;
    observacion: string;
    via: string;
    viaClass: string;
    canal: string;
    metodo: string;
    promesaCompacta: string;
    estadoPago?: string;
    estadoPagoDisplay: string;
    hasSchedule: boolean;
    grupoPromesaUuid?: string;
    schedule: any;
    producto?: string;
  }>>([]);

  // Filtro de historial de gestiones por tipo de contacto
  protected historialFilter = signal<'TODOS' | 'CI' | 'CD'>('TODOS');

  // Signal para expandir/contraer el historial de gestiones
  protected historialExpanded = signal<boolean>(false);

  // Tab activo del historial: 'actual' | 'historico'
  protected historialTabActivo = signal<'actual' | 'historico'>('actual');

  // Signals para historial histórico (base de datos antigua)
  protected historialHistorico = signal<Array<{
    id: number;
    fecha: string;
    nombreAgente: string;
    tipificacionCompleta: string;
    telefono: string;
    observacion: string;
    via: string;
    viaClass: string;
    canal: string;
    metodo: string;
    promesaCompacta: string;
    estadoPago?: string;
    estadoPagoDisplay: string;
  }>>([]);
  protected historialHistoricoPage = signal<number>(0);
  protected historialHistoricoTotalPages = signal<number>(0);
  protected historialHistoricoTotalElements = signal<number>(0);
  protected historialHistoricoLoading = signal<boolean>(false);
  protected selectedHistorialPromesaGroupUuid = signal<string | null>(null);
  protected historialPromesaLoadingByGroupUuid = signal<Record<string, boolean>>({});
  protected historialPromesaInstallmentsByGroupUuid = signal<Record<string, InstallmentResource[]>>({});

  // Computed signal para filtrar el historial según el filtro seleccionado
  protected historialGestionesFiltrado = computed(() => {
    const filter = this.historialFilter();
    const gestiones = this.historialGestiones();

    // Las gestiones automáticas (PROGRESIVO, PREDICTIVO, etc.) ya se excluyen en el backend

    if (filter === 'TODOS') {
      return gestiones;
    }

    return gestiones.filter(g => {
      const tipif = g.tipificacionCompleta?.toUpperCase() || '';
      if (filter === 'CI') {
        return tipif.includes('[CI]') || tipif.includes('CONTACTO INDIRECTO');
      }
      if (filter === 'CD') {
        return tipif.includes('[CD]') || tipif.includes('CONTACTO DIRECTO');
      }
      return true;
    });
  });

  protected selectedHistorialPromesaGestion = computed(() => {
    const groupUuid = this.selectedHistorialPromesaGroupUuid();
    if (!groupUuid) return null;
    return this.historialGestionesFiltrado().find(g => g.grupoPromesaUuid === groupUuid) || null;
  });

  selectedTenantId?: number;
  selectedPortfolioId?: number;
  tenants: Tenant[] = [];
  portfolios: Portfolio[] = [];

  // Testing fields
  testDocument = '';
  testPhone = '';

  // Configuración de outputs del cliente
  customerOutputFields = signal<any[]>([]);

  campaign = computed(() => this.systemConfigService.getCampaign());
  contactClassifications = computed(() => this.systemConfigService.getContactClassifications());
  managementClassifications = computed(() => this.apiSystemConfigService.getManagementClassificationsForUI());

  managementClassificationsHierarchical = computed(() => {
    const all: any[] = this.managementClassifications() as any[];
    const byId = new Map<string, any>();
    const children = new Map<string, any[]>();

    all.forEach((item: any) => {
      const itemId = String(item.id);
      byId.set(itemId, item);
      children.set(itemId, []);
    });

    all.forEach((item: any) => {
      if (item.parentId) {
        const parentIdStr = String(item.parentId);
        const childList = children.get(parentIdStr);
        if (childList) {
          childList.push(item);
        }
      }
    });

    const flatten = (items: any[], level: number = 0): any[] => {
      const flattened: any[] = [];
      items.forEach((item: any) => {
        flattened.push({
          ...item,
          indentLevel: level,
          displayLabel: '  '.repeat(level) + (level > 0 ? '└─ ' : '') + `[${item.codigo}] ${item.label}`
        });
        const itemIdStr = String(item.id);
        const itemChildren = children.get(itemIdStr) || [];
        if (itemChildren.length > 0) {
          flattened.push(...flatten(itemChildren, level + 1));
        }
      });
      return flattened;
    };

    const roots = all.filter((item: any) => !item.parentId);
    return flatten(roots, 0);
  });

  paymentMethods = computed(() => this.systemConfigService.getPaymentMethods());
  scheduleTypes = computed(() => this.systemConfigService.getScheduleConfig().tipos_cronograma);
  periodicities = computed(() => this.systemConfigService.getScheduleConfig().periodicidades);

  // Computed para obtener los montos disponibles del cliente (de la tabla ini_*)
  // Respeta la configuración del admin: si hay config, solo muestra las habilitadas
  // Usa nombres visuales de montoCabeceras como fuente de verdad
  customerPaymentAmounts = computed<AmountOption[]>(() => {
    const rawData = this.rawClientData();
    const enabledOptions = this.enabledPaymentOptions();
    const hasConfig = this.hasPaymentOptionsConfig();
    const cabeceras = this.montoCabeceras();

    if (!rawData || Object.keys(rawData).length === 0) {
      console.log('[PAYMENT] No raw client data available');
      return [];
    }

    // Crear mapa de código -> nombre visual desde cabeceras
    const codigoToNombre = new Map<string, string>();
    for (const c of cabeceras) {
      codigoToNombre.set(c.codigo.toLowerCase(), c.nombre);
    }

    const amounts: AmountOption[] = [];

    // Si hay configuración en el mantenimiento, solo mostrar las opciones habilitadas
    if (hasConfig) {
      // Solo incluir los campos que están en enabledOptions
      for (const option of enabledOptions) {
        // Handle "personalizado" option specially - add as custom option marker
        if (option.codigoOpcion === 'personalizado') {
          amounts.push({
            label: 'Excepción',
            value: -1, // Special marker for custom amount
            field: 'personalizado',
            generaCartaAcuerdo: option.generaCartaAcuerdo || false,
            minCuotas: option.minCuotas || 1,
            maxCuotas: option.maxCuotas || 6,
            idOpcion: option.id,
            porcentajeMaximoPromesa: option.porcentajeMaximoPromesa
          });
          continue;
        }

        const fieldName = option.campoTablaDinamica;
        if (!fieldName) continue;

        // Find the value in rawData (case-insensitive)
        const rawKey = Object.keys(rawData).find(k => k.toLowerCase() === fieldName.toLowerCase());
        if (!rawKey) continue;

        const value = rawData[rawKey];
        const numValue = typeof value === 'number' ? value : parseFloat(String(value));

        // Include if value is valid number (including 0, but not NaN)
        if (!isNaN(numValue) && numValue >= 0) {
          // Prioridad: 1) nombre de cabeceras, 2) labelOpcion del backend, 3) formatFieldLabel
          const visualName = codigoToNombre.get(fieldName.toLowerCase())
            || option.labelOpcion
            || this.formatFieldLabel(fieldName);

          amounts.push({
            label: visualName,
            value: numValue,
            field: fieldName,
            restriccionFecha: option.restriccionFecha || 'SIN_RESTRICCION',
            generaCartaAcuerdo: option.generaCartaAcuerdo || false,
            minCuotas: option.minCuotas || 1,
            maxCuotas: option.maxCuotas || 6,
            idOpcion: option.id,
            porcentajeMaximoPromesa: option.porcentajeMaximoPromesa,
            topeSobrepagoSoles: option.topeSobrepagoSoles
          });
        }
      }

      console.log('[PAYMENT] Amounts from CONFIG (enabled only):', amounts.length);
    } else {
      // No hay configuración: usar montoCabeceras si están disponibles
      if (cabeceras.length > 0) {
        // Usar solo los campos definidos en cabeceras (montos reales)
        for (const cabecera of cabeceras) {
          const lowerCodigo = cabecera.codigo.toLowerCase();
          const value = rawData[lowerCodigo] ?? rawData[cabecera.codigo];

          if (value !== undefined && value !== null) {
            const numValue = typeof value === 'number' ? value : parseFloat(value);
            if (!isNaN(numValue) && numValue >= 0) {
              amounts.push({
                label: cabecera.nombre,
                value: numValue,
                field: lowerCodigo,
                generaCartaAcuerdo: false,
                minCuotas: 1,  // Default: 1-6 cuotas
                maxCuotas: 6
              });
            }
          }
        }
        console.log('[PAYMENT] Amounts FALLBACK (from cabeceras):', amounts.length);
      } else {
        // Sin cabeceras ni config: no mostrar nada para evitar datos incorrectos
        console.log('[PAYMENT] No config and no cabeceras - showing empty');
      }
    }

    // Ordenar por valor descendente (montos más altos primero, pero "personalizado" va al final)
    amounts.sort((a, b) => {
      if (a.field === 'personalizado') return 1;
      if (b.field === 'personalizado') return -1;
      return b.value - a.value;
    });

    return amounts;
  });

  tabs = [
    { id: 'cliente', label: 'Cliente', icon: 'user' },
    { id: 'pagos', label: 'Pagos', icon: 'credit-card' }
  ];

  managementForm: ManagementForm = {
    resultadoContacto: '',
    tipoGestion: '',
    clasificacionNivel1: '',
    clasificacionNivel2: '',
    clasificacionNivel3: '',
    motivoNoPago: '',
    metodoPago: '',
    montoPago: '',
    fechaCompromiso: '',
    horaCompromiso: '',
    ultimos4Tarjeta: '',
    bancoSeleccionado: '',
    observaciones: '',
    notasPrivadas: ''
  };

  selectedClassifications = signal<string[]>([]);
  // Campos que el tipo de contacto (nivel 1) pasa a todas sus opciones, como el motivo de no pago:
  // se piden junto al nivel 1, antes del detalle, y su valor se conserva al cambiar el detalle.
  camposDeRama = signal<FieldConfig[]>([]);
  valoresDeRama = signal<Record<string, string>>({});
  // Esas listas se piden para cada nivel 1 al cargar el árbol, para que el motivo salga junto con el
  // nivel 1 y no un instante después (cuando llegan los campos), corriendo el detalle de sitio.
  private camposDeRamaPorNivel1 = new Map<string, FieldConfig[]>();
  private readonly precargarCamposDeRama = effect(() => {
    const nivel1 = (this.managementClassifications() as any[]).filter(c => !c.parentId);
    this.camposDeRamaPorNivel1 = new Map();
    for (const c of nivel1) {
      this.apiSystemConfigService.getClassificationFields(Number(c.id)).subscribe({
        next: r => {
          const deRama = (r.fields || []).filter((f: any) => this.esCampoDeRama(f)).map((f: any) => this.aCampoDeRama(f));
          this.camposDeRamaPorNivel1.set(String(c.id), deRama);
          if (deRama.length && this.selectedClassifications()[0] === String(c.id) && !this.camposDeRama().length) {
            this.camposDeRama.set(deRama);
          }
        },
        error: () => {}
      });
    }
  });
  dynamicFields = signal<any[]>([]);
  dynamicFieldValues = signal<any>({});
  isLoadingDynamicFields = signal(false);
  isLeafClassification = signal(false);
  dynamicFieldsSchema = signal<MetadataSchema | null>(null);
  // Error al cargar los campos dinámicos. Antes un fallo se disfrazaba de
  // "esta clasificación no tiene campos": el asesor no veía nada y el error
  // recién aparecía al guardar. Ahora se muestra y se puede reintentar.
  dynamicFieldsError = signal<string | null>(null);
  private lastDynamicFieldsTypificationId: number | null = null;
  externalFieldUpdates = signal<any>({}); // Para comunicar actualizaciones externas al componente hijo

  // ViewChild para acceder al componente de campos dinámicos
  @ViewChild('dynamicFieldRendererComponent') dynamicFieldRenderer?: DynamicFieldRendererComponent;

  // Payment schedule signals
  activeSchedules = signal<any[]>([]);
  isLoadingSchedules = signal(false);
  showScheduleHelper = signal(false);

  // Computed para obtener la clasificación seleccionada actual con sus propiedades de tipo
  selectedClassification = computed<ManagementClassification | null>(() => {
    const selectedIds = this.selectedClassifications();
    if (selectedIds.length === 0) return null;

    const lastSelectedId = selectedIds[selectedIds.length - 1];
    if (!lastSelectedId) return null;

    const allTypifications = this.managementClassifications();
    const found = allTypifications.find((c: any) => String(c.id) === String(lastSelectedId));

    // DEBUG: Log para verificar las propiedades
    if (found) {
      console.log('[DEBUG] Selected typification:', found);
      console.log('[DEBUG] suggestsFullAmount:', found.suggestsFullAmount);
      console.log('[DEBUG] allowsInstallmentSelection:', found.allowsInstallmentSelection);
      console.log('[DEBUG] requiresManualAmount:', found.requiresManualAmount);
    }

    return found as ManagementClassification || null;
  });

  // Canal de pago (REQ-074): en promesas y cancelaciones el asesor elige por dónde paga el cliente.
  // La lista es de la subcartera y la mantienen los supervisores en Tipificaciones.
  canalesPago = signal<CanalPagoDTO[]>([]);
  private canalesPagoSub: number | null = null;
  private readonly cargandoCanalesPago = signal(false);
  canalPagoId = signal<number | null>(null);
  /** La opción elegida es una promesa o una cancelación según su tipificación base. */
  private readonly esPromesaOCancelacion = computed(() => {
    const accion = this.apiSystemConfigService.accionBase((this.selectedClassification() as any)?.idTipificacionBase);
    return accion === 'PROMESA' || accion === 'PAGO';
  });
  /**
   * Se pide el canal si la subcartera tiene canales activos (sin ninguno, la gestión va sin canal), y
   * solo donde se muestra: en una promesa, dentro de su cronograma; en una cancelación, en los datos del pago.
   */
  pideCanalPago = computed(() => {
    if (!this.cargandoCanalesPago() && this.canalesPago().length === 0) {
      return false;
    }
    const accion = this.apiSystemConfigService.accionBase((this.selectedClassification() as any)?.idTipificacionBase);
    const conCronograma = !!this.dynamicFieldsSchema()?.fields?.some(f => f.type === 'payment_schedule');
    return (accion === 'PROMESA' && conCronograma) || (accion === 'PAGO' && this.isCancellationTypification());
  });

  /** Lee los canales activos de la subcartera del cliente, cada vez que se elige una promesa o cancelación. */
  private cargarCanalesPago(): void {
    const sub = this.selectedSubPortfolioId ?? null;
    if (!sub) {
      this.canalesPagoSub = null;
      this.canalesPago.set([]);
      return;
    }
    if (sub !== this.canalesPagoSub) {
      this.canalesPagoSub = sub;
      this.canalesPago.set([]);
      this.cargandoCanalesPago.set(true);
    }
    this.typificationV2Service.getCanalesPago(sub, true).subscribe({
      next: canales => {
        if (this.canalesPagoSub !== sub) return;
        this.canalesPago.set(canales);
        // Si el supervisor desactivó el canal elegido mientras tanto, hay que volver a elegir
        if (this.canalPagoId() !== null && !canales.some(c => c.id === this.canalPagoId())) {
          this.canalPagoId.set(null);
        }
        this.cargandoCanalesPago.set(false);
      },
      error: () => {
        if (this.canalesPagoSub === sub) {
          this.cargandoCanalesPago.set(false);
        }
      }
    });
  }

  elegirCanalPago(valor: string): void {
    this.canalPagoId.set(valor ? Number(valor) : null);
  }

  /** Canal que va con la gestión: solo en promesas y cancelaciones. */
  private canalPagoDeLaGestion(): number | null {
    return this.pideCanalPago() ? this.canalPagoId() : null;
  }

  // Computed para determinar si el formulario es válido y completo para habilitar el botón guardar
  isFormValid = computed(() => {
    // 0. Verificar bloqueo de promesa activa
    if (this.showPromesaActivaBlocking()) {
      console.log('[isFormValid] ❌ Bloqueado: cliente tiene promesa activa');
      return false;
    }

    if (this.isCancellationBlockedByEvaluacion()) {
      return false;
    }

    // 0.1 Verificar bloqueo por período de gracia de promesa vencida de otro asesor
    if (this.showPromesaVencidaGraciaBlocking()) {
      console.log('[isFormValid] ❌ Bloqueado: cliente en período de gracia de otro asesor');
      return false;
    }

    // 1. Verificar clasificación seleccionada
    if (this.usesHierarchicalClassifications()) {
      // Sistema jerárquico: verificar que se haya seleccionado al menos una clasificación
      const selected = this.selectedClassifications();

      if (selected.length === 0 || !selected[selected.length - 1]) {
        console.log('[isFormValid] ❌ No hay clasificación seleccionada');
        return false;
      }

      // Verificar que no haya más niveles disponibles (no debe haber hijos)
      const lastSelectedId = selected[selected.length - 1];
      const all: any[] = this.managementClassifications() as any[];
      const hasChildren = all.some((c: any) => c.parentId && Number(c.parentId) === Number(lastSelectedId));

      // Solo es válido si no hay hijos disponibles
      if (hasChildren) {
        console.log('[isFormValid] ❌ Aún hay niveles por seleccionar, lastSelectedId:', lastSelectedId);
        return false;
      }
      console.log('[isFormValid] ✅ Clasificación completa:', selected);
    } else {
      // Sistema simple: verificar resultado de contacto
      if (!this.managementForm.resultadoContacto) {
        return false;
      }
    }

    // 1.5 Si los campos dinámicos no se pudieron cargar, NO dejar guardar.
    // Antes el schema quedaba vacío, el bucle de requeridos de abajo no corría y
    // la gestión se enviaba sin un campo obligatorio: el error saltaba recién al guardar.
    if (this.dynamicFieldsError()) {
      console.log('[isFormValid] ❌ Bloqueado: los campos adicionales no cargaron');
      return false;
    }

    // 1.6 Campos del nivel 1 que se piden antes del detalle (motivo de no pago)
    const valoresRama = this.valoresDeRama();
    if (this.camposDeRama().some(c => c.required && !valoresRama[c.id])) {
      return false;
    }

    // 1.7 Canal de pago en promesas y cancelaciones (REQ-074)
    if (this.pideCanalPago() && !this.canalPagoId()) {
      return false;
    }

    // 2. Verificar campos dinámicos requeridos
    const schema = this.dynamicFieldsSchema();
    const dynamicValues = this.dynamicFieldValues();

    console.log('[isFormValid] Schema:', schema);
    console.log('[isFormValid] Dynamic Values:', dynamicValues);

    if (schema && schema.fields && schema.fields.length > 0) {
      for (const field of schema.fields) {
        if (field.required) {
          const value = dynamicValues[field.id];
          console.log(`[isFormValid] Campo '${field.id}' (required=${field.required}): valor='${value}'`);

          // Campo vacío
          if (value === undefined || value === null || value === '') {
            console.log(`[isFormValid] ❌ Campo requerido '${field.id}' está vacío`);
            return false;
          }

          // Tabla sin filas
          if (field.type === 'table') {
            if (!Array.isArray(value) || value.length === 0) {
              console.log(`[isFormValid] ❌ Tabla '${field.id}' sin filas`);
              return false;
            }
          }
        }
      }
    }

    console.log('[isFormValid] ✅ Formulario válido!');
    return true;
  });

  hierarchyLevels = computed(() => {
    const all: any[] = this.managementClassifications() as any[];
    const selected = this.selectedClassifications();
    const levels: any[][] = [];

    console.log('[hierarchyLevels] Total classifications:', all.length);
    console.log('[hierarchyLevels] Selected:', selected);

    const roots = all.filter(c => c.hierarchyLevel === 1 || !c.parentId);
    console.log('[hierarchyLevels] Nivel 1 (roots):', roots.length, roots.map((r: any) => `${r.codigo} (ID:${r.id})`));

    if (roots.length > 0) {
      levels.push(roots);
    }

    for (let i = 0; i < selected.length; i++) {
      const parentId = selected[i];
      console.log(`[hierarchyLevels] Buscando hijos del nivel ${i+1}, parentId:`, parentId);

      if (parentId) {
        const children = all.filter((c: any) => c.parentId && Number(c.parentId) === Number(parentId));
        console.log(`[hierarchyLevels] Encontrados ${children.length} hijos:`, children.map((c: any) => `${c.codigo} (ID:${c.id}, parent:${c.parentId})`));

        if (children.length > 0) {
          levels.push(children);
        } else {
          console.log(`[hierarchyLevels] No se encontraron hijos, deteniendo búsqueda`);
          break;
        }
      }
    }

    console.log('[hierarchyLevels] Total niveles construidos:', levels.length);
    return levels;
  });

  scheduleForm = {
    numeroCuotas: '',
    montoCuota: '',
    periodicidad: '',
    fechaPrimeraCuota: '',
    tipoCronograma: '',
    montoInicial: '',
    montoNegociado: '', // Para tipo Financiera
    cuotas: [] as Array<{numero: number, monto: string, fechaVencimiento: string}>
  };

  customerData = signal<CustomerData>({} as CustomerData);
  isLoadingCustomer = signal(false);

  // Jerarquía del cliente (inquilino/cartera/subcartera) para mostrar el contexto
  // Ej: "Financiera Oh / CASTIGO / CASTIGO". Viene de /client-search/find.
  clientHierarchy = signal<{ inquilino: string; cartera: string; subcartera: string } | null>(null);

  // Teléfonos desde metodos_contacto
  telefonosMetodo = signal<TelefonoMetodo[]>([]);

  // Teléfono seleccionado para gestión manual (sin llamada)
  selectedManualPhone = signal<string>('');

  // True solo cuando estamos en gestión manual sin llamada activa → habilita selección en el panel "Teléfonos"
  protected modoSeleccionTelefono = computed(() =>
      this.isManualSource() && !this.callActive() && !this.rellamadaCallActive()
    );

  // Agregar teléfono
  showAddContactForm = signal(false);
  newContactType: 'telefono' | 'email' = 'telefono';
  newPhoneNumber = '';
  newPhoneSubtipo = 'telefono_referencia_1';
  savingPhone = signal(false);

  // Agregar correo
  newEmail = '';
  newEmailSubtipo = 'email_principal';
  savingEmail = signal(false);
  emailsMetodo = signal<Array<{ valor: string; subtipo: string }>>([]);

  // WhatsApp
  showWhatsappDropdown = signal(false);
  whatsappManualNumber = '';

  whatsappNumbers = computed(() => {
    const telefonos = this.telefonosMetodo();
    if (telefonos.length > 0) {
      return telefonos
        .filter(t => /^9\d{8}$/.test(t.numero.trim()))
        .map(t => ({ number: t.numero.trim(), label: this.subtipoLabel(t.subtipo) }));
    }
    // Fallback: usar datos estáticos de la tabla dinámica
    const data = this.customerData();
    const nums: { number: string; label: string }[] = [];
    if (data?.contacto) {
      const check = (val: string | undefined, label: string) => {
        if (val && /^9\d{8}$/.test(val.trim())) nums.push({ number: val.trim(), label });
      };
      check(data.contacto.telefono_principal, 'Principal');
      check(data.contacto.telefono_alternativo, 'Alternativo');
      check(data.contacto.telefono_trabajo, 'Trabajo');
    }
    return nums;
  });

  rellamadaPhoneNumbers = computed(() => {
    const telefonos = this.telefonosMetodo();
    if (telefonos.length > 0) {
      return telefonos
        .filter(t => t.numero.trim().length >= 7)
        .map(t => ({ number: t.numero.trim(), label: this.subtipoLabel(t.subtipo) }));
    }
    // Fallback: usar datos estáticos de la tabla dinámica
    const data = this.customerData();
    const nums: { number: string; label: string }[] = [];
    if (data?.contacto) {
      const check = (val: string | undefined, label: string) => {
        if (val && val.trim().length >= 7) nums.push({ number: val.trim(), label });
      };
      check(data.contacto.telefono_principal, 'Principal');
      check(data.contacto.telefono_alternativo, 'Alternativo');
      check(data.contacto.telefono_trabajo, 'Trabajo');
    }
    return nums;
  });

  customerAge = computed(() => {
    const data = this.customerData();
    if (data?.fecha_nacimiento) {
      const birth = new Date(data.fecha_nacimiento);
      if (!isNaN(birth.getTime())) {
        const today = new Date();
        let age = today.getFullYear() - birth.getFullYear();
        const monthDiff = today.getMonth() - birth.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
          age--;
        }
        return age > 0 ? age : null;
      }
    }
    if (data?.edad && data.edad > 0) return data.edad;
    return null;
  });

  // Column widths para historial de gestiones (resizable)
  historialColWidths = signal<number[]>([110, 90, 180, 90, 160, 150, 80, 110]);
  private resizingColIndex = -1;
  private resizeStartX = 0;
  private resizeStartWidth = 0;
  private resizeMoveHandler = (e: MouseEvent) => this.onResizeMove(e);
  private resizeEndHandler = () => this.onResizeEnd();

  onResizeStart(event: MouseEvent, colIndex: number): void {
    event.preventDefault();
    this.resizingColIndex = colIndex;
    this.resizeStartX = event.clientX;
    this.resizeStartWidth = this.historialColWidths()[colIndex];
    document.addEventListener('mousemove', this.resizeMoveHandler);
    document.addEventListener('mouseup', this.resizeEndHandler);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  private onResizeMove(event: MouseEvent): void {
    if (this.resizingColIndex < 0) return;
    const diff = event.clientX - this.resizeStartX;
    const newWidth = Math.max(50, this.resizeStartWidth + diff);
    const widths = [...this.historialColWidths()];
    widths[this.resizingColIndex] = newWidth;
    this.historialColWidths.set(widths);
  }

  private onResizeEnd(): void {
    this.resizingColIndex = -1;
    document.removeEventListener('mousemove', this.resizeMoveHandler);
    document.removeEventListener('mouseup', this.resizeEndHandler);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }

  // Cronogramas de pago
  activePaymentSchedules = signal<any[]>([]);
  allPaymentSchedules = signal<any[]>([]);

  // Última promesa de tipo convenio cerrada (CUMPLIDO / VENCIDO). Solo lectura.
  protected ultimoConvenio = signal<UltimoConvenio | null>(null);
  protected ultimoConvenioExpandido = signal<boolean>(false);
  promesaVencidaGracia = signal<PromesaVencidaGraciaResponse | null>(null);
  reprogrammingCuotaId = signal<number | null>(null);
  reprogramDateDraft = signal<string>('');

  // Cuota seleccionada para cancelación/pago
  selectedInstallmentForCancellation = signal<any | null>(null);

  // Campos editables para el pago
  montoPagoEditable = signal<number>(0);
  fechaPagoEditable = signal<string>('');
  todayDate = new Date().toISOString().split('T')[0];

  // Comprobante subido para la cancelación (opcional)
  uploadedComprobante = signal<ComprobanteUploadResponse | null>(null);
  // Flag para indicar que se está subiendo un comprobante
  isUploadingComprobante = signal<boolean>(false);

  // Computed para detectar si la tipificación seleccionada es de tipo Cancelación (código CA)
  isCancellationTypification = computed(() => {
    const selected = this.selectedClassification();
    if (!selected) return false;
    // Por código "CA", por nombre, o porque su tipificación base es un pago (p. ej. «Titular ya pagó»)
    return selected.codigo === 'CA' ||
           selected.label?.toUpperCase().includes('CANCELACION') ||
           selected.label?.toUpperCase().includes('CANCELACIÓN') ||
           this.apiSystemConfigService.accionBase((selected as any).idTipificacionBase) === 'PAGO';
  });

  // Computed para obtener las cuotas pendientes de la ÚLTIMA promesa activa
  // IMPORTANTE: Solo incluye cuotas que pueden ser canceladas (fecha de pago >= hoy)
  pendingInstallmentsForCancellation = computed(() => {
    const schedules = this.promesasActivasDeLaCuenta();
    if (schedules.length === 0) return [];

    // Solo la última promesa (la más reciente, ya viene ordenada DESC del backend)
    const latestSchedule = schedules[0];
    const allPending: any[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (latestSchedule.installments) {
      for (const cuota of latestSchedule.installments) {
        const estado = cuota.status?.toUpperCase();
        if (estado !== 'PAGADA' && estado !== 'PAGADO' && estado !== 'CUMPLIDO' && estado !== 'CANCELADA' && estado !== 'CANCELADO' && estado !== 'VENCIDA' && estado !== 'VENCIDO') {
          const fechaPago = cuota.dueDate || cuota.fechaPago;
          if (fechaPago) {
            const fechaPagoDate = this.parseDateLocal(fechaPago);
            if (fechaPagoDate >= today) {
              allPending.push({
                ...cuota,
                scheduleId: latestSchedule.id,
                grupoPromesaUuid: latestSchedule.grupoPromesaUuid,
                fechaInicioPromesa: latestSchedule.fechaGestion
              });
            }
          }
        }
      }
    }

    return this.sortInstallmentsByDueDate(allPending);
  });

  // Computed para obtener cuotas VENCIDAS de la promesa inmediata más reciente
  // Flujo separado: no altera la lógica histórica de promesas activas
  overdueInstallments = computed(() => {
    const schedules = this.allPaymentSchedules();
    if (schedules.length === 0) return [];

    // Solo la última promesa (la más reciente)
    const latestSchedule = schedules[0];
    const overdue: any[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (latestSchedule.installments) {
      for (const cuota of latestSchedule.installments) {
        const estado = cuota.status?.toUpperCase();
        if (estado === 'VENCIDA' || estado === 'VENCIDO') {
          overdue.push({
            ...cuota,
            scheduleId: latestSchedule.id,
            grupoPromesaUuid: latestSchedule.grupoPromesaUuid,
            fechaInicioPromesa: latestSchedule.fechaGestion
          });
        } else if (estado === 'PENDIENTE') {
          const fechaPago = cuota.dueDate || cuota.fechaPago;
          if (fechaPago) {
            const fechaPagoDate = this.parseDateLocal(fechaPago);
            if (fechaPagoDate < today) {
              overdue.push({
                ...cuota,
                scheduleId: latestSchedule.id,
                grupoPromesaUuid: latestSchedule.grupoPromesaUuid,
                fechaInicioPromesa: latestSchedule.fechaGestion
              });
            }
          }
        }
      }
    }

    return this.sortInstallmentsByDueDate(overdue);
  });

  private sortInstallmentsByDueDate(installments: any[]): any[] {
    return [...(installments || [])].sort((a: any, b: any) => {
      const dateA = this.getInstallmentDueTime(a);
      const dateB = this.getInstallmentDueTime(b);

      if (dateA !== dateB) return dateA - dateB;
      return Number(a?.numeroCuota || a?.installmentNumber || 0) - Number(b?.numeroCuota || b?.installmentNumber || 0);
    });
  }

  private getInstallmentDueTime(installment: any): number {
    const rawDate = installment?.dueDate || installment?.fechaPromesa || installment?.fechaPago;
    if (!rawDate) return Number.MAX_SAFE_INTEGER;

    const date = this.parseDateLocal(String(rawDate).split('T')[0]);
    return Number.isNaN(date.getTime()) ? Number.MAX_SAFE_INTEGER : date.getTime();
  }

  hasInstallmentsForCancellation = computed(() => {
    return this.pendingInstallmentsForCancellation().length > 0 || this.overdueInstallments().length > 0;
  });

  cancellationPaymentMaxDate = computed(() => {
    const cuota = this.selectedInstallmentForCancellation();
    const dueDate = cuota?.dueDate || cuota?.fechaPago || cuota?.fechaPromesa;
    if (!dueDate) return this.todayDate;

    const maxDate = this.parseDateLocal(String(dueDate).split('T')[0]);
    const today = this.parseDateLocal(this.todayDate);
    return this.toDateInputValue(maxDate > today ? today : maxDate);
  });

  cancellationPaymentMinDate = computed(() => {
    const cuota = this.selectedInstallmentForCancellation();
    const startDate = cuota?.fechaInicioPromesa || cuota?.fechaGestion || cuota?.startDate;
    if (!startDate) return '';

    return String(startDate).split('T')[0];
  });

  cancellationPaymentMinDateLabel = computed(() => {
    const minDate = this.cancellationPaymentMinDate();
    return minDate ? this.formatDate(minDate) : 'Sin límite';
  });

  cancellationPaymentMaxDateLabel = computed(() => {
    return this.formatDate(this.cancellationPaymentMaxDate());
  });

  isCancellationPaymentDateValid = computed(() => {
    if (!this.isCancellationTypification()) return true;

    const cuota = this.selectedInstallmentForCancellation();
    if (!cuota) return true;

    const fechaPago = this.fechaPagoEditable();
    if (!fechaPago) return false;

    const pagoDate = this.parseDateLocal(fechaPago);
    const minDateValue = this.cancellationPaymentMinDate();
    if (minDateValue) {
      const minDate = this.parseDateLocal(minDateValue);
      if (pagoDate < minDate) return false;
    }

    const maxDate = this.parseDateLocal(this.cancellationPaymentMaxDate());
    return pagoDate <= maxDate;
  });

  // Raw client data from ini_* table (to detect all numeric columns dynamically)
  rawClientData = signal<Record<string, any>>({});

  // Campos fijos de cabecera. El resto de columnas queda disponible para ofertas/montos.
  private readonly fixedHeaderLabels: Record<string, string> = {
    documento: 'Documento',
    num_cuenta_ori: 'Número de cuenta',
    num_cuenta: 'Número de cuenta',
    numero_cuenta: 'Número de cuenta',
    num_cuenta_pmcp: 'Número de cuenta',
    // El vigente va primero: clientHeaderFields() deduplica por etiqueta y gana el
    // primero con valor. Con el orden invertido la cabecera mostraba la mora de
    // asignación mientras rango_mora y clientDiasMora() usaban la vigente.
    dias_mora: 'Días mora',
    dias_mora_asig: 'Días mora',
    periodo_castigo: 'Período castigo',
    rango_mora: 'Rango mora',
    rango_mora_asig: 'Rango mora',
    rango_mora_proy: 'Rango mora'
  };

  clientHeaderFields = computed(() => {
    const rawData = this.rawClientData();
    const fields: { field: string; label: string; value: string }[] = [];
    const usedLabels = new Set<string>();

    for (const [field, label] of Object.entries(this.fixedHeaderLabels)) {
      const rawKey = Object.keys(rawData).find(key => key.toLowerCase() === field);
      const value = rawKey ? rawData[rawKey] : undefined;
      if (field === 'documento' || value === undefined || value === null || String(value).trim() === '' || usedLabels.has(label)) continue;
      fields.push({ field, label, value: String(value).trim() });
      usedLabels.add(label);
    }

    return fields;
  });

  // Computed para extraer campos de MONTOS del cliente para mostrar en panel de negociación
  // Usa las cabeceras configuradas para filtrar solo montos reales (decimal) y mostrar nombres visuales
  clientAmountFields = computed(() => {
    const rawData = this.rawClientData();
    const allCabeceras = this.montoCabeceras();
    const amountFields: { label: string; value: number; field: string; formato: string; rawValue: string }[] = [];

    // Si tenemos cabeceras configuradas, usarlas para filtrar
    if (allCabeceras.length > 0) {
      // Filtrar solo cabeceras visibles y ordenar por ordenMonto
      const cabeceras = allCabeceras
        .filter(c => c.esVisibleMonto === 1 || c.esVisibleMonto === undefined || c.esVisibleMonto === null)
        .sort((a, b) => (a.ordenMonto || 0) - (b.ordenMonto || 0));

      for (const cabecera of cabeceras) {
        const lowerCodigo = cabecera.codigo.toLowerCase();
        if (this.isFixedHeaderField(lowerCodigo)) continue;
        const value = rawData[lowerCodigo] ?? rawData[cabecera.codigo];
        const formato = cabecera.formatoVisualizacion || 'MONEDA';

        if (value !== undefined && value !== null) {
          if (formato === 'TEXTO') {
            amountFields.push({
              label: cabecera.nombre,
              value: 0,
              field: lowerCodigo,
              formato,
              rawValue: this.valorCampoCliente(value, cabecera.tipoDato)
            });
          } else {
            const numValue = typeof value === 'number' ? value : parseFloat(value);
            if (!isNaN(numValue)) {
              amountFields.push({
                label: cabecera.nombre,
                value: numValue,
                field: lowerCodigo,
                formato,
                rawValue: String(value)
              });
            }
          }
        }
      }
    } else {
      // Fallback: si no hay cabeceras, usar lógica anterior pero con exclusiones estrictas
      const excludeFields = [
        'id', 'id_campana', 'id_cartera', 'id_subcartera', 'prioridad', 'estado',
         'documento', 'num_cuenta', 'num_cuenta_pmcp', 'numero_cuenta',
        'periodo', 'edad', 'dias_mora', 'dias_mora_asig',
        'telefono_celular', 'telefono_domicilio', 'telefono_laboral',
        'telf_referencia_1', 'telf_referencia_2'
      ];

      for (const [key, value] of Object.entries(rawData)) {
        const lowerKey = key.toLowerCase();
        if (lowerKey.startsWith('fec_') || lowerKey.startsWith('fecha_')) continue;
        if (lowerKey.startsWith('telefono_') || lowerKey.startsWith('telf_')) continue;
        if (excludeFields.includes(lowerKey) || this.isFixedHeaderField(lowerKey)) continue;

        const numValue = typeof value === 'number' ? value : parseFloat(value);
        if (!isNaN(numValue) && numValue >= 0) {
          amountFields.push({
            label: this.formatFieldLabel(key),
            value: numValue,
            field: key,
            formato: 'MONEDA',
            rawValue: String(value)
          });
        }
      }
    }

    // Ordenar por valor descendente (mayores primero) - solo para campos sin ordenMonto explícito
    return allCabeceras.length > 0 ? amountFields : amountFields.sort((a, b) => b.value - a.value);
  });

  /**
   * Monto principal del panel derecho: etiqueta y valor SIEMPRE del mismo campo.
   * Es el PRIMER monto de la configuracion de la subcartera (orden_monto en
   * cashi_db.configuracion_cabeceras), el mismo que encabeza la lista de abajo.
   * Antes el titulo era el literal "Capital" y el valor se buscaba aparte, asi
   * que en los clientes sin capital el rotulo mentia.
   */
  primaryAmountField = computed<{ label: string; value: number }>(() => {
    const fields = this.clientAmountFields();

    if (fields.length === 0) {
      return { label: 'Deuda Total', value: this.customerData().deuda?.saldo_total || 0 };
    }

    // Se saltan los campos de texto/porcentaje (ej. "Descuento Feria 10%"),
    // que no son importes y se mostrarian como S/ 0.00.
    const campo = fields.find(f => f.formato !== 'TEXTO') || fields[0];

    return { label: campo.label, value: campo.value };
  });

  // Computed para obtener días de mora del cliente
  clientDiasMora = computed(() => {
    const rawData = this.rawClientData();
    const diasMora = rawData['dias_mora'] || rawData['dias_mora_asig'] || 0;
    return typeof diasMora === 'number' ? diasMora : parseInt(diasMora) || 0;
  });

  private isFixedHeaderField(field: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.fixedHeaderLabels, field.toLowerCase());
  }

  // Ocupación del cliente desde la tabla dinámica (ini_*).
  // Busca la columna exacta y, si no, cualquier columna que contenga "ocupacion".
  // Cabeceras de configuración para mostrar nombres visuales
  montoCabeceras = signal<{ codigo: string; nombre: string; tipoDato: string; tipoSql: string; esVisibleMonto?: number; ordenMonto?: number; formatoVisualizacion?: string; esVisibleCliente?: number; ordenCliente?: number }[]>([]);

  /** Columnas de la carga que la subcartera eligió para el panel del cliente, con su valor, en su orden. */
  camposCliente = computed(() => {
    const datos = this.rawClientData();
    return this.montoCabeceras()
      .filter(c => c.esVisibleCliente === 1)
      .sort((a, b) => (a.ordenCliente ?? 0) - (b.ordenCliente ?? 0))
      .map(c => ({ codigo: c.codigo, etiqueta: c.nombre, valor: this.valorCampoCliente(datos[c.codigo.toLowerCase()] ?? datos[c.codigo], c.tipoDato) }));
  });

  // ==================== CLIENTE CON VARIAS DEUDAS ====================
  // Si la carga de la subcartera trae una fila por deuda (identificador de deuda enlazado en
  // Config. Cabeceras) y el cliente tiene más de una, el panel derecho muestra la deuda elegida y,
  // en contacto directo, la gestión se guarda por deuda. Con una sola fila la ficha es la de siempre.
  cuentasCliente = signal<Record<string, any>[]>([]);
  campoCuenta = signal<string | null>(null);
  campoProducto = signal<string | null>(null);
  campoMoneda = signal<string | null>(null);
  cuentaSeleccionada = signal<string | null>(null);
  /** Deudas marcadas para la tipificación en curso */
  cuentasMarcadas = signal<string[]>([]);
  /**
   * Tipificaciones listas de esta llamada, todavía sin guardar: se graban todas juntas con el último
   * «Guardar Gestión», cuando ya no queda ninguna deuda sin tipificar.
   */
  borradores = signal<BorradorDeuda[]>([]);
  /** Deudas que ya tienen su tipificación lista en esta llamada */
  cuentasTipificadas = computed(() => this.borradores().flatMap(b => b.cuentas));
  private grupoGestionUuid: string | null = null;
  private datosBaseCliente: Record<string, any> = {};
  /** Cliente con una sola deuda: la gestión la guarda igual, para no depender de la cartera del mes */
  private deudaUnica = signal<{ cuenta: string; producto: string; moneda: string } | null>(null);
  /** Las deudas del cliente todavía no llegan: guardar ahora dejaría la gestión sin su deuda */
  private cargandoCuentas = signal(false);
  private consultaCuentas = 0;

  esMultiproducto = computed(() => !!this.campoCuenta() && this.cuentasCliente().length > 1);

  /** Nombre de la columna de la deuda para mostrar junto a su valor: «CJ 0047026883» */
  etiquetaCuenta = computed(() => (this.campoCuenta() || '').toUpperCase());

  /** Columna del monto principal (el primero de los montos configurados), para resumir cada deuda */
  private campoMontoPrincipal = computed(() => {
    const visibles = this.montoCabeceras()
      .filter(c => c.esVisibleMonto === 1 && (c.formatoVisualizacion || 'MONEDA') === 'MONEDA')
      .sort((a, b) => (a.ordenMonto || 0) - (b.ordenMonto || 0));
    return visibles[0]?.codigo?.toLowerCase() ?? null;
  });

  productosCliente = computed(() => {
    const campoCuenta = this.campoCuenta();
    if (!campoCuenta) return [];
    const campoProducto = this.campoProducto();
    const campoMoneda = this.campoMoneda();
    const campoMonto = this.campoMontoPrincipal();
    const tipificadas = this.cuentasTipificadas();
    return this.cuentasCliente().map(fila => {
      const cuenta = String(fila[campoCuenta] ?? '');
      const moneda = campoMoneda ? String(fila[campoMoneda] ?? '').trim().toUpperCase() : '';
      const monto = campoMonto ? Number(fila[campoMonto]) : NaN;
      return {
        cuenta,
        producto: campoProducto ? String(fila[campoProducto] ?? '') : '',
        moneda,
        montoTexto: isNaN(monto) ? '' : this.formatearMontoEnMoneda(monto, moneda),
        tipificada: tipificadas.includes(cuenta)
      };
    });
  });

  /** Total del monto principal por moneda: «S/ 242,000.49», «US$ 229.07» */
  totalesPorMoneda = computed(() => {
    const campoMonto = this.campoMontoPrincipal();
    const campoMoneda = this.campoMoneda();
    if (!campoMonto) return [];
    const totales = new Map<string, number>();
    for (const fila of this.cuentasCliente()) {
      const moneda = campoMoneda ? String(fila[campoMoneda] ?? '').trim().toUpperCase() : '';
      const monto = Number(fila[campoMonto]);
      if (!isNaN(monto)) totales.set(moneda, (totales.get(moneda) ?? 0) + monto);
    }
    return [...totales.entries()].map(([moneda, total]) => this.formatearMontoEnMoneda(total, moneda));
  });

  /** El tipo de contacto elegido es de contacto directo: sus opciones mapean a esa tipificación base */
  esContactoDirecto = computed(() => {
    const nivel1 = this.selectedClassifications()[0];
    if (!nivel1) return false;
    this.apiSystemConfigService.tipificacionesBase();
    return this.managementClassifications()
      .filter((c: any) => String(c.parentId) === String(nivel1))
      .some((c: any) => this.apiSystemConfigService.grupoBase(c.idTipificacionBase) === 'CONTACTO DIRECTO');
  });

  /** Elegir productos en el centro: cliente con varias deudas y contacto directo */
  mostrarProductosTipificacion = computed(() => this.esMultiproducto() && this.esContactoDirecto());

  todasMarcadas = computed(() => {
    const pendientes = this.productosCliente().filter(p => !p.tipificada);
    return pendientes.length > 0 && pendientes.every(p => this.cuentasMarcadas().includes(p.cuenta));
  });

  /** Promesas activas que cuentan para la deuda elegida (todas, si el cliente tiene una sola fila) */
  promesasActivasDeLaCuenta = computed(() => {
    const todas = this.activePaymentSchedules();
    if (!this.esMultiproducto()) return todas;
    const cuenta = this.cuentaSeleccionada();
    return todas.filter((s: any) => !s.cuenta || s.cuenta === cuenta);
  });

  private formatearMontoEnMoneda(valor: number, moneda: string): string {
    const simbolo = ['USD', 'US$', 'DOLARES', 'DÓLARES', 'DOLAR', 'DÓLAR'].includes(moneda) ? 'US$' : 'S/';
    return `${simbolo} ${this.fmt.number(valor, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  private cargarCuentasCliente(documento: string | null | undefined) {
    this.cuentasCliente.set([]);
    this.campoCuenta.set(null);
    this.campoProducto.set(null);
    this.campoMoneda.set(null);
    this.cuentaSeleccionada.set(null);
    this.cuentasMarcadas.set([]);
    this.borradores.set([]);
    this.grupoGestionUuid = null;
    this.deudaUnica.set(null);
    this.cargandoCuentas.set(false);
    this.datosBaseCliente = { ...this.rawClientData() };
    const tenantId = this.selectedTenantId;
    const portfolioId = this.selectedPortfolioId;
    const subPortfolioId = this.selectedSubPortfolioId;
    if (!documento || !tenantId || !portfolioId || !subPortfolioId) return;

    const consulta = ++this.consultaCuentas;
    this.cargandoCuentas.set(true);
    this.managementService.getCuentasCliente(tenantId, portfolioId, subPortfolioId, String(documento)).pipe(
      catchError(() => of(null))
    ).subscribe(respuesta => {
      // Si mientras tanto se abrió otro cliente, la respuesta es de ese otro
      if (consulta !== this.consultaCuentas) return;
      this.cargandoCuentas.set(false);
      if (!respuesta || subPortfolioId !== this.selectedSubPortfolioId) return;
      const filas = respuesta.cuentas || [];
      if (respuesta.campoCuenta && filas.length === 1) {
        const fila = filas[0];
        const cuenta = String(fila[respuesta.campoCuenta] ?? '');
        if (cuenta.trim()) {
          this.deudaUnica.set({
            cuenta,
            producto: respuesta.campoProducto ? String(fila[respuesta.campoProducto] ?? '') : '',
            moneda: respuesta.campoMoneda ? String(fila[respuesta.campoMoneda] ?? '').trim().toUpperCase() : ''
          });
        }
        return;
      }
      if (!respuesta.campoCuenta || filas.length < 2) return;
      this.campoCuenta.set(respuesta.campoCuenta);
      this.campoProducto.set(respuesta.campoProducto ?? null);
      this.campoMoneda.set(respuesta.campoMoneda ?? null);
      this.cuentasCliente.set(filas);
      this.grupoGestionUuid = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${documento}`;
      this.seleccionarCuenta(String(filas[0][respuesta.campoCuenta] ?? ''));
    });
  }

  /** Muestra la deuda: sus columnas reemplazan a las de la primera fila en montos, cronograma y moneda */
  private mostrarCuenta(cuenta: string) {
    const campoCuenta = this.campoCuenta();
    const fila = campoCuenta ? this.cuentasCliente().find(f => String(f[campoCuenta] ?? '') === cuenta) : null;
    if (!fila) return;
    // La cuota elegida para una cancelación pertenece a la deuda que estaba a la vista
    if (cuenta !== this.cuentaSeleccionada()) this.limpiarCuotaDeCancelacion();
    this.cuentaSeleccionada.set(cuenta);
    this.rawClientData.set({ ...this.datosBaseCliente, ...fila });
    const documento = this.customerData()?.numero_documento;
    if (documento) this.loadPromesaVencidaGracia(documento);
  }

  /** Elige una deuda: se muestra y queda como la única marcada para tipificar */
  seleccionarCuenta(cuenta: string) {
    this.mostrarCuenta(cuenta);
    if (!this.productosCliente().find(p => p.cuenta === cuenta)?.tipificada) {
      this.cuentasMarcadas.set([cuenta]);
    }
  }

  marcarCuenta(cuenta: string, marcada: boolean) {
    if (marcada && this.acuerdoElegido()) return;
    const actuales = this.cuentasMarcadas();
    const nuevas = marcada ? [...new Set([...actuales, cuenta])] : actuales.filter(c => c !== cuenta);
    if (!nuevas.length) return;
    this.cuentasMarcadas.set(nuevas);
    // La deuda a la vista es siempre una de las marcadas (de ella salen los montos del cronograma)
    if (marcada) this.mostrarCuenta(cuenta);
    else if (!nuevas.includes(this.cuentaSeleccionada() ?? '')) this.mostrarCuenta(nuevas[0]);
  }

  marcarTodas(marcar: boolean) {
    if (marcar && this.acuerdoElegido()) return;
    const pendientes = this.productosCliente().filter(p => !p.tipificada).map(p => p.cuenta);
    if (marcar) {
      this.cuentasMarcadas.set(pendientes);
    } else {
      const actual = this.cuentaSeleccionada();
      this.cuentasMarcadas.set(actual && pendientes.includes(actual) ? [actual] : pendientes.slice(0, 1));
    }
  }

  clasesProducto(p: { cuenta: string; tipificada: boolean }): string {
    if (p.tipificada) return 'border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300';
    return this.cuentasMarcadas().includes(p.cuenta)
      ? 'border-blue-400 bg-blue-50 text-blue-800 dark:border-blue-600 dark:bg-blue-950/30 dark:text-blue-200'
      : 'border-slate-300 bg-white text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200';
  }

  /** Promesa de pago, fraccionamiento o cancelación: van por una sola deuda */
  private esOpcionDeAcuerdo(opcion: any): boolean {
    const accion = this.apiSystemConfigService.accionBase(opcion?.idTipificacionBase);
    return accion === 'PROMESA' || accion === 'PAGO' || opcion?.allowsInstallmentSelection === true
      || String(opcion?.codigo || '').toUpperCase() === 'PP';
  }

  opcionSoloUnProducto(opcion: any): boolean {
    return this.mostrarProductosTipificacion() && this.cuentasMarcadas().length > 1 && this.esOpcionDeAcuerdo(opcion);
  }

  /** Hay un acuerdo elegido: se negocia un solo producto, el que está a la vista */
  acuerdoElegido = computed(() => {
    if (this.isCancellationTypification()) return true;
    if (this.dynamicFieldsSchema()?.fields?.some((f: any) => f.type === 'payment_schedule')) return true;
    const elegidas = this.selectedClassifications().filter(Boolean).map(String);
    return this.managementClassifications().some((c: any) => elegidas.includes(String(c.id)) && this.esOpcionDeAcuerdo(c));
  });

  /**
   * A qué deudas va el guardado. Sin varias deudas: un registro, con su deuda si la subcartera la
   * identifica. Sin contacto directo o con todas las deudas marcadas (y sin acuerdo): un registro sin
   * cuenta, que vale para todas. Si no, un registro por deuda marcada. null si así no se puede guardar.
   */
  private deudasDelGuardado(): { registros: ({ cuenta: string; producto: string; moneda: string } | null)[]; cuentas: string[] } | null {
    if (this.cargandoCuentas()) {
      alert('⚠️ Todavía se están cargando los productos del cliente. Vuelva a guardar en unos segundos.');
      return null;
    }
    if (!this.esMultiproducto()) return { registros: [this.deudaUnica()], cuentas: [] };
    const productos = this.productosCliente();
    if (!this.esContactoDirecto()) {
      if (this.borradores().length) {
        alert('⚠️ Hay productos con su tipificación lista de contacto efectivo. Vuelva a ese tipo de contacto para terminarlos, o use «Rehacer».');
        return null;
      }
      return { registros: [null], cuentas: productos.map(p => p.cuenta) };
    }
    const marcadas = productos.filter(p => !p.tipificada && this.cuentasMarcadas().includes(p.cuenta));
    if (!marcadas.length) {
      alert('⚠️ Marque el producto que está tipificando.');
      return null;
    }
    const esAcuerdo = this.isCancellationTypification()
      || !!this.dynamicFieldsSchema()?.fields?.some((f: any) => f.type === 'payment_schedule');
    if (esAcuerdo && (marcadas.length > 1 || marcadas[0].cuenta !== this.cuentaSeleccionada())) {
      alert('⚠️ La promesa de pago y el fraccionamiento van por un solo producto: deje marcado solo el que negoció.');
      return null;
    }
    const todas = !esAcuerdo && marcadas.length === productos.length;
    return {
      registros: todas ? [null] : marcadas.map(p => ({ cuenta: p.cuenta, producto: p.producto, moneda: p.moneda })),
      cuentas: marcadas.map(p => p.cuenta)
    };
  }

  private nombresDeCuentas(cuentas: string[]): string {
    return this.productosCliente().filter(p => cuentas.includes(p.cuenta)).map(p => p.producto).join(', ');
  }

  /** Lo que quedó listo para una deuda: «PROMESA DE PAGO · S/ 1,501.16 · 1 cuota» */
  resumenDeCuenta(cuenta: string): string {
    return this.borradores().find(b => b.cuentas.includes(cuenta))?.resumen ?? '';
  }

  /** Descarta lo listo de esa deuda (y de las que se tipificaron junto con ella) para tipificarla de nuevo */
  rehacerCuenta(cuenta: string) {
    this.borradores.update(lista => lista.filter(b => !b.cuentas.includes(cuenta)));
    this.seleccionarCuenta(cuenta);
  }

  /** En contacto directo con varias deudas, el botón guarda recién cuando la selección completa todas */
  textoBotonGuardar = computed(() => {
    if (!this.mostrarProductosTipificacion()) return 'Guardar Gestión';
    const pendientes = this.productosCliente().filter(p => !p.tipificada);
    const marcadas = pendientes.filter(p => this.cuentasMarcadas().includes(p.cuenta));
    if (marcadas.length < pendientes.length) return 'Listo, siguiente producto';
    const registros = this.borradores().reduce((n, b) => n + b.requests.length, 0)
      + (marcadas.length === this.productosCliente().length ? 1 : marcadas.length);
    return registros > 1 ? `Guardar Gestión (${registros} registros)` : 'Guardar Gestión';
  });

  /**
   * Deja lista la tipificación de las deudas marcadas. Si todavía quedan deudas sin tipificar, la ficha
   * pasa a la siguiente sin grabar nada; si era la última, graba todas las tipificaciones de la llamada.
   */
  private agregarBorrador(borrador: BorradorDeuda) {
    this.borradores.update(lista => [...lista, borrador]);
    const pendiente = this.productosCliente().find(p => !p.tipificada);
    if (pendiente) {
      this.saving.set(false);
      this.managementForm.observaciones = '';
      const nivel1 = this.selectedClassifications()[0];
      if (nivel1) this.onClassificationLevelChange(0, nivel1);
      this.seleccionarCuenta(pendiente.cuenta);
      return;
    }
    this.guardarBorradores();
  }

  private limpiarCuotaDeCancelacion() {
    this.selectedInstallmentForCancellation.set(null);
    this.montoPagoEditable.set(0);
    this.fechaPagoEditable.set('');
    this.uploadedComprobante.set(null);
  }

  /** Pago de la cuota elegida en una cancelación. null si no hay cuota o no se encuentra su promesa. */
  private pagoDeCancelacion() {
    const cuota = this.selectedInstallmentForCancellation();
    if (!this.isCancellationTypification() || !cuota?.id) return null;

    // Buscar también en todos los cronogramas porque las cuotas vencidas no siempre están activas.
    const schedule = [...this.activePaymentSchedules(), ...this.allPaymentSchedules()].find(s =>
      s.installments?.some((c: any) => c.id === cuota.id)
    );
    const grupoPromesaUuid = cuota.grupoPromesaUuid || schedule?.grupoPromesaUuid || cuota.scheduleId || schedule?.id;
    if (!grupoPromesaUuid) return null;

    return {
      grupoPromesaUuid,
      // Cuota elegida por el asesor: la distribución arranca en esta cuota y el excedente
      // se aplica hacia adelante, sin tocar las anteriores.
      cuotaId: Number(cuota.id),
      monto: this.montoPagoEditable() || cuota.monto,
      fechaPago: this.fechaPagoEditable() || new Date().toISOString().split('T')[0],
      banco: null,
      numeroOperacion: null,
      agenteId: this.authService.getCurrentUser()?.id || 1,
      metodoRegistro: 'MANUAL',
      observaciones: this.managementForm.observaciones || 'Pago registrado desde gestión',
      comprobanteUrl: null
    };
  }

  /**
   * Graba las tipificaciones listas una tras otra. Si una falla, las que ya se grabaron salen de la lista
   * y las demás quedan listas para volver a intentar. El pago de una cancelación va antes que su gestión:
   * si se rechaza, de esa deuda no queda nada grabado y se corrige con «Rehacer».
   */
  private async guardarBorradores() {
    const grabadas: { borrador: BorradorDeuda; respuestas: any[] }[] = [];
    for (const borrador of [...this.borradores()]) {
      try {
        if (borrador.pago && !borrador.pagoRegistrado) {
          const resultado = await firstValueFrom(this.http.post<any>(`${environment.apiUrl}/pagos/registrar`, borrador.pago));
          // El backend puede responder 200 con { success: false } al rechazar el pago
          if (resultado?.success === false) throw { status: 400, error: resultado };
          borrador.pagoRegistrado = true;
        }
        const respuestas: any[] = [];
        for (const request of borrador.requests) {
          respuestas.push(borrador.tipo === 'cronograma'
            ? await firstValueFrom(this.managementService.createPaymentSchedule(request))
            : await firstValueFrom(this.managementService.createManagement(request)));
        }
        grabadas.push({ borrador, respuestas });
        this.borradores.update(lista => lista.filter(b => b !== borrador));
      } catch (error: any) {
        console.error('Error guardando la tipificación de', borrador.cuentas, error);
        this.saving.set(false);
        const motivo = error?.error?.message || error?.error?.error || error?.error?.mensaje;
        const detalle = error?.status === 400 && motivo ? `\n\n${motivo}` : '';
        alert(`⚠️ No se pudo guardar la tipificación de ${borrador.resumenProductos}.${detalle}\n\n`
          + (borrador.pagoRegistrado ? 'El pago ya quedó registrado; falta solo la gestión. ' : '')
          + (grabadas.length ? `Ya se guardaron: ${grabadas.map(g => g.borrador.resumenProductos).join(', ')}. ` : '')
          + 'Lo que falta sigue listo: corrija con «Rehacer» o vuelva a guardar.');
        return;
      }
    }

    this.limpiarCuotaDeCancelacion();
    const primera = grabadas[0]?.respuestas[0];
    if (primera?.id && this.callStartTime && this.callActive()) {
      this.registerCallToBackend(primera.id);
    }
    const promesas = grabadas.filter(g => g.borrador.tipo === 'cronograma');
    if (promesas.some(g => g.respuestas[0]?.estadoPago === 'EN_EVALUACION')) {
      alert('✅ Promesa de pago creada.\n\n⚠️ Alguna promesa quedó pendiente de aprobación por supervisor debido a excepción en descuento.');
    }
    const [contacto, gestion] = grabadas[grabadas.length - 1]?.borrador.etiquetas ?? ['', '-'];
    const cartas = promesas
      .filter(g => g.borrador.generaCarta && g.respuestas[0]?.id && g.respuestas[0]?.estadoPago === 'PENDIENTE')
      .map(g => ({ id: g.respuestas[0].id as number, sufijo: g.borrador.cuentas[0] }));
    const siguienteCarta = (i: number) => {
      if (i >= cartas.length) {
        this.onSaveSuccess(contacto, gestion);
        return;
      }
      this.mostrarModalGenerarCarta(cartas[i].id, contacto, gestion, () => siguienteCarta(i + 1), cartas[i].sufijo);
    };
    siguienteCarta(0);
  }

  private camposDeuda(registro: { cuenta: string; producto: string; moneda: string } | null) {
    if (!this.esMultiproducto()) {
      return registro ? { cuenta: registro.cuenta, producto: registro.producto, moneda: registro.moneda } : {};
    }
    return {
      cuenta: registro?.cuenta ?? null,
      producto: registro?.producto ?? null,
      moneda: registro?.moneda ?? null,
      grupoGestionUuid: this.grupoGestionUuid
    };
  }

  /** Una fecha guardada como AAAA-MM-DD se muestra DD/MM/AAAA sin pasar por Date, que la correría un día. */
  private valorCampoCliente(valor: unknown, tipo: string): string {
    if (valor === null || valor === undefined || valor === '') return '-';
    const texto = String(valor);
    const fecha = tipo === 'FECHA' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(texto) : null;
    return fecha ? `${fecha[3]}/${fecha[2]}/${fecha[1]}` : texto;
  }


  // Enabled payment amount options (configured in maintenance)
  enabledPaymentOptions = signal<CampoOpcionDTO[]>([]);
  paymentScheduleFieldId = signal<number | null>(null);
  // Flag to indicate if payment options have been configured (even if all are disabled)
  hasPaymentOptionsConfig = signal<boolean>(false);

  // ==================== CALCULADORA DE OFERTA ====================
  calcDescuento = signal<number | null>(null);   // % de descuento (null = no activo)
  calcCampoSeleccionado = signal<string>('');     // campo base seleccionado (click en monto)
  calcCostoTransferencia = signal<number>(20);    // costo transferencia default S/ 20

  calcResultado = computed(() => {
    const campos = this.clientAmountFields();
    const campoSel = this.calcCampoSeleccionado();
    const descuento = this.calcDescuento();
    const costoTransf = this.calcCostoTransferencia();

    const campo = campos.find(c => c.field === campoSel) || campos[0];
    if (!campo || descuento === null) return null;

    const base = campo.value;
    // descuento = lo que se perdona, cliente paga el resto
    const pago = base * ((100 - descuento) / 100);
    const total = pago + costoTransf;
    return { base, pago, total, campoLabel: campo.label };
  });

  // ==================== CONTINUIDAD DE PROMESAS ====================
  // Flag para indicar si se seleccionó tipificación CONTINUIDAD
  esContinuidad = signal<boolean>(false);
  // Datos de continuidad obtenidos del backend
  continuidadData = signal<ContinuidadPromesaResponse | null>(null);
  // Flag de carga mientras se verifica continuidad
  isLoadingContinuidad = signal<boolean>(false);
  // Error de continuidad (cuando no aplica)
  continuidadError = signal<string | null>(null);

  // Computed: true si hay al menos una promesa con cuotas realmente pendientes (no solo vencidas)
  hasActivePromiseWithPending = computed(() => {
    const schedules = this.promesasActivasDeLaCuenta();
    return schedules && schedules.some((s: any) => s.cuotasPendientes > 0);
  });

  // Computed: true si alguna promesa activa tiene cuotas EN_EVALUACION
  hasEvaluacionPromise = computed(() => {
    const schedules = this.promesasActivasDeLaCuenta();
    return schedules && schedules.some((s: any) =>
      s.installments?.some((c: any) => c.status === 'EN_EVALUACION')
    );
  });

  isCancellationBlockedByEvaluacion = computed(() =>
    this.isCancellationTypification() && this.hasEvaluacionPromise()
  );

  // ==================== BLOQUEO PROMESA DE PAGO ACTIVA ====================
  // Flag para mostrar alerta de bloqueo cuando cliente tiene promesa activa
  showPromesaActivaBlocking = signal<boolean>(false);
  // Número de cuotas pendientes de la promesa activa
  promesaActivaPendingCount = signal<number>(0);

  // ==================== RENOVACIÓN DE CUOTA BALÓN (REQ-2026-0042) ====================
  // Acuerdo vigente que se reemplaza; null si la tipificación elegida no es una renovación
  renovacionBalon = signal<any>(null);
  /** Con qué se renueva una cuota balón: otra cuota balón o un fraccionamiento con o sin descuento. */
  private readonly RENUEVAN_BALON = ['IBK_CB', 'IBK_BM', 'IBK_BO'];

  esCuotaBalon(schedule: any): boolean {
    return schedule?.codigoTipificacion === 'IBK_CB';
  }

  /** La cuota balón vigente que reemplaza esa tipificación; null si alguna promesa pendiente la bloquea. */
  private balonARenovar(codigo: string | null | undefined): any {
    const pendientes = this.promesasActivasDeLaCuenta().filter((s: any) => s.cuotasPendientes > 0);
    const renovable = pendientes.length > 0 && this.RENUEVAN_BALON.includes((codigo ?? '').toUpperCase())
      && pendientes.every((s: any) => this.esCuotaBalon(s) && !this.hasScheduleEnEvaluacion(s));
    return renovable ? pendientes[0] : null;
  }

  // ==================== CARTA DE ACUERDO DESDE BANNER ====================
  // El botón Generar/Regenerar acuerdo solo se muestra si la subcartera tiene plantilla asignada
  cartaPlantillaDisponible = signal<boolean>(false);
  // Gestiones que ya tienen carta generada (define la etiqueta Generar vs Regenerar)
  cartasGeneradasGestionIds = signal<Set<number>>(new Set());
  // Gestión cuya carta se está generando (deshabilita el botón mientras descarga)
  generandoCartaGestionId = signal<number | null>(null);
  generandoConstanciaGestionId = signal<number | null>(null);
  codigoPlantillaSubcartera = signal<string | null>(null);

  // ==================== BLOQUEO PERIODO DE GRACIA (PROMESA VENCIDA DE OTRO ASESOR) ====================
  // Flag para mostrar la card de bloqueo cuando la última promesa del cliente está vencida
  // y todavía dentro del período de gracia de otro asesor
  showPromesaVencidaGraciaBlocking = signal<boolean>(false);

  // Computed: Opciones de monto para continuidad (solo saldo restante)
  continuityPaymentAmounts = computed<AmountOption[]>(() => {
    const data = this.continuidadData();
    if (!data || !data.aplica || !data.saldoRestante) {
      return [];
    }
    return [{
      label: 'Saldo Restante (Continuidad)',
      value: data.saldoRestante,
      field: 'saldo_continuidad',
      restriccionFecha: 'SIN_RESTRICCION',
      generaCartaAcuerdo: false,
      maxCuotas: 40
    }];
  });

  // Computed: Determina si se debe mostrar el formulario de campos dinámicos
  // No mostrar si es CONTINUIDAD pero no aplica (tiene error o no hay datos)
  // No mostrar si hay bloqueo de promesa activa
  shouldShowDynamicForm = computed<boolean>(() => {
    // Si hay bloqueo de promesa activa, NO mostrar formulario
    if (this.showPromesaActivaBlocking()) {
      return false;
    }

    // Si hay bloqueo por período de gracia de otro asesor, NO mostrar formulario
    if (this.showPromesaVencidaGraciaBlocking()) {
      return false;
    }

    const esCont = this.esContinuidad();
    const isLoadingCont = this.isLoadingContinuidad();
    const contData = this.continuidadData();

    // Si no es continuidad, mostrar normalmente
    if (!esCont) {
      return true;
    }

    // Si es continuidad y está cargando, no mostrar aún
    if (isLoadingCont) {
      return false;
    }

    // Si es continuidad, solo mostrar si aplica
    return contData?.aplica === true;
  });

  // Computed: Opciones de monto finales (usa continuidad si aplica, sino las normales)
  finalPaymentAmounts = computed<AmountOption[]>(() => {
    if (this.esContinuidad() && this.continuidadData()?.aplica) {
      return this.continuityPaymentAmounts();
    }
    return this.customerPaymentAmounts();
  });

  private callTimer?: number;
  private managementId?: string;
  private callStartTime?: string;
  // Fix temporal: margen de 100ms antes de desbloquear llamadas entrantes
  private desbloqueoTimeout?: number;

  // --- Bloqueo de salida durante una gestión con llamada en curso ---
  // Se levanta al guardar (onSaveSuccess) para habilitar la navegación
  // programática de salida. Muere con la instancia del componente.
  private salidaAutorizada = false;
  // Marcador explícito de "se colocó una llamada en esta gestión". Es FALSE al
  // entrar (incluida la entrada manual, que setea isTipifying sin llamada) y
  // solo se vuelve TRUE al iniciar una llamada (startCall / iniciarRellamada);
  // se resetea al guardar. No usamos isTipifying porque la carga manual lo
  // activa en la entrada sin que haya habido llamada.
  protected llamadaRealizada = signal(false);
  private isPageRefreshing = false;
  // Referencias estables para registrar/desregistrar en el lock service y el
  // listener de beforeunload (deben ser la MISMA referencia en add/remove).
  private boundLockCheck = () => this.hasGestionEnCurso() && !this.salidaAutorizada;
  private boundBeforeUnload = (e: BeforeUnloadEvent) => {
    this.isPageRefreshing = true;
    if (this.hasGestionEnCurso() && !this.salidaAutorizada) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  // Trampa de historial para el botón "Atrás" del navegador. El CanDeactivate
  // guard es asíncrono y en back rápido/múltiple el navegador procesa varios
  // popstate antes de que Angular cancele/restaure la URL, dejando escapar. Esta
  // trampa es SÍNCRONA: re-empuja el estado en cada popstate mientras hay
  // gestión con llamada sin guardar, sin ventana asíncrona que explotar.
  private historyTrapArmed = false;
  private boundPopState = () => {
    if (this.hasGestionEnCurso() && !this.salidaAutorizada) {
      history.pushState(null, '', location.href); // deshacer el back inmediatamente
      this.toast.warning('Debes guardar la gestión antes de salir');
    } else {
      this.historyTrapArmed = false; // sin bloqueo: permitir el back real
    }
  };

  private callStateSubscription?: Subscription;
  private incomingCallSubscription?: Subscription;
  private outgoingCallSubscription?: Subscription;
  private predictiveCallSubscription?: Subscription;
  private websocketConnectionSubscription?: Subscription;
  public callState: CallState = CallState.IDLE;
  public isMuted = signal(false);
  public isOnHold = signal(false);
  private incomingPhoneNumber: string | null = null;
  private outgoingPhoneNumber: string | null = null;

  constructor(
    private systemConfigService: SystemConfigService,
    private managementService: ManagementService,
    private paymentScheduleService: PaymentScheduleService,
    public themeService: ThemeService,
    private classificationService: TypificationService,
    private typificationV2Service: TypificationV2Service,
    private apiSystemConfigService: ApiSystemConfigService,
    private customerOutputConfigService: CustomerOutputConfigService,
    private customerService: CustomerService,
    private router: Router,
    private route: ActivatedRoute,
    private http: HttpClient,
    private sipService: SipService,
    private websocketService: WebsocketService,
    private agentService: AgentService,
    private agentStatusService: AgentStatusService,
    private authService: AuthService,
    private autorizacionService: AutorizacionService,
    private recordatoriosService: RecordatoriosService,
    private dialog: MatDialog,
    private comprobanteService: ComprobanteService,
    private cartaAcuerdoService: CartaAcuerdoService,
    private firstInstallmentConfigService: FirstInstallmentConfigService,
    private callService: CallService,
    private toast: ToastService,
    private gestionLock: GestionLockService,
    private fmt: FormatService
  ) {
    // Auto-selecciona en "Teléfono Contactado" el último número discado (discador o
    // rellamada). Como activeCallPhone se actualiza en cada llamada, si el asesor
    // rellama a otro número, la selección se actualiza sola (gana la última llamada).
    // Se acota a los teléfonos del cliente cargado para evitar cruces entre clientes;
    // el asesor puede sobreescribir manualmente después (el effect no re-dispara salvo
    // que haya una nueva llamada).
    effect(() => {
      const discado = this.activeCallPhone();
      if (!discado) return;
      const esDelCliente = this.telefonosMetodo().some(t => t.numero === discado);
      if (esDelCliente) {
        this.selectedManualPhone.set(discado);
      }
    }, { allowSignalWrites: true });
  }

  /**
   * Indica si hay una gestión "en curso": se colocó una llamada en esta gestión
   * (en curso o ya finalizada) y aún no se guarda. NO incluye isTipifying porque
   * la entrada manual lo activa sin que haya habido llamada (falso positivo de
   * bloqueo). `llamadaRealizada` cubre tanto llamadas normales (startCall) como
   * manuales/rellamada (iniciarRellamada).
   */
  hasGestionEnCurso(): boolean {
    return this.callActive() || this.rellamadaCallActive() || this.llamadaRealizada();
  }

  private markTipificationReleasePending(): void {
    const userId = this.authService.getCurrentUser()?.id;
    if (userId) {
      sessionStorage.setItem(`tipification-release-pending-${userId}`, 'true');
    }
  }

  private clearTipificationReleasePending(): void {
    const userId = this.authService.getCurrentUser()?.id;
    if (userId) {
      sessionStorage.removeItem(`tipification-release-pending-${userId}`);
    }
  }

  /**
   * El checkpoint de seguimiento, si hay uno recuperable. Lo deja /seguimiento en
   * sessionStorage antes de originar la llamada.
   *
   * Se exige la marca de tiempo y que sea reciente: una clave que quedara sin
   * limpiar no debe revivir un cliente viejo en una entrada manual a la ficha. Los
   * payloads sin tsLlamada (el del modal de recordatorios, que está muerto) no se
   * recuperan.
   */
  private recordatorioDeSeguimientoPendiente(): any | null {
    try {
      const raw = sessionStorage.getItem('recordatorioEnCurso');
      const ctx = raw ? JSON.parse(raw) : null;
      if (!ctx?.documentoCliente || !ctx?.idSubcartera || !ctx?.tsLlamada) return null;
      const antiguedad = Date.now() - Number(ctx.tsLlamada);
      if (!(antiguedad >= 0 && antiguedad < 2 * 60 * 60 * 1000)) return null;
      return ctx;
    } catch {
      return null;
    }
  }

  /**
   * Cierra el ítem del seguimiento que el asesor acaba de tipificar
   * (REQ-023, hallazgo 1.6).
   *
   * En modo MOTOR el asesor no pasa por /seguimiento al guardar —la llamada se la
   * conectó el minidiscador y al terminar vuelve al tablero—, así que nadie
   * llamaba a completar y el ítem se quedaba EN_LLAMADA hasta que lo soltara el
   * reaper de los 30 minutos, con el cliente bloqueado y sin poder recibir otra
   * llamada.
   *
   * Va CON el idItem: con intensidad 2 el asesor puede tener dos clientes en
   * llamada a la vez y "cierra el actual" cerraría una lotería.
   *
   * Si falla no se bloquea al asesor: la gestión ya está guardada, que es lo que
   * importa, y el reconciliador acabará soltando el ítem. Se avisa por el log.
   */
  private cerrarItemDeSeguimiento(ctx: any, resultado: string): void {
    const idAgente = this.authService.getCurrentUser()?.id;
    if (!idAgente) return;

    this.recordatoriosService.completarActual(
      idAgente,
      resultado || 'CONTESTADO',
      ctx.callUuid,
      undefined,
      ctx.idItem
    ).subscribe({
      next: () => {
        console.log('🔔 [SEGUIMIENTO] Ítem', ctx.idItem, 'cerrado como', resultado);
        sessionStorage.removeItem('recordatorioEnCurso');
        sessionStorage.removeItem('seguimientoResultado');
      },
      error: err => {
        console.error('🔔 [SEGUIMIENTO] No se pudo cerrar el ítem', ctx.idItem, err);
      }
    });
  }

  /**
   * Dos telefonos son el mismo numero.
   *
   * Se comparan los ultimos 9 digitos porque el checkpoint guarda el numero como
   * esta en la base y la llamada llega con el prefijo del gateway delante.
   */
  private mismoTelefono(a: string | null | undefined, b: string | null | undefined): boolean {
    const limpio = (x: string | null | undefined) => (x || '').replace(/\D/g, '');
    const x = limpio(a), y = limpio(b);
    if (!x || !y) return false;
    const corte = Math.min(9, x.length, y.length);
    return x.slice(-corte) === y.slice(-corte);
  }

  /**
   * Recarga la ficha del cliente de seguimiento y vuelve a armar el bloqueo de
   * salida. Es el mismo camino que autoLoadCustomerByPhone usa cuando la llamada
   * conecta, pero disparado por la recarga y no por el evento SIP, que ya paso.
   *
   * (HALLAZGO 6.7: este comentario estaba pegado al metodo de al lado, asi que
   * mismoTelefono aparecia documentado como si recargara fichas.)
   */
  private recuperarFichaDeSeguimiento(): void {
    const ctx = this.recordatorioDeSeguimientoPendiente();
    if (!ctx) return;
    console.log('♻️ [SEGUIMIENTO] Recuperando ficha tras recarga:', ctx.documentoCliente);
    this.isTipifying.set(true);
    // La llamada se hizo antes del F5: sin esto hasGestionEnCurso() es false, no
    // aparece el aviso al salir y la ficha se puede abandonar sin guardar.
    this.llamadaRealizada.set(true);
    this.sipService.blockIncomingCallsMode(true);
    this.loadCustomerFromRecordatorio(ctx);
  }

  /**
   * El contexto predictivo es un checkpoint de la gestión pendiente: sobrevive a
   * una recarga para poder consultar la ficha por UUID, incluso tras el hangup.
   */
  private hasRecoverablePredictiveContext(): boolean {
    try {
      const rawContext = sessionStorage.getItem('predictive_call_data');
      const context = rawContext ? JSON.parse(rawContext) : null;
      return !!context?.callUuid
        && context.agentId === this.authService.getCurrentUser()?.id;
    } catch {
      return false;
    }
  }

  /** CanDeactivate: solo se permite salir si no hay gestión con llamada pendiente. */
  puedeSalir(_nextUrl: string): boolean {
    return this.salidaAutorizada || !this.hasGestionEnCurso();
  }

  /**
   * Arma la trampa de historial empujando un estado centinela (mismo URL) la
   * primera vez que se coloca una llamada. A partir de ahí, cada "Atrás" del
   * navegador pop-ea este centinela y el listener de popstate lo vuelve a
   * empujar, neutralizando el botón Atrás mientras la gestión esté bloqueada.
   */
  private armHistoryTrap(): void {
    if (!this.historyTrapArmed) {
      history.pushState(null, '', location.href);
      this.historyTrapArmed = true;
    }
  }

  private setActiveCallContext(context: ActiveCallContext): void {
    this.activeCallContext.set(context);
  }

  /**
   * Toma la cartera y subcartera del cliente de la llamada. Tipificaciones, opciones y cabeceras de montos
   * y tope de primera cuota se configuran por subcartera, y la del login es una sola aunque el asesor
   * tenga roles en varias.
   */
  private aplicarContextoDelCliente(clienteDetalle: any): void {
    const tenantId = clienteDetalle?.idInquilino;
    const portfolioId = clienteDetalle?.idCartera;
    const subPortfolioId = clienteDetalle?.idSubcartera;
    if (!tenantId || !portfolioId || !subPortfolioId) return;
    if (this.selectedTenantId === tenantId && this.selectedPortfolioId === portfolioId
        && this.selectedSubPortfolioId === subPortfolioId) return;

    this.selectedTenantId = tenantId;
    this.selectedPortfolioId = portfolioId;
    this.selectedSubPortfolioId = subPortfolioId;
    this.reloadTypifications();
    this.loadCustomerOutputConfig();
    this.loadFirstInstallmentConfig();
  }

  private setPredictiveCallContext(data: any): void {
    this.fichaDelDiscador.set(true);
    this.setActiveCallContext({
      llamadaId: data.llamadaId ?? null,
      uuid: data.callUuid ?? null,
      telefono: data.anexoDestino || data.phoneNumber || '',
      clienteId: null,
      contactoId: data.contactId ?? null
    });
  }

  private applyPredictiveCallContext(data: any): void {
    if (!data.callUuid || !data.agentId) {
      console.warn('⚠️ [PREDICTIVE] Evento sin callUuid o agentId');
      return;
    }

    const currentUuid = this.activeCallContext().uuid;
    if (currentUuid && currentUuid !== data.callUuid) {
      console.warn('🚫 [PREDICTIVE] Evento descartado: pertenece a otra llamada activa');
      return;
    }

    this.setPredictiveCallContext(data);
    this.loadPredictiveCustomer(data.callUuid, data.agentId);
  }

  private setNonPredictiveCallContext(phoneNumber: string): void {
    this.setActiveCallContext({ ...EMPTY_CALL_CONTEXT, telefono: phoneNumber });
  }

  private assignCallClient(customerId: number, expectedCallId?: number | null): void {
    this.activeCallContext.update(context => {
      if (expectedCallId != null && context.llamadaId !== expectedCallId) {
        return context;
      }
      if (expectedCallId == null && context.llamadaId !== null) {
        return context;
      }
      return { ...context, clienteId: customerId };
    });
  }

  ngOnInit() {
    this.loadTenants();
    this.loadManagementHistory();

    // Bloqueo de salida: si se hizo una llamada, la única vía de salida es
    // Guardar Gestión. Cubre el botón de logout (vía el service) y el
    // refresh/cierre de pestaña (vía beforeunload). El sidebar y el back se
    // cubren con el CanDeactivate guard de la ruta.
    this.gestionLock.register(this.boundLockCheck);
    window.addEventListener('beforeunload', this.boundBeforeUnload);
    window.addEventListener('popstate', this.boundPopState);

    this.predictiveCallSubscription = this.websocketService.subscribe('/user/queue/messages').subscribe((message: any) => {
      if (message.type === 'PREDICTIVE_CALL_CONNECTED' && message.payload) {
        this.applyPredictiveCallContext(message.payload);
      }
    });
    this.websocketConnectionSubscription = this.websocketService.connectionStatus$.subscribe(connected => {
      const context = this.activeCallContext();
      const agentId = this.authService.getCurrentUser()?.id;
      if (connected && context.uuid && agentId && !this.customerData()?.id) {
        this.loadPredictiveCustomer(context.uuid, agentId);
      }
    });

    // Verificar estado inicial de la llamada
    const initialCallState = this.sipService.getCallState();
    console.log('📞 [CollectionManagement] Estado inicial de llamada:', initialCallState);

    if (initialCallState === CallState.ACTIVE && !this.callActive()) {
      console.log('⏱️ Llamada ya está activa, iniciando timer automáticamente...');
      this.callActive.set(true);
      this.startCall(); // Iniciar timer automáticamente
      this.playCallAlertBeep(); // Beep de alerta al agente
    } else if ((initialCallState === CallState.IDLE || initialCallState === CallState.ENDED) && this.hasRecoverablePredictiveContext()) {
      // Tras recargar una tipificación, SIP ya está IDLE pero la ficha sigue pendiente.
      this.isTipifying.set(true);
      this.sipService.blockIncomingCallsMode(true);
    } else if ((initialCallState === CallState.IDLE || initialCallState === CallState.ENDED)
               && this.recordatorioDeSeguimientoPendiente()) {
      // Lo mismo que el checkpoint predictivo, pero para seguimiento: tras un F5 la
      // llamada ya colgó y SIP está IDLE, mientras la ficha sigue pendiente de
      // tipificar. Sin esto la pantalla quedaba vacía y, como llamadaRealizada se
      // perdía con la recarga, el asesor salía sin aviso y el cliente se cerraba sin
      // gestión.
      this.recuperarFichaDeSeguimiento();
    }

    // Suscribirse a cambios de estado de llamada
    this.callStateSubscription = this.sipService.onCallStatus.subscribe((state: CallState) => {
      console.log('📞 [CollectionManagement] Estado de llamada:', state);
      this.callState = state;

      // Guard: si es rellamada, manejar aislado sin tocar estado principal
      if (this.isRellamada()) {
        if (state === CallState.CONNECTING || state === CallState.RINGING || state === CallState.ACTIVE) {
          this.rellamadaCallActive.set(true);
          console.log(`📞 [Rellamada] ${state === CallState.ACTIVE ? 'Conectada' : 'Timbrando...'}`);
        }

        // El estado NO se marca desde aca: ACTIVE es la pata del asesor, que contesta
        // apenas FreeSWITCH origina, con el cliente todavia timbrando. EN_LLAMADA y
        // TIPIFICANDO los marca el backend en CHANNEL_BRIDGE y CHANNEL_HANGUP.
        
        // Cuando la llamada de rellamada termina o se cuelga, resetear estado de rellamada
        if((state === CallState.ENDED || state === CallState.IDLE) && this.rellamadaCallActive()) {
          console.log('🚫 [Rellamada] Llamada de rellamada terminó, reseteando estado');
          this.resetRellamadaState();
        }
        else if((state === CallState.ENDED || state === CallState.IDLE) && !this.rellamadaCallActive()) {
          console.log('🚫 [Rellamada] Llamada de rellamada falló, reseteando estado');
          this.resetRellamadaState();
        }
        return; // No ejecutar lógica normal
      }

      // Cuando la llamada se activa: timer y beep. El estado NO se marca aca.
      //
      // ACTIVE es el 200 OK de la pata del ASESOR. En una manual el originate llama
      // primero al asesor y recien despues al cliente, asi que marcar aca ponia
      // EN_LLAMADA mientras el cliente todavia timbraba (y hasta cuando no contestaba
      // nunca). Ahora lo marca el backend en CHANNEL_BRIDGE, que es la contestada real.
      if (state === CallState.ACTIVE && !this.callActive()) {
        this.callActive.set(true);
        // El cliente de una predictiva se asigna al cargar su contexto confirmado,
        // nunca a partir de la ficha que estuviera visible al recibir ACTIVE.
        this.startCall(); // Iniciar timer
        this.playCallAlertBeep(); // Beep de alerta al agente
      }

      // Cuando la llamada termina, SIEMPRE cambiar estado a TIPIFICANDO
      // El agente debe quedarse en la pantalla para completar la tipificación
      if ((state === CallState.ENDED || state === CallState.IDLE) && this.callActive()) {
        this.callActive.set(false);
        // Resetear hold si estaba activo
        this.isOnHold.set(false);
        this.isMuted.set(false);

        // INMEDIATAMENTE bloquear llamadas entrantes ANTES de cambiar estado en backend
        // Esto previene la race condition con el auto-dialer
        this.isTipifying.set(true);
        this.markTipificationReleasePending();
        this.sipService.blockIncomingCallsMode(true);
        console.log('🚫 Bloqueando llamadas entrantes - agente en tipificación');

        // Obtener la duración de la llamada antes de detener el timer
        const finalDuration = this.callDuration();

        // Detener timer
        if (this.callTimer) {
          clearInterval(this.callTimer);
          this.callTimer = undefined;
        }

        // SIEMPRE cambiar a TIPIFICANDO cuando termina una llamada
        // El agente debe completar el formulario antes de volver a DISPONIBLE
        console.log(`📝 Llamada terminada (${finalDuration}s), cambiando a TIPIFICANDO`);
        const currentUser = this.authService.getCurrentUser();
        if (currentUser?.id) {
          this.agentService.changeAgentStatus(currentUser.id, { estado: AgentState.TIPIFICANDO }).subscribe({
            next: () => console.log('✅ Estado cambiado a TIPIFICANDO - agente debe completar formulario'),
            error: (err: any) => console.error('❌ Error cambiando estado:', err)
          });
        }
      }
    });

    // Suscribirse a llamadas entrantes para cargar automáticamente el cliente
    this.incomingCallSubscription = this.sipService.onIncomingCall.subscribe((callInfo: { from: string }) => {
      console.log('📲 [CollectionManagement] Llamada entrante de:', callInfo.from);

      // Guard: no recargar datos si está tipificando o en rellamada
      if (this.isTipifying() || this.isRellamada() || this.rellamadaCallActive()) {
        console.warn('🚫 [CollectionManagement] Ignorando llamada entrante - tipificando/rellamada activa');
        return;
      }

      this.incomingPhoneNumber = callInfo.from;

      // Guardar el número y buscar cliente
      if (callInfo.from) {
        this.setNonPredictiveCallContext(callInfo.from);
        this.autoLoadCustomerByPhone(callInfo.from);
      }
    });

    // Suscribirse a llamadas SALIENTES (desde /dialer manual) para cargar automáticamente el cliente
    this.outgoingCallSubscription = this.sipService.onOutgoingCall.subscribe((callInfo: { to: string }) => {
      console.log('📤 [CollectionManagement] Llamada saliente a:', callInfo.to);
      // Si es rellamada, no recargar datos del cliente
      if (this.isRellamada()) return;
      this.outgoingPhoneNumber = callInfo.to;

      // Guardar el número marcado y buscar cliente
      if (callInfo.to) {
        this.setNonPredictiveCallContext(callInfo.to);
        this.autoLoadCustomerByPhone(callInfo.to);
      }
    });

    // Verificar si hay una llamada saliente en curso (navegación desde /dialer)
    // El evento onOutgoingCall ya se emitió antes de navegar aquí, así que leemos el número guardado
    const pendingOutgoingNumber = this.sipService.getCurrentOutgoingNumber();
    if (pendingOutgoingNumber && !this.customerData()?.id) {
      console.log('📤 [CollectionManagement] Llamada saliente pendiente detectada:', pendingOutgoingNumber);
      this.outgoingPhoneNumber = pendingOutgoingNumber;
      this.setNonPredictiveCallContext(pendingOutgoingNumber);
      this.autoLoadCustomerByPhone(pendingOutgoingNumber);
    }
    // Siempre limpiar para evitar que quede stale (rellamada anterior, etc.)
    this.sipService.clearCurrentOutgoingNumber();


    // Verificar si viene desde gestión manual con parámetros de cliente
    this.route.queryParams.subscribe(params => {
      if (params['source'] === 'manual' && params['documento']) {
        this.isManualSource.set(true);
        console.log('📋 [MANUAL] Cargando cliente desde gestión manual:', params);
        this.loadCustomerByDocumentoFromManual(
          params['documento'],
          Number(params['tenantId']),
          Number(params['portfolioId']),
          Number(params['subPortfolioId'])
        );
      }
    });

    // [DESACTIVADO] Suscribirse a respuestas de autorización en tiempo real
    // Las excepciones ahora se guardan con estado EN_EVALUACION y se aprueban después
    // this.autorizacionService.respuesta$.subscribe(solicitud => {
    //   if (solicitud && this.waitingForAuthorization()) {
    //     this.handleAuthorizationResponse(solicitud);
    //   }
    // });

    // Iniciar polling del estado del agente para el indicador de umbral de tiempo
    const currentUser = this.authService.getCurrentUser();
    if (currentUser?.id) {
      this.agentStatusSubscription = this.agentStatusService.startStatusPolling(currentUser.id).subscribe({
        next: (response) => {
          // Actualizar indicadores de umbral de tiempo
          if (response.colorIndicador) {
            this.colorIndicador.set(response.colorIndicador);
          }
          this.excedeTiempoMaximo.set(response.excedeTiempoMaximo || false);
          this.estadoBackend.set(response.estadoActual ?? null);
        },
        error: (err) => console.error('❌ Error polling estado del agente:', err)
      });

      // El polling corre cada 30s, demasiado para un cartel que el asesor mira mientras
      // suena el telefono. El push llega en cuanto el backend mueve el estado.
      this.estadoBackendSubscription = this.agentStatusService
        .subscribeToStatusUpdates(currentUser.id)
        .subscribe({
          next: (data: any) => this.estadoBackend.set(data?.estadoActual ?? null),
          error: (err: any) => console.error('❌ Error en push de estado del agente:', err)
        });
    }
  }

  /**
   * Busca y carga automáticamente un cliente por su número de teléfono
   * Se llama cuando llega una llamada entrante
   * Busca en todos los tenants/carteras/subcarteras
   *
   * PRIORIDAD: Si hay un recordatorio en curso, usa esos datos primero
   */
  private autoLoadCustomerByPhone(phoneNumber: string, onNotFound?: () => void, expectedCallId?: number | null) {
    this.isLoadingCustomer.set(true);
    console.log('🔍 [AUTO-LOAD] Buscando cliente por teléfono:', phoneNumber);

    // PRIORIDAD 1: el cliente del seguimiento, si el checkpoint es de ESTA llamada.
    //
    // HALLAZGO #22: antes se creia cualquier recordatorioEnCurso que hubiera en
    // sessionStorage, sin mirar la antiguedad ni a quien se esta llamando. Una clave
    // que quedo sin limpiar hacia que la SIGUIENTE ficha -una manual, o una
    // predictiva- abriera al cliente del seguimiento anterior: el asesor tipificaba
    // a un cliente con el que no habia hablado.
    //
    // recordatorioDeSeguimientoPendiente ya exige documento, subcartera y una marca
    // de tiempo de menos de 2 horas. Aqui se suma lo que falta: que el telefono del
    // checkpoint sea el que esta sonando.
    const ctxSeguimiento = this.recordatorioDeSeguimientoPendiente();
    if (ctxSeguimiento) {
      if (this.mismoTelefono(ctxSeguimiento.telefono, phoneNumber)) {
        console.log('✅ [AUTO-LOAD] Usando datos del recordatorio en curso');
        this.loadCustomerFromRecordatorio(ctxSeguimiento);
        return;
      }
      console.warn('⚠️ [AUTO-LOAD] Hay un recordatorio en curso de otro telefono '
        + '(checkpoint vs llamada): se ignora y se busca por el numero real.');
    }

    // PRIORIDAD 2: Buscar por teléfono en todos los tenants
    this.customerService.searchCustomersAcrossAllTenants('telefono', phoneNumber).subscribe({
      next: (customers) => {
        if (expectedCallId != null && this.activeCallId() !== expectedCallId) {
          console.warn('🚫 [AUTO-LOAD] Respuesta descartada: corresponde a una llamada predictiva anterior');
          return;
        }
        if (customers && customers.length > 0) {
          console.log('✅ [AUTO-LOAD] Cliente encontrado:', customers[0]);
          this.loadCustomerFromResource(customers[0], expectedCallId);
        } else {
          console.warn('⚠️ [AUTO-LOAD] No se encontró cliente con teléfono:', phoneNumber);
          // [FIX] Si no matchea por teléfono, caer al endpoint confiable por contactId.
          // Solo el flujo predictivo pasa onNotFound; los demás (entrante/saliente/manual) quedan igual.
          if (onNotFound) onNotFound();
        }
      },
      error: (error) => {
        console.error('❌ [AUTO-LOAD] Error buscando cliente:', error);
        if (onNotFound) onNotFound();
      }
    });
  }

  /**
   * Carga los datos del cliente desde un recordatorio en curso
   * Busca por documento usando el endpoint global
   */
  private loadCustomerFromRecordatorio(recordatorio: any) {
    console.log('🔍 [RECORDATORIO] Cargando cliente desde recordatorio:', recordatorio);

    // Buscar cliente por documento usando endpoint global
    this.http.get<any>(`${environment.apiUrl}/client-search/global`, {
      params: {
        documento: recordatorio.documentoCliente
      }
    }).subscribe({
      next: (clientData) => {
        if (clientData) {
          console.log('✅ [RECORDATORIO] Cliente encontrado:', clientData);
          // Establecer contexto de subcartera desde la respuesta
          if (clientData.subPortfolioId) {
            this.selectedSubPortfolioId = clientData.subPortfolioId;
          } else if (recordatorio.idSubcartera) {
            this.selectedSubPortfolioId = recordatorio.idSubcartera;
          }
          if (clientData.portfolioId) {
            this.selectedPortfolioId = clientData.portfolioId;
          }
          if (clientData.tenantId) {
            this.selectedTenantId = clientData.tenantId;
          }
          this.reloadTypifications();
          this.loadCustomerOutputConfig();
          this.loadFirstInstallmentConfig();
          // Cargar datos del cliente (clientData.clientData tiene los datos dinámicos del ini_*)
          this.loadCustomerFromDynamicTable(clientData.clientData || clientData);
        } else {
          console.warn('⚠️ [RECORDATORIO] Cliente no encontrado, usando datos básicos');
          this.loadCustomerBasicFromRecordatorio(recordatorio);
        }
      },
      error: (error) => {
        console.error('❌ [RECORDATORIO] Error buscando cliente:', error);
        // Fallback: cargar datos básicos del recordatorio
        this.loadCustomerBasicFromRecordatorio(recordatorio);
      }
    });
  }

  /**
   * Carga datos básicos del cliente desde el recordatorio (fallback)
   * Solo se usa si no se encuentra el cliente en la base de datos
   */
  private loadCustomerBasicFromRecordatorio(recordatorio: any) {
    console.log('📋 [RECORDATORIO] Cargando datos básicos del recordatorio');
    this.customerData.set({
      id: recordatorio.idCliente || 0,
      id_cliente: recordatorio.documentoCliente || '',
      nombre_completo: recordatorio.nombreCliente || 'Cliente Recordatorio',
      tipo_documento: 'DNI',
      numero_documento: recordatorio.documentoCliente || '',
      fecha_nacimiento: '',
      edad: 0,
      contacto: {
        telefono_principal: recordatorio.telefono || '',
        telefono_alternativo: '',
        telefono_trabajo: '',
        email: '',
        direccion: ''
      },
      cuenta: {
        numero_cuenta: '',
        tipo_producto: '',
        fecha_desembolso: '',
        monto_original: recordatorio.monto || 0,
        plazo_meses: recordatorio.totalCuotas || 0,
        tasa_interes: 0
      },
      deuda: {
        saldo_capital: recordatorio.monto || 0,
        intereses_vencidos: 0,
        mora_acumulada: 0,
        gastos_cobranza: 0,
        saldo_total: recordatorio.monto || 0,
        dias_mora: 0,
        fecha_ultimo_pago: '',
        monto_ultimo_pago: 0
      }
    });
    this.syncEmailsMetodoFromCurrentData();
  }

  /**
   * Carga un cliente por documento desde la gestión manual
   * Busca en la tabla dinámica ini_ de la subcartera especificada
   */
  private loadCustomerByDocumentoFromManual(
    documento: string,
    tenantId: number,
    portfolioId: number,
    subPortfolioId: number
  ) {
    console.log('🔍 [MANUAL] Buscando cliente por documento:', documento);
    this.isLoadingCustomer.set(true);
    // La abrio el asesor: lo que marque aca es manual, aunque haya quedado contexto de
    // una llamada del discador anterior sin guardar.
    this.fichaDelDiscador.set(false);
    this.dialerContactId.set(null);

    // Establecer el contexto de tenant/portfolio/subportfolio para las tipificaciones
    this.selectedTenantId = tenantId;
    this.selectedPortfolioId = portfolioId;
    this.selectedSubPortfolioId = subPortfolioId;

    // Cargar configs en paralelo (no bloquean la búsqueda del cliente)
    this.reloadTypifications();
    this.loadCustomerOutputConfig();
    this.loadFirstInstallmentConfig();

    // Buscar cliente en la tabla dinámica
    this.http.get<any>(`${environment.apiUrl}/client-search/find`, {
      params: {
        tenantId: tenantId.toString(),
        portfolioId: portfolioId.toString(),
        subPortfolioId: subPortfolioId.toString(),
        documento: documento
      }
    }).pipe(
      catchError((error) => {
        console.error('❌ [MANUAL] Error buscando cliente:', error);
        return of(null);
      })
    ).subscribe({
      next: (clientData) => {
        if (clientData) {
          console.log('✅ [MANUAL] Cliente encontrado:', clientData);
          this.loadCustomerFromDynamicTable(clientData);

          // Cambiar estado a TIPIFICANDO al entrar desde gestión manual
          const currentUser = this.authService.getCurrentUser();
          if (currentUser?.id) {
            this.agentService.changeAgentStatus(currentUser.id, { estado: AgentState.TIPIFICANDO }).subscribe({
              next: () => console.log('✅ [MANUAL] Estado cambiado a TIPIFICANDO'),
              error: (err: any) => console.error('❌ [MANUAL] Error cambiando estado:', err)
            });
          }
          this.isTipifying.set(true);
          this.markTipificationReleasePending();
        } else {
          console.warn('⚠️ [MANUAL] Cliente no encontrado');
          this.isLoadingCustomer.set(false);
        }
      }
    });
  }

  /**
   * Carga los datos de un cliente desde la tabla dinámica ini_
   * @param client Datos del cliente desde la tabla dinámica
   * IMPORTANTE: Siempre usa client.id (ini_*.id) para consistencia entre flujos
   */
  private loadCustomerFromDynamicTable(client: any) {
    // Guardar los datos raw del cliente para detectar columnas numéricas dinámicamente
    this.rawClientData.set(client);
    console.log('[CUSTOMER] Raw client data from ini_* table:', client);

    // Capturar jerarquía (inquilino/cartera/subcartera) si viene en la respuesta
    this.clientHierarchy.set(
      (client?.nombreInquilino || client?.nombreCartera || client?.nombreSubcartera)
        ? {
            inquilino: client.nombreInquilino || '',
            cartera: client.nombreCartera || '',
            subcartera: client.nombreSubcartera || ''
          }
        : null
    );

    // Cargar cabeceras de montos para esta subcartera
    this.loadMontoCabeceras();
    this.cargarCuentasCliente(client.documento);

    // SIEMPRE usar client.id (ini_*.id) - es consistente entre llamada activa y gestión manual
    const customerId = client.id || 0;
    console.log('[CUSTOMER] Using ini_*.id as customerId:', customerId);

    // Mapear los datos de la tabla dinámica al formato de CustomerData
    this.customerData.set({
      id: customerId,
      id_cliente: client.documento,
      nombre_completo: client.nombre_completo || client.nombre || client.nombres + ' ' + (client.apellidos || ''),
      tipo_documento: 'DNI',
      numero_documento: client.documento,
      fecha_nacimiento: client.fecha_nacimiento || '',
      edad: client.edad || 0,
      contacto: {
        telefono_principal: client.telefono_celular || client.telefono_principal || client.telefono || client.telefono_1 || '',
        telefono_alternativo: client.telefono_domicilio || client.telefono_secundario || client.telefono_2 || '',
        telefono_trabajo: client.telefono_laboral || client.telefono_trabajo || client.telefono_3 || '',
        email: client.email || '',
        direccion: client.direccion || ''
      },
      cuenta: {
        numero_cuenta: client.cuenta || '',
        tipo_producto: client.producto || 'PRÉSTAMO',
        fecha_desembolso: '',
        monto_original: client.monto_original || 0,
        plazo_meses: 0,
        tasa_interes: 0
      },
      deuda: {
        saldo_capital: client.deuda_capital || 0,
        intereses_vencidos: 0,
        mora_acumulada: client.deuda_mora || 0,
        gastos_cobranza: 0,
        saldo_total: (client.deuda_capital || 0) + (client.deuda_mora || 0),
        dias_mora: client.dias_mora || 0,
        fecha_ultimo_pago: '',
        monto_ultimo_pago: 0
      }
    });
    this.syncEmailsMetodoFromCurrentData();

    // Cargar historial de gestiones
    this.loadManagementHistory();

    // Cargar promesas de pago activas usando el customerId correcto
    if (customerId) {
      this.loadActivePaymentSchedules(customerId);
    }

    // Cargar teléfonos desde metodos_contacto
    const doc = client.documento || '';
    if (doc) {
      this.loadTelefonosMetodo(doc);
    }

    this.isLoadingCustomer.set(false);
    console.log('✅ Cliente cargado exitosamente, customerId:', customerId);
  }

  /**
   * Carga las cabeceras de montos desde configuracion_cabeceras para mostrar nombres visuales
   */
  private loadMontoCabeceras() {
    if (!this.selectedSubPortfolioId) {
      console.warn('[CABECERAS] No hay subcartera seleccionada');
      return;
    }

    console.log('[CABECERAS] Cargando cabeceras de montos para subcartera:', this.selectedSubPortfolioId);

    const subcartera = this.selectedSubPortfolioId;
    this.managementService.getMontoCabeceras(subcartera).pipe(
      catchError(error => {
        console.error('[CABECERAS] Error cargando cabeceras:', error);
        return of([]);
      })
    ).subscribe(cabeceras => {
      // Si la subcartera cambió mientras tanto, la respuesta es de otro cliente
      if (subcartera !== this.selectedSubPortfolioId) return;
      console.log('[CABECERAS] Cabeceras cargadas:', cabeceras);
      this.montoCabeceras.set(cabeceras.map(c => ({
        codigo: c.codigo,
        nombre: c.nombre,
        tipoDato: c.tipoDato,
        tipoSql: c.tipoSql,
        esVisibleMonto: c.esVisibleMonto,
        ordenMonto: c.ordenMonto,
        formatoVisualizacion: c.formatoVisualizacion,
        esVisibleCliente: c.esVisibleCliente,
        ordenCliente: c.ordenCliente
      })));
    });
  }

  // Variable para almacenar el subPortfolioId seleccionado
  selectedSubPortfolioId?: number;

  // Configuración de días máximos para primera cuota (por subcartera)
  firstInstallmentMaxDays = signal<number | null>(null);

  loadTenants() {
    const currentUser = this.authService.getCurrentUser();
    console.log('[V2] Usuario actual:', currentUser);

    // Desde gestión manual el contexto es el del cliente y lo fija loadCustomerByDocumentoFromManual.
    // Fijar también el del usuario pediría a la vez dos árboles de tipificaciones (y dos topes de
    // primera cuota) y quedaría el que respondiera último.
    const params = this.route.snapshot.queryParams;
    if (params['source'] === 'manual' && params['documento']) {
      return;
    }

    if (currentUser?.tenantId && currentUser?.portfolioId && currentUser?.subPortfolioId) {
      this.selectedTenantId = currentUser.tenantId;
      this.selectedPortfolioId = currentUser.portfolioId;
      this.selectedSubPortfolioId = currentUser.subPortfolioId;
      console.log(`[V2] Usando asignación del usuario: tenant=${this.selectedTenantId}, portfolio=${this.selectedPortfolioId}, subPortfolio=${this.selectedSubPortfolioId}`);

      // Cargar datos SIN llamar a onTenantChange (que resetea portfolioId)
      this.reloadTypifications();
      this.loadCustomerOutputConfig();
      this.loadFirstInstallmentConfig(); // Cargar config de primera cuota

      if (params['source'] !== 'manual') {
        this.loadFirstCustomer();
      }
    } else {
      console.error('[V2] Usuario no tiene asignación completa de tenant/portfolio/subportfolio');
      console.error('[V2] Valores recibidos:', {
        tenantId: currentUser?.tenantId,
        portfolioId: currentUser?.portfolioId,
        subPortfolioId: currentUser?.subPortfolioId
      });
    }
  }

  onTenantChange() {
    this.selectedPortfolioId = undefined;
    this.portfolios = [];

    if (this.selectedTenantId) {
      this.loadPortfolios();
      this.reloadTypifications();
      this.loadCustomerOutputConfig();
      this.loadFirstCustomer(); // Cargar el primer cliente del tenant
    }
  }

  loadPortfolios() {
    if (!this.selectedTenantId) return;

    this.classificationService.getPortfoliosByTenant(this.selectedTenantId).subscribe({
      next: (data) => {
        this.portfolios = data;
      },
      error: (error) => {
        console.error('Error loading portfolios:', error);
      }
    });
  }

  onPortfolioChange() {
    this.reloadTypifications();
    this.loadCustomerOutputConfig();
  }

  reloadTypifications() {
    if (!this.selectedTenantId) return;

    this.apiSystemConfigService.setTenantAndPortfolio(
      this.selectedTenantId,
      this.selectedPortfolioId,
      this.selectedSubPortfolioId
    );
  }

  /**
   * Carga la configuración de outputs del cliente desde el backend
   *
   * LÓGICA:
   * 1. Llama a GET /api/v1/customer-outputs/config?tenantId=X&portfolioId=Y
   * 2. Backend SIEMPRE retorna 200 OK (nunca 404)
   * 3. Si id === null → No hay configuración guardada → Usar campos por defecto
   * 4. Si id !== null → Hay configuración guardada → Usar esos campos (incluso si fieldsConfig="[]")
   *
   * DIFERENCIA IMPORTANTE:
   * - id=null, fieldsConfig="[]": No existe config en BD → Mostrar campos DEFAULT
   * - id=123, fieldsConfig="[]": Existe config vacía → Admin configuró NO mostrar nada
   */
  loadCustomerOutputConfig() {
    if (!this.selectedTenantId) return;

    // TEMPORAL: El endpoint customer-outputs/config no existe aún
    // Usar directamente los campos por defecto
    console.log('[TEMPORAL] loadCustomerOutputConfig - endpoint no existe, usando campos por defecto');
    this.setDefaultOutputFields();
    return;

    /* COMENTADO TEMPORALMENTE - endpoint no existe
    this.customerOutputConfigService.getConfiguration(this.selectedTenantId, this.selectedPortfolioId)
      .pipe(
        catchError((error) => {
          console.error('Error cargando configuración:', error);
          this.setDefaultOutputFields();
          return of(null);
        })
      )
      .subscribe({
        next: (response) => {
          if (!response) return; // Si hubo error, ya se manejó en catchError

          // Verificar si existe configuración en BD
          if (response.id === null) {
            // No hay configuración guardada → usar campos por defecto
            this.setDefaultOutputFields();
            return;
          }

          // Hay configuración guardada → usar esos campos (incluso si está vacío)
          try {
            const fields = JSON.parse(response.fieldsConfig);
            // Filtrar solo campos visibles y ordenar
            const visibleFields = fields
              .filter((f: any) => f.isVisible)
              .sort((a: any, b: any) => a.displayOrder - b.displayOrder);

            this.customerOutputFields.set(visibleFields);
          } catch (error) {
            console.error('Error parseando fieldsConfig:', error);
            this.setDefaultOutputFields();
          }
        }
      });
    */
  }

  /**
   * Carga la configuración de días máximos para la primera cuota de la subcartera actual
   */
  loadFirstInstallmentConfig() {
    if (!this.selectedSubPortfolioId) {
      this.firstInstallmentMaxDays.set(null);
      return;
    }

    const subcartera = this.selectedSubPortfolioId;
    this.firstInstallmentConfigService.getConfig(subcartera).subscribe({
      next: (config) => {
        if (subcartera !== this.selectedSubPortfolioId) return;
        const maxDays = config?.maxDays ?? null;
        this.firstInstallmentMaxDays.set(maxDays);
        console.log(`[PRIMERA-CUOTA] Config cargada para subcartera ${this.selectedSubPortfolioId}: maxDays=${maxDays}`);
      },
      error: (error) => {
        console.error('[PRIMERA-CUOTA] Error cargando config:', error);
        if (subcartera !== this.selectedSubPortfolioId) return;
        this.firstInstallmentMaxDays.set(null);
      }
    });
  }

  /**
   * Carga el cliente de la llamada activa del agente
   * MODIFICADO: Ahora consulta la llamada activa y carga ese contacto dinámicamente
   */
  loadFirstCustomer(retryCount: number = 0, forceRefresh: boolean = false) {
    // Si autoLoadCustomerByPhone ya cargó un cliente (llamada manual/saliente), no duplicar
    if (this.customerData()?.id && retryCount === 0 && !forceRefresh) {
      console.log('📋 [FULL-DATA] Cliente ya cargado por autoLoadCustomerByPhone, omitiendo loadFirstCustomer');
      return;
    }

    this.isLoadingCustomer.set(true);
    const currentUser = this.authService.getCurrentUser();

    if (!currentUser || !currentUser.id) {
      console.error('❌ No se pudo obtener el agente logueado');
      this.isLoadingCustomer.set(false);
      return;
    }

    // ========================================
    // FAST PATH: Usar el checkpoint del WebSocket PREDICTIVE_CALL_CONNECTED.
    // Se conserva hasta guardar para rehidratar la misma ficha tras una recarga.
    // ========================================
    if (retryCount === 0 && !forceRefresh) {
      const predictiveDataStr = sessionStorage.getItem('predictive_call_data');
      if (predictiveDataStr) {
        try {
          const predictiveData = JSON.parse(predictiveDataStr);
          if (predictiveData.callUuid && predictiveData.agentId === currentUser.id) {
            console.log(`📞 [FAST-PATH] Rehidratando contexto predictivo: ${predictiveData.callUuid}`);
            this.setPredictiveCallContext(predictiveData);
            this.loadPredictiveCustomer(predictiveData.callUuid, predictiveData.agentId);
            return;
          }
          sessionStorage.removeItem('predictive_call_data');
        } catch (e) {
          console.warn('⚠️ [FAST-PATH] Error parseando datos buffereados:', e);
          sessionStorage.removeItem('predictive_call_data');
        }
      }
    }

    console.log(`📋 [FULL-DATA] Rehidratando llamada activa del agente ${currentUser.id}... (intento ${retryCount + 1})`);

    // Excluye el fallback legado por "última llamada reciente", que es ambiguo.
    const fullDataUrl = `${environment.gatewayUrl}/autodialer/customer-full-data/agent/${currentUser.id}`;
    this.http.get<any>(fullDataUrl, { observe: 'response' }).pipe(
      catchError((error) => {
        console.error('❌ [FULL-DATA] Error cargando datos completos:', error);
        this.isLoadingCustomer.set(false);
        return of(null);
      })
    ).subscribe({
      next: (response: any) => {
        const fullData = response?.body ?? null;
        if (!fullData) {
          if (response) {
            console.warn(`⚠️ [FULL-DATA] ${fullDataUrl} respondió HTTP ${response.status} sin contexto activo`);
          }
          // Reintentar si no hay datos - cubre dos escenarios:
          // 1. Llamada activa: transacción del backend aún no commiteada
          // 2. Llamada terminó rápido (<3s): agente ya está tipificando pero los datos no llegaron
          if (retryCount < 2 && (this.callActive() || this.isTipifying()) && !this.customerData()?.id) {
            console.warn(`⚠️ [FULL-DATA] Sin datos pero en llamada/tipificando - reintentando en 2s (intento ${retryCount + 1}/3)`);
            setTimeout(() => this.loadFirstCustomer(retryCount + 1, forceRefresh), 2000);
          } else {
            console.warn('⚠️ [FULL-DATA] No se obtuvieron datos después de todos los intentos');
            this.isLoadingCustomer.set(false);
          }
          return;
        }

        const currentUuid = this.activeCallContext().uuid;
        if (currentUuid && fullData.callUuid && currentUuid !== fullData.callUuid) {
          console.warn('🚫 [FULL-DATA] Respuesta descartada: pertenece a otra llamada activa');
          this.isLoadingCustomer.set(false);
          return;
        }

        console.log(`✅ [FULL-DATA] Datos recibidos - llamadaId: ${fullData.llamadaId}, contactId: ${fullData.contactId}`);

        this.setPredictiveCallContext(fullData);
        this.aplicarContextoDelCliente(fullData.clienteDetalle);

        // Guardar contactId del discador para posible rellamada
        if (fullData.contactId) {
          this.dialerContactId.set(fullData.contactId);
        }

        // Si tiene datos dinámicos completos, usar loadCustomerFromDynamicTable
        if (fullData.dynamicData) {
          console.log('✅ [FULL-DATA] Datos dinámicos disponibles, cargando con loadCustomerFromDynamicTable');
          this.loadCustomerFromDynamicTable(fullData.dynamicData);
          const customerId = this.customerData()?.id;
          if (customerId != null) this.assignCallClient(customerId, fullData.llamadaId);
        } else if (fullData.clienteDetalle) {
          // Fallback: solo tiene datos básicos del cliente
          console.warn('⚠️ [FULL-DATA] Sin datos dinámicos, usando fallback con clienteDetalle');
          this.loadClienteDetalleFallback(fullData.clienteDetalle);
          const customerId = this.customerData()?.id;
          if (customerId != null) this.assignCallClient(customerId, fullData.llamadaId);
        } else {
          console.warn('⚠️ [FULL-DATA] Sin datos del cliente');
          this.isLoadingCustomer.set(false);
        }
      }
    });
  }

  protected showDialerDataRefreshButton(): boolean {
    return false;
  }

  private loadPredictiveCustomer(callUuid: string, agentId: number): void {
    this.isLoadingCustomer.set(true);
    this.http.get<any>(`${environment.gatewayUrl}/autodialer/customer-full-data/agent/${agentId}/call/${callUuid}`).pipe(
      catchError(error => {
        console.error(`❌ [PREDICTIVE] Error rehidratando ${callUuid}:`, error);
        this.isLoadingCustomer.set(false);
        return of(null);
      })
    ).subscribe(fullData => {
      if (!fullData) {
        this.isLoadingCustomer.set(false);
        return;
      }

      const currentUuid = this.activeCallContext().uuid;
      if (currentUuid && fullData.callUuid && currentUuid !== fullData.callUuid) {
        console.warn('🚫 [PREDICTIVE] Respuesta descartada: pertenece a otra llamada activa');
        this.isLoadingCustomer.set(false);
        return;
      }

      this.setPredictiveCallContext(fullData);
      this.aplicarContextoDelCliente(fullData.clienteDetalle);
      if (fullData.contactId) this.dialerContactId.set(fullData.contactId);
      if (fullData.dynamicData) {
        this.loadCustomerFromDynamicTable(fullData.dynamicData);
        const customerId = this.customerData()?.id;
        if (customerId != null) this.assignCallClient(customerId, fullData.llamadaId);
      } else if (fullData.clienteDetalle) {
        this.loadClienteDetalleFallback(fullData.clienteDetalle);
        const customerId = this.customerData()?.id;
        if (customerId != null) this.assignCallClient(customerId, fullData.llamadaId);
      } else {
        console.warn('⚠️ [PREDICTIVE] Contexto sin datos de cliente');
        this.isLoadingCustomer.set(false);
      }
    });
  }

  protected refreshDialerCustomerData(): void {
    if (this.isLoadingCustomer()) return;

    this.isManualSource.set(false);
    this.loadFirstCustomer(0, true);
  }

  /**
   * Carga los datos del cliente desde el backend
   * MODIFICADO: Ahora usa el mismo servicio que la búsqueda manual para obtener datos completos
   */
  private loadClienteDetalle(contactId: number) {
    console.log(`📋 Cargando datos del cliente para contacto ${contactId}...`);

    // Primero obtener info básica del contacto para conseguir el documento
    this.http.get<any>(`${environment.gatewayUrl}/contacts/${contactId}/cliente-detalle`).pipe(
      catchError((error) => {
        console.error('❌ Error cargando datos del cliente:', error);
        return of(null);
      })
    ).subscribe({
      next: (clienteDetalle) => {
        if (clienteDetalle && clienteDetalle.documento) {
          console.log('✅ Cliente básico cargado, documento:', clienteDetalle.documento);

          // Obtener tenant, portfolio y subportfolio del usuario actual
          const currentUser = this.authService.getCurrentUser();
          const tenantId = currentUser?.tenantId;
          const portfolioId = currentUser?.portfolioId;
          const subPortfolioId = currentUser?.subPortfolioId;

          if (!tenantId || !portfolioId || !subPortfolioId) {
            console.error('❌ No se pudo obtener asignación completa del usuario:', { tenantId, portfolioId, subPortfolioId });
            // Fallback: usar datos limitados del clienteDetalle
            this.loadClienteDetalleFallback(clienteDetalle);
            return;
          }

          // Usar el endpoint /api/client-search/find que retorna datos COMPLETOS de la tabla dinámica
          console.log(`🔍 Buscando datos completos del cliente con documento ${clienteDetalle.documento} en tenant ${tenantId}, portfolio ${portfolioId}, subportfolio ${subPortfolioId}...`);
          this.customerService.findClientByDocumento(tenantId, portfolioId, subPortfolioId, clienteDetalle.documento).subscribe({
            next: (clienteCompleto) => {
              if (clienteCompleto) {
                console.log('✅ Datos completos del cliente obtenidos:', clienteCompleto);
                // Usar loadCustomerFromDynamicTable - siempre usa ini_*.id
                this.loadCustomerFromDynamicTable(clienteCompleto);
              } else {
                console.warn('⚠️ No se encontró cliente con documento:', clienteDetalle.documento);
                // Fallback: usar datos limitados del clienteDetalle
                this.loadClienteDetalleFallback(clienteDetalle);
              }
            },
            error: (error) => {
              console.error('❌ Error buscando datos completos del cliente:', error);
              // Fallback: usar datos limitados del clienteDetalle
              this.loadClienteDetalleFallback(clienteDetalle);
            }
          });
        } else {
          this.isLoadingCustomer.set(false);
          console.log('⚠️ No se pudieron cargar los datos del cliente');
        }
      }
    });
  }

  /**
   * Fallback: carga datos limitados del cliente cuando no se puede obtener datos completos
   * ADVERTENCIA: En este modo NO tenemos el ini_*.id, las gestiones pueden no guardarse correctamente
   * @param clienteDetalle Datos básicos del cliente
   */
  private loadClienteDetalleFallback(clienteDetalle: any) {
    console.warn('⚠️ FALLBACK: No se pudo obtener datos de tabla dinámica');
    console.warn('⚠️ Las gestiones guardadas pueden no tener el ID correcto del cliente');

    // Guardar los datos raw del cliente
    this.rawClientData.set(clienteDetalle);
    console.log('[FALLBACK] Raw client data from detalle:', clienteDetalle);

    // Cargar cabeceras de montos para esta subcartera
    this.loadMontoCabeceras();
    this.cargarCuentasCliente(clienteDetalle.documento);

    // FALLBACK: usar clienteDetalle.idCliente (NO es ini_*.id, puede causar inconsistencias)
    const customerId = clienteDetalle.idCliente || 0;
    console.warn('[FALLBACK] Using clienteDetalle.idCliente as customerId:', customerId, '(NOT ini_*.id)');

    // Mapear los datos del backend al formato del signal
    this.customerData.set({
      id: customerId,
      id_cliente: `CLI-${clienteDetalle.idCliente}`,
      nombre_completo: clienteDetalle.nombreCompleto || '',
      tipo_documento: clienteDetalle.tipoDocumento || 'DNI',
      numero_documento: clienteDetalle.documento || '',
      fecha_nacimiento: clienteDetalle.fechaNacimiento || '',
      edad: clienteDetalle.edad || 0,
      contacto: {
        telefono_principal: clienteDetalle.telefonoPrincipal || '',
        telefono_alternativo: clienteDetalle.telefonoSecundario || '',
        telefono_trabajo: clienteDetalle.telefonoTrabajo || '',
        email: clienteDetalle.email || '',
        direccion: clienteDetalle.direccion || ''
      },
      cuenta: {
        numero_cuenta: clienteDetalle.cuenta || '',
        tipo_producto: clienteDetalle.producto || '',
        fecha_desembolso: '',
        monto_original: 0,
        plazo_meses: 0,
        tasa_interes: 0
      },
      deuda: {
        saldo_capital: clienteDetalle.deudaCapital || 0,
        intereses_vencidos: 0,
        mora_acumulada: 0,
        gastos_cobranza: 0,
        saldo_total: clienteDetalle.deudaTotal || 0,
        dias_mora: clienteDetalle.diasMora || 0,
        fecha_ultimo_pago: '',
        monto_ultimo_pago: 0
      }
    });
    this.syncEmailsMetodoFromCurrentData();

    // Cargar teléfonos desde metodos_contacto
    const doc = clienteDetalle.documento || '';
    if (doc) {
      this.loadTelefonosMetodo(doc);
    }

    this.isLoadingCustomer.set(false);
    console.warn('⚠️ Datos del cliente cargados en modo FALLBACK, customerId:', customerId);

    // 📅 Cargar cronogramas de promesas de pago activos (puede no encontrar resultados correctos)
    this.loadActivePaymentSchedules(customerId);
  }

  /**
   * Carga los cronogramas de promesas de pago activos para un cliente
   * IMPORTANTE: Usa documento en lugar de customerId porque el id_cliente
   * en registros_gestion se resuelve desde la tabla 'clientes' (diferente al ID de la tabla dinámica)
   */
  private loadActivePaymentSchedules(customerId: number) {
    // Usar documento en lugar de customerId para buscar promesas
    // El customerId de la tabla dinámica no coincide con id_cliente en registros_gestion
    const documento = this.customerData()?.numero_documento;
    if (!documento) {
      console.warn('⚠️ No hay documento del cliente, no se pueden cargar cronogramas');
      this.activePaymentSchedules.set([]);
      this.allPaymentSchedules.set([]);
      return;
    }

    console.log(`📅 Cargando cronogramas activos para documento ${documento}...`);

    // Cargar en paralelo el estado del período de gracia por promesa vencida (Regla B)
    this.loadPromesaVencidaGracia(documento);

    this.managementService.getActiveSchedulesByDocumento(documento).pipe(
      catchError((error) => {
        console.warn('⚠️ Error cargando cronogramas activos:', error);
        return of([]);
      })
    ).subscribe({
      next: (records: any[]) => {
        console.log('✅ Registros de promesas cargados:', records);

        if (!records || records.length === 0) {
          this.activePaymentSchedules.set([]);
          this.allPaymentSchedules.set([]);
          return;
        }

        // El servicio ya transforma los datos a PaymentSchedule con installments
        // Solo necesitamos adaptar el formato para este componente
        const schedules = records.map((schedule: any) => {
          // El servicio ya devuelve installments (no cuotasPromesa)
          const installments = this.sortInstallmentsByDueDate(schedule.installments || []);

          // Encontrar cuotas pendientes
          const pendingCuotas = installments.filter((c: any) =>
            c.status !== 'PAGADA' && c.status !== 'PAGADO' && c.status !== 'CUMPLIDO' &&
            c.status !== 'CANCELADA' && c.status !== 'VENCIDA'
          );
          const nextCuota = pendingCuotas[0] || installments[0];

          return {
            id: schedule.id,
            managementId: schedule.id,
            grupoPromesaUuid: schedule.scheduleId?.scheduleId,
            cuenta: schedule.cuenta ?? null,
            producto: schedule.producto ?? null,
            codigoTipificacion: schedule.codigoTipificacion ?? null,
            totalAmount: schedule.totalAmount,
            numberOfInstallments: schedule.numberOfInstallments || installments.length,
            fechaGestion: schedule.startDate,
            installments: this.sortInstallmentsByDueDate(installments.map((c: any) => ({
              id: c.id,
              numeroCuota: c.numeroCuota || c.installmentNumber,
              monto: c.montoPromesa || c.monto || c.amount,
              montoPromesa: c.montoPromesa || c.monto || c.amount,
              dueDate: c.fechaPromesa || c.dueDate || c.fechaPago || null,
              fechaPromesa: c.fechaPromesa || c.dueDate || c.fechaPago,
              status: c.status || 'PENDIENTE',
              montoPagadoReal: c.montoPagadoReal || 0
            }))),
            nextDueDate: nextCuota?.fechaPromesa || nextCuota?.dueDate || nextCuota?.fechaPago,
            cuotasPendientes: pendingCuotas.length
          };
        });

        // Ordenar DESC por fecha de gestión para garantizar que [0] sea la promesa inmediata
        const sortedSchedules = [...schedules].sort((a: any, b: any) => {
          const dateA = new Date(a?.fechaGestion || 0).getTime();
          const dateB = new Date(b?.fechaGestion || 0).getTime();
          return dateB - dateA;
        });

        // Mantener TODAS para lógica de cancelación (solo usa la inmediata)
        this.allPaymentSchedules.set(sortedSchedules);

        // Mantener comportamiento histórico de promesas activas:
        // solo cronogramas con cuotas pendientes.
        const activeSchedules = sortedSchedules.filter((s: any) =>
          s.cuotasPendientes > 0
        );

        console.log('📅 Cronogramas transformados:', schedules);
        console.log('📅 Cronogramas activos (con cuotas pendientes):', activeSchedules);
        this.activePaymentSchedules.set(activeSchedules);

        if (activeSchedules.length > 0) {
          console.log(`📅 ¡Cliente tiene ${activeSchedules.length} promesa(s) de pago activa(s)!`);
          this.cargarEstadoCartaAcuerdo(Number(records[0]?.customerId) || null);
        }
      }
    });
  }

  /**
   * Carga el estado del período de gracia por promesa vencida (Regla B), para pintar
   * la card de bloqueo si la última promesa del cliente está vencida y le pertenece
   * todavía a otro asesor.
   */
  private loadPromesaVencidaGracia(documento: string) {
    if (!this.selectedTenantId || !this.selectedPortfolioId || !this.selectedSubPortfolioId) {
      this.promesaVencidaGracia.set(null);
      return;
    }

    this.managementService.verificarPromesaVencidaGracia(
      documento, this.selectedTenantId, this.selectedPortfolioId, this.selectedSubPortfolioId,
      this.esMultiproducto() ? this.cuentaSeleccionada() : null
    ).pipe(
      catchError((error) => {
        console.warn('⚠️ Error verificando período de gracia de promesa vencida:', error);
        return of(null);
      })
    ).subscribe(response => {
      this.promesaVencidaGracia.set(response);
    });
  }

  /**
   * Establece campos por defecto cuando no hay configuración guardada
   */
  private setDefaultOutputFields() {
    this.customerOutputFields.set([
      { id: 'numero_documento', label: 'DNI/Documento', field: 'numero_documento', category: 'personal', format: 'text', highlight: true, size: 'medium' },
      { id: 'nombre_completo', label: 'Nombre Completo', field: 'nombre_completo', category: 'personal', format: 'text', highlight: false, size: 'full' },
      { id: 'telefono_principal', label: 'Celular', field: 'contacto.telefono_principal', category: 'contact', format: 'text', highlight: false, size: 'medium' },
      { id: 'email', label: 'Email', field: 'contacto.email', category: 'contact', format: 'text', highlight: false, size: 'medium' },
      { id: 'direccion', label: 'Dirección', field: 'contacto.direccion', category: 'contact', format: 'text', highlight: false, size: 'full' }
    ]);
  }

  loadManagementHistory() {
    // Limpiar antes de resolver el documento, para no arrastrar el convenio del
    // cliente anterior si esta carga no llega a hacerse.
    this.ultimoConvenio.set(null);
    this.ultimoConvenioExpandido.set(false);

    // Usar documento en lugar de ID para buscar el historial
    const documento = this.customerData()?.numero_documento;
    if (!documento) {
      console.log('[HISTORIAL] No hay documento del cliente, omitiendo carga de historial');
      return;
    }
    console.log('[HISTORIAL] Cargando historial ligero para documento:', documento);

    this.managementService.getHistorialLigero(documento, 50, this.selectedSubPortfolioId).subscribe({
      next: (managements) => {
        console.log('[HISTORIAL] Gestiones recibidas:', managements.length);

        const historial = managements.map(m => {
          const fechaOnly = m.managementDate ? this.formatDateOnly(m.managementDate) : '-';
          const hora = m.managementTime ? m.managementTime.substring(0, 5) : '';
          const fecha = hora ? `${fechaOnly} ${hora}` : fechaOnly;

          const tipificacionParts = [m.level1Name, m.level2Name, m.level3Name, m.level4Name].filter(Boolean);
          const tipificacionCompleta = tipificacionParts.join(' > ') || '-';

          // VÍA unificada: Canal + Método
          const via = this.formatViaDisplay(m.canalContacto, m.metodoContacto);

          // PROMESA compacta: monto · cuotas · fecha
          const promesaCompacta = this.formatPromesaCompacta(m.montoPromesa, m.totalCuotas, m.fechaPrimeraCuota);

          return {
            id: m.id,
            fecha: fecha,
            nombreAgente: m.nombreAgente || '-',
            tipificacionCompleta: tipificacionCompleta,
            telefono: m.telefonoContacto || '',
            observacion: m.observations || '',
            via: via.text,
            viaClass: via.cssClass,
            canal: m.canalContacto || '',
            metodo: m.metodoContacto || '',
            promesaCompacta: promesaCompacta,
            estadoPago: m.estadoPago || undefined,
            estadoPagoDisplay: this.formatEstadoPagoDisplay(m.estadoPago),
            hasSchedule: m.typificationRequiresSchedule || false,
            grupoPromesaUuid: m.grupoPromesaUuid,
            schedule: null as any,
            producto: m.producto ? `${m.producto}${m.cuenta ? ' ' + m.cuenta : ''}` : undefined
          };
        });

        this.selectedHistorialPromesaGroupUuid.set(null);
        this.historialGestiones.set(historial);
        this.cargarUltimoConvenio(historial);
      },
      error: (error) => {
        console.error('[HISTORIAL] Error al cargar historial:', error);
      }
    });
  }

  // ==================== ÚLTIMO CONVENIO ====================
  // Un "convenio" es una promesa de pago cuyas cuotas caen en dos o más meses distintos.
  // Dos cuotas dentro del mismo mes son una promesa fraccionada, no un convenio.
  private static readonly ESTADOS_CUOTA_PAGADA = new Set(['PAGADA', 'PAGADO', 'CUMPLIDO']);
  private static readonly ESTADOS_CUOTA_VENCIDA = new Set(['VENCIDA', 'VENCIDO']);
  // Tope de gestiones del historial que se consultan antes de rendirse, para no
  // disparar una ráfaga de llamadas en clientes con muchas promesas de una sola cuota.
  private static readonly MAX_CANDIDATOS_CONVENIO = 5;

  /**
   * Busca la última promesa de tipo convenio del cliente para pintarla en el panel de
   * gestión, y solo la muestra si quedó CUMPLIDA o VENCIDA.
   *
   * Trabaja únicamente con datos que la pantalla ya tiene a mano: el historial ligero
   * como prefiltro, y el endpoint de cuotas por grupo, que no filtra por estado y por
   * eso sí devuelve los convenios ya pagados.
   */
  private cargarUltimoConvenio(historial: Array<{ nombreAgente: string; grupoPromesaUuid?: string }>): void {
    this.ultimoConvenio.set(null);
    this.ultimoConvenioExpandido.set(false);

    // El historial ya viene ordenado de la gestión más reciente a la más antigua.
    const candidatos = historial
      .filter(gestion => !!gestion.grupoPromesaUuid)
      .slice(0, CollectionManagementPage.MAX_CANDIDATOS_CONVENIO);

    if (candidatos.length === 0) return;
    this.evaluarCandidatoConvenio(candidatos, 0);
  }

  /**
   * Recorre los candidatos hacia atrás hasta dar con el primero que sea un convenio.
   * Ese es "el último convenio" del cliente: si quedó en otro estado no se pinta nada
   * y la búsqueda se corta, en vez de seguir hasta encontrar uno que sí calce.
   */
  private evaluarCandidatoConvenio(
    candidatos: Array<{ nombreAgente: string; grupoPromesaUuid?: string }>,
    indice: number
  ): void {
    if (indice >= candidatos.length) return;

    const candidato = candidatos[indice];
    this.typificationV2Service.getPaymentScheduleByGroup(candidato.grupoPromesaUuid!).subscribe({
      next: (registros) => {
        const evaluacion = this.evaluarConvenio(candidato.nombreAgente, registros);
        if (evaluacion.tipo === 'MOSTRAR') {
          this.ultimoConvenio.set(evaluacion.convenio);
        } else if (evaluacion.tipo === 'NO_ES_CONVENIO') {
          this.evaluarCandidatoConvenio(candidatos, indice + 1);
        }
      },
      error: (error) => {
        console.error('[ULTIMO CONVENIO] Error cargando cuotas del grupo:', error);
        this.evaluarCandidatoConvenio(candidatos, indice + 1);
      }
    });
  }

  /**
   * Decide si un cronograma es un convenio y, si lo es, cómo terminó.
   * Todas las cuotas pagadas -> CUMPLIDO. Alguna vencida sin pagar -> VENCIDO.
   */
  private evaluarConvenio(nombreAgente: string, registros: any[]): EvaluacionConvenio {
    const cuotasCrudas = (registros || []).flatMap((registro: any) => registro?.cuotasPromesa || []);
    if (cuotasCrudas.length === 0) return { tipo: 'NO_ES_CONVENIO' };

    const cuotas: CuotaUltimoConvenio[] = cuotasCrudas
      .map((cuota: any) => ({
        numeroCuota: cuota.numeroCuota ?? cuota.installmentNumber ?? 0,
        monto: Number(cuota.montoPromesa ?? cuota.monto ?? cuota.amount ?? 0),
        fechaPromesa: cuota.fechaPromesa || cuota.fechaPago || cuota.dueDate || '',
        estado: String(cuota.estado || cuota.status || 'PENDIENTE').toUpperCase()
      }))
      .sort((a: CuotaUltimoConvenio, b: CuotaUltimoConvenio) => a.numeroCuota - b.numeroCuota);

    // Es convenio solo si las cuotas se reparten en dos o más meses distintos.
    const meses = new Set(
      cuotas.map(cuota => (cuota.fechaPromesa || '').substring(0, 7)).filter(mes => mes.length === 7)
    );
    if (meses.size < 2) return { tipo: 'NO_ES_CONVENIO' };

    const pagadas = cuotas.filter(c => CollectionManagementPage.ESTADOS_CUOTA_PAGADA.has(c.estado)).length;
    const vencidas = cuotas.filter(c => CollectionManagementPage.ESTADOS_CUOTA_VENCIDA.has(c.estado)).length;

    if (vencidas > 0) {
      return { tipo: 'MOSTRAR', convenio: this.construirConvenio('VENCIDO', nombreAgente, cuotas, pagadas) };
    }
    if (pagadas === cuotas.length) {
      return { tipo: 'MOSTRAR', convenio: this.construirConvenio('CUMPLIDO', nombreAgente, cuotas, pagadas) };
    }
    // Es un convenio, pero terminó en otro estado (anulado, o aún con cuotas vivas
    // que ya maneja la tarjeta de promesa activa): no se muestra nada.
    return { tipo: 'OTRO_ESTADO' };
  }

  private construirConvenio(
    estado: 'CUMPLIDO' | 'VENCIDO',
    nombreAgente: string,
    cuotas: CuotaUltimoConvenio[],
    cuotasPagadas: number
  ): UltimoConvenio {
    return {
      estado,
      montoTotal: cuotas.reduce((total, cuota) => total + cuota.monto, 0),
      totalCuotas: cuotas.length,
      cuotasPagadas,
      nombreAgente: nombreAgente || '-',
      cuotas
    };
  }

  protected toggleUltimoConvenio(): void {
    this.ultimoConvenioExpandido.set(!this.ultimoConvenioExpandido());
  }

  /** Color de la barrita que resume cada cuota en la fila compacta. */
  protected getBarraCuotaConvenio(estado: string): string {
    if (CollectionManagementPage.ESTADOS_CUOTA_PAGADA.has(estado)) return 'bg-green-600 dark:bg-green-500';
    if (CollectionManagementPage.ESTADOS_CUOTA_VENCIDA.has(estado)) return 'bg-red-600 dark:bg-red-500';
    return 'bg-gray-300 dark:bg-gray-600';
  }

  protected getChipCuotaConvenio(estado: string): string {
    if (CollectionManagementPage.ESTADOS_CUOTA_PAGADA.has(estado)) {
      return 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-gray-900 dark:text-gray-100';
    }
    if (CollectionManagementPage.ESTADOS_CUOTA_VENCIDA.has(estado)) {
      return 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-gray-900 dark:text-gray-100';
    }
    return 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400';
  }

  protected getIconoCuotaConvenio(estado: string): string {
    if (CollectionManagementPage.ESTADOS_CUOTA_PAGADA.has(estado)) return 'bg-green-600 dark:bg-green-500';
    if (CollectionManagementPage.ESTADOS_CUOTA_VENCIDA.has(estado)) return 'bg-red-600 dark:bg-red-500';
    return 'bg-gray-400 dark:bg-gray-500';
  }

  protected getNombreIconoCuotaConvenio(estado: string): string {
    if (CollectionManagementPage.ESTADOS_CUOTA_PAGADA.has(estado)) return 'check';
    if (CollectionManagementPage.ESTADOS_CUOTA_VENCIDA.has(estado)) return 'alert-triangle';
    return 'x';
  }

  /**
   * Carga el historial histórico desde la base de datos antigua (Web-Service)
   */
  loadHistorialHistorico(page: number = 0) {
    const documento = this.customerData()?.numero_documento;
    if (!documento) {
      console.log('[HISTORICO] No hay documento del cliente, omitiendo carga de historial histórico');
      return;
    }

    console.log('[HISTORICO] Cargando historial histórico para documento:', documento, 'página:', page);
    this.historialHistoricoLoading.set(true);

    this.managementService.getGestionesHistoricas(documento, page, 10).subscribe({
      next: (response) => {
        console.log('[HISTORICO] Respuesta del backend:', response);

        // Mapear al formato del frontend
        const historial = response.content.map((g, index) => {
          // Formatear fecha con hora
          const fechaOnly = g.fechaGestion ? this.formatDateOnly(g.fechaGestion) : '-';
          const hora = g.horaGestion ? g.horaGestion.substring(0, 5) : '';
          const fecha = hora ? `${fechaOnly} ${hora}` : fechaOnly;

          // Construir tipificación: buscar en catálogo por nombre de resultado
          const tipificacionCompleta = [g.resultado, g.solucion].filter(Boolean).join(' > ') || '-';

          // VÍA unificada
          const via = this.formatViaDisplay(g.canal, g.metodo);

          // Promesa compacta (histórico no tiene cuotas ni fecha)
          const promesaCompacta = this.formatPromesaCompacta(g.montoPromesa ?? undefined, undefined, undefined);

          // Formatear estado de pago
          const estadoPagoDisplay = this.formatEstadoPagoDisplay(g.estadoPromesa);

          return {
            id: index + (page * 10),
            fecha: fecha,
            nombreAgente: g.agente || '-',
            tipificacionCompleta: tipificacionCompleta,
            telefono: g.telefono || '',
            observacion: g.observacion || '',
            via: via.text,
            viaClass: via.cssClass,
            canal: g.canal || '',
            metodo: g.metodo || '',
            promesaCompacta: promesaCompacta,
            estadoPago: g.estadoPromesa || undefined,
            estadoPagoDisplay: estadoPagoDisplay
          };
        });

        this.historialHistorico.set(historial);
        this.historialHistoricoPage.set(response.page);
        this.historialHistoricoTotalPages.set(response.totalPages);
        this.historialHistoricoTotalElements.set(response.totalElements);
        this.historialHistoricoLoading.set(false);

        console.log('[HISTORICO] Historial histórico cargado:', historial.length, 'registros');
      },
      error: (error) => {
        console.error('[HISTORICO] Error al cargar historial histórico:', error);
        this.historialHistoricoLoading.set(false);
        this.historialHistorico.set([]);
      }
    });
  }

  /**
   * Cambia de página en el historial histórico
   */
  cambiarPaginaHistorico(direccion: 'anterior' | 'siguiente') {
    const currentPage = this.historialHistoricoPage();
    const totalPages = this.historialHistoricoTotalPages();

    if (direccion === 'anterior' && currentPage > 0) {
      this.loadHistorialHistorico(currentPage - 1);
    } else if (direccion === 'siguiente' && currentPage < totalPages - 1) {
      this.loadHistorialHistorico(currentPage + 1);
    }
  }

  /**
   * Cambia el tab del historial y carga los datos si es necesario
   */
  cambiarTabHistorial(tab: 'actual' | 'historico') {
    this.historialTabActivo.set(tab);
    if (tab !== 'actual') {
      this.selectedHistorialPromesaGroupUuid.set(null);
    }

    // Si cambia a histórico y no hay datos cargados, cargarlos
    if (tab === 'historico' && this.historialHistorico().length === 0) {
      this.loadHistorialHistorico();
    }
  }

  private formatDateTime(dateTimeString: string): string {
    // Fecha+hora siguiendo el idioma del navegador (FormatService).
    return this.fmt.dateTime(dateTimeString);
  }

  private calculateCallDuration(callDetail: any): string {
    if (!callDetail.durationSeconds) {
      return '00:00:00';
    }
    return this.formatTime(callDetail.durationSeconds);
  }

  /**
   * Calcula la duración de la llamada en segundos desde callStartTime hasta ahora
   */
  private calculateCallDurationSeconds(): number {
    if (!this.callStartTime) return 0;
    const startTime = new Date(this.callStartTime).getTime();
    const now = new Date().getTime();
    return Math.floor((now - startTime) / 1000);
  }

  ngOnDestroy() {
    // Liberar el bloqueo de salida al destruir el componente (cubre incluso la
    // salida forzada por /login). El unregister por identidad evita borrar el
    // predicado de otra instancia.
    this.gestionLock.unregister(this.boundLockCheck);
    window.removeEventListener('beforeunload', this.boundBeforeUnload);
    window.removeEventListener('popstate', this.boundPopState);

    if (this.callTimer) {
      clearInterval(this.callTimer);
    }

    // Fix temporal: si el componente muere antes de los 100ms, el desbloqueo lo hace
    // el bloque de abajo (isTipifying sigue en true porque el timer no llegó a correr)
    if (this.desbloqueoTimeout) {
      clearTimeout(this.desbloqueoTimeout);
      this.desbloqueoTimeout = undefined;
    }

    // IMPORTANTE: Desbloquear llamadas si el componente se destruye
    // Esto cubre el caso cuando el usuario navega fuera sin guardar
      if (this.isTipifying()) {
      this.isTipifying.set(false);
      this.sipService.blockIncomingCallsMode(false);
      console.log('🔓 [ngOnDestroy] Desbloqueando llamadas entrantes al salir del componente');

      // Si el asesor abandonó la gestión sin una llamada SIP activa, no debe quedar
      // bloqueado en TIPIFICANDO. La marca permite completar el cambio tras un reload.
      const preservePredictiveCheckpoint = this.isPageRefreshing && this.hasRecoverablePredictiveContext();
      if (!this.salidaAutorizada && !this.callActive() && !this.rellamadaCallActive() && !preservePredictiveCheckpoint) {
        const userId = this.authService.getCurrentUser()?.id;
        if (userId) {
          const releaseKey = `tipification-release-pending-${userId}`;
          // Una navegación interna aprobada descarta la gestión pendiente. En una
          // recarga se mantiene para recuperar la misma ficha al iniciar de nuevo.
          if (this.hasRecoverablePredictiveContext()) {
            sessionStorage.removeItem('predictive_call_data');
          }
          this.markTipificationReleasePending();
          this.agentStatusService.finalizarTipificacion(userId).subscribe({
            next: () => {
              sessionStorage.removeItem(releaseKey);
              console.log('✅ [ngOnDestroy] Tipificación liberada al salir sin guardar');
            },
            error: (err: any) => console.error('❌ [ngOnDestroy] Error liberando tipificación:', err)
          });
        }
      }
    }

    // Limpiar suscripciones
    if (this.callStateSubscription) {
      this.callStateSubscription.unsubscribe();
    }
    if (this.incomingCallSubscription) {
      this.incomingCallSubscription.unsubscribe();
    }
    if (this.outgoingCallSubscription) {
      this.outgoingCallSubscription.unsubscribe();
    }
    if (this.predictiveCallSubscription) {
      this.predictiveCallSubscription.unsubscribe();
    }
    if (this.websocketConnectionSubscription) {
      this.websocketConnectionSubscription.unsubscribe();
    }
    if (this.agentStatusSubscription) {
      this.agentStatusSubscription.unsubscribe();
    }
    if (this.estadoBackendSubscription) {
      this.estadoBackendSubscription.unsubscribe();
    }
  }

  /**
   * Que es esta llamada para el reporte, segun de donde venga la ficha y cuantas lleva.
   *
   * El boton "Rellamar" es uno solo pero no siempre hace lo mismo: sobre una ficha que
   * el asesor abrio buscando, la primera vez esta marcando a mano y no rellamando nada.
   * Antes todas salian como RELLAMADA y la produccion manual del asesor quedaba en cero.
   */
  private origenDeLaLlamada(): 'MANUAL' | 'RELLAMADA_MANUAL' | 'RELLAMADA_DISCADOR' {
    // La ficha entro por el discador: lo que marque el asesor encima es rellamada de esa.
    if (this.fichaDelDiscador()) {
      return 'RELLAMADA_DISCADOR';
    }
    return this.manualYaMarcada() ? 'RELLAMADA_MANUAL' : 'MANUAL';
  }

  /**
   * Que metodo de contacto lleva la gestion que se esta guardando.
   *
   * Antes salia 'GESTION_RELLAMADA' cuando habia una rellamada activa, y ese valor NO
   * existe en el enum MetodoContacto del backend: el valueOf reventaba, el catch solo
   * logueaba un warning y la gestion se guardaba con metodo_contacto en NULL. O sea que
   * toda gestion hecha desde el boton "Rellamar" quedaba sin metodo de contacto.
   *
   * La rellamada no es un metodo aparte: es otra llamada dentro del mismo origen. Lo que
   * manda es de donde vino la ficha, y eso ya lo dice dialerContactId. El detalle de si
   * fue manual, rellamada manual o rellamada del discador vive en marcador_llamadas.origen.
   */
  private metodoContactoDeLaGestion(
    hayLlamada: boolean
  ): 'GESTION_MANUAL' | 'GESTION_PROGRESIVO' | 'GESTION_SEGUIMIENTO' {
    if (!hayLlamada) {
      return 'GESTION_MANUAL';
    }
    // REQ-023 (hallazgo 1.7): la gestion de una llamada del SEGUIMIENTO se marca
    // como tal. El Word lo pide con todas las letras: "las llamadas del seguimiento
    // se registran aparte y no entran en las metricas del discador predictivo".
    // Antes caian como GESTION_PROGRESIVO y le inflaban los numeros.
    //
    // El backend ademas lo decide por el ORIGEN real de la llamada, asi que esto es
    // la primera de las dos puertas, no la unica.
    if (this.recordatorioDeSeguimientoPendiente()) {
      return 'GESTION_SEGUIMIENTO';
    }
    return this.fichaDelDiscador() ? 'GESTION_PROGRESIVO' : 'GESTION_MANUAL';
  }

  async iniciarRellamada(phoneNumber: string) {
    // Validamos que es una rellamada
    if (this.rellamadaCallActive() || this.callActive() || this.isRellamada()) return;
    this.isRellamada.set(true);
    this.llamadaRealizada.set(true); // llamada manual/rellamada: bloquea salida hasta guardar
    this.armHistoryTrap(); // neutralizar botón Atrás del navegador mientras hay llamada

    this.setNonPredictiveCallContext(phoneNumber);
    this.sipService.setRellamadaActive(true);
    this.sipService.setCurrentOutgoingNumber(phoneNumber);
    this.showRellamadaDropdown.set(false);

    // Desbloquear 
    this.sipService.blockIncomingCallsMode(false);

    const currentUser = this.authService.getCurrentUser();
    const agentId = currentUser?.id;

    if (!agentId) {
      console.error('❌ No se pudo obtener el ID del agente para la rellamada');
      this.resetRellamadaState();
      return;
    }

    // Registrar en BD y marcar: /calls/make origina via FreeSWITCH (llama primero al
    // anexo del asesor y de ahi hace bridge al cliente) y deja la llamada en
    // marcador_llamadas, que es lo que mueve al asesor a EN_LLAMADA y, al colgar, a
    // TIPIFICANDO. El `origen` distingue esta fila de las del discador.
    console.log('📞 [Rellamada] Registrando y llamando a:', phoneNumber);
      await this.ensureCustomerLoadedForRellamada(phoneNumber);
      const idCliente = this.customerData()?.id || undefined;
      const documento = this.customerData()?.numero_documento || undefined;
      const contactId = this.dialerContactId() || undefined;
      const origen = this.origenDeLaLlamada();
      this.callService.makeCall({
        agentId,
        phoneNumber,
        idCliente,
        documento,
        contactId,
        tenantId: this.selectedTenantId,
        carteraId: this.selectedPortfolioId,
        subcarteraId: this.selectedSubPortfolioId,
        origen
      }).subscribe({
        next: (call) => {
          // Solo cuenta si quedo registrada: si el registro falla no hubo llamada que
          // rellamar, y el proximo intento sobre esta ficha sigue siendo la primera.
          this.manualYaMarcada.set(true);
          console.log(`📞 [${origen}] Registrada en BD`, call?.callId);
        },
        error: (err: any) => {
          console.error('❌ [Rellamada] Error registrando llamada en BD:', err?.message || err);
           this.resetRellamadaState();
        }
      });
  }

  // Nuevo Helper para la rellamada
  private resetRellamadaState(): void {
    this.isRellamada.set(false);
    this.rellamadaCallActive.set(false);
    this.sipService.setRellamadaActive(false);
    this.sipService.clearCurrentOutgoingNumber();
    this.showRellamadaDropdown.set(false);
    this.isMuted.set(false);
    this.isOnHold.set(false);

    // El TIPIFICANDO del fin de llamada lo marca el backend. Esto queda solo para la
    // ficha que ya estaba en modo tipificacion antes de la rellamada.
    if (this.isTipifying()) {
      this.sipService.blockIncomingCallsMode(true);
      const currentUser = this.authService.getCurrentUser();
      if (currentUser?.id) {
        // Endpoint de sistema: el manual rechaza cambios estando EN_LLAMADA
        this.agentService.iniciarTipificacionSistema(currentUser.id).subscribe({
          next: () => console.log('[Rellamada] Estado cambiado a TIPIFICANDO'),
          error: (err: any) => console.error('[Rellamada] Error cambiando estado:', err)
        });
      }
    }
  }

  private async ensureCustomerLoadedForRellamada(phoneNumber: string): Promise<void> {
    const currentCustomer = this.customerData();
    if (currentCustomer?.id) {
      return;
    }

    try {
      console.log('🔍 [Rellamada] Resolviendo cliente antes de registrar llamada:', phoneNumber);
      const customers = await firstValueFrom(
        this.customerService.searchCustomersAcrossAllTenants('telefono', phoneNumber)
      );

      if (customers && customers.length > 0) {
        this.loadCustomerFromResource(customers[0]);
        console.log(' [Rellamada] Cliente cargado antes del registro:', customers[0].id);
      } else {
        console.warn(' [Rellamada] No se encontró cliente por teléfono; se registrará sin idCliente/documento');
      }
    } catch (error) {
      console.error(' [Rellamada] Error cargando cliente antes del registro:', error);
    }
  }

  colgarRellamada() {
    if (!this.rellamadaCallActive()) return;
    this.sipService.hangup();
    // El handler de onCallStatus limpia los flags automáticamente
  }

  protected openScheduleDetail(managementId: number) {
    this.scheduleManagementId.set(managementId);
    this.showScheduleDetail.set(true);
  }

  protected closeScheduleDetail() {
    this.showScheduleDetail.set(false);
    this.scheduleManagementId.set(null);
  }

  // ===== [DESACTIVADO] MÉTODOS DE AUTORIZACIÓN PARA MONTOS PERSONALIZADOS =====
  // Las excepciones ahora se guardan con estado EN_EVALUACION y se aprueban después desde un módulo aparte
  // Se mantienen los métodos comentados por si se necesitan reactivar en el futuro

  /**
   * [DESACTIVADO] Detecta cuando el usuario selecciona un monto personalizado
   * Ya no se usa - las excepciones se guardan directamente con estado EN_EVALUACION
   */
  onCustomAmountDetected(isCustom: boolean): void {
    // Método desactivado - ya no se bloquea el guardado
    console.log('ℹ️ [Exception] Custom amount detected (no blocking):', isCustom);
  }

  /*
  // Los siguientes métodos están desactivados:
  // - openSupervisorSelectionModal
  // - onSupervisorSelected
  // - onSupervisorSelectionCancelled
  // - handleAuthorizationResponse
  */

  toggleCall() {
    if (this.callActive()) {
      this.endCall();
    } else {
      this.startCall();
    }
  }

  startCall() {
    this.callActive.set(true);
    this.llamadaRealizada.set(true); // se colocó una llamada: bloquea salida hasta guardar
    this.armHistoryTrap(); // neutralizar botón Atrás del navegador mientras hay llamada
    this.callDuration.set(0);
    this.callStartTime = new Date().toISOString();

    this.callTimer = window.setInterval(() => {
      this.callDuration.update(duration => duration + 1);
    }, 1000);
  }

  endCall(navigate: boolean = false) {
    console.log('📵 Finalizando llamada...');

    // Si está en hold, parar música y colgar la pata del cliente en FreeSWITCH
    if (this.isOnHold()) {
      const currentUser = this.authService.getCurrentUser();
      const agentId = currentUser?.id;
      if (agentId) {
        this.http.post(`${environment.apiUrl}/calls/agent/${agentId}/unhold-hangup`, {}).subscribe({
          error: (err: any) => console.warn('Error al colgar hold:', err)
        });
      }
      this.isOnHold.set(false);
      this.isMuted.set(false);
    }

    // Colgar la llamada SIP
    this.sipService.hangup();

    // Detener el timer
    this.callActive.set(false);
    if (this.callTimer) {
      clearInterval(this.callTimer);
      this.callTimer = undefined;
    }

    // NO navegar - el agente debe quedarse en tipificación
    // Solo navegará cuando guarde la gestión (onSaveSuccess)
    if (navigate) {
      this.router.navigate(['/agent-dashboard']);
    }
  }

  formatTime(seconds: number): string {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  /**
   * Formatea una fecha ISO (YYYY-MM-DD) a formato legible (DD/MM/YYYY)
   */
  private formatDateOnly(dateStr: string): string {
    if (!dateStr) return '-';
    // La FECHA sigue el idioma del navegador (FormatService); la HORA se conserva literal.
    const partes = dateStr.split(/[ T]/);
    const soloHora = partes[1] ? partes[1].split('.')[0] : ''; // Ej: "18:15:28"
    const fechaFormateada = this.fmt.date(partes[0]) || partes[0];
    return soloHora ? `${fechaFormateada} ${soloHora}` : fechaFormateada;
  }

  /**
   * Formatea el canal de contacto para mostrar
   */
  private formatCanalDisplay(canal: string | undefined): string {
    if (!canal) return '-';
    const canalMap: { [key: string]: string } = {
      'LLAMADA_SALIENTE': 'Llamada Saliente',
      'LLAMADA_ENTRANTE': 'Llamada Entrante',
      'SMS': 'SMS',
      'WHATSAPP': 'WhatsApp',
      'EMAIL': 'Email'
    };
    return canalMap[canal] || this.formatSnakeCase(canal);
  }

  /**
   * Formatea el método de contacto para mostrar
   */
  private formatMetodoDisplay(metodo: string | undefined): string {
    if (!metodo) return '-';
    const metodoMap: { [key: string]: string } = {
      'GESTION_MANUAL': 'Manual',
      'GESTION_PROGRESIVO': 'Progresivo',
      'GESTION_PREDICTIVO': 'Predictivo',
      'GESTION_AUTOMATICA': 'Automática'
    };
    return metodoMap[metodo] || this.formatSnakeCase(metodo);
  }

  /**
   * Formatea el estado de pago para mostrar
   */
  private formatEstadoPagoDisplay(estado: string | undefined | null): string {
    if (!estado) return '-';
    const estadoMap: { [key: string]: string } = {
      'PENDIENTE': 'Pendiente',
      'PAGADA': 'Pagada',
      'VENCIDA': 'Vencida',
      'PARCIAL': 'Parcial',
      'CANCELADA': 'Cancelada',
      'EN_EVALUACION': 'En evaluacion'
    };
    return estadoMap[estado] || this.formatSnakeCase(estado);
  }

  /**
   * Unifica Canal + Método en una sola columna "VÍA"
   * Ej: "Llamada Sal. / Manual", "WhatsApp", "Manual"
   */
  private formatViaDisplay(canal: string | undefined, metodo: string | undefined): { text: string; cssClass: string } {
    const canalCorto: { [key: string]: string } = {
      'LLAMADA_SALIENTE': 'Llam. Sal.',
      'LLAMADA_ENTRANTE': 'Llam. Ent.',
      'SMS': 'SMS',
      'WHATSAPP': 'WhatsApp',
      'EMAIL': 'Email'
    };
    const metodoCorto: { [key: string]: string } = {
      'GESTION_MANUAL': 'Manual',
      'GESTION_PROGRESIVO': 'Progresivo',
      'GESTION_PREDICTIVO': 'Predictivo',
      'GESTION_AUTOMATICA': 'Automática'
    };

    const canalText = canal ? (canalCorto[canal] || this.formatSnakeCase(canal)) : '';
    const metodoText = metodo ? (metodoCorto[metodo] || this.formatSnakeCase(metodo)) : '';

    let text = '';
    if (canalText && metodoText) {
      text = `${canalText} / ${metodoText}`;
    } else {
      text = canalText || metodoText || '-';
    }

    // CSS class basado en el canal (más visual) o método
    let cssClass = 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300';
    if (canal?.includes('SALIENTE')) {
      cssClass = 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300';
    } else if (canal?.includes('ENTRANTE')) {
      cssClass = 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300';
    } else if (canal === 'WHATSAPP') {
      cssClass = 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300';
    } else if (metodo === 'GESTION_PROGRESIVO') {
      cssClass = 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300';
    } else if (metodo === 'GESTION_PREDICTIVO') {
      cssClass = 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300';
    }

    return { text, cssClass };
  }

  /**
   * Formatea la promesa de pago de forma compacta
   * Ej: "S/1,200 · 3 cuotas · 15/03"
   */
  private formatPromesaCompacta(monto: number | undefined, totalCuotas: number | undefined, fechaPrimeraCuota: string | undefined): string {
    if (!monto || monto <= 0) return '';

    const parts: string[] = [];
    parts.push(this.fmt.currency(monto, { minimumFractionDigits: 0, maximumFractionDigits: 2 }));

    if (totalCuotas && totalCuotas > 0) {
      parts.push(`${totalCuotas} cuota${totalCuotas > 1 ? 's' : ''}`);
    }

    if (fechaPrimeraCuota) {
      // fecha compacta (día/mes) siguiendo el idioma del navegador
      const f = this.fmt.date(fechaPrimeraCuota, { day: '2-digit', month: '2-digit' });
      if (f) parts.push(f);
    }

    return parts.join(' · ');
  }

  /**
   * Convierte SNAKE_CASE a Title Case
   * Ejemplo: "LLAMADA_SALIENTE" -> "Llamada Saliente"
   */
  private formatSnakeCase(value: string): string {
    if (!value) return '-';
    return value
      .toLowerCase()
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  onContactResultChange() {
    this.managementForm.tipoGestion = '';
    this.managementForm.motivoNoPago = '';
  }

  onManagementTypeChange() {
  }

  showManagementType(): boolean {
    return this.managementForm.resultadoContacto === 'CPC' || this.managementForm.resultadoContacto === 'CTT';
  }

  usesHierarchicalClassifications(): boolean {
    const levels = this.hierarchyLevels();
    return levels.length > 0 && levels[0].length > 0;
  }

  getTypificationsForLevel(levelIndex: number): any[] {
    const levels = this.hierarchyLevels();
    return levels[levelIndex] || [];
  }

  onClassificationLevelChange(levelIndex: number, value: string) {
    const newSelections = [...this.selectedClassifications()];
    newSelections[levelIndex] = value;

    this.selectedClassifications.set(newSelections.slice(0, levelIndex + 1));

    // Canal de pago (REQ-074): se vuelve a elegir con cada opción, y la lista se lee al llegar a una promesa o cancelación
    this.canalPagoId.set(null);
    if (this.esPromesaOCancelacion()) {
      this.cargarCanalesPago();
    }

    // Resetear señales de continuidad y bloqueo de promesa activa al cambiar tipificación
    this.resetContinuidadState();
    this.resetPromesaActivaState();
    this.showPromesaVencidaGraciaBlocking.set(false);

    if (levelIndex === 0) {
      this.camposDeRama.set(this.camposDeRamaPorNivel1.get(value) ?? []);
      this.valoresDeRama.set({});
      this.managementForm.clasificacionNivel1 = value;
      this.managementForm.clasificacionNivel2 = '';
      this.managementForm.clasificacionNivel3 = '';
    } else if (levelIndex === 1) {
      this.managementForm.clasificacionNivel2 = value;
      this.managementForm.clasificacionNivel3 = '';
    } else if (levelIndex === 2) {
      this.managementForm.clasificacionNivel3 = value;
    }

    if (value) {
      this.managementForm.tipoGestion = value;
      const numValue = Number(value);
      if (!isNaN(numValue) && numValue > 0) {
        this.loadDynamicFields(numValue);

        // Detectar si es tipificación CONTINUIDAD (nivel 2)
        this.checkIfContinuidad(numValue);

        // Detectar si es tipificación PROMESA DE PAGO y validar promesas activas
        this.checkIfPromesaPago(numValue);
      } else {
        this.dynamicFields.set([]);
        this.dynamicFieldValues.set({});
        this.isLeafClassification.set(false);
      }
    } else {
      const lastValid = this.selectedClassifications().filter(v => v).pop();
      this.managementForm.tipoGestion = lastValid || '';
      this.dynamicFields.set([]);
      this.dynamicFieldValues.set({});
      this.isLeafClassification.set(false);
    }
  }

  /** Lista que una tipificación pasa a todas sus opciones (motivo de no pago). */
  private esCampoDeRama(f: any): boolean {
    return f.aplicaADescendientes === true && String(f.fieldType).toLowerCase() === 'select';
  }

  private aCampoDeRama(f: any): FieldConfig {
    return {
      id: f.fieldCode, label: f.fieldName, type: 'select', required: !!f.isRequired, displayOrder: f.displayOrder || 0,
      options: (f.options || []).map((opt: any) => typeof opt === 'string' ? { value: opt, label: opt } : { value: opt.value || opt, label: opt.label || opt })
    } as FieldConfig;
  }

  elegirValorDeRama(campoId: string, valor: string) {
    this.valoresDeRama.update(v => ({ ...v, [campoId]: valor }));
  }

  /**
   * Resetea el estado de continuidad
   */
  private resetContinuidadState() {
    this.esContinuidad.set(false);
    this.continuidadData.set(null);
    this.continuidadError.set(null);
    this.isLoadingContinuidad.set(false);
  }

  /**
   * Verifica si la tipificación seleccionada es CONTINUIDAD y valida si aplica
   */
  private checkIfContinuidad(typificationId: number) {
    const allTypifications = this.managementClassifications();
    // Comparar con == para manejar string vs number (ej: '70' == 70)
    const selected = allTypifications.find((c: any) => String(c.id) === String(typificationId));

    if (!selected) {
      console.log('[CONTINUIDAD] No se encontró tipificación con ID:', typificationId);
      return;
    }

    // Verificar si el código es CON o el label contiene CONTINUIDAD (case insensitive)
    const isContinuidad = selected.codigo?.toUpperCase() === 'CON' ||
                          selected.label?.toUpperCase()?.includes('CONTINUIDAD') ||
                          this.apiSystemConfigService.accionBase((selected as any).idTipificacionBase) === 'CONTINUIDAD';

    console.log('[CONTINUIDAD] Verificando tipificación:', selected.codigo, selected.label, '- Es continuidad:', isContinuidad);

    if (isContinuidad) {
      console.log('[CONTINUIDAD] Tipificación CONTINUIDAD detectada:', selected.codigo, selected.label);
      this.esContinuidad.set(true);
      this.verificarContinuidadCliente();
    }
  }

  /**
   * Verifica si la tipificación seleccionada es PROMESA DE PAGO y si el cliente
   * ya tiene una promesa activa, mostrando un mensaje de bloqueo proactivo
   */
  private checkIfPromesaPago(typificationId: number) {
    const allTypifications = this.managementClassifications();
    const selected = allTypifications.find((c: any) => String(c.id) === String(typificationId));

    if (!selected) {
      console.log('[PROMESA-CHECK] No se encontró tipificación con ID:', typificationId);
      return;
    }

    // Verificar si el código es PP (Promesa de Pago) o el label contiene "PROMESA DE PAGO"
    // También verificar allowsInstallmentSelection que indica que genera cronograma
    const isPromesaPago = selected.codigo?.toUpperCase() === 'PP' ||
                          selected.label?.toUpperCase()?.includes('PROMESA DE PAGO') ||
                          selected.allowsInstallmentSelection === true ||
                          this.apiSystemConfigService.accionBase((selected as any).idTipificacionBase) === 'PROMESA';

    console.log('[PROMESA-CHECK] Verificando tipificación:', selected.codigo, selected.label,
                '- Es promesa de pago:', isPromesaPago,
                '- allowsInstallmentSelection:', selected.allowsInstallmentSelection);

    if (isPromesaPago) {
      // Verificar si el cliente tiene promesas activas
      const activeSchedules = this.promesasActivasDeLaCuenta();
      const schedulesWithPending = activeSchedules.filter(schedule => schedule.cuotasPendientes > 0);
      const renovacion = this.balonARenovar(selected.codigo);

      if (renovacion) {
        this.resetPromesaActivaState();
        this.renovacionBalon.set(renovacion);
      } else if (schedulesWithPending.length > 0) {
        // Calcular total de cuotas pendientes
        const totalPending = schedulesWithPending.reduce((sum, schedule) => sum + schedule.cuotasPendientes, 0);

        console.log('[PROMESA-CHECK] ⚠️ Cliente tiene', totalPending, 'cuota(s) pendiente(s) en',
                    schedulesWithPending.length, 'promesa(s) activa(s)');

        this.showPromesaActivaBlocking.set(true);
        this.promesaActivaPendingCount.set(totalPending);
      } else {
        this.resetPromesaActivaState();
      }

      // Verificar período de gracia de una promesa vencida de otro asesor (Regla B)
      const gracia = this.promesaVencidaGracia();
      const currentUser = this.authService.getCurrentUser();
      const esOtroAsesor = gracia?.idAgente != null && gracia.idAgente !== currentUser?.id;
      if (gracia?.enGracia && esOtroAsesor) {
        console.log('[PROMESA-CHECK] ⚠️ Cliente en período de gracia de', gracia.nombreAgente, 'hasta', gracia.finGracia);
        this.showPromesaVencidaGraciaBlocking.set(true);
      } else {
        this.showPromesaVencidaGraciaBlocking.set(false);
      }
    } else {
      this.resetPromesaActivaState();
      this.showPromesaVencidaGraciaBlocking.set(false);
    }
  }

  /**
   * Resetea el estado de bloqueo de promesa activa
   */
  private resetPromesaActivaState() {
    this.showPromesaActivaBlocking.set(false);
    this.promesaActivaPendingCount.set(0);
    this.renovacionBalon.set(null);
  }

  /**
   * Verifica si un cronograma específico tiene cuotas EN_EVALUACION
   */
  hasScheduleEnEvaluacion(schedule: any): boolean {
    return schedule.installments?.some((c: any) => c.status === 'EN_EVALUACION') || false;
  }

  /**
   * Llama al backend para verificar si el cliente puede crear promesa de continuidad
   */
  private verificarContinuidadCliente() {
    const documento = this.customerData()?.numero_documento;

    if (!documento) {
      console.warn('[CONTINUIDAD] No hay documento del cliente');
      this.continuidadError.set('No se encontró el documento del cliente');
      return;
    }

    console.log('[CONTINUIDAD] Verificando continuidad para documento:', documento);
    this.isLoadingContinuidad.set(true);
    this.continuidadError.set(null);

    this.managementService.verificarContinuidad(documento).subscribe({
      next: (response) => {
        console.log('[CONTINUIDAD] Respuesta:', response);
        this.isLoadingContinuidad.set(false);

        if (response.aplica) {
          this.continuidadData.set(response);
          this.continuidadError.set(null);
          console.log('[CONTINUIDAD] Aplica! Saldo restante:', response.saldoRestante);
        } else {
          this.continuidadData.set(null);
          this.continuidadError.set(response.mensaje || 'No aplica continuidad para este cliente');
          console.log('[CONTINUIDAD] No aplica:', response.mensaje);
        }
      },
      error: (error) => {
        console.error('[CONTINUIDAD] Error al verificar:', error);
        this.isLoadingContinuidad.set(false);
        this.continuidadData.set(null);
        this.continuidadError.set('Error al verificar continuidad');
      }
    });
  }

  private dynamicFieldsReqId = 0;

  private loadDynamicFields(typificationId: number) {
    const reqId = ++this.dynamicFieldsReqId;
    // Cargar campos dinámicos desde el backend
    this.lastDynamicFieldsTypificationId = typificationId;
    this.dynamicFieldsError.set(null);
    this.isLoadingDynamicFields.set(true);
    this.apiSystemConfigService.getClassificationFields(typificationId)
      .pipe(
        // El flag baja SIEMPRE: si no, una excepción dentro del next dejaba el
        // "Cargando campos adicionales..." colgado para siempre.
        finalize(() => {
          if (reqId === this.dynamicFieldsReqId) {
            this.isLoadingDynamicFields.set(false);
          }
        })
      )
      .subscribe({
      next: (response) => {
        // Respuesta obsoleta (el asesor ya cambió de nivel): descartarla para que
        // no pise el schema del nivel actual.
        if (reqId !== this.dynamicFieldsReqId) { return; }
        this.isLeafClassification.set(response.isLeaf);

        // Las listas que una tipificación pasa a sus opciones (motivo de no pago) se piden junto al
        // nivel 1 y no en el formulario del detalle. Llegan con el nivel 1 (propias) o con el detalle
        // (heredadas); se toman de la que responda, por si el asesor cambió de nivel antes.
        const todos: any[] = response.fields || [];
        const actuales = this.camposDeRama();
        const nuevos = todos.filter(f => this.esCampoDeRama(f) && !actuales.some(c => c.id === f.fieldCode))
          .map(f => this.aCampoDeRama(f));
        if (nuevos.length) {
          this.camposDeRama.set([...actuales, ...nuevos]);
        }
        const propios = todos.filter(f => !this.esCampoDeRama(f));
        this.dynamicFields.set(propios);

        // Convertir campos del backend al formato MetadataSchema
        // Los tipos ya vienen en lowercase desde el backend, no necesitan conversión
        const fieldConfigs: FieldConfig[] = propios.map((field: any, index: number) => {
          return {
          id: field.fieldCode,
          label: field.fieldName,
          type: field.fieldType.toLowerCase(), // Asegurar lowercase por compatibilidad
          required: field.isRequired || false,
          placeholder: field.description || '',
          helpText: field.description,
          displayOrder: field.displayOrder || 0,
          // Para campos select, mapear options
          options: field.options ? field.options.map((opt: any) => {
            if (typeof opt === 'string') {
              return { value: opt, label: opt };
            }
            return { value: opt.value || opt, label: opt.label || opt };
          }) : undefined,
          min: field.validationRules?.min,
          max: field.validationRules?.max,
          minLength: field.validationRules?.minLength,
          maxLength: field.validationRules?.maxLength,
          // Para campos tipo tabla, incluir columnas
          columns: field.fieldType.toLowerCase() === 'table' && field.columns ? field.columns.map((col: any) => ({
            id: col.id || col.fieldCode,
            label: col.label || col.fieldName,
            type: (col.type || col.fieldType).toLowerCase(), // Asegurar lowercase
            required: col.required || col.isRequired || false,
            // Para columnas tipo select, mapear options
            options: col.options ? col.options.map((opt: any) => {
              if (typeof opt === 'string') {
                return { value: opt, label: opt };
              }
              return { value: opt.value || opt, label: opt.label || opt };
            }) : undefined
          })) : undefined,
          allowAddRow: field.fieldType.toLowerCase() === 'table',
          allowDeleteRow: field.fieldType.toLowerCase() === 'table',
          minRows: field.minRows || 0,
          maxRows: field.maxRows,
          // For table fields, copy linkedToField property if present
          ...(field.linkedToField && { linkedToField: field.linkedToField })
          };
        });

        const schema: MetadataSchema = {
          fields: fieldConfigs
        };

        this.dynamicFieldsSchema.set(schema);

        // Check if there's a payment_schedule field and load its enabled options
        const paymentScheduleField = (response.fields || []).find((f: any) =>
          f.fieldType.toLowerCase() === 'payment_schedule'
        );
        if (paymentScheduleField && paymentScheduleField.id) {
          this.paymentScheduleFieldId.set(paymentScheduleField.id);
          this.loadEnabledPaymentOptions(paymentScheduleField.id);
        } else {
          this.paymentScheduleFieldId.set(null);
          this.enabledPaymentOptions.set([]);
          this.hasPaymentOptionsConfig.set(false);
        }

        // Check if this is a payment typification and load schedules
        this.checkAndLoadPaymentSchedules();
      },
      error: (error) => {
        if (reqId !== this.dynamicFieldsReqId) { return; }
        console.error('Error cargando campos dinámicos:', error);
        this.isLeafClassification.set(false);
        this.dynamicFields.set([]);
        this.dynamicFieldsSchema.set(null);
        this.dynamicFieldsError.set(
          error?.error?.message || error?.message || 'No se pudo contactar al servidor.'
        );
      }
    });
  }

  /**
   * Reintenta la carga de los campos dinámicos de la última tipificación seleccionada.
   */
  reintentarCamposDinamicos() {
    if (this.lastDynamicFieldsTypificationId !== null) {
      this.loadDynamicFields(this.lastDynamicFieldsTypificationId);
    }
  }

  /**
   * Loads enabled payment options for a payment_schedule field
   * Uses getOpcionesCampo to get ALL options (to know if config exists)
   * then filters to only show enabled ones
   */
  private loadEnabledPaymentOptions(fieldId: number) {
    console.log('[PAYMENT] Loading options for field ID:', fieldId);

    // Get ALL options (enabled and disabled) to know if config exists
    this.typificationV2Service.getOpcionesCampo(fieldId, this.selectedSubPortfolioId).subscribe({
      next: (allOpciones) => {
        // If there are any options in DB, config has been initialized
        const hasConfig = allOpciones && allOpciones.length > 0;
        this.hasPaymentOptionsConfig.set(hasConfig);

        // Filter only enabled options
        const enabledOpciones = hasConfig
          ? allOpciones.filter(o => o.estaHabilitada)
          : [];

        console.log('[PAYMENT] Options config exists:', hasConfig, '| Total:', allOpciones?.length || 0, '| Enabled:', enabledOpciones.length);
        this.enabledPaymentOptions.set(enabledOpciones);
      },
      error: (error) => {
        console.warn('[PAYMENT] Error loading options, showing all amounts:', error);
        // If error, assume no config exists → show all amounts
        this.hasPaymentOptionsConfig.set(false);
        this.enabledPaymentOptions.set([]);
      }
    });
  }

  /**
   * Checks if the current selected typification requires payment
   * and loads active schedules if needed
   */
  private checkAndLoadPaymentSchedules() {
    // Get the currently selected typification
    const selected = this.selectedClassifications();
    if (selected.length === 0) {
      this.showScheduleHelper.set(false);
      return;
    }

    const lastSelectedId = selected[selected.length - 1];
    const allTypifications = this.managementClassifications();
    const currentClass = allTypifications.find((c: any) => c.id.toString() === lastSelectedId);

    // Check if this typification requires payment (codes: PC, PT, PP, PPT)
    if (currentClass && currentClass.requiere_pago) {
      console.log('[SCHEDULE] Payment typification detected:', currentClass.codigo);
      console.log('[DEBUG-SCHEDULE] Full typification object:', currentClass);
      console.log('[DEBUG-SCHEDULE] suggestsFullAmount:', currentClass.suggestsFullAmount);
      console.log('[DEBUG-SCHEDULE] allowsInstallmentSelection:', currentClass.allowsInstallmentSelection);
      console.log('[DEBUG-SCHEDULE] requiresManualAmount:', currentClass.requiresManualAmount);
      this.loadActiveSchedules();
    } else {
      this.showScheduleHelper.set(false);
      this.activeSchedules.set([]);
    }
  }

  /**
   * Loads active payment schedules for the current customer
   */
  private loadActiveSchedules() {
    // Usar documento en lugar de ID para buscar cronogramas
    const documento = this.customerData()?.numero_documento;
    if (!documento) {
      console.log('[SCHEDULE] No hay documento del cliente, omitiendo carga de cronogramas');
      return;
    }
    console.log('[SCHEDULE] Loading active schedules for documento:', documento);

    this.isLoadingSchedules.set(true);
    this.managementService.getActiveSchedulesByDocumento(documento).subscribe({
      next: (schedules) => {
        console.log('[SCHEDULE] Active schedules loaded:', schedules);
        this.activeSchedules.set(schedules);
        this.showScheduleHelper.set(schedules.length > 0);
        this.isLoadingSchedules.set(false);

        // Auto-suggest payment amount from next pending installment
        if (schedules.length > 0) {
          this.suggestPaymentAmount(schedules[0]);
        }
      },
      error: (error) => {
        console.error('[SCHEDULE] Error loading schedules:', error);
        this.isLoadingSchedules.set(false);
        this.showScheduleHelper.set(false);
      }
    });
  }

  /**
   * Suggests payment amount based on next pending installment
   */
  private suggestPaymentAmount(schedule: any) {
    if (!schedule.installments || schedule.installments.length === 0) return;

    // Find first pending installment
    const pendingInstallment = schedule.installments
      .filter((inst: any) => inst.status.status === 'PENDING') // Corregido: el backend usa 'PENDING' en inglés
      .sort((a: any, b: any) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];

    if (pendingInstallment) {
      console.log('[SCHEDULE] Suggested payment amount:', pendingInstallment.amount);

      // Pre-fill the payment amount in managementForm if not already set
      if (!this.managementForm.montoPago) {
        this.managementForm.montoPago = pendingInstallment.amount.toFixed(2);
      }

      // Also pre-fill the dynamic fields for compatibility
      const currentValues = { ...this.dynamicFieldValues() };
      if (!currentValues['monto_pagado']) {
        currentValues['monto_pagado'] = pendingInstallment.amount;
        this.dynamicFieldValues.set(currentValues);
      }
    }
  }

  /**
   * Applies full payment from schedule
   */
  // Force recompile
  applyFullSchedulePayment() {
    const schedules = this.activeSchedules();
    if (schedules.length === 0) return;

    const schedule = schedules[0];
    const pendingAmount = this.calculatePendingAmount(schedule);

    console.log('[BUTTON] Pagar Todo clicked. Amount:', pendingAmount);

    // Buscar el campo de monto en el schema
    const schema = this.dynamicFieldsSchema();
    const montoField = schema?.fields.find(f =>
      f.type === 'currency' || f.id.toLowerCase().includes('monto')
    );

    if (montoField) {
      console.log('[BUTTON] Found monto field:', montoField.id);

      // Actualizar el signal de actualizaciones externas
      const updates: any = {};
      updates[montoField.id] = pendingAmount;

      // Si hay campo saldo_pendiente, calcularlo (será 0 porque se paga todo)
      const hasSaldoField = schema?.fields.some(f => f.id === 'saldo_pendiente');
      if (hasSaldoField) {
        updates.saldo_pendiente = 0; // Al pagar todo, el saldo pendiente es 0
        console.log('[BUTTON] Saldo pendiente será 0 (pago total)');

        // Actualizar también dynamicFieldValues para que la validación pase
        const currentValues = { ...this.dynamicFieldValues() };
        currentValues[montoField.id] = pendingAmount;
        currentValues.saldo_pendiente = 0;
        this.dynamicFieldValues.set(currentValues);
      }

      this.externalFieldUpdates.set(updates);
      console.log('[BUTTON] Updated externalFieldUpdates:', updates);

      // Limpiar después de un breve delay para permitir futuras actualizaciones
      setTimeout(() => this.externalFieldUpdates.set({}), 100);
    } else {
      console.warn('[BUTTON] No se encontró campo de monto en el schema');
    }
  }

  /**
   * Applies next installment payment
   */
  applyNextInstallmentPayment() {
    console.log('[BUTTON-PP] Usar Próxima Cuota clicked!');
    const schedules = this.activeSchedules();
    console.log('[BUTTON-PP] Active schedules:', schedules);

    if (schedules.length === 0) {
      console.warn('[BUTTON-PP] No schedules found');
      return;
    }

    const schedule = schedules[0];
    console.log('[BUTTON-PP] Using schedule:', schedule);
    console.log('[BUTTON-PP] Schedule installments:', schedule.installments);

    const pendingInstallments = schedule.installments
      .filter((inst: any) => {
        console.log('[BUTTON-PP] Checking installment:', inst, 'Status:', inst.status?.status);
        return inst.status.status === 'PENDING'; // Corregido: el backend usa 'PENDING' en inglés
      });

    console.log('[BUTTON-PP] Pending installments:', pendingInstallments);

    const pendingInstallment = pendingInstallments
      .sort((a: any, b: any) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];

    console.log('[BUTTON-PP] Next pending installment:', pendingInstallment);

    if (pendingInstallment) {
      console.log('[BUTTON-PP] Usar Próxima Cuota - Amount:', pendingInstallment.amount);

      // Buscar el campo de monto en el schema
      const schema = this.dynamicFieldsSchema();
      const montoField = schema?.fields.find(f =>
        f.type === 'currency' || f.id.toLowerCase().includes('monto')
      );

      if (montoField) {
        console.log('[BUTTON-PP] Found monto field:', montoField.id);

        // Actualizar el signal de actualizaciones externas
        const updates: any = {};
        updates[montoField.id] = pendingInstallment.amount;

        // Si hay campo saldo_pendiente, calcularlo
        const hasSaldoField = schema?.fields.some(f => f.id === 'saldo_pendiente');
        if (hasSaldoField) {
          const totalPendiente = this.calculatePendingAmount(schedule);
          const saldoPendiente = Math.max(0, totalPendiente - pendingInstallment.amount);
          updates.saldo_pendiente = saldoPendiente;
          console.log('[BUTTON-PP] Saldo pendiente calculado:', saldoPendiente, '= Total', totalPendiente, '- Monto', pendingInstallment.amount);

          // Actualizar también dynamicFieldValues para que la validación pase
          const currentValues = { ...this.dynamicFieldValues() };
          currentValues[montoField.id] = pendingInstallment.amount;
          currentValues.saldo_pendiente = saldoPendiente;
          this.dynamicFieldValues.set(currentValues);
        }

        this.externalFieldUpdates.set(updates);
        console.log('[BUTTON-PP] Updated externalFieldUpdates:', updates);

        // Limpiar después de un breve delay para permitir futuras actualizaciones
        setTimeout(() => this.externalFieldUpdates.set({}), 100);
      } else {
        console.warn('[BUTTON-PP] No se encontró campo de monto en el schema');
      }
    } else {
      console.warn('[BUTTON-PP] No pending installment found');
    }
  }

  /**
   * Calculates total pending amount from schedule
   */
  calculatePendingAmount(schedule: any): number {
    console.log('[CALC] Schedule:', schedule);
    console.log('[CALC] Installments:', schedule.installments);
    const pendingInstallments = schedule.installments
      .filter((inst: any) => {
        console.log('[CALC] Installment status:', inst.status, 'Status value:', inst.status?.status);
        return inst.status.status === 'PENDING'; // Corregido: el backend usa 'PENDING' en inglés
      });
    console.log('[CALC] Pending installments:', pendingInstallments);
    const total = pendingInstallments.reduce((sum: number, inst: any) => sum + inst.amount, 0);
    console.log('[CALC] Total pending amount:', total);
    return total;
  }

  /**
   * Gets pending installments from schedule
   */
  protected getPendingInstallments(schedule: any): any[] {
    if (!schedule.installments) return [];
    return schedule.installments
      .filter((inst: any) => inst.status.status === 'PENDING') // Corregido: el backend usa 'PENDING' en inglés
      .sort((a: any, b: any) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  }

  /**
   * Maneja cambios en los campos dinámicos del componente
   * Calcula saldo_pendiente en tiempo real para mostrar a la asesora
   * También se calcula en backend al guardar para histórico
   */
  onDynamicFieldsChange(data: any) {
    this.dynamicFieldValues.set(data);

    // Calcular saldo pendiente en tiempo real cuando cambia monto_pagado
    if (data.monto_pagado !== undefined && data.monto_pagado !== null) {
      this.calculateAndUpdatePendingBalance(data.monto_pagado);
    }
  }

  /**
   * Calcula y actualiza el saldo pendiente en tiempo real
   * para que la asesora pueda informar al cliente
   * Fórmula: Saldo Pendiente = (Suma de cuotas pendientes) - (Monto Pagado)
   */
  private calculateAndUpdatePendingBalance(montoPagado: number) {
    const schedules = this.activeSchedules();

    if (schedules.length === 0) {
      console.log('[SALDO] No hay cronogramas activos');
      return;
    }

    const schedule = schedules[0];
    const totalPendiente = this.calculatePendingAmount(schedule);
    const saldoPendiente = Math.max(0, totalPendiente - (montoPagado || 0));

    console.log('[SALDO] Total pendiente:', totalPendiente);
    console.log('[SALDO] Monto pagado:', montoPagado);
    console.log('[SALDO] Saldo pendiente calculado:', saldoPendiente);

    // Actualizar el campo saldo_pendiente para que la asesora lo vea
    const schema = this.dynamicFieldsSchema();
    const hasSaldoField = schema?.fields.some(f => f.id === 'saldo_pendiente');

    if (hasSaldoField) {
      console.log('[SALDO] Actualizando campo saldo_pendiente con:', saldoPendiente);

      // Actualizar tanto en el componente hijo (para mostrar) como en dynamicFieldValues (para validación)
      const updates: any = { saldo_pendiente: saldoPendiente };
      this.externalFieldUpdates.set(updates);

      // También actualizar directamente dynamicFieldValues para que la validación pase
      const currentValues = { ...this.dynamicFieldValues() };
      currentValues.saldo_pendiente = saldoPendiente;
      this.dynamicFieldValues.set(currentValues);

      setTimeout(() => this.externalFieldUpdates.set({}), 100);
    }
  }

  getDynamicLevelLabel(levelIndex: number): string {
    if (levelIndex === 0) {
      const level1 = this.hierarchyLevels()[0] || [];
      if (level1.length === 0) return 'Nivel 1';
      const codes = level1.map((c: any) => c.codigo);
      if (codes.includes('RP') || codes.includes('CSA')) {
        return 'Tipo de Resultado';
      }
      return 'Categoría Principal';
    }

    const parentIndex = levelIndex - 1;
    const parentId = this.selectedClassifications()[parentIndex];

    if (!parentId) return `Nivel ${levelIndex + 1}`;

    const parent = this.managementClassifications().find(c => c.id == parentId);
    if (!parent) return `Nivel ${levelIndex + 1}`;

    if (levelIndex === 1) {
      const labelMap: Record<string, string> = {
        'RP': 'Intención de Pago',
        'CSA': 'Motivo de No Atención',
        'SC': 'Razón de No Contacto',
        'GA': 'Tipo de Gestión'
      };
      return labelMap[parent.codigo] || `Detalle de ${parent.label}`;
    }

    return `Detalle de ${parent.label}`;
  }

  shouldShowLevel(levelIndex: number): boolean {
    if (levelIndex === 0) {
      return this.usesHierarchicalClassifications();
    }

    const previousLevel = levelIndex - 1;
    const previousValue = this.selectedClassifications()[previousLevel];

    if (!previousValue) return false;

    const options = this.getTypificationsForLevel(levelIndex);
    return options.length > 0;
  }

  /**
   * Formatea el nombre de un campo de la tabla ini_* para mostrarlo de forma legible
   * Convierte snake_case a Title Case y aplica traducciones comunes
   */
  formatFieldLabel(fieldName: string): string {
    // Traducciones comunes de campos de cobranza
    const translations: Record<string, string> = {
      'deuda_total': 'Deuda Total',
      'saldo_total': 'Saldo Total',
      'saldo_capital': 'Saldo Capital',
      'capital': 'Capital',
      'deuda_capital': 'Deuda Capital',
      'intereses': 'Intereses',
      'intereses_vencidos': 'Intereses Vencidos',
      'mora': 'Mora',
      'mora_acumulada': 'Mora Acumulada',
      'deuda_mora': 'Deuda Mora',
      'gastos': 'Gastos',
      'gastos_cobranza': 'Gastos Cobranza',
      'monto_original': 'Monto Original',
      'monto_desembolso': 'Monto Desembolso',
      'saldo_vencido': 'Saldo Vencido',
      'cuota_vencida': 'Cuota Vencida',
      'cuotas_vencidas': 'Cuotas Vencidas',
      'monto_cuota': 'Monto Cuota',
      'dias_mora': 'Días Mora',
      'monto_minimo': 'Monto Mínimo',
      'monto_total': 'Monto Total',
      'deuda': 'Deuda',
      'saldo': 'Saldo'
    };

    // Buscar traducción exacta
    const lowerField = fieldName.toLowerCase();
    if (translations[lowerField]) {
      return translations[lowerField];
    }

    // Si no hay traducción, convertir snake_case a Title Case
    return fieldName
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  }

  /** Símbolo de los montos del cliente: US$ si su columna MONEDA dice dólares; si no la tiene, S/. */
  simboloMoneda = computed(() => {
    const datos = this.rawClientData();
    const clave = Object.keys(datos).find(k => k.toLowerCase() === 'moneda');
    const moneda = clave ? String(datos[clave] ?? '').trim().toUpperCase() : '';
    return ['USD', 'US$', 'DOLARES', 'DÓLARES', 'DOLAR', 'DÓLAR'].includes(moneda) ? 'US$' : 'S/';
  });

  /** Formatea un monto del cliente con el símbolo de su moneda: «S/ 1,234.56». */
  formatCurrency(value: number): string {
    const numero = this.fmt.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return numero ? `${this.simboloMoneda()} ${numero}` : '';
  }

  /**
   * Formatea un valor según el formato de visualización configurado
   */
  formatByType(field: { value: number; formato: string; rawValue: string }): string {
    switch (field.formato) {
      case 'PORCENTAJE':
        // El valor viene como fracción (ej. 0.5 = 50%), por eso se multiplica x100.
        // min 0 / max 2 decimales → "50%", "65%", "12.5%" (sin ceros de más).
        return this.fmt.number(field.value * 100, { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + '%';
      case 'NUMERO':
        return this.fmt.number(field.value);
      case 'TEXTO':
        return field.rawValue;
      case 'MONEDA':
      default:
        return this.formatCurrency(field.value);
    }
  }

  /**
   * Parsea una fecha string (YYYY-MM-DD) a Date en timezone local.
   * Evita el bug de timezone donde new Date("YYYY-MM-DD") interpreta como UTC.
   */
  private parseDateLocal(dateString: string): Date {
    if (!dateString) return new Date();
    const [year, month, day] = dateString.split('T')[0].split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  private toDateInputValue(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  purchaseOrder(): string {
    const rawValue = this.rawClientData()['orden_compra'];
    return rawValue === undefined || rawValue === null ? '' : String(rawValue).trim().toUpperCase();
  }

  purchasePeriod(): string {
    const rawValue = this.rawClientData()['periodo_compra'];
    if (rawValue === undefined || rawValue === null || rawValue === '') return '';

    const digits = String(rawValue).replace(/\D/g, '');
    if (digits.length < 6) return String(rawValue).trim();

    const year = digits.slice(0, 4);
    const month = digits.slice(4, 6);
    const monthNumber = Number(month);
    if (monthNumber < 1 || monthNumber > 12) return String(rawValue).trim();

    return `${month}/${year}`;
  }

  hasRightPanelClientData(): boolean {
    return Object.keys(this.rawClientData()).length > 0;
  }

  purchaseBlockClass(): string {
    switch (this.purchaseOrder()) {
      case 'PRIMERA':
        return 'bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300';
      case 'SEGUNDA':
        return 'bg-[#E9F8F6] text-[#4DB3A7] dark:bg-[#123C38] dark:text-[#4DB3A7]';
      default:
        return 'bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300';
    }
  }

  purchaseColumnClass(): string {
    return 'bg-white dark:bg-slate-900';
  }

  purchaseSummaryClass(): string {
    return '';
  }

  purchaseTextClass(): string {
    switch (this.purchaseOrder()) {
      case 'PRIMERA':
        return this.themeService.isDarkMode() ? 'text-red-300' : 'text-red-800';
      case 'SEGUNDA':
        return 'text-[#4DB3A7]';
      default:
        return this.themeService.isDarkMode() ? 'text-red-300' : 'text-red-800';
    }
  }

  purchaseAccentTextClass(): string {
    switch (this.purchaseOrder()) {
      case 'PRIMERA':
        return this.themeService.isDarkMode() ? 'text-orange-400' : 'text-orange-700';
      case 'SEGUNDA':
        return 'text-[#4DB3A7]';
      default:
        return this.themeService.isDarkMode() ? 'text-orange-400' : 'text-orange-700';
    }
  }

  purchaseSelectedRowClass(): string {
    switch (this.purchaseOrder()) {
      case 'PRIMERA':
        return 'ring-1 ring-red-500 bg-red-100 dark:bg-red-950/40';
      case 'SEGUNDA':
        return 'ring-1 ring-[#4DB3A7] bg-[#D8F1ED] dark:bg-[#123C38]';
      default:
        return 'ring-1 ring-red-500 bg-red-100 dark:bg-red-950/40';
    }
  }

  purchaseSelectedTextClass(): string {
    switch (this.purchaseOrder()) {
      case 'PRIMERA':
        return 'text-red-700 dark:text-red-300';
      case 'SEGUNDA':
        return 'text-[#228E82] dark:text-[#4DB3A7]';
      default:
        return 'text-red-700 dark:text-red-300';
    }
  }

  /**
   * Obtiene las clases CSS para cada fila de montos según su índice
   * Alterna entre 2 colores para mejor visualización
   */
  getAmountRowClass(index: number): string {
    const colorsByOrder: Record<string, string[]> = {
      PRIMERA: [
        'bg-white !text-black dark:bg-slate-900 dark:!text-red-300',
        'bg-slate-50 !text-black dark:bg-slate-800 dark:!text-red-300',
      ],
      SEGUNDA: [
        'bg-white !text-black dark:bg-slate-900 dark:!text-[#4DB3A7]',
        'bg-slate-50 !text-black dark:bg-slate-800 dark:!text-[#4DB3A7]',
      ],
      DEFAULT: [
        'bg-white !text-black dark:bg-slate-900 dark:!text-red-300',
        'bg-slate-50 !text-black dark:bg-slate-800 dark:!text-red-300',
      ]
    };

    const colors = colorsByOrder[this.purchaseOrder()] || colorsByOrder['DEFAULT'];
    return colors[index % colors.length];
  }

  showPaymentSection(): boolean {
    const selectedManagement = this.managementClassifications().find(c => c.id === this.managementForm.tipoGestion);
    return selectedManagement?.requiere_pago || false;
  }

  showScheduleSection(): boolean {
    const selectedManagement = this.managementClassifications().find(c => c.id === this.managementForm.tipoGestion);
    return selectedManagement?.requiere_cronograma || false;
  }

  onInstallmentCountChange() {
    const numInstallments = parseInt(this.scheduleForm.numeroCuotas);

    if (isNaN(numInstallments) || numInstallments < 1) {
      // If invalid number, clear installments
      this.scheduleForm.cuotas = [];
      return;
    }

    const currentLength = this.scheduleForm.cuotas.length;

    if (numInstallments > currentLength) {
      // Add missing installments with default dates
      for (let i = currentLength + 1; i <= numInstallments; i++) {
        this.scheduleForm.cuotas.push({
          numero: i,
          monto: '',
          fechaVencimiento: this.calcularFechaCuota(i)
        });
      }
    } else if (numInstallments < currentLength) {
      // Remove extra installments
      this.scheduleForm.cuotas = this.scheduleForm.cuotas.slice(0, numInstallments);
      // Renumber
      this.scheduleForm.cuotas.forEach((cuota, idx) => {
        cuota.numero = idx + 1;
      });
    }
  }

  generateSchedule() {
    const numCuotas = parseInt(this.scheduleForm.numeroCuotas);
    if (isNaN(numCuotas) || numCuotas < 1) {
      alert('Por favor ingrese un número válido de cuotas');
      return;
    }

    // Generar array de cuotas con fechas por defecto
    this.scheduleForm.cuotas = [];
    for (let i = 1; i <= numCuotas; i++) {
      this.scheduleForm.cuotas.push({
        numero: i,
        monto: '',
        fechaVencimiento: this.calcularFechaCuota(i)
      });
    }
  }

  addInstallmentRow() {
    const nextNumber = this.scheduleForm.cuotas.length + 1;
    this.scheduleForm.cuotas.push({
      numero: nextNumber,
      monto: '',
      fechaVencimiento: this.calcularFechaCuota(nextNumber)
    });
    // Actualizar el número de cuotas
    this.scheduleForm.numeroCuotas = nextNumber.toString();
  }

  removeInstallmentRow(index: number) {
    if (this.scheduleForm.cuotas.length > 1) {
      this.scheduleForm.cuotas.splice(index, 1);
      // Renumerar las cuotas
      this.scheduleForm.cuotas.forEach((cuota, idx) => {
        cuota.numero = idx + 1;
      });
      // Actualizar el número de cuotas
      this.scheduleForm.numeroCuotas = this.scheduleForm.cuotas.length.toString();
    }
  }

  getTodayDate(): string {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Calcula la fecha de una cuota basándose en la periodicidad seleccionada
   * Cuota 1 = hoy, Cuota 2 = hoy + intervalo, etc.
   */
  calcularFechaCuota(numeroCuota: number): string {
    const today = new Date();
    const diasIntervalo = this.getDiasPeriodicidad();
    const diasASumar = (numeroCuota - 1) * diasIntervalo;
    const targetDate = new Date(today.getTime() + diasASumar * 24 * 60 * 60 * 1000);

    const year = targetDate.getFullYear();
    const month = String(targetDate.getMonth() + 1).padStart(2, '0');
    const day = String(targetDate.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Obtiene los días de intervalo según la periodicidad seleccionada
   */
  getDiasPeriodicidad(): number {
    const periodicidad = this.scheduleForm.periodicidad?.toLowerCase() || '';

    if (periodicidad.includes('semanal')) return 7;
    if (periodicidad.includes('quincenal')) return 15;
    if (periodicidad.includes('mensual')) return 30;
    if (periodicidad.includes('45')) return 45;
    if (periodicidad.includes('bimestral')) return 60;
    if (periodicidad.includes('trimestral')) return 90;

    // Por defecto: semanal (7 días)
    return 7;
  }

  loadMontoNegociadoFromOutput(fieldId: string) {
    // Buscar el campo en customerOutputFields
    const field = this.customerOutputFields().find((f: any) => f.id === fieldId);
    if (!field) return;

    // Obtener el valor del campo usando la ruta del field
    const fieldPath = field.field.split('.');
    let value: any = this.customerData();

    for (const key of fieldPath) {
      if (value && typeof value === 'object') {
        value = value[key];
      } else {
        value = null;
        break;
      }
    }

    if (value) {
      this.scheduleForm.montoNegociado = value.toString();
    }
  }

  toggleScheduleDetail() {
    this.showScheduleDetail.update(show => !show);
  }

  private getCustomerPhone(): string {
  return this.customerData()?.contacto?.telefono_principal ||
         this.customerData()?.contacto?.telefono_alternativo ||
         '';
  }

  saveManagement() {
    if (this.isCancellationBlockedByEvaluacion()) {
      return;
    }

    // Todas las deudas quedaron listas y una grabación falló: se reintenta lo que falta
    if (this.borradores().length && !this.productosCliente().some(p => !p.tipificada)) {
      this.saving.set(true);
      this.guardarBorradores();
      return;
    }

    if (!this.validateForm()) {
      return;
    }

    // Cliente con varias deudas: a qué deudas va este guardado
    const deudasDelGuardado = this.deudasDelGuardado();
    if (!deudasDelGuardado) {
      return;
    }

    this.saving.set(true);

    let contactClassification: any;
    let managementClassification: any;

    if (this.usesHierarchicalClassifications()) {
      // Sistema jerárquico: obtener clasificación (categoría) y tipificación (hoja)
      const selected = this.selectedClassifications();
      const allTypifications = this.managementClassifications();

      // TIPIFICACIÓN: La hoja/leaf (última selección)
      const lastSelectedId = selected[selected.length - 1];
      managementClassification = allTypifications.find((c: any) => c.id.toString() === lastSelectedId);

      // CLASIFICACIÓN: La categoría padre de la tipificación
      // Si la tipificación tiene parent_id, buscar ese parent como clasificación
      // Si es root (sin parent), usar el mismo como clasificación
      if (managementClassification?.parentId) {
        const parentId = managementClassification.parentId;
        contactClassification = allTypifications.find((c: any) => c.id.toString() === parentId.toString());
      } else {
        // Si no tiene padre, usar la misma como clasificación
        contactClassification = managementClassification;
      }
    } else {
      // Sistema simple
      contactClassification = this.contactClassifications().find((c: any) => c.id === this.managementForm.resultadoContacto);
      managementClassification = this.managementClassifications().find((g: any) => g.id === this.managementForm.tipoGestion);
    }

    // Obtener IDs de las 3 tipificaciones seleccionadas
    const selectedClassifs = this.selectedClassifications();
    const typificationLevel1Id = Number(selectedClassifs[0]);
    const typificationLevel2Id = selectedClassifs[1] ? Number(selectedClassifs[1]) : null;
    const typificationLevel3Id = selectedClassifs[2] ? Number(selectedClassifs[2]) : null;

    // Get classification names
    const allTypifications = this.managementClassifications();
    const level1 = allTypifications.find((c: any) => c.id.toString() === selectedClassifs[0]);
    const level2 = selectedClassifs[1] ? allTypifications.find((c: any) => c.id.toString() === selectedClassifs[1]) : null;
    const level3 = selectedClassifs[2] ? allTypifications.find((c: any) => c.id.toString() === selectedClassifs[2]) : null;

    // Verificar si hay un cronograma de pago en los campos dinámicos
    const dynamicValues = this.dynamicFieldValues();
    const schema = this.dynamicFieldsSchema();
    let paymentScheduleData = null;

    console.log('[SAVE] === DEBUG PAYMENT SCHEDULE ===');
    console.log('[SAVE] dynamicValues:', dynamicValues);
    console.log('[SAVE] schema:', schema);
    console.log('[SAVE] schema.fields:', schema?.fields);

    // Buscar el campo payment_schedule en el schema y obtener su valor
    if (schema && schema.fields) {
      const paymentScheduleField = schema.fields.find(f => f.type === 'payment_schedule');
      console.log('[SAVE] paymentScheduleField found:', paymentScheduleField);
      if (paymentScheduleField) {
        console.log('[SAVE] Looking for field id:', paymentScheduleField.id);
        console.log('[SAVE] Value in dynamicValues:', dynamicValues[paymentScheduleField.id]);
      }
      if (paymentScheduleField && dynamicValues[paymentScheduleField.id]) {
        paymentScheduleData = dynamicValues[paymentScheduleField.id];
        console.log('[SAVE] Payment schedule detected:', paymentScheduleData);
      }
    }
    console.log('[SAVE] Final paymentScheduleData:', paymentScheduleData);

    // ⚠️ VALIDACIÓN: No permitir registrar nueva promesa si hay cuotas pendientes
    if (paymentScheduleData && paymentScheduleData.cuotas && paymentScheduleData.cuotas.length > 0) {
      const activeSchedules = this.promesasActivasDeLaCuenta();
      const hasPendingInstallments = activeSchedules.some(schedule => schedule.cuotasPendientes > 0);

      if (hasPendingInstallments && !this.balonARenovar(this.selectedClassification()?.codigo)) {
        this.saving.set(false);
        const hasEnEvaluacion = activeSchedules.some(s => s.installments?.some((c: any) => c.status === 'EN_EVALUACION'));
        if (hasEnEvaluacion) {
          alert('⚠️ No puede registrar una nueva Promesa de Pago.\n\nEl cliente ya tiene una promesa en evaluacion pendiente de aprobacion por supervisor.\n\nDebe esperar a que el supervisor apruebe o rechace la promesa actual.');
        } else {
          alert('⚠️ No puede registrar una nueva Promesa de Pago.\n\nEl cliente ya tiene una promesa de pago activa con cuotas pendientes.\n\nDebe esperar a que se completen o cancelen las cuotas pendientes antes de registrar una nueva promesa.');
        }
        return;
      }
    }

    // Si hay cronograma de pago con cuotas, usar el endpoint específico
    if (paymentScheduleData && paymentScheduleData.cuotas && paymentScheduleData.cuotas.length > 0) {
      const finalTypificationId = typificationLevel3Id || typificationLevel2Id || typificationLevel1Id;

      // Determinar si es una llamada activa o gestión manual
      // Es llamada activa SOLO si hay llamada/timer activo Y el cliente es el mismo de la llamada
      const hasActiveCallOrTimerSched = this.callActive() || this.rellamadaCallActive() || !!this.callStartTime;
      const scheduleCallContext = this.activeCallContext();
      const isSameClientAsCallSched = scheduleCallContext.clienteId !== null &&
                                       scheduleCallContext.clienteId === this.customerData()?.id;
      const isActiveCallSchedule = hasActiveCallOrTimerSched && isSameClientAsCallSched;

      // Obtener el ID del agente actual
      const currentUserSchedule = this.authService.getCurrentUser();

      // ========== VALIDACIÓN DE PRIMERA CUOTA ==========
      // Calcular días desde hoy hasta la fecha de la primera cuota
      let esExcepcionPrimeraCuota = false;
      let diasPrimeraCuota = 0;
      const maxDiasPermitidos = this.firstInstallmentMaxDays();

      // Buscar la primera cuota (numeroCuota = 1)
      const primeraCuota = paymentScheduleData.cuotas.find((c: any) => c.numeroCuota === 1);
      if (primeraCuota && primeraCuota.fechaPago) {
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);
        const fechaPrimeraCuota = new Date(primeraCuota.fechaPago + 'T00:00:00');
        diasPrimeraCuota = Math.ceil((fechaPrimeraCuota.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));

        // Verificar si excede el límite configurado
        if (maxDiasPermitidos !== null && diasPrimeraCuota > maxDiasPermitidos) {
          esExcepcionPrimeraCuota = true;
          console.log(`[PRIMERA-CUOTA] ⚠️ EXCEPCIÓN: ${diasPrimeraCuota} días > ${maxDiasPermitidos} días permitidos`);
        } else {
          console.log(`[PRIMERA-CUOTA] ✅ OK: ${diasPrimeraCuota} días <= ${maxDiasPermitidos ?? 'sin límite'} días permitidos`);
        }
      }
      // ========== FIN VALIDACIÓN DE PRIMERA CUOTA ==========
      const phoneNumber = isActiveCallSchedule
        ? (scheduleCallContext.telefono || this.getCustomerPhone())
        : (this.selectedManualPhone() || this.getCustomerPhone());

      const scheduleRequest: PaymentScheduleRequest = {
        idCliente: this.customerData().id || 0,
        nombreCliente: this.customerData().nombre_completo,
        documentoCliente: this.customerData().numero_documento,
        idAgente: currentUserSchedule?.id || 1,
        idTenant: this.selectedTenantId!,
        idCartera: this.selectedPortfolioId || 1,
        idSubcartera: this.selectedSubPortfolioId,
        idTipificacion: finalTypificationId,
        observaciones: this.managementForm.observaciones || this.getObservacionesFromDynamicFields(),
        camposAdicionales: this.getCamposAdicionalesParaGuardar(),
        metodoContacto: this.metodoContactoDeLaGestion(isActiveCallSchedule),
        canalContacto: hasActiveCallOrTimerSched ? 'LLAMADA_SALIENTE' : undefined,
        idCanalPago: this.canalPagoDeLaGestion(),
        campoMontoOrigen: paymentScheduleData.campoMontoOrigen,  // Campo de origen del monto (ej: sld_mora)
        montoBase: paymentScheduleData.montoBase,  // Monto original del campo (antes de excepción). null = monto libre
        // Datos de continuidad (si aplica)
        esContinuidad: this.esContinuidad() && this.continuidadData()?.aplica,
        promesaOrigenUuid: this.continuidadData()?.promesaOrigenUuid,
        montoOriginalPromesa: this.continuidadData()?.montoOriginal,
        montoPagadoPrevio: this.continuidadData()?.montoPagado,
        telefonoContacto: phoneNumber,
        ...this.camposDeuda(deudasDelGuardado.registros[0]),
        // Excepción de primera cuota
        esExcepcionPrimeraCuota: esExcepcionPrimeraCuota,
        diasPrimeraCuota: diasPrimeraCuota,
        maxDiasPermitidos: maxDiasPermitidos ?? undefined,
        schedule: {
          montoTotal: paymentScheduleData.montoTotal,
          numeroCuotas: paymentScheduleData.numeroCuotas,
          cuotas: paymentScheduleData.cuotas.map((cuota: any) => ({
            numeroCuota: cuota.numeroCuota,
            monto: cuota.monto,
            fechaPago: cuota.fechaPago
          })),
          porcentajeMaximoPromesa: paymentScheduleData.porcentajeMaximoPromesa,
          generaCartaAcuerdo: paymentScheduleData.generaCartaAcuerdo
        },
        // Tarjeta elegida: el backend lee su descuento máximo
        idOpcion: paymentScheduleData.idOpcion,
        porcentajeMaximoPromesa: paymentScheduleData.porcentajeMaximoPromesa,
        topeSobrepagoSoles: paymentScheduleData.topeSobrepagoSoles
      };

      console.log('[SAVE] Creating payment schedule with request:', scheduleRequest);

      if (this.mostrarProductosTipificacion()) {
        this.agregarBorrador({
          tipo: 'cronograma',
          requests: [scheduleRequest],
          cuentas: deudasDelGuardado.cuentas,
          resumenProductos: this.nombresDeCuentas(deudasDelGuardado.cuentas),
          resumen: `${managementClassification?.label || ''} · ${this.formatCurrency(paymentScheduleData.montoTotal)} · `
            + `${paymentScheduleData.numeroCuotas} ${paymentScheduleData.numeroCuotas === 1 ? 'cuota' : 'cuotas'}`,
          generaCarta: paymentScheduleData.generaCartaAcuerdo === true,
          etiquetas: [contactClassification?.label || '', managementClassification?.label || '-']
        });
        return;
      }

      this.managementService.createPaymentSchedule(scheduleRequest).subscribe({
        next: (records) => {
          console.log('[SAVE] Payment schedule created successfully:', records);
          // Mostrar modal para generar Carta de Acuerdo SOLO si:
          // 1. El monto seleccionado tiene generaCartaAcuerdo = true
          // 2. El estado del pago es PENDIENTE (no EN_EVALUACION)
          const firstRecord = Array.isArray(records) && records.length > 0 ? records[0] : records;
          const idGestion = firstRecord?.id;
          const estadoPago = firstRecord?.estadoPago;
          const debeGenerarCarta = paymentScheduleData.generaCartaAcuerdo === true;

          console.log('[CARTA] estadoPago:', estadoPago, 'debeGenerarCarta:', debeGenerarCarta);

          // Solo mostrar modal de carta si el estado es PENDIENTE (no EN_EVALUACION)
          if (idGestion && debeGenerarCarta && estadoPago === 'PENDIENTE') {
            console.log('[CARTA] Monto seleccionado requiere carta de acuerdo y estado es PENDIENTE, mostrando modal...');
            this.mostrarModalGenerarCarta(idGestion, contactClassification?.label || '', managementClassification?.label || '-');
          } else {
            if (estadoPago === 'EN_EVALUACION') {
              console.log('[CARTA] Promesa en estado EN_EVALUACION, no se muestra modal de carta.');
              alert('✅ Promesa de pago creada.\n\n⚠️ Pendiente de aprobación por supervisor debido a excepción en descuento.');
            } else if (idGestion && !debeGenerarCarta) {
              console.log('[CARTA] Monto seleccionado NO requiere carta de acuerdo, omitiendo modal.');
            }
            this.onSaveSuccess(contactClassification?.label || '', managementClassification?.label || '-');
          }
        },
        error: (error) => {
          console.error('Error al guardar cronograma de pago:', error);
          this.saving.set(false);
          // El backend valida promesas duplicadas/período de gracia (400 con mensaje claro).
          // El frontend ya no replica esa lógica: si el backend manda un mensaje, se muestra tal cual.
          if (error?.status === 400 && error?.error?.message) {
            alert(`⚠️ No puede registrar una nueva Promesa de Pago.\n\n${error.error.message}`);
          } else {
            alert('⚠️ Error al guardar el cronograma de pago. Por favor intente nuevamente.');
          }
        }
      });
    } else {
      // Gestión normal sin cronograma de pago
      // Determinar si es una llamada activa o gestión manual
      // Es llamada activa SOLO si hay llamada/timer activo Y el cliente es el mismo de la llamada
      const hasActiveCallOrTimer = this.callActive() || this.rellamadaCallActive() || !!this.callStartTime;
      const callContext = this.activeCallContext();
      const isSameClientAsCall = callContext.clienteId !== null &&
                                  callContext.clienteId === this.customerData()?.id;
      const isActiveCall = hasActiveCallOrTimer && isSameClientAsCall;

      // Obtener información del usuario actual
      const currentUser = this.authService.getCurrentUser();

      // Una ficha distinta nunca puede heredar teléfono o ID de otra llamada.
      const phoneNumber = isActiveCall
        ? (callContext.telefono || this.getCustomerPhone())
        : (this.selectedManualPhone() || this.getCustomerPhone());

      const request: CreateManagementRequest = {
        customerId: String(this.customerData().id),
        customerName: this.customerData().nombre_completo || '',
        customerDocument: this.customerData().numero_documento || '',
        advisorId: String(currentUser?.id || 1),
        idAgente: currentUser?.id || 1,

        // Multi-tenant fields
        tenantId: this.selectedTenantId!,
        portfolioId: this.selectedPortfolioId || 1,
        subPortfolioId: this.selectedSubPortfolioId || 1,

        // Phone
        phone: phoneNumber,

        // Hierarchy levels with IDs and names
        level1Id: typificationLevel1Id,
        level1Name: level1?.label || '',
        level2Id: typificationLevel2Id,
        level2Name: level2?.label || null,
        level3Id: typificationLevel3Id,
        level3Name: level3?.label || null,

        observations: this.managementForm.observaciones || this.getObservacionesFromDynamicFields(),
        camposAdicionales: this.getCamposAdicionalesParaGuardar(),

        // Campos de contexto de gestión
        metodoContacto: this.metodoContactoDeLaGestion(isActiveCall),
        canalContacto: hasActiveCallOrTimer ? 'LLAMADA_SALIENTE' : undefined,
        idCanalPago: this.canalPagoDeLaGestion(),
        idCampana: null,  // Se puede obtener del contexto si hay campaña activa
        idLlamada: isActiveCall ? callContext.llamadaId : null,
        duracionSegundos: hasActiveCallOrTimer && this.callStartTime ? this.calculateCallDurationSeconds() : null,

        // Información del agente y dispositivo
        nombreAgente: currentUser ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.username : 'Sistema',
        userAgent: navigator.userAgent
      };

      const requestsPorDeuda = deudasDelGuardado.registros.map(r => ({ ...request, ...this.camposDeuda(r) }));
      if (this.mostrarProductosTipificacion()) {
        const pago = this.pagoDeCancelacion();
        if (this.isCancellationTypification() && !pago) {
          this.saving.set(false);
          alert('⚠️ No se encontró la promesa de la cuota elegida.');
          return;
        }
        const tipificacion = managementClassification?.label || level1?.label || '';
        this.agregarBorrador({
          tipo: 'gestion',
          requests: requestsPorDeuda,
          cuentas: deudasDelGuardado.cuentas,
          resumenProductos: this.nombresDeCuentas(deudasDelGuardado.cuentas),
          resumen: pago ? `${tipificacion} · ${this.formatCurrency(pago.monto)}` : tipificacion,
          generaCarta: false,
          etiquetas: [contactClassification?.label || '', managementClassification?.label || '-'],
          pago
        });
        return;
      }
      const guardado$ = requestsPorDeuda.length > 1
        ? forkJoin(requestsPorDeuda.map(r => this.managementService.createManagement(r))).pipe(map(respuestas => respuestas[0]))
        : this.managementService.createManagement(requestsPorDeuda[0]);
      guardado$.subscribe({
        next: (response) => {
          if (this.callStartTime && this.callActive()) {
            this.registerCallToBackend(response.id);
          }

          // Si es una cancelación y hay cuota seleccionada, registrar el pago
          // Usa el nuevo endpoint que distribuye automáticamente entre cuotas
          const selectedCuota = this.selectedInstallmentForCancellation();
          if (this.isCancellationTypification() && selectedCuota && selectedCuota.id) {
            const pago = this.pagoDeCancelacion();

            if (!pago) {
              console.error('No se encontró el grupoPromesaUuid');
              this.selectedInstallmentForCancellation.set(null);
              this.onSaveSuccess(contactClassification?.label || '', managementClassification?.label || '-');
              return;
            }

            console.log('💰 Registrando pago:', pago);

            // Usar el nuevo endpoint de pagos
            this.http.post<any>(`${environment.apiUrl}/pagos/registrar`, pago).subscribe({
              next: (result) => {
                // El backend puede responder 200 con { success: false } al rechazar el pago
                // (fecha posterior al vencimiento, cuota ya pagada o de otro grupo).
                if (result && result.success === false) {
                  this.handlePagoCancelacionRechazado(result.error || result.mensaje);
                  return;
                }
                console.log('✅ Pago registrado exitosamente:', result);
                // Limpiar la selección y campos editables
                this.selectedInstallmentForCancellation.set(null);
                this.montoPagoEditable.set(0);
                this.fechaPagoEditable.set('');
                // Recargar los cronogramas activos para reflejar el cambio
                const customerId = this.customerData().id;
                if (customerId) {
                  this.loadActivePaymentSchedules(customerId);
                }
                this.onSaveSuccess(contactClassification?.label || '', managementClassification?.label || '-');
              },
              error: (err) => {
                console.error('⚠️ Error registrando pago:', err);
                // Backend transaccional: si rechaza (HTTP 400) hizo rollback; no quedó nada a medias.
                this.handlePagoCancelacionRechazado(err?.error?.error || err?.error?.mensaje);
              }
            });
          } else {
            this.onSaveSuccess(contactClassification?.label || '', managementClassification?.label || '-');
          }
        },
        error: (error) => {
          console.error('Error al guardar gestión:', error);
          this.saving.set(false);
          alert('⚠️ Error al guardar la gestión. Por favor intente nuevamente.');
        }
      });
    }
  }

  /**
   * Maneja el rechazo del backend al registrar un pago de cancelación (HTTP 400 o
   * { success: false }). El backend es transaccional e hizo rollback, así que no quedó
   * nada a medias. Se muestra el motivo y se mantiene la pantalla abierta (sin navegar ni
   * limpiar cuota/monto/fecha) para que el asesor corrija y reintente.
   *
   * NOTA (deuda técnica): la gestión (createManagement) ya se guardó ANTES de este pago,
   * porque el pago va anidado en su callback de éxito. Si el asesor reintenta con el botón
   * Guardar se re-crea la gestión (duplicado). El caso común —fecha posterior al vencimiento—
   * ya está bloqueado en UI por isCancellationPaymentDateValid()/botón deshabilitado, así que
   * este rechazo solo ocurre con datos obsoletos (cuota ya pagada / de otro grupo). Para un
   * reintento aislado del pago habría que desacoplarlo de createManagement.
   */
  private handlePagoCancelacionRechazado(mensaje?: string): void {
    const detalle = mensaje || 'El pago fue rechazado. Verifica la fecha y la cuota, luego reintenta.';
    alert(`⚠️ ${detalle}`);
    // Re-habilitar el botón Guardar y conservar cuota/monto/fecha para permitir la corrección.
    this.saving.set(false);
  }

  private registerCallToBackend(managementId: number) {
    if (!this.callStartTime) return;

    const startCallRequest: StartCallRequest = {
      phoneNumber: this.activeCallPhone() || this.getCustomerPhone(),
      startTime: this.callStartTime
    };

    this.managementService.startCall(managementId, startCallRequest).subscribe({
      next: (response) => {
        if (!this.callActive()) {
          const endCallRequest: EndCallRequest = {
            endTime: new Date().toISOString()
          };
          this.managementService.endCall(managementId, endCallRequest).subscribe({
            next: () => {},
            error: (err) => console.error('Error al finalizar llamada:', err)
          });
        }
      },
      error: (error) => {
        console.error('Error al registrar llamada:', error);
      }
    });
  }

  private registerPaymentToBackend(managementId: string) {
    if (!this.managementForm.montoPago || !this.managementForm.metodoPago) return;

    const paymentRequest: RegisterPaymentRequest = {
      amount: parseFloat(this.managementForm.montoPago),
      scheduledDate: new Date().toISOString().split('T')[0],
      paymentMethodType: this.managementForm.metodoPago,
      paymentMethodDetails: this.managementForm.ultimos4Tarjeta || undefined,
      voucherNumber: undefined,
      bankName: this.managementForm.bancoSeleccionado || undefined
    };

    this.managementService.registerPayment(managementId, paymentRequest).subscribe({
      next: (response) => {},
      error: (error) => {
        console.error('Error al registrar pago:', error);
      }
    });
  }

  private createScheduleToBackend(managementId: string) {
    if (this.scheduleForm.cuotas.length === 0) return;

    // Validar que todas las cuotas tengan monto y fecha
    const hasInvalidInstallments = this.scheduleForm.cuotas.some(
      cuota => !cuota.monto || !cuota.fechaVencimiento
    );

    if (hasInvalidInstallments) {
      alert('⚠️ Por favor complete todos los montos y fechas de las cuotas');
      return;
    }

    const scheduleRequest: any = {
      customerId: String(this.customerData().id),
      managementId: managementId,
      scheduleType: this.scheduleForm.tipoCronograma,
      negotiatedAmount: this.scheduleForm.montoNegociado ? parseFloat(this.scheduleForm.montoNegociado) : null,
      installments: this.scheduleForm.cuotas.map(cuota => ({
        installmentNumber: cuota.numero,
        amount: parseFloat(cuota.monto),
        dueDate: cuota.fechaVencimiento
      }))
    };

    this.paymentScheduleService.createPaymentSchedule(scheduleRequest).subscribe({
      next: (response) => {},
      error: (error) => {
        console.error('Error al crear cronograma:', error);
        alert('⚠️ Error al crear el cronograma de pagos');
      }
    });
  }

  private onSaveSuccess(resultadoCodigo: string, gestionCodigo: string) {
    // EL CONTEXTO SE VALIDA, no se cree a ciegas (REQ-023, hallazgo 6.3).
    //
    // recordatorioDeSeguimientoPendiente() exige documento, subcartera y una marca
    // de tiempo de menos de dos horas, y ademas se compara el documento con el de
    // la ficha que se acaba de guardar: un recordatorioEnCurso viejo, de otro
    // cliente, cerraba el item equivocado con esta gestion.
    const ctxSeg = this.recordatorioDeSeguimientoPendiente();
    const esDeEsteCliente = !!ctxSeg
      && String(ctxSeg.documentoCliente || '') === String(this.customerData()?.numero_documento ?? '');

    if (esDeEsteCliente) {
      // El resultado REAL de la tipificacion. Antes se mandaba 'CONTESTADO' fijo y
      // la tabla quedaba diciendo que todas las llamadas se contestaron.
      const real = (resultadoCodigo || '').trim() || (gestionCodigo || '').trim();
      if (real && real !== '-') {
        sessionStorage.setItem('seguimientoResultado', real);
      }
      // EL CIERRE DEL ITEM VA DESDE AQUI cuando la llamada la abrio el MOTOR
      // (hallazgo 1.6): en modo motor el asesor no pasa por /seguimiento al
      // guardar, asi que nadie llamaba a completar y el item se quedaba EN_LLAMADA
      // hasta que lo soltara el reaper.
      if (ctxSeg.origenMotor) {
        this.cerrarItemDeSeguimiento(ctxSeg, real);
      }
    } else if (ctxSeg) {
      console.warn('[SEGUIMIENTO] El recordatorioEnCurso es de otro cliente: se descarta',
        ctxSeg.documentoCliente, 'vs', this.customerData()?.numero_documento);
      sessionStorage.removeItem('recordatorioEnCurso');
    }

    // Gestión guardada: habilitar la navegación de salida (dashboard/seguimiento).
    // Todas las ramas de este método terminan navegando fuera de la pantalla.
    this.salidaAutorizada = true;
    this.clearTipificationReleasePending();
    this.llamadaRealizada.set(false); // gestión cerrada: ya no hay llamada pendiente de guardar
    this.saving.set(false);
    this.showSuccess.set(true);

    // Colgar la llamada SIP y detener timer (sin navegar todavía)
    this.endCall(false);

    this.loadManagementHistory();

    this.managementForm = {
      resultadoContacto: '',
      tipoGestion: '',
      clasificacionNivel1: '',
      clasificacionNivel2: '',
      clasificacionNivel3: '',
      motivoNoPago: '',
      metodoPago: '',
      montoPago: '',
      fechaCompromiso: '',
      horaCompromiso: '',
      ultimos4Tarjeta: '',
      bancoSeleccionado: '',
      observaciones: '',
      notasPrivadas: ''
    };

    this.callDuration.set(0);
    this.callStartTime = undefined;
    this.setActiveCallContext({ ...EMPTY_CALL_CONTEXT });
    sessionStorage.removeItem('predictive_call_data');
    this.selectedManualPhone.set('');
    this.dialerContactId.set(null);
    this.fichaDelDiscador.set(false);
    this.manualYaMarcada.set(false);

    this.activeTab.set('cliente');

    // Desbloquear llamadas entrantes - tipificación completada
    // Fix temporal: 100ms de margen (ver navegación a agent-dashboard más abajo)
    this.desbloqueoTimeout = window.setTimeout(() => {
      this.desbloqueoTimeout = undefined;
      this.isTipifying.set(false);
      this.sipService.blockIncomingCallsMode(false);
      console.log('✅ Desbloqueando llamadas entrantes - tipificación completada');
    }, 100);

    // AL TIPIFICAR UNA LLAMADA DEL SEGUIMIENTO SE VUELVE A SEGUIMIENTO (hallazgo
    // A1, punto 1.5 del plan del 04/12).
    //
    // Antes caia siempre en el tablero: el asesor tenia que volver a entrar al
    // modulo cliente por cliente, y mientras tanto el motor le seguia marcando,
    // asi que la siguiente llamada le entraba en una pantalla que no era la del
    // seguimiento. Su sesion sigue abierta y el estado lo devuelve
    // finalizarTipificacion a SEGUIMIENTO, no a DISPONIBLE.
    //
    // Ya NO se pide "el siguiente cliente": ese era el seguimiento antiguo, que se
    // borro en el punto 2. El motor marca por su cuenta.
    const volverAlSeguimiento = esDeEsteCliente;
    sessionStorage.removeItem('recordatorioEnCurso');

    const destino = volverAlSeguimiento ? '/seguimiento' : '/agent-dashboard';
    console.log('✅ Gestión guardada, navegando a', destino);

    const currentUser = this.authService.getCurrentUser();
    const agentId = currentUser?.id || 1;
    setTimeout(() => {
      this.showSuccess.set(false);
      this.router.navigate([destino]).then(() => {
        // Solo finalizar después de llegar al destino para no recibir otra llamada
        // mientras la pantalla de gestión sigue abierta. finalizarTipificacion mira
        // la sesión de seguimiento: si está abierta devuelve al asesor a SEGUIMIENTO
        // y si no, a DISPONIBLE.
        this.agentStatusService.finalizarTipificacion(agentId).subscribe({
          next: () => console.log('✅ Tipificación finalizada; estado actualizado'),
          error: (err: any) => console.error('❌ Error finalizando tipificación:', err)
        });
      });
    // Fix temporal: reducción a 1 segundo
    }, 1000);
  }

  private validateForm(): boolean {
    const newErrors: ValidationErrors = {};

    // 1. Validar clasificación (sistema jerárquico o simple)
    if (this.usesHierarchicalClassifications()) {
      // Sistema jerárquico: verificar que se haya seleccionado clasificación completa
      const selected = this.selectedClassifications();
      if (selected.length === 0 || !selected[selected.length - 1]) {
        newErrors['typification'] = 'Debe seleccionar una clasificación';
      } else {
        // TEMPORAL: No verificar isLeaf, verificar si hay hijos disponibles
        const lastSelectedId = selected[selected.length - 1];
        const all: any[] = this.managementClassifications() as any[];
        const hasChildren = all.some((c: any) => c.parentId && Number(c.parentId) === Number(lastSelectedId));

        if (hasChildren) {
          newErrors['typification'] = 'Debe completar todos los niveles de clasificación';
        }
      }
    } else {
      // Sistema simple: verificar resultado de contacto
      if (!this.managementForm.resultadoContacto) {
        newErrors['resultadoContacto'] = 'Requerido';
      }

      if (this.showManagementType() && !this.managementForm.tipoGestion) {
        newErrors['tipoGestion'] = 'Requerido';
      }
    }

    // 2. Validar teléfono en gestión manual (sin llamada activa)
    const hasActiveCallOrTimer = this.callActive() || this.rellamadaCallActive() || this.callDuration() > 0;
    const isSameClientAsCall = this.activeCallClientId() !== null &&
                                this.activeCallClientId() === this.customerData()?.id;
    const isActiveCall = hasActiveCallOrTimer && isSameClientAsCall;

    // El número discado (activeCallPhone) cuenta como teléfono contactado aunque no se
    // haya marcado en el selector (p. ej. número no registrado en la lista del cliente).
    if (!isActiveCall && this.isManualSource() && !this.selectedManualPhone() && !this.activeCallPhone()) {
      newErrors['phone'] = 'Debe seleccionar un teléfono contactado';
    }

    if (this.isCancellationTypification() && !this.isCancellationPaymentDateValid()) {
      newErrors['fechaPagoCancelacion'] = 'La fecha de pago no es válida para la cuota seleccionada';
    }

    if (this.pideCanalPago() && !this.canalPagoId()) {
      newErrors['canalPago'] = 'Elija el canal de pago';
    }

    // 3. Validar campos dinámicos requeridos
    const schema = this.dynamicFieldsSchema();
    if (schema && schema.fields && schema.fields.length > 0) {
      const dynamicValues = this.dynamicFieldValues();

      for (const field of schema.fields) {
        if (field.required) {
          const value = dynamicValues[field.id];

          // Verificar si el campo está vacío
          if (value === undefined || value === null || value === '') {
            newErrors[`dynamic_${field.id}`] = `${field.label} es requerido`;
          }

          // Para campos tipo tabla, verificar que tenga al menos una fila
          if (field.type === 'table' && (!Array.isArray(value) || value.length === 0)) {
            newErrors[`dynamic_${field.id}`] = `${field.label} debe tener al menos una fila`;
          }
        }
      }
    }

    this.errors.set(newErrors);

    if (Object.keys(newErrors).length > 0) {
      // Solo mostrar alert si hay errores que no sean solo el teléfono (ese se muestra visualmente)
      const nonPhoneErrors = Object.keys(newErrors).filter(k => k !== 'phone');
      if (nonPhoneErrors.length > 0) {
        alert('Por favor complete todos los campos requeridos');
      }
      // Auto-scroll al selector de teléfono si falta
      if (newErrors['phone']) {
        setTimeout(() => {
          document.getElementById('phone-selector-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
      }
      return false;
    }

    return true;
  }

  /**
   * Extrae observaciones de los campos dinámicos (tipo textarea)
   */
  private getObservacionesFromDynamicFields(): string {
    const schema = this.dynamicFieldsSchema();
    const values = this.dynamicFieldValues();
    if (!schema?.fields || !values) return '';

    // Buscar el primer campo tipo textarea que tenga valor
    for (const field of schema.fields) {
      if (field.type === 'textarea' && values[field.id]) {
        return String(values[field.id]);
      }
    }
    return '';
  }

  /**
   * Valores de los campos adicionales que no van a observaciones ni al cronograma,
   * como JSON {campo: {valor, texto}}. En una lista, valor es el código de la opción
   * y texto su nombre. null si ninguno tiene valor.
   */
  private getCamposAdicionalesParaGuardar(): string | null {
    const schema = this.dynamicFieldsSchema();
    const values = this.dynamicFieldValues();
    const campos: Record<string, { valor: string; texto: string }> = {};

    // Los del nivel 1 (motivo de no pago) van primero: se eligieron antes del detalle
    const valoresRama = this.valoresDeRama();
    for (const campo of this.camposDeRama()) {
      const valor = valoresRama[campo.id];
      if (!valor) continue;
      const opcion = campo.options?.find(o => String(o.value) === valor);
      campos[campo.id] = { valor, texto: opcion ? String(opcion.label) : valor };
    }
    if (!schema?.fields || !values) {
      return Object.keys(campos).length > 0 ? JSON.stringify(campos) : null;
    }

    const tiposConDestinoPropio = ['textarea', 'payment_schedule', 'table'];
    for (const field of schema.fields) {
      if (tiposConDestinoPropio.includes(field.type)) continue;
      const valor = values[field.id];
      if (valor === undefined || valor === null || valor === '') continue;
      const valorTexto = String(valor);
      const opcion = field.type === 'select'
        ? field.options?.find(o => String(o.value) === valorTexto)
        : undefined;
      campos[field.id] = { valor: valorTexto, texto: opcion ? String(opcion.label) : valorTexto };
    }
    return Object.keys(campos).length > 0 ? JSON.stringify(campos) : null;
  }

  calculateRemaining(): string {
    if (!this.managementForm.montoPago) return '0.00';
    const monto = parseFloat(this.managementForm.montoPago);
    const restante = (this.customerData()?.deuda?.saldo_total || 0) - monto;
    return restante.toFixed(2);
  }

  toggleDarkMode() {
    this.themeService.toggleTheme();
  }

  /**
   * Obtiene el valor de un campo del cliente usando notación de punto
   * Ejemplo: 'contactInfo.mobilePhone' → customerData.contactInfo.mobilePhone
   */
  getFieldValue(field: string): any {
    const customer = this.customerData();
    if (!customer) return null;

    return field.split('.').reduce((obj: any, key: string) => obj?.[key], customer);
  }

  /**
   * Formatea un valor según su tipo
   */
  formatFieldValue(value: any, format?: string): string {
    if (value === null || value === undefined || value === '') {
      return '-';
    }

    switch (format) {
      case 'currency':
        return this.fmt.currency(value);

      case 'number':
        return String(value);

      case 'date':
        if (typeof value === 'string') {
          const date = new Date(value);
          return this.fmt.date(date);
        }
        return String(value);

      default:
        return String(value);
    }
  }

  /**
   * Verifica si un campo es de contacto (para excluirlo de la lista principal)
   * ya que estos campos se muestran en la sección de Contacto
   */
  isContactField(fieldName: string): boolean {
    const contactFields = [
      'celular',
      'telefono',
      'telefono_principal',
      'telefono_alternativo',
      'telefono_trabajo',
      'email',
      'correo',
      'direccion',
      'address'
    ];
    const lowerField = fieldName.toLowerCase();
    return contactFields.some(cf => lowerField.includes(cf));
  }

  /**
   * Formatea una fecha para mostrar en la UI
   * Usa parseDateLocal para fechas string YYYY-MM-DD para evitar bug de timezone
   */
  formatDate(dateValue: string | Date): string {
    if (!dateValue) return '-';

    try {
      let date: Date;
      if (typeof dateValue === 'string') {
        // Si es formato YYYY-MM-DD, usar parseDateLocal para evitar bug de timezone
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
          date = this.parseDateLocal(dateValue);
        } else {
          date = new Date(dateValue);
        }
      } else {
        date = dateValue;
      }
      return this.fmt.date(date);
    } catch {
      return String(dateValue);
    }
  }

  /**
   * Calcula el saldo pendiente de una cuota
   * saldoPendiente = monto - montoPagadoReal
   */
  getSaldoPendienteCuota(cuota: any): number {
    const monto = Number(cuota?.monto || 0);
    const pagado = Number(cuota?.montoPagadoReal || 0);
    const pendiente = Math.max(0, monto - pagado);
    return this.roundToTwoDecimals(pendiente);
  }

  private roundToTwoDecimals(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  /**
   * Verifica si una cuota tiene pago parcial
   */
  tienePagoParcial(cuota: any): boolean {
    return (cuota?.montoPagadoReal || 0) > 0;
  }

  /**
   * Muestra el detalle de un cronograma de pago
   */
  showPaymentScheduleDetail(schedule: any) {
    console.log('📅 Detalle de promesa de pago:', schedule);

    // Construir mensaje con las cuotas
    let message = `PROMESA DE PAGO\n\n`;
    message += `Monto Total: S/ ${schedule.totalAmount?.toFixed(2) || '0.00'}\n`;
    message += `Número de Cuotas: ${schedule.numberOfInstallments}\n\n`;
    message += `DETALLE DE CUOTAS:\n`;

    if (schedule.installments && schedule.installments.length > 0) {
      for (const cuota of schedule.installments) {
        const fechaStr = cuota.dueDate ? this.formatDate(cuota.dueDate) : '-';
        let estadoStr = '⏳ Pendiente';
        if (cuota.status === 'PAGADA' || cuota.status === 'PAGADO' || cuota.status === 'CUMPLIDO') {
          estadoStr = '✅ PAGADA';
        } else if (cuota.status === 'VENCIDA' || cuota.status === 'VENCIDO') {
          estadoStr = '⚠️ VENCIDA';
        } else if (cuota.status === 'CANCELADA' || cuota.status === 'CANCELADO') {
          estadoStr = '✗ CANCELADA';
        }
        message += `  Cuota ${cuota.numeroCuota}: S/ ${cuota.monto?.toFixed(2) || '0.00'} - ${fechaStr} - ${estadoStr}\n`;
      }
    }

    alert(message);
  }

  getContactClassificationLabel(id: string): string {
    const typification = this.contactClassifications().find(c => c.id === id);
    if (!typification) return id;

    const label = typification.label || typification.codigo;
    return `[${typification.codigo}] ${label}`;
  }

  getManagementClassificationLabel(id: string): string {
    const typification = this.managementClassifications().find(g => g.id === id);
    if (!typification) return id;

    const label = typification.label || typification.codigo;
    return `[${typification.codigo}] ${label}`;
  }

  getTableRows(fieldCode: string): any[] {
    const data = this.dynamicFieldValues()[fieldCode];
    if (Array.isArray(data)) {
      return data;
    }
    return [];
  }

  addTableRow(fieldCode: string, columns: any[]) {
    if (!Array.isArray(columns)) {
      console.error('addTableRow: columns no es un array válido', columns);
      return;
    }

    const currentValues = { ...this.dynamicFieldValues() };
    
    if (!Array.isArray(currentValues[fieldCode])) {
      currentValues[fieldCode] = [];
    }

    const newRow = this.createEmptyTableRow(columns);
    (currentValues[fieldCode] as any[]).push(newRow);

    this.dynamicFieldValues.set(currentValues);
  }

  removeTableRow(fieldCode: string, rowIndex: number) {
    const currentValues = { ...this.dynamicFieldValues() };
    
    if (Array.isArray(currentValues[fieldCode])) {
      (currentValues[fieldCode] as any[]).splice(rowIndex, 1);
      this.dynamicFieldValues.set(currentValues);
    }
  }

  private createEmptyTableRow(columns: any[]): any {
    const row: any = {};
    
    columns.forEach(column => {
      if (column.type === 'auto-number') {
        row[column.id] = null;
      } else if (column.type === 'number' || column.type === 'currency') {
        row[column.id] = column.defaultValue || 0;
      } else if (column.type === 'date') {
        row[column.id] = column.defaultValue || '';
      } else {
        row[column.id] = column.defaultValue || '';
      }
    });

    return row;
  }

  /**
   * Busca un cliente por documento de testing
   */
  searchByTestDocument() {
    if (!this.testDocument.trim() || !this.selectedTenantId) {
      console.warn('[TEST] Documento vacío o tenant no seleccionado');
      return;
    }

    console.log('[TEST] Buscando cliente por documento:', this.testDocument);
    this.customerService.searchCustomersByCriteria(this.selectedTenantId, 'documento', this.testDocument).subscribe({
      next: (customers) => {
        if (customers && customers.length > 0) {
          console.log('[TEST] Cliente encontrado:', customers[0]);
          this.loadCustomerFromResource(customers[0]);
        } else {
          console.warn('[TEST] No se encontró cliente con documento:', this.testDocument);
          alert('No se encontró cliente con el documento: ' + this.testDocument);
        }
      },
      error: (error) => {
        console.error('[TEST] Error buscando cliente:', error);
        alert('Error buscando cliente');
      }
    });
  }

  /**
   * Busca un cliente por teléfono de testing
   */
  searchByTestPhone() {
    if (!this.testPhone.trim() || !this.selectedTenantId) {
      console.warn('[TEST] Teléfono vacío o tenant no seleccionado');
      return;
    }

    console.log('[TEST] Buscando cliente por teléfono:', this.testPhone);
    this.customerService.searchCustomersByCriteria(this.selectedTenantId, 'telefono', this.testPhone).subscribe({
      next: (customers) => {
        if (customers && customers.length > 0) {
          console.log('[TEST] Cliente encontrado:', customers[0]);
          this.loadCustomerFromResource(customers[0]);
        } else {
          console.warn('[TEST] No se encontró cliente con teléfono:', this.testPhone);
          alert('No se encontró cliente con el teléfono: ' + this.testPhone);
        }
      },
      error: (error) => {
        console.error('[TEST] Error buscando cliente:', error);
        alert('Error buscando cliente');
      }
    });
  }

  /**
   * Carga un cliente desde un CustomerResource
   * Similar a loadFirstCustomer pero reutilizable
   */
  private loadCustomerFromResource(customer: any, expectedCallId?: number | null) {
    console.log('[TEST] Cargando cliente:', customer);

    // Limpiar teléfono seleccionado del cliente anterior para evitar guardar teléfonos incorrectos
    this.selectedManualPhone.set('');

    // Guardar los datos raw del cliente para detectar columnas numéricas dinámicamente
    this.rawClientData.set(customer);
    console.log('[PAYMENT] Raw client data from resource:', customer);

    // Establecer contexto de subcartera desde CustomerResource
    if (customer.subPortfolioId) {
      this.selectedSubPortfolioId = customer.subPortfolioId;
    }
    if (customer.portfolioId) {
      this.selectedPortfolioId = customer.portfolioId;
    }
    if (customer.tenantId) {
      this.selectedTenantId = customer.tenantId;
    }

    // Cargar cabeceras de montos para esta subcartera
    this.loadMontoCabeceras();
    this.cargarCuentasCliente(customer.documentNumber);

    // Mapear CustomerResource a CustomerData (datos básicos iniciales)
    this.customerData.set({
      id: customer.id,
      id_cliente: customer.documentNumber || customer.identificationCode,
      nombre_completo: customer.fullName || '',
      tipo_documento: customer.documentType || 'DNI',
      numero_documento: customer.documentNumber || '',
      fecha_nacimiento: customer.birthDate || '',
      edad: customer.age || null,
      contacto: {
        telefono_principal: customer.contactMethods?.find((cm: any) => (cm.subType || cm.subtype) === 'telefono_principal')?.value || '',
        telefono_alternativo: customer.contactMethods?.find((cm: any) => (cm.subType || cm.subtype) === 'telefono_secundario')?.value || '',
        telefono_trabajo: customer.contactMethods?.find((cm: any) => (cm.subType || cm.subtype) === 'telefono_trabajo')?.value || '',
        email: customer.contactMethods?.find((cm: any) => (cm.contactType || '').toLowerCase() === 'email')?.value || '',
        direccion: customer.address || ''
      },
      cuenta: {
        numero_cuenta: customer.accountNumber || '',
        tipo_producto: 'PRÉSTAMO',
        fecha_desembolso: '2024-01-15',
        monto_original: customer.principalAmount || 0,
        plazo_meses: 12,
        tasa_interes: 2.5
      },
      deuda: {
        saldo_capital: customer.principalAmount || 0,
        intereses_vencidos: 0,
        mora_acumulada: customer.overdueAmount || 0,
        gastos_cobranza: 0,
        saldo_total: (customer.principalAmount || 0) + (customer.overdueAmount || 0),
        dias_mora: customer.overdueDays || 0,
        fecha_ultimo_pago: '',
        monto_ultimo_pago: 0
      }
    });
    if (customer.id) {
      this.assignCallClient(customer.id, expectedCallId);
    }
    this.syncEmailsMetodoFromCurrentData();
    // [FIX] Datos básicos ya mostrables: apagar el spinner acá para que NUNCA quede colgado.
    // El lookup dinámico de abajo solo enriquece; si viene null/error no debe dejar el overlay tapando la ficha.
    this.isLoadingCustomer.set(false);

    // Cargar historial de gestiones del cliente
    this.loadManagementHistory();

    // Cargar promesas de pago activas
    if (customer.id) {
      this.loadActivePaymentSchedules(customer.id);
    }

    // Intentar cargar datos completos de la tabla dinámica (deuda real, dias_mora, etc.)
    if (customer.tenantId && customer.portfolioId && customer.subPortfolioId && customer.documentNumber) {
      console.log('🔍 [RESOURCE] Buscando datos completos de tabla dinámica para documento:', customer.documentNumber);
      this.customerService.findClientByDocumento(
        customer.tenantId, customer.portfolioId, customer.subPortfolioId, customer.documentNumber
      ).subscribe({
        next: (clienteCompleto) => {
          if (clienteCompleto) {
            console.log('✅ [RESOURCE] Datos dinámicos obtenidos, actualizando con datos reales de deuda');
            // El contexto se toma del cliente cargado. Si el usuario no tiene
            // tenant/cartera/subcartera en su ficha, loadTenants() no lo establece y
            // reloadTypifications() se salía sin hacer nada: sin contexto, la carga de
            // campos dinámicos fallaba en cada selección de tipificación.
            this.selectedTenantId = customer.tenantId;
            this.selectedPortfolioId = customer.portfolioId;
            this.selectedSubPortfolioId = customer.subPortfolioId;
            this.reloadTypifications();
            this.loadCustomerOutputConfig();
            this.loadFirstInstallmentConfig();
            this.loadCustomerFromDynamicTable(clienteCompleto);
          } else {
            console.warn('⚠️ [RESOURCE] No se encontraron datos en tabla dinámica, manteniendo datos básicos');
          }
        },
        error: (error) => {
          console.warn('⚠️ [RESOURCE] Error obteniendo datos dinámicos, manteniendo datos básicos:', error);
        }
      });
    }

    console.log('[TEST] Cliente cargado exitosamente');
  }

  // ============================================
  // MÉTODOS DE CONTROL DE LLAMADA (SIP)
  // ============================================

  /**
   * Colgar llamada activa
   */
  hangupCall() {
    console.log('📵 Colgando llamada...');
    this.sipService.hangup();
  }

  /**
   * Alternar mutear/desmutear
   */
  toggleMute() {
    if (this.isMuted()) {
      console.log('🔊 Desmuteando...');
      this.sipService.unmute();
      this.isMuted.set(false);
    } else {
      console.log('🔇 Muteando...');
      this.sipService.mute();
      this.isMuted.set(true);
    }
  }

  /**
   * Poner/quitar en espera (mute + música de espera al cliente)
   */
  toggleHold() {
    if (!this.callActive() && !this.rellamadaCallActive()) return;
    const currentUser = this.authService.getCurrentUser();
    const agentId = currentUser?.id;
    if (!agentId) return;

    if (this.isOnHold()) {
      // Quitar espera: unmute + parar música
      this.http.post(`${environment.apiUrl}/calls/agent/${agentId}/unhold`, {}).subscribe({
        next: () => {
          this.sipService.unmute();
          this.isMuted.set(false);
          this.isOnHold.set(false);
          console.log('▶ Llamada reanudada');
        },
        error: (err: any) => console.error('Error al quitar espera:', err)
      });
    } else {
      // Poner en espera: mute + reproducir música
      this.http.post(`${environment.apiUrl}/calls/agent/${agentId}/hold`, {}).subscribe({
        next: () => {
          this.sipService.mute();
          this.isMuted.set(true);
          this.isOnHold.set(true);
          console.log('⏸ Llamada en espera');
        },
        error: (err: any) => console.error('Error al poner en espera:', err)
      });
    }
  }

  /**
   * Verificar si está en llamada activa
   */
  isInActiveCall(): boolean {
    return this.callState === CallState.ACTIVE;
  }

  /**
   * Obtener texto del estado de llamada
   */
  getCallStateText(): string {
    switch (this.callState) {
      case CallState.IDLE: return 'LISTO';
      case CallState.CONNECTING: return 'CONECTANDO...';
      case CallState.RINGING: return 'TIMBRANDO...';
      case CallState.ACTIVE: return 'EN LLAMADA';
      case CallState.ENDED: return 'FINALIZADA';
      default: return 'DESCONOCIDO';
    }
  }

  /**
   * Maneja la selección de archivo de comprobante (subida simple sin OCR)
   */
  onComprobanteFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];

    // Validar tipo de archivo
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      alert('Tipo de archivo no permitido. Solo JPG, PNG o WebP.');
      input.value = '';
      return;
    }

    // Validar tamaño (5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert('El archivo es muy grande. Máximo 5MB.');
      input.value = '';
      return;
    }

    const cuota = this.selectedInstallmentForCancellation();
    const customer = this.customerData();
    const currentUser = this.authService.getCurrentUser();

    if (!cuota || !customer) {
      console.warn('[COMPROBANTE-SIMPLE] No hay cuota o cliente seleccionado');
      input.value = '';
      return;
    }

    this.isUploadingComprobante.set(true);

    // Subir sin validación OCR
    this.comprobanteService.uploadComprobante(file, {
      idCuota: cuota.id,
      montoEsperado: cuota.monto || 0,
      documentoEsperado: customer.numero_documento || '',
      nombreEsperado: customer.nombre_completo || '',
      idAgente: currentUser?.id || 1,
      validarConOcr: false  // Sin OCR
    }).subscribe({
      next: (response) => {
        console.log('[COMPROBANTE-SIMPLE] Comprobante subido:', response);
        this.isUploadingComprobante.set(false);
        this.uploadedComprobante.set(response);
        input.value = '';  // Limpiar input
      },
      error: (err) => {
        console.error('[COMPROBANTE-SIMPLE] Error al subir:', err);
        this.isUploadingComprobante.set(false);
        alert('Error al subir el comprobante: ' + (err.error?.error || 'Error de conexión'));
        input.value = '';
      }
    });
  }

  canReprogramInstallment(cuota: any): boolean {
    if (!cuota) return false;
    return cuota.status === 'PENDIENTE' || cuota.status === 'PARCIAL';
  }

  isReprogrammingCuota(cuota: any): boolean {
    return !!cuota?.id && this.reprogrammingCuotaId() === cuota.id;
  }

  startReprogrammingCuota(schedule: any, cuota: any): void {
    if (!this.canReprogramInstallment(cuota)) return;
    this.reprogrammingCuotaId.set(cuota.id);
    this.reprogramDateDraft.set((cuota?.dueDate || '').split('T')[0] || '');
  }

  cancelReprogrammingCuota(): void {
    this.reprogrammingCuotaId.set(null);
    this.reprogramDateDraft.set('');
  }

  getMinReprogramDate(cuota?: any, schedule?: any): string {
    const today = new Date();
    const minDate = new Date(today);

    const installments = schedule?.installments || [];
    const currentIndex = installments.findIndex((c: any) => c?.id === cuota?.id);
    const previousInstallment = currentIndex > 0 ? installments[currentIndex - 1] : null;
    const previousDateStr = previousInstallment?.dueDate || previousInstallment?.fechaPromesa;

    if (previousDateStr) {
      const previousDate = new Date(previousDateStr);
      if (!isNaN(previousDate.getTime()) && previousDate > minDate) {
        minDate.setTime(previousDate.getTime());
      }
    }

    return minDate.toISOString().split('T')[0];
  }

  getMaxReprogramDate(cuota: any, schedule: any): string {
    const today = new Date();
    const installments = schedule?.installments || [];
    const currentIndex = installments.findIndex((c: any) => c?.id === cuota?.id);
    const nextInstallment = currentIndex >= 0 ? installments[currentIndex + 1] : null;
    const nextDateStr = nextInstallment?.dueDate || nextInstallment?.fechaPromesa;
    const currentDateStr = cuota?.dueDate || cuota?.fechaPromesa;

    const maxDate = new Date(today);

    if (nextDateStr) {
      const nextDate = new Date(nextDateStr);
      if (!isNaN(nextDate.getTime())) {
        const maxBeforeNext = new Date(nextDate);
        maxBeforeNext.setDate(maxBeforeNext.getDate() - 4);
        maxDate.setTime(maxBeforeNext.getTime());
      }
    } else if (currentDateStr) {
      const currentDate = new Date(currentDateStr);
      if (!isNaN(currentDate.getTime())) {
        const maxByCurrentInstallment = new Date(currentDate);
        maxByCurrentInstallment.setDate(maxByCurrentInstallment.getDate() + 30);
        maxDate.setTime(maxByCurrentInstallment.getTime());
      }
    } else {
      maxDate.setDate(maxDate.getDate() + 30);
    }

    return maxDate.toISOString().split('T')[0];
  }

  confirmReprogramacion(schedule: any, cuota: any): void {
    const selectedDate = this.reprogramDateDraft();
    if (!selectedDate) {
      alert('Selecciona una fecha para reprogramar la cuota.');
      return;
    }

    const minDate = this.getMinReprogramDate(cuota, schedule);
    const maxDate = this.getMaxReprogramDate(cuota, schedule);
    if (selectedDate < minDate || selectedDate > maxDate) {
      alert(`Fecha no válida. Debe estar entre ${minDate} y ${maxDate}.`);
      return;
    }

    const motivo = (window.prompt('Motivo de reprogramación (obligatorio):', 'Reprogramación solicitada por cliente') || '').trim();
    if (!motivo) {
      alert('El motivo es obligatorio.');
      return;
    }

    const currentUser = this.authService.getCurrentUser();
    const recordId = Number(schedule?.managementId || schedule?.id);
    if (!recordId || !cuota?.id) {
      alert('No se pudo identificar el registro o la cuota a reprogramar.');
      return;
    }

    this.managementService.reprogramarPromesa(recordId, {
      cuotaId: Number(cuota.id),
      nuevaFechaPromesa: selectedDate,
      motivo,
      observaciones: this.managementForm.observaciones || null,
      solicitadoPorUsuarioId: Number(currentUser?.id || 1),
      solicitadoPorNombre: currentUser ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.username : 'Sistema',
      forzarSupervision: false
    }).subscribe({
      next: () => {
        this.cancelReprogrammingCuota();
        const customerId = this.customerData()?.id;
        if (customerId) {
          this.loadActivePaymentSchedules(customerId);
        }
      },
      error: (err) => {
        console.error('Error reprogramando promesa:', err);
        alert(err?.error?.mensaje || err?.error?.error || 'No se pudo reprogramar la fecha de pago.');
      }
    });
  }

  /**
   * Abre el modal para subir comprobante de pago (con OCR - legacy)
   */
  openComprobanteUploadDialog(): void {
    const cuota = this.selectedInstallmentForCancellation();
    const customer = this.customerData();
    const currentUser = this.authService.getCurrentUser();

    if (!cuota || !customer) {
      console.warn('[COMPROBANTE] No hay cuota o cliente seleccionado');
      return;
    }

    const dialogData: ComprobanteUploadDialogData = {
      idCuota: cuota.id,
      montoEsperado: cuota.monto || 0,
      documentoEsperado: customer.numero_documento || '',
      nombreCliente: customer.nombre_completo || '',
      idAgente: currentUser?.id || 1
    };

    const dialogRef = this.dialog.open(ComprobanteUploadDialogComponent, {
      width: '1100px',
      maxWidth: '95vw',
      data: dialogData,
      disableClose: false,
      backdropClass: 'comprobante-modal-backdrop',
      panelClass: 'comprobante-modal-panel'
    });

    dialogRef.afterClosed().subscribe((result: ComprobanteUploadDialogResult) => {
      if (result?.uploaded && result.response) {
        console.log('[COMPROBANTE] Comprobante subido:', result.response);
        this.uploadedComprobante.set(result.response);

        // Actualizar campos editables con los valores detectados por OCR
        const ocrResult = result.response.ocrResult;
        if (ocrResult) {
          // Actualizar monto si fue detectado
          if (ocrResult.monto && ocrResult.monto > 0) {
            console.log('[COMPROBANTE] Actualizando monto con OCR:', ocrResult.monto);
            this.montoPagoEditable.set(ocrResult.monto);
          }

          // Actualizar fecha si fue detectada (formato esperado: YYYY-MM-DD o similar)
          if (ocrResult.fecha) {
            console.log('[COMPROBANTE] Actualizando fecha con OCR:', ocrResult.fecha);
            // Intentar parsear la fecha del OCR
            const fechaOcr = this.parseFechaOcr(ocrResult.fecha);
            if (fechaOcr) {
              this.fechaPagoEditable.set(fechaOcr);
            }
          }
        }

        // Mostrar advertencia si no coincide
        if (!result.validacionesOk) {
          console.warn('[COMPROBANTE] El comprobante tiene diferencias con los datos esperados');
        }
      }
    });
  }

  /**
   * Abre el modal para registrar pago con voucher (flujo nuevo)
   * Auto-selecciona: Contacto Directo + Cancelación + Cuota más próxima
   */
  openVoucherPaymentDialog(schedule: any): void {
    const customer = this.customerData();
    const currentUser = this.authService.getCurrentUser();

    if (!customer) {
      console.warn('[VOUCHER] No hay cliente seleccionado');
      return;
    }

    if (!schedule.installments || schedule.installments.length === 0) {
      console.warn('[VOUCHER] No hay cuotas en el cronograma');
      return;
    }

    // Preparar cuotas para el diálogo
    const cuotas = schedule.installments.map((c: any) => ({
      id: c.id,
      numeroCuota: c.numeroCuota,
      monto: c.monto,
      dueDate: c.dueDate,
      status: c.status,
      montoPagadoReal: c.montoPagadoReal || 0
    }));

    const dialogData: VoucherPaymentDialogData = {
      nombreCliente: customer.nombre_completo || '',
      documentoCliente: customer.numero_documento || '',
      idCliente: customer.id || 0,
      idAgente: currentUser?.id || 1,
      cuotas: cuotas,
      grupoPromesaUuid: schedule.grupoPromesaUuid || schedule.id
    };

    const dialogRef = this.dialog.open(VoucherPaymentDialogComponent, {
      width: '1100px',
      maxWidth: '95vw',
      data: dialogData,
      disableClose: false,
      backdropClass: 'voucher-modal-backdrop',
      panelClass: 'voucher-modal-panel'
    });

    dialogRef.afterClosed().subscribe((result: VoucherPaymentDialogResult) => {
      if (result?.confirmed && result.autoSelect) {
        console.log('[VOUCHER] Pago confirmado, auto-seleccionando:', result.autoSelect);

        // Auto-seleccionar la clasificación: Contacto Directo
        this.autoSelectClassification(result.autoSelect.categoriaId, result.autoSelect.detalleId);

        // Auto-seleccionar la cuota
        this.selectedInstallmentForCancellation.set(result.autoSelect.cuotaSeleccionada);

        // Auto-llenar observaciones
        this.managementForm.observaciones = result.autoSelect.observaciones;

        // Guardar el comprobante subido
        if (result.ocrResponse) {
          this.uploadedComprobante.set(result.ocrResponse);

          // Auto-llenar monto y fecha con los valores del OCR
          const ocrResult = result.ocrResponse.ocrResult;
          if (ocrResult) {
            // Actualizar monto si fue detectado
            if (ocrResult.monto && ocrResult.monto > 0) {
              console.log('[VOUCHER] Actualizando monto con OCR:', ocrResult.monto);
              this.montoPagoEditable.set(ocrResult.monto);
            } else {
              // Si no hay monto OCR, usar el monto de la cuota seleccionada
              this.montoPagoEditable.set(result.autoSelect.cuotaSeleccionada.monto || 0);
            }

            // Actualizar fecha si fue detectada
            if (ocrResult.fecha) {
              console.log('[VOUCHER] Actualizando fecha con OCR:', ocrResult.fecha);
              const fechaParsed = this.parseFechaOcr(ocrResult.fecha);
              if (fechaParsed) {
                this.fechaPagoEditable.set(fechaParsed);
              } else {
                // Si no se pudo parsear, usar fecha de hoy
                this.fechaPagoEditable.set(new Date().toISOString().split('T')[0]);
              }
            } else {
              // Si no hay fecha OCR, usar fecha de hoy
              this.fechaPagoEditable.set(new Date().toISOString().split('T')[0]);
            }
          }
        }

        // Mostrar mensaje de éxito
        console.log('[VOUCHER] Formulario auto-completado. Listo para guardar.');
      }
    });
  }

  /**
   * Auto-selecciona la clasificación jerárquica por códigos o labels
   */
  private autoSelectClassification(categoriaCode: string, detalleCode: string): void {
    // Usar directamente managementClassifications en lugar de hierarchyLevels
    // porque hierarchyLevels depende de selecciones previas
    const allClassifications: any[] = this.managementClassifications() as any[];

    if (!allClassifications || allClassifications.length === 0) {
      console.warn('[VOUCHER] No hay clasificaciones disponibles');
      return;
    }

    // Obtener los roots (nivel 1)
    const roots = allClassifications.filter(c => c.hierarchyLevel === 1 || !c.parentId);

    console.log('[VOUCHER] Total clasificaciones:', allClassifications.length);
    console.log('[VOUCHER] Roots disponibles:', roots.map(r => `${r.codigo}: ${r.label}`));
    console.log('[VOUCHER] Buscando categoría:', categoriaCode, 'y detalle:', detalleCode);

    // Buscar la categoría (nivel 0) por código o por label que contenga "CONTACTO DIRECTO"
    const categoria = roots.find((opt: any) =>
      opt.codigo === categoriaCode ||
      opt.codigo?.toUpperCase() === categoriaCode ||
      opt.label?.toUpperCase().includes('CONTACTO DIRECTO') ||
      opt.label?.toUpperCase().includes('CONTACTO_DIRECTO')
    );

    if (categoria) {
      this.onClassificationLevelChange(0, categoria.id);
      console.log('[VOUCHER] Categoría seleccionada:', categoria.label, '(id:', categoria.id, ')');

      // Esperar a que se actualice el signal y buscar los hijos directamente
      setTimeout(() => {
        // Buscar hijos del padre seleccionado directamente en allClassifications
        const children = allClassifications.filter((c: any) =>
          c.parentId && Number(c.parentId) === Number(categoria.id)
        );

        console.log('[VOUCHER] Hijos disponibles:', children.map(c => `${c.codigo}: ${c.label}`));

        if (children.length > 0) {
          // Buscar detalle por código o por label que contenga "CANCELACION"
          const detalle = children.find((opt: any) =>
            opt.codigo === detalleCode ||
            opt.codigo?.toUpperCase() === detalleCode ||
            opt.label?.toUpperCase().includes('CANCELACION') ||
            opt.label?.toUpperCase().includes('CANCELACIÓN')
          );

          if (detalle) {
            this.onClassificationLevelChange(1, detalle.id);
            console.log('[VOUCHER] Detalle seleccionado:', detalle.label, '(id:', detalle.id, ')');
          } else {
            console.warn('[VOUCHER] No se encontró detalle "CANCELACION". Opciones:', children.map(c => c.label));
          }
        } else {
          console.warn('[VOUCHER] No se encontraron hijos para categoría:', categoria.id);
        }
      }, 150);
    } else {
      console.warn('[VOUCHER] No se encontró categoría "CONTACTO DIRECTO". Opciones:', roots.map(r => r.label));
    }
  }

  /**
   * Selecciona una cuota para cancelación e inicializa los campos editables
   */
  onSelectCuotaForCancellation(cuota: any): void {
    if (this.isCancellationBlockedByEvaluacion()) {
      return;
    }

    this.selectedInstallmentForCancellation.set(cuota);
    // Inicializar monto con saldo pendiente (si tiene pago parcial), sino monto total
    const montoInicial = this.tienePagoParcial(cuota)
      ? this.getSaldoPendienteCuota(cuota)
      : (cuota.monto || 0);
    this.montoPagoEditable.set(montoInicial);
    // Inicializar fecha con el maximo permitido: hoy, o el vencimiento si la cuota ya vencio
    this.fechaPagoEditable.set(new Date().toISOString().split('T')[0]);
  }

  /**
   * Maneja cambios en el monto del pago editable
   */
  onMontoPagoChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = parseFloat(input.value) || 0;
    this.montoPagoEditable.set(value);
  }

  /**
   * Maneja cambios en la fecha del pago editable
   */
  onFechaPagoChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.fechaPagoEditable.set(input.value);
  }

  /**
   * Parsea la fecha del OCR a formato YYYY-MM-DD
   * Soporta formatos comunes: DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, DD/MM/YY
   */
  private parseFechaOcr(fechaStr: string): string | null {
    if (!fechaStr) return null;

    // Limpiar espacios
    fechaStr = fechaStr.trim();

    // Si ya está en formato YYYY-MM-DD, devolverlo
    if (/^\d{4}-\d{2}-\d{2}$/.test(fechaStr)) {
      return fechaStr;
    }

    // Formato DD/MM/YYYY o DD-MM-YYYY
    let match = fechaStr.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (match) {
      const day = match[1].padStart(2, '0');
      const month = match[2].padStart(2, '0');
      const year = match[3];
      return `${year}-${month}-${day}`;
    }

    // Formato DD/MM/YY
    match = fechaStr.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/);
    if (match) {
      const day = match[1].padStart(2, '0');
      const month = match[2].padStart(2, '0');
      const year = parseInt(match[3]) > 50 ? `19${match[3]}` : `20${match[3]}`;
      return `${year}-${month}-${day}`;
    }

    console.warn('[COMPROBANTE] No se pudo parsear la fecha OCR:', fechaStr);
    return null;
  }

  // ==================== CARTA DE ACUERDO ====================

  /**
   * Muestra el modal de confirmación para generar Carta de Acuerdo después de guardar promesa
   */
  private mostrarModalGenerarCarta(idGestion: number, contactLabel: string, managementLabel: string,
                                   alTerminar?: () => void, sufijoArchivo?: string): void {
    const terminar = alTerminar ?? (() => this.onSaveSuccess(contactLabel, managementLabel));
    const documentoCliente = this.customerData()?.numero_documento || '';
    const dialogRef = this.dialog.open(ConfirmCartaDialogComponent, {
      width: 'auto',
      disableClose: true,
      panelClass: 'carta-dialog-panel',
      data: { idGestion, documentoCliente }
    });

    dialogRef.afterClosed().subscribe(result => {
      if (result === 'generate') {
        // Generar carta y luego finalizar
        this.generarCartaYFinalizar(idGestion, terminar, sufijoArchivo);
      } else {
        // Usuario eligió "Ahora no", solo finalizar
        terminar();
      }
    });
  }

  /**
   * Genera la carta de acuerdo y luego finaliza la gestión
   */
  private generarCartaYFinalizar(idGestion: number, terminar: () => void, sufijoArchivo?: string): void {
    const user = this.authService.getCurrentUser();
    if (!user) {
      alert('⚠️ No se puede generar la carta: usuario no encontrado');
      terminar();
      return;
    }

    console.log('📄 Generando Carta de Acuerdo para gestión:', idGestion);

    this.cartaAcuerdoService.generarCarta(idGestion, user.id).subscribe({
      next: (blob) => {
        const docCliente = this.customerData()?.numero_documento || idGestion;
        this.cartaAcuerdoService.descargarPdf(blob, `CARTA_ACUERDO_${docCliente}${sufijoArchivo ? '_' + sufijoArchivo : ''}.pdf`);
        console.log('✅ Carta de Acuerdo generada exitosamente');
        alert('✅ Carta de Acuerdo generada exitosamente');
        terminar();
      },
      error: (error) => {
        console.error('❌ Error generando carta:', error);
        alert('⚠️ Error al generar la Carta de Acuerdo. La gestión se guardó correctamente.');
        terminar();
      }
    });
  }

  /**
   * Carga el estado del botón de carta del banner de promesa activa:
   * si la subcartera tiene plantilla asignada y qué gestiones ya tienen carta generada
   */
  private cargarEstadoCartaAcuerdo(idCliente: number | null): void {
    const idSubcartera = this.selectedSubPortfolioId;
    if (idSubcartera) {
      this.cartaAcuerdoService.asignacionSubcartera(idSubcartera).subscribe({
        next: (a) => {
          this.cartaPlantillaDisponible.set(a.tiene);
          this.codigoPlantillaSubcartera.set(a.codigo);
        },
        error: () => {
          this.cartaPlantillaDisponible.set(false);
          this.codigoPlantillaSubcartera.set(null);
        }
      });
    } else {
      this.cartaPlantillaDisponible.set(false);
      this.codigoPlantillaSubcartera.set(null);
    }

    if (idCliente) {
      this.cartaAcuerdoService.obtenerHistorial(idCliente).subscribe({
        next: (historial) => this.cartasGeneradasGestionIds.set(new Set((historial || []).map(h => h.idGestion))),
        error: () => this.cartasGeneradasGestionIds.set(new Set())
      });
    } else {
      this.cartasGeneradasGestionIds.set(new Set());
    }
  }

  /**
   * Genera (o regenera) la carta de acuerdo desde el banner de promesa activa.
   * El backend relee la gestión y sus cuotas, así que la carta sale con los datos actuales.
   */
  protected generarCartaDesdeBanner(schedule: any): void {
    const idGestion = Number(schedule?.id);
    if (!idGestion || this.generandoCartaGestionId() === idGestion) return;

    const user = this.authService.getCurrentUser();
    if (!user) {
      alert('⚠️ No se puede generar la carta: usuario no encontrado');
      return;
    }

    this.generandoCartaGestionId.set(idGestion);
    this.cartaAcuerdoService.generarCarta(idGestion, user.id).subscribe({
      next: (blob) => {
        const docCliente = this.customerData()?.numero_documento || idGestion;
        this.cartaAcuerdoService.descargarPdf(blob, `CARTA_ACUERDO_${docCliente}.pdf`);
        this.cartasGeneradasGestionIds.update(ids => {
          const nuevo = new Set(ids);
          nuevo.add(idGestion);
          return nuevo;
        });
        this.generandoCartaGestionId.set(null);
      },
      error: (error) => {
        console.error('❌ Error generando carta desde banner:', error);
        this.generandoCartaGestionId.set(null);
        alert('⚠️ Error al generar la Carta de Acuerdo.');
      }
    });
  }

  protected esSubcarteraCastigoSip(): boolean {
    return this.codigoPlantillaSubcartera() === 'castigo';
  }

  protected generarConstanciaDesdeBanner(schedule: any): void {
    const idGestion = Number(schedule?.id);
    if (!idGestion || this.generandoConstanciaGestionId() === idGestion) return;

    this.generandoConstanciaGestionId.set(idGestion);
    this.cartaAcuerdoService.generarConstanciaAtencion(idGestion).subscribe({
      next: (blob) => {
        const docCliente = this.customerData()?.numero_documento || idGestion;
        this.cartaAcuerdoService.descargarPdf(blob, `CONSTANCIA_ATENCION_${docCliente}.pdf`);
        this.generandoConstanciaGestionId.set(null);
      },
      error: (error) => {
        console.error('❌ Error generando constancia desde banner:', error);
        this.generandoConstanciaGestionId.set(null);
        if (error?.status === 422) {
          alert('⚠️ No se generó la constancia: el cliente no tiene número de tarjeta registrado.');
        } else {
          alert('⚠️ Error al generar la Constancia de Atención.');
        }
      }
    });
  }

  // --- Agregar Teléfono ---
  subtipoLabel(subtipo: string): string {
    const labels: Record<string, string> = {
      'telefono_principal': 'Principal',
      'telefono_celular': 'Celular',
      'telefono_secundario': 'Secundario',
      'telefono_trabajo': 'Trabajo',
      'telefono_laboral': 'Laboral',
      'telefono_domicilio': 'Domicilio',
      'telefono_referencia_1': 'Referencia 1',
      'telefono_referencia_2': 'Referencia 2',
      'telefono_adicional_1': 'Adicional 1',
      'telefono_adicional_2': 'Adicional 2',
      'telefono_adicional_3': 'Adicional 3',
      'telefono_adicional_4': 'Adicional 4',
      'telefono_adicional_5': 'Adicional 5'
    };
    return labels[subtipo] || subtipo || 'Teléfono';
  }

  contactabilidadBadge(estado: string | undefined, activo?: boolean): { text: string; class: string } {
    /*
    COMENTADO PARA QUE SE USEN LOS ESTADOS Y PINTE LO QUE TENEMOS DE MOMENTO EN LA BD
    if (activo === false) {
      return { text: 'Equivocado', class: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' };
    }*/
    switch (estado) {
      case 'CONTACTO_TITULAR': return { text: 'Titular',             class: 'bg-green-100 text-green-700 dark:bg-green-900/40dark:text-green-300' };
      case 'CONTACTO_TERCERO': return { text: 'Tercero',             class: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40dark:text-blue-300' };
      case 'CONTACTADO': return { text: 'Contactado',          class: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40dark:text-teal-300' };
      case 'NO_CONTACTADO': return { text: 'No contactado',       class: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'};
      case 'INVALIDO': return { text: 'Inválido',            class: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40dark:text-orange-300' };
      case 'NUEVO': return { text: 'Nuevo',               class: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40dark:text-amber-300' };
      case 'INVALIDO_CONFIRMADO': return { text: 'Inválido confirmado', class: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'};
      default: return { text: '', class: '' };
    }
  }

  /* MOSTRAR ESTADOS DE OSIPTEL */
  osiptelBadge(estado: string | undefined ): { icon: string; class: string; title: string } {
    switch (estado) {
    case 'PERTENECE': return { icon: 'id-card', class: 'text-green-600 dark:text-green-400', title: 'OSIPTEL: la línea pertenece al titular' };
      default: 
      return { icon: '', class: '', title: '' };
    }
  }

  // Path del logo oficial de WhatsApp (Simple Icons) para el SVG inline
  readonly whatsappIconPath = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.885-9.885 9.885M20.52 3.449C18.24 1.245 15.24 0 12.045 0 5.463 0 .104 5.358.101 11.892c0 2.096.549 4.142 1.595 5.945L0 24l6.305-1.654a11.962 11.962 0 005.728 1.459h.005c6.581 0 11.94-5.358 11.943-11.893a11.821 11.821 0 00-3.48-8.443z';

  whatsappBadge(estado: string | undefined): { show: boolean; class: string; title: string } {
    switch (estado) {
      case 'TIENE': return { show: true, class: 'text-green-600 dark:text-green-400', title: 'WhatsApp: el número tiene WhatsApp' };
      default: return { show: false, class: '', title: '' };
    }
  }

  emailSubtipoLabel(subtipo: string): string {
    const labels: Record<string, string> = {
      'email_principal': 'Principal',
      'email_secundario': 'Secundario',
      'email_trabajo': 'Trabajo'
    };
    return labels[subtipo] || subtipo || 'Email';
  }

  private syncEmailsMetodoFromCurrentData(): void {
    const rawData = this.rawClientData();
    const sourceMethods = Array.isArray(rawData?.['contactMethods'])
      ? rawData['contactMethods']
      : Array.isArray(rawData?.['metodos_contacto'])
      ? rawData['metodos_contacto']
      : [];

    const normalized = sourceMethods
      .filter((cm: any) => ((cm?.contactType || cm?.tipo || '').toString().toLowerCase() === 'email'))
      .map((cm: any) => ({
        valor: (cm?.value || cm?.valor || '').toString().trim(),
        subtipo: (cm?.subType || cm?.subtype || cm?.subtipo || 'email_principal').toString()
      }))
      .filter((item: any) => item.valor.length > 0);

    const unique = normalized.filter((item: any, index: number, arr: any[]) =>
      arr.findIndex((x: any) => x.valor.toLowerCase() === item.valor.toLowerCase()) === index
    );

    const fallback = (this.customerData()?.contacto?.email || '').trim();
    if (unique.length === 0 && fallback) {
      this.emailsMetodo.set([{ valor: fallback, subtipo: 'email_principal' }]);
      return;
    }

    this.emailsMetodo.set(unique);
  }

  loadTelefonosMetodo(documento: string): void {
    if (!documento) return;
    const params: Record<string, string> = {};

    if (this.selectedTenantId) params['tenantId'] = String(this.selectedTenantId);
    if (this.selectedPortfolioId) params['carteraId'] = String(this.selectedPortfolioId);
    if (this.selectedSubPortfolioId) params['subcarteraId'] = String(this.selectedSubPortfolioId);

    this.http.get<TelefonoMetodo[]>(`${environment.gatewayUrl}/contacts/telefonos-todos/${documento}`, { params }).pipe(
      catchError(err => {
        console.error('❌ Error cargando teléfonos de metodos_contacto:', err);
        return of([]);
      })
    ).subscribe(telefonos => {
      console.log('📞 Teléfonos cargados (todos):', telefonos.length);
      this.telefonosMetodo.set(telefonos);
    });
  }

  protected toggleHistorialPromesaDetalle(gestion: { hasSchedule: boolean; grupoPromesaUuid?: string }): void {
    if (!gestion.hasSchedule || !gestion.grupoPromesaUuid) return;

    const groupUuid = gestion.grupoPromesaUuid;
    if (this.selectedHistorialPromesaGroupUuid() === groupUuid) {
      this.selectedHistorialPromesaGroupUuid.set(null);
      return;
    }

    this.selectedHistorialPromesaGroupUuid.set(groupUuid);
    this.loadHistorialPromesaDetalle(groupUuid);
  }

  protected cerrarHistorialPromesaDetalle(): void {
    this.selectedHistorialPromesaGroupUuid.set(null);
  }

  protected isHistorialPromesaSelected(gestion: { grupoPromesaUuid?: string }): boolean {
    return !!gestion.grupoPromesaUuid && this.selectedHistorialPromesaGroupUuid() === gestion.grupoPromesaUuid;
  }

  private loadHistorialPromesaDetalle(groupUuid: string): void {
    const cache = this.historialPromesaInstallmentsByGroupUuid();
    if (cache[groupUuid]) return;

    const loading = this.historialPromesaLoadingByGroupUuid();
    this.historialPromesaLoadingByGroupUuid.set({ ...loading, [groupUuid]: true });

    this.typificationV2Service.getPaymentScheduleByGroup(groupUuid).subscribe({
      next: (rows) => {
        const cuotasPromesa = (rows || []).flatMap((registro: any) => registro?.cuotasPromesa || []);

        const mappedInstallments: InstallmentResource[] = cuotasPromesa
          .map((cuota: any) => ({
            id: cuota.id,
            installmentNumber: cuota.numeroCuota || cuota.installmentNumber || 0,
            amount: cuota.montoPromesa || cuota.monto || cuota.amount || 0,
            dueDate: cuota.fechaPromesa || cuota.fechaPago || cuota.dueDate || '',
            paidDate: cuota.fechaPagoReal || cuota.paidDate,
            status: cuota.estado || cuota.status || 'PENDIENTE',
            statusDescription: this.formatEstadoPagoDisplay(cuota.estado || cuota.status || 'PENDIENTE')
          }))
          .sort((a, b) => a.installmentNumber - b.installmentNumber);

        const current = this.historialPromesaInstallmentsByGroupUuid();
        this.historialPromesaInstallmentsByGroupUuid.set({ ...current, [groupUuid]: mappedInstallments });

        const nextLoading = this.historialPromesaLoadingByGroupUuid();
        this.historialPromesaLoadingByGroupUuid.set({ ...nextLoading, [groupUuid]: false });
      },
      error: (err) => {
        console.error('[HISTORIAL] Error cargando detalle de cuotas por grupo:', err);
        const nextLoading = this.historialPromesaLoadingByGroupUuid();
        this.historialPromesaLoadingByGroupUuid.set({ ...nextLoading, [groupUuid]: false });
      }
    });
  }

  protected getSelectedHistorialPromesaColumnCount(): number {
    const count = this.getSelectedHistorialPromesaInstallments().length;
    if (count > 24) return 3;
    if (count > 12) return 2;
    return 1;
  }

  protected getSelectedHistorialPromesaGridTemplate(): string {
    const cols = this.getSelectedHistorialPromesaColumnCount();
    return `repeat(${cols}, minmax(0, 1fr))`;
  }

  protected getSelectedHistorialPromesaResumen(promesaCompacta: string | undefined): string {
    if (!promesaCompacta) return '';
    const parts = promesaCompacta.split(' · ').filter(Boolean);
    return parts[0] || '';
  }

  protected truncateText(value: string | undefined, maxLength: number): string {
    if (!value) return '-';
    if (value.length <= maxLength) return value;
    return `${value.slice(0, maxLength).trimEnd()}...`;
  }

  protected isSelectedHistorialPromesaLoading(): boolean {
    const groupUuid = this.selectedHistorialPromesaGroupUuid();
    if (!groupUuid) return false;
    return !!this.historialPromesaLoadingByGroupUuid()[groupUuid];
  }

  protected getSelectedHistorialPromesaInstallments(): InstallmentResource[] {
    const groupUuid = this.selectedHistorialPromesaGroupUuid();
    if (!groupUuid) return [];
    return this.historialPromesaInstallmentsByGroupUuid()[groupUuid] || [];
  }

  protected getHistorialPromesaItemClass(status: string | undefined, index: number): string {
    if (status === 'PENDIENTE' && index === this.getSelectedHistorialPromesaFirstPendingIndex()) {
      return 'border-blue-300 bg-blue-100 dark:border-blue-800/70 dark:bg-blue-900/35';
    }

    switch (status) {
      case 'PAGADA':
        return 'border-green-300 bg-green-100 dark:border-green-800/70 dark:bg-green-900/35';
      case 'VENCIDA':
        return 'border-red-300 bg-red-100 dark:border-red-800/70 dark:bg-red-900/35';
      case 'PARCIAL':
        return 'border-orange-300 bg-orange-100 dark:border-orange-800/70 dark:bg-orange-900/35';
      case 'CANCELADA':
      case 'EN_EVALUACION':
        return 'border-sky-300 bg-sky-100 dark:border-sky-800/70 dark:bg-sky-900/35';
      case 'PENDIENTE':
      default:
        return 'border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80';
    }
  }

  private getSelectedHistorialPromesaFirstPendingIndex(): number {
    return this.getSelectedHistorialPromesaInstallments().findIndex(cuota => cuota.status === 'PENDIENTE');
  }

  closePhoneDuplicateCard(): void {
    this.showPhoneDuplicateCard.set(false);
    this.phoneDuplicateTitle.set('Contacto duplicado');
  }

  toggleAddContactForm(): void {
    if (this.showAddContactForm()) {
      this.cancelAddContactForm();
      return;
    }
    this.showAddContactForm.set(true);
    this.newContactType = 'telefono';
  }

  cancelAddContactForm(): void {
    this.showAddContactForm.set(false);
    this.newContactType = 'telefono';
    this.newPhoneNumber = '';
    this.newPhoneSubtipo = 'telefono_referencia_1';
    this.newEmail = '';
    this.newEmailSubtipo = 'email_principal';
  }

  guardarNuevoContacto(): void {
    if (this.newContactType === 'telefono') {
      this.guardarNuevoTelefono();
      return;
    }
    this.guardarNuevoCorreo();
  }

  guardarNuevoTelefono(): void {
    const valor = (this.newPhoneNumber || '').trim();
    if (!this.isValidCellphone(valor)) return;

    const documento = this.customerData()?.numero_documento;
    if (!documento) return;

    this.savingPhone.set(true);
    this.http.post<any>(`${environment.gatewayUrl}/contacts/metodo-contacto`, {
      documento,
      valor,
      subtipo: this.newPhoneSubtipo,
      tenantId: this.selectedTenantId,
      carteraId: this.selectedPortfolioId,
      subcarteraId: this.selectedSubPortfolioId
    }).subscribe({
      next: () => {
        // Recargar la lista completa de teléfonos desde el backend
        this.loadTelefonosMetodo(documento);

        // Reset form
        this.newPhoneNumber = '';
        this.newPhoneSubtipo = 'telefono_referencia_1';
        this.cancelAddContactForm();
        this.savingPhone.set(false);

        // Toast de éxito
        this.showSuccess.set(true);
        setTimeout(() => this.showSuccess.set(false), 3000);
        console.log('✅ Teléfono agregado exitosamente:', valor);
      },
      error: (err) => {
        this.savingPhone.set(false);
        const msg = err.error?.error || 'Error al agregar teléfono';
        console.error('❌ Error agregando teléfono:', msg);
        if ((msg || '').toLowerCase().includes('ya existe para este cliente')) {
          this.phoneDuplicateTitle.set('Teléfono duplicado');
          this.phoneDuplicateMessage.set(msg);
          this.showPhoneDuplicateCard.set(true);
          return;
        }
        alert(msg);
      }
    });
  }

  guardarNuevoCorreo(): void {
    const valor = (this.newEmail || '').trim();
    if (!this.isValidEmail(valor)) return;

    const documento = this.customerData()?.numero_documento;
    if (!documento) return;

    this.savingEmail.set(true);
    this.http.post<any>(`${environment.gatewayUrl}/contacts/metodo-contacto-email`, {
      documento,
      valor,
      subtipo: this.newEmailSubtipo,
      tenantId: this.selectedTenantId,
      carteraId: this.selectedPortfolioId,
      subcarteraId: this.selectedSubPortfolioId
    }).subscribe({
      next: () => {
        const current = this.emailsMetodo();
        const alreadyExists = current.some(e => e.valor.toLowerCase() === valor.toLowerCase());
        if (!alreadyExists) {
          this.emailsMetodo.set([...current, { valor, subtipo: this.newEmailSubtipo }]);
        }

        this.newEmail = '';
        this.newEmailSubtipo = 'email_principal';
        this.cancelAddContactForm();
        this.savingEmail.set(false);

        this.showSuccess.set(true);
        setTimeout(() => this.showSuccess.set(false), 3000);
        console.log('✅ Correo agregado exitosamente:', valor);
      },
      error: (err) => {
        this.savingEmail.set(false);
        const msg = err.error?.error || 'Error al agregar correo';
        console.error('❌ Error agregando correo:', msg);
        if ((msg || '').toLowerCase().includes('ya existe')) {
          this.phoneDuplicateTitle.set('Correo duplicado');
          this.phoneDuplicateMessage.set(msg);
          this.showPhoneDuplicateCard.set(true);
          return;
        }
        alert(msg);
      }
    });
  }

  // --- WhatsApp ---
  isValidCellphone(num: string): boolean {
    return /^9\d{8}$/.test((num || '').trim());
  }

  isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((email || '').trim());
  }

  sendWhatsapp(phone: string): void {
    const num = (phone || '').trim();
    if (!this.isValidCellphone(num)) return;
    const nombre = this.customerData()?.nombre_completo || 'cliente';
    const mensaje = encodeURIComponent(`Buenos días, me comunico con el Sr(a). ${nombre}.`);
    const url = `https://web.whatsapp.com/send?phone=51${num}&text=${mensaje}`;
    window.open(url, 'whatsapp-chat');
    this.showWhatsappDropdown.set(false);
    this.whatsappManualNumber = '';
  }

  private playCallAlertBeep(): void {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const doPlay = () => {
        this.playBeepTone(ctx, 0);
        this.playBeepTone(ctx, 0.2);
      };
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => doPlay());
      } else {
        doPlay();
      }
    } catch (e) {
      console.warn('[CollectionManagement] Error reproduciendo beep:', e);
    }
  }

  private playBeepTone(ctx: AudioContext, delay: number): void {
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);
    oscillator.frequency.value = 800;
    oscillator.type = 'sine';
    gainNode.gain.setValueAtTime(0.3, ctx.currentTime + delay);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + delay + 0.15);
    oscillator.start(ctx.currentTime + delay);
    oscillator.stop(ctx.currentTime + delay + 0.15);
  }
}
