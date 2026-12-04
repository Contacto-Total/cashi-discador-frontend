import { Component, computed, signal, inject } from '@angular/core';
import { MenuPermissionService } from '../../../core/services/menu-permission.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { forkJoin } from 'rxjs';
import { ToastService } from '../../../shared/services/toast.service';
import {
  ColumnaReporte,
  ConsultaReporte,
  CruceReporte,
  DatosReporte,
  Entregable,
  EntregablesReportService,
  EnvioEntregable
} from './entregables-report.service';
import { FiltroSubcarteraComponent, SeleccionSubcartera } from './filtro-subcartera.component';
import { EUI, EUI_ANIM, euiAviso, euiSegmento } from './entregables-ui';
import {
  MESES, TEXTO_PERIODO, aIso, deIso, diaCorto, dmy, fechaDelNombre, horaTexto, hoyLocal, inicioDeMes,
  nombreDia, normalizar, proximaFecha, rangoProgramado, resolverPatron, resumenRepeticion, sumarDias, tocaEn
} from './entregables.util';

type Modo = 'PROG' | 'EXTRA';

interface ItemLista {
  e: Entregable;
  linea: string;
  toca: boolean;
  proxima: Date | null;
}

interface PeriodoVista {
  extra: boolean;
  desde: Date | null;
  hasta: Date | null;
  regla: string;
  /** Desde posterior a Hasta: no se consulta. */
  invalido: boolean;
}

interface ColumnaVista {
  nombre: string;
  tipo: ColumnaReporte['tipo'];
  porcentaje: boolean;
  alineacion: string;
}

/** Filas que se dibujan en la vista previa; el Excel lleva todas. */
const MAX_FILAS = 500;

/**
 * Reportes entregables de una subcartera: qué toca hoy, con qué periodo sale cada uno y con
 * qué nombre de archivo y asunto se envía. La programación y los nombres se cambian en la
 * pantalla de mantenimiento; aquí solo se consulta y se descarga.
 */
@Component({
  selector: 'app-entregables-report',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, LucideAngularModule, FiltroSubcarteraComponent],
  styles: [EUI_ANIM],
  template: `
    <div [class]="ui.raiz">

      <!-- ============ Cabecera ============ -->
      <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 [class]="ui.titulo">Reportes entregables</h1>
          <p [class]="ui.subtitulo">{{ subtitulo() }}</p>
        </div>
        <a routerLink="/admin/maintenance/entregables-reporte" [class]="ui.secundario">
          <lucide-angular name="sliders-horizontal" [size]="15"></lucide-angular>
          Mantenimiento
        </a>
      </div>

      <div class="mb-4">
        <app-filtro-subcartera (seleccion)="onSeleccion($event)"></app-filtro-subcartera>
      </div>

      @if (!seleccion()?.idSubcartera) {
        <div [class]="ui.vacio">
          <lucide-angular name="file-spreadsheet" [size]="36" class="mx-auto mb-2 text-[#c5ccd6]"></lucide-angular>
          Elige proveedor, cartera y subcartera para ver sus entregables.
        </div>
      } @else if (cargandoLista()) {
        <div class="flex flex-wrap items-start gap-4" aria-hidden="true">
          <div class="h-[420px] flex-[1_1_320px] animate-pulse rounded-xl bg-[#e9edf2] motion-reduce:animate-none dark:bg-slate-800"></div>
          <div class="h-[420px] flex-[999_1_560px] animate-pulse rounded-xl bg-[#e9edf2] motion-reduce:animate-none dark:bg-slate-800"></div>
        </div>
      } @else if (entregables().length === 0) {
        <div [class]="ui.vacio">
          <lucide-angular name="inbox" [size]="36" class="mx-auto mb-2 text-[#c5ccd6]"></lucide-angular>
          <p class="!m-0 font-bold text-[#334155] dark:text-slate-200">{{ seleccion()?.subcartera }} no tiene entregables activos.</p>
          <p class="mt-1">Se registran en Mantenimiento, sobre las consultas que tenga la subcartera.</p>
        </div>
      } @else {
        <div class="flex flex-wrap items-start gap-4">

          <!-- ============ Lista ============ -->
          <div [class]="ui.tarjeta + ' eui-sube flex min-w-0 flex-[1_1_320px] flex-col gap-1.5 p-3'">
            <div class="flex items-center justify-between gap-2 px-1 pt-0.5">
              <span class="text-[11px] font-bold uppercase tracking-[0.05em] text-[#1d4ed8] dark:text-blue-300">Toca hoy</span>
              <span class="text-[11px] font-bold tabular-nums text-[#5f6c80]">{{ listaHoy().length }}</span>
            </div>
            @if (listaHoy().length === 0) {
              <p class="!m-0 rounded-[10px] border border-dashed border-[#d5dbe3] px-3 py-2.5 text-[12px] text-[#5f6c80] dark:border-slate-700">
                Hoy no toca ninguno según la programación.
              </p>
            }
            @for (it of listaHoy(); track it.e.id) {
              <ng-container *ngTemplateOutlet="item; context: { $implicit: it }"></ng-container>
            }

            @if (listaOtros().length > 0) {
              <div class="mt-2 flex items-center justify-between gap-2 px-1 pt-0.5">
                <span [class]="ui.label">Otros días</span>
                <span class="text-[11px] font-bold tabular-nums text-[#5f6c80]">{{ listaOtros().length }}</span>
              </div>
              @for (it of listaOtros(); track it.e.id) {
                <ng-container *ngTemplateOutlet="item; context: { $implicit: it }"></ng-container>
              }
            }

            @if (listaPedido().length > 0) {
              <div class="mt-2 flex items-center justify-between gap-2 px-1 pt-0.5">
                <span [class]="ui.label">A pedido</span>
                <span class="text-[11px] font-bold tabular-nums text-[#5f6c80]">{{ listaPedido().length }}</span>
              </div>
              @for (it of listaPedido(); track it.e.id) {
                <ng-container *ngTemplateOutlet="item; context: { $implicit: it }"></ng-container>
              }
            }
          </div>

          <!-- ============ Entregable elegido ============ -->
          @if (sel(); as e) {
            <div class="flex min-w-0 flex-[999_1_560px] flex-col gap-3">

              <div [class]="ui.tarjeta + ' eui-sube flex flex-col gap-3.5 px-[18px] py-4'" [style.--i]="1">

                <div class="flex flex-wrap items-start justify-between gap-2.5">
                  <div class="min-w-0">
                    <h2 class="!m-0 text-[17px] font-extrabold tracking-[-0.015em]">{{ e.nombre }}</h2>
                    <p [class]="ui.subtitulo">{{ consultaSel()?.descripcion }}</p>
                  </div>
                  <div class="flex items-center gap-2">
                    <span [class]="ui.label">Consulta</span>
                    <span [class]="ui.codigoOscuro">{{ consultaSel()?.codigo }}</span>
                  </div>
                </div>

                <div class="flex flex-wrap items-stretch gap-3">

                  <!-- Programación: solo lectura -->
                  <div [class]="ui.bloque + ' flex-[1_1_380px]'">
                    <span [class]="ui.label">Programación</span>
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-[16px] font-extrabold tracking-[-0.01em]">{{ programacion().resumen }}</span>
                      @if (programacion().toca) {
                        <span [class]="ui.pildora + ' bg-[#e8f0fe] text-[#1d4ed8] dark:bg-blue-950/50 dark:text-blue-300'">Toca hoy</span>
                      }
                    </div>
                    <span class="text-[12.5px] text-[#5f6c80] dark:text-slate-400">{{ programacion().detalle }}</span>
                    <a routerLink="/admin/maintenance/entregables-reporte" [queryParams]="{ editar: e.id }"
                       [class]="ui.chico + ' w-fit'">
                      <lucide-angular name="pencil" [size]="14"></lucide-angular>
                      Cambiar en Mantenimiento
                    </a>
                  </div>

                  <!-- Periodo -->
                  <div [class]="ui.bloque + ' flex-[1_1_380px]'">
                    <span [class]="ui.label">Periodo</span>

                    <div [class]="ui.segmentos">
                      <button type="button" (click)="cambiarModo('PROG')" [attr.aria-pressed]="!periodo().extra"
                              [class]="segmento(!periodo().extra)">Programado</button>
                      <button type="button" (click)="cambiarModo('EXTRA')" [attr.aria-pressed]="periodo().extra"
                              [disabled]="consultaSel()?.tipoPeriodo === 'SIN'"
                              [class]="segmento(periodo().extra)">Pedido extra</button>
                    </div>

                    @if (!periodo().extra) {
                      <span class="text-[13px] font-semibold leading-[1.45] text-[#334155] dark:text-slate-300">{{ periodo().regla }}</span>
                    } @else if (consultaSel()?.tipoPeriodo === 'DIA') {
                      <div class="eui-entra flex flex-wrap items-end gap-2">
                        <div class="flex flex-col gap-1.5">
                          <label for="er-dia" [class]="ui.campo">Día</label>
                          <input id="er-dia" type="date" [ngModel]="isoHasta()" (ngModelChange)="fijarFechas(null, $event)" [class]="ui.input"/>
                        </div>
                        <button type="button" (click)="atajo('hoy')" [class]="ui.secundario">Hoy</button>
                        <button type="button" (click)="atajo('manana')" [class]="ui.secundario">Mañana</button>
                      </div>
                    } @else {
                      <div class="eui-entra flex flex-col gap-2">
                        <div class="flex flex-wrap items-end gap-2">
                          <div class="flex flex-col gap-1.5">
                            <label for="er-desde" [class]="ui.campo">Desde</label>
                            <input id="er-desde" type="date" [ngModel]="isoDesde()" (ngModelChange)="fijarFechas($event, null)" [class]="ui.input"/>
                          </div>
                          <div class="flex flex-col gap-1.5">
                            <label for="er-hasta" [class]="ui.campo">Hasta</label>
                            <input id="er-hasta" type="date" [ngModel]="isoHasta()" (ngModelChange)="fijarFechas(null, $event)" [class]="ui.input"/>
                          </div>
                        </div>
                        <div class="flex flex-wrap gap-1.5">
                          <button type="button" (click)="atajo('ayer')" [class]="ui.chico">Ayer</button>
                          <button type="button" (click)="atajo('semana')" [class]="ui.chico">Esta semana</button>
                          <button type="button" (click)="atajo('mes')" [class]="ui.chico">Mes en curso</button>
                          <button type="button" (click)="atajo('mesAnterior')" [class]="ui.chico">Mes anterior</button>
                        </div>
                      </div>
                    }

                    <div class="mt-auto flex flex-wrap items-baseline gap-2 border-t border-[#e6e9ee] pt-2.5 dark:border-slate-700">
                      <span class="text-[12px] font-bold text-[#5f6c80] dark:text-slate-400">Va a consultar</span>
                      <span class="text-[15px] font-extrabold tracking-[-0.01em] tabular-nums">{{ periodoTexto() }}</span>
                    </div>
                  </div>
                </div>

                @for (a of avisos(); track a.texto) {
                  <p [class]="'!m-0 ' + aviso(a.cuidado)">{{ a.texto }}</p>
                }

                <!-- Se envía como -->
                <div class="flex flex-col gap-2 border-t border-[#e6e9ee] pt-3.5 dark:border-slate-700">
                  <span [class]="ui.label">Se envía como</span>

                  <div class="flex flex-wrap items-center gap-2.5">
                    <span class="w-[60px] shrink-0 text-[12.5px] font-bold text-[#5f6c80] dark:text-slate-400">Archivo</span>
                    <code [class]="ui.codigoCaja">{{ nombres().archivo || 'Lleva la fecha del LOTE: sale al subir la propuesta' }}</code>
                    <button type="button" (click)="copiar(nombres().archivo, 'archivo')" [class]="ui.chico + ' min-w-[96px]'"
                            [disabled]="!nombres().archivo">
                      <lucide-angular [name]="copiado() === 'archivo' ? 'check' : 'copy'" [size]="14"></lucide-angular>
                      {{ copiado() === 'archivo' ? 'Copiado' : 'Copiar' }}
                    </button>
                  </div>

                  @if (nombres().asunto) {
                    <div class="flex flex-wrap items-center gap-2.5">
                      <span class="w-[60px] shrink-0 text-[12.5px] font-bold text-[#5f6c80] dark:text-slate-400">Asunto</span>
                      <code [class]="ui.codigoCaja">{{ nombres().asunto }}</code>
                      <button type="button" (click)="copiar(nombres().asunto, 'asunto')" [class]="ui.chico + ' min-w-[96px]'">
                        <lucide-angular [name]="copiado() === 'asunto' ? 'check' : 'copy'" [size]="14"></lucide-angular>
                        {{ copiado() === 'asunto' ? 'Copiado' : 'Copiar' }}
                      </button>
                    </div>
                  }
                </div>

                <div class="flex flex-wrap items-center gap-2.5">
                  @if (esCruce()) {
                    <input #propuesta type="file" accept=".xlsx" class="hidden" (change)="subirPropuesta(propuesta)"/>
                    <button type="button" (click)="propuesta.click()" [class]="ui.primario"
                            [disabled]="cruzando() || cargandoDatos() || periodo().invalido || !datos() || !!errorDatos()">
                      @if (cruzando()) {
                        <lucide-angular name="loader-2" [size]="15" class="animate-spin"></lucide-angular>
                        Cruzando
                      } @else {
                        <lucide-angular name="upload" [size]="15"></lucide-angular>
                        Subir propuesta
                      }
                    </button>
                  } @else {
                    @if (puedeExportar('EXPORTAR')) {
                    <button type="button" (click)="descargar()" [class]="ui.primario"
                            [disabled]="descargando() || cargandoDatos() || periodo().invalido || !datos() || !!errorDatos()">
                      @if (descargando()) {
                        <lucide-angular name="loader-2" [size]="15" class="animate-spin"></lucide-angular>
                        Generando
                      } @else {
                        <lucide-angular name="download" [size]="15"></lucide-angular>
                        Descargar Excel
                      }
                    </button>
                    }
                  }
                  <button type="button" (click)="consultar()" [class]="ui.secundario"
                          [disabled]="cargandoDatos() || periodo().invalido">
                    <lucide-angular name="refresh-cw" [size]="15" [class]="cargandoDatos() ? 'animate-spin' : ''"></lucide-angular>
                    Actualizar
                  </button>
                  <button type="button" (click)="confirmando.set(true)" [class]="ui.secundario"
                          [disabled]="!puedeMarcar() || confirmando()"
                          [attr.title]="puedeMarcar() ? null : (esCruce() ? 'Primero sube la propuesta' : 'Primero descarga el Excel')">
                    <lucide-angular name="check" [size]="15"></lucide-angular>
                    Marcar como enviado
                  </button>
                  @if (descargadoComo()) {
                    <span class="eui-entra flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-[#166534] dark:text-green-400">
                      <lucide-angular name="check" [size]="15"></lucide-angular>
                      <span class="[overflow-wrap:anywhere]">Descargado como {{ descargadoComo() }}</span>
                    </span>
                  }
                </div>

                @if (cruce(); as k) {
                  <div class="eui-entra flex flex-col gap-2.5 rounded-[10px] border border-[#e6e9ee] bg-[#fafbfc] px-3.5 py-3 dark:border-slate-700 dark:bg-slate-800/50">
                    <div class="flex flex-wrap items-start justify-between gap-2">
                      <div class="flex min-w-0 flex-col gap-0.5">
                        <span [class]="ui.label">Resultado del cruce</span>
                        <span class="text-[12px] text-[#5f6c80] [overflow-wrap:anywhere] dark:text-slate-400">{{ k.original }}</span>
                      </div>
                      <button type="button" (click)="guardarCruce(k)" [class]="ui.chico">
                        <lucide-angular name="download" [size]="14"></lucide-angular>
                        Descargar otra vez
                      </button>
                    </div>
                    <dl class="!m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[13px]">
                      <dt class="font-semibold text-[#334155] dark:text-slate-300">Propuesta de FOH · LOTE {{ loteTexto(k.resultado.lote) }}</dt>
                      <dd class="!m-0 text-right font-bold tabular-nums">{{ entero(k.resultado.clientes) }} clientes</dd>
                      <dt class="font-semibold text-[#334155] dark:text-slate-300">Marcados NO CASTIGAR en la propuesta</dt>
                      <dd class="!m-0 text-right text-[15px] font-extrabold tabular-nums">{{ entero(k.resultado.marcados) }}</dd>
                      <dt class="text-[#5f6c80] dark:text-slate-400">De la lista, no están en la propuesta: FOH no los propone, no hay nada que marcar</dt>
                      <dd class="!m-0 text-right font-semibold tabular-nums text-[#5f6c80] dark:text-slate-400">{{ entero(k.resultado.fueraDePropuesta.length) }}</dd>
                    </dl>
                  </div>
                  @for (a of k.resultado.avisos; track a) {
                    <p [class]="'!m-0 ' + aviso(true)">{{ a }}</p>
                  }
                }

                @if (confirmando()) {
                  <div class="eui-entra flex flex-col gap-2.5 rounded-[10px] border border-[#d5dbe3] bg-[#f8fafc] px-3.5 py-3 dark:border-slate-700 dark:bg-slate-800/60">
                    <p class="!m-0 text-[13px] font-semibold leading-[1.45] text-[#334155] dark:text-slate-200">
                      Se marca como enviado el Excel descargado, {{ descarga()?.archivo }}: {{ resumenDescarga() }}.
                      @if (consultaSel()?.registraEnvio) {
                        Esos clientes no vuelven a salir en el siguiente envío.
                      }
                    </p>
                    <div class="flex flex-wrap items-center gap-2">
                      @if (puedeExportar('MARCAR_ENVIADO')) {
                      <button type="button" (click)="marcarEnviado()" [class]="ui.primario" [disabled]="marcando()">
                        @if (marcando()) {
                          <lucide-angular name="loader-2" [size]="15" class="animate-spin"></lucide-angular>
                          Marcando
                        } @else {
                          <lucide-angular name="check" [size]="15"></lucide-angular>
                          Marcar como enviado
                        }
                      </button>
                      }
                      <button type="button" (click)="confirmando.set(false)" [class]="ui.secundario" [disabled]="marcando()">Cancelar</button>
                    </div>
                  </div>
                }

                @if (faltaDescargar()) {
                  <p class="!m-0 text-[12.5px] text-[#5f6c80] dark:text-slate-400">
                    {{ esCruce() ? 'Para marcarlo como enviado, primero sube la propuesta.' : 'Para marcarlo como enviado, primero descarga el Excel.' }}
                  </p>
                }

                @if (envioDelPeriodo(); as v) {
                  <p class="eui-entra !m-0 flex items-center gap-1.5 text-[12.5px] font-semibold text-[#166534] dark:text-green-400">
                    <lucide-angular name="check" [size]="15"></lucide-angular>
                    <span class="[overflow-wrap:anywhere]">Marcado como enviado el {{ cuando(v) }} por {{ v.usuario }} · {{ filasTexto(v.filas) }}</span>
                  </p>
                } @else if (envios()[0]; as v) {
                  <p class="!m-0 text-[12.5px] text-[#5f6c80] [overflow-wrap:anywhere] dark:text-slate-400">
                    Último envío: {{ corte(v) }}, marcado el {{ cuando(v) }} por {{ v.usuario }}
                  </p>
                }
              </div>

              <!-- ============ Totales ============ -->
              @if (totales().length > 0) {
                <div class="flex flex-wrap gap-2.5">
                  @for (k of totales(); track k.etiqueta; let i = $index) {
                    <div [class]="ui.tarjeta + ' eui-sube flex min-w-0 flex-[1_1_180px] flex-col gap-0.5 px-3.5 py-3'" [style.--i]="2 + i">
                      <span [class]="ui.label">{{ k.etiqueta }}</span>
                      <span class="text-[24px] font-extrabold leading-tight tracking-[-0.025em] tabular-nums">{{ k.valor }}</span>
                      <span class="text-[11px] font-medium text-[#5f6c80] dark:text-slate-400">{{ k.detalle }}</span>
                    </div>
                  }
                </div>
              }

              <!-- ============ Vista previa ============ -->
              <div [class]="ui.tarjeta + ' eui-sube flex flex-col overflow-hidden'" [style.--i]="3">
                <div class="flex flex-wrap items-baseline justify-between gap-2 px-3.5 py-3">
                  <h3 class="!m-0 text-[13.5px] font-extrabold">Vista previa</h3>
                  <span class="text-[12px] tabular-nums text-[#5f6c80] dark:text-slate-400">{{ resumenTabla() }}</span>
                </div>
                @if (hojas().length > 1 && !cargandoDatos()) {
                  <div class="flex flex-wrap gap-1.5 px-3.5 pb-3" role="group" aria-label="Hojas del Excel">
                    @for (h of hojas(); track $index; let i = $index) {
                      <button type="button" (click)="hoja.set(i)" [attr.aria-pressed]="i === hoja()" [class]="claseHoja(i === hoja())">
                        {{ h.nombre }}
                        <span class="tabular-nums">{{ h.filas.length }}</span>
                      </button>
                    }
                  </div>
                }

                @if (cargandoDatos()) {
                  <div class="flex flex-col gap-2 border-t border-[#e6e9ee] p-3.5 dark:border-slate-800" aria-hidden="true">
                    @for (n of [1, 2, 3, 4]; track n) {
                      <div class="h-7 animate-pulse rounded-md bg-[#eef1f5] motion-reduce:animate-none dark:bg-slate-800"></div>
                    }
                  </div>
                } @else if (errorDatos()) {
                  <div class="border-t border-[#e6e9ee] px-4 py-8 text-center dark:border-slate-800">
                    <lucide-angular name="alert-triangle" [size]="32" class="mx-auto mb-2 text-[#b45309]"></lucide-angular>
                    <p class="!m-0 text-[12.5px] font-bold text-[#334155] dark:text-slate-200">No se pudo consultar</p>
                    <p class="mx-auto mt-1 max-w-[560px] text-[12px] text-[#5f6c80] [overflow-wrap:anywhere] dark:text-slate-400">{{ errorDatos() }}</p>
                  </div>
                } @else {
                  @if (tabla(); as t) {
                    @if (t.filas.length === 0) {
                      <div class="border-t border-[#e6e9ee] px-4 py-10 text-center text-[12.5px] text-[#5f6c80] dark:border-slate-800 dark:text-slate-400">
                        <lucide-angular name="inbox" [size]="36" class="mx-auto mb-2 text-[#c5ccd6]"></lucide-angular>
                        La consulta no devolvió filas para este periodo.
                      </div>
                    } @else {
                      <div class="eui-aparece max-h-[560px] overflow-auto border-t border-[#e6e9ee] dark:border-slate-800">
                        <table class="w-full border-separate border-spacing-0 tabular-nums">
                          <thead>
                            <tr>
                              @for (c of t.columnas; track $index) {
                                <th [class]="ui.th + ' sticky top-0 ' + c.alineacion">{{ c.nombre }}</th>
                              }
                            </tr>
                          </thead>
                          <tbody>
                            @for (fila of t.filas; track $index) {
                              <tr class="hover:[&>td]:bg-[#f8fafc] dark:hover:[&>td]:bg-slate-800/60">
                                @for (celda of fila; track $index) {
                                  <td [class]="ui.td + ' ' + t.columnas[$index].alineacion">{{ celda }}</td>
                                }
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    }
                  }
                }
              </div>
            </div>
          }
        </div>
      }
    </div>

    <!-- Fila de la lista de entregables -->
    <ng-template #item let-it>
      <button type="button" (click)="elegir(it.e.id)" [attr.aria-pressed]="it.e.id === idSel()"
              [class]="claseItem(it.e.id === idSel())">
        <span class="flex min-w-0 flex-1 flex-col gap-[3px]">
          <span class="text-[13px] font-bold leading-[1.25]">{{ it.e.nombre }}</span>
          <span class="text-[11.5px] font-medium text-[#5f6c80] dark:text-slate-400">{{ it.linea }}</span>
        </span>
        @if (it.proxima) {
          <span [class]="ui.pildora + ' bg-[#eef1f5] tabular-nums text-[#334155] dark:bg-slate-800 dark:text-slate-300'">{{ corto(it.proxima) }}</span>
        }
      </button>
    </ng-template>
  `
})
export class EntregablesReportComponent {

  private readonly menusAcc = inject(MenuPermissionService);

  /** REQ-058: estas acciones se dan por rol en Configuración Menú › Acciones. */
  puedeExportar(accion: 'EXPORTAR' | 'MARCAR_ENVIADO'): boolean {
    return this.menusAcc.puede('REP_ENTREGABLES', accion);
  }

  readonly ui = EUI;
  readonly segmento = euiSegmento;
  readonly aviso = euiAviso;
  readonly corto = diaCorto;

  private readonly hoy = hoyLocal();

  seleccion = signal<SeleccionSubcartera | null>(null);
  consultas = signal<ConsultaReporte[]>([]);
  entregables = signal<Entregable[]>([]);
  cargandoLista = signal(false);

  idSel = signal<number | null>(null);
  /** Por entregable: si se mira el periodo programado o un pedido extra, y con qué fechas. */
  private modo = signal<Record<number, Modo>>({});
  private extraDesde = signal<Record<number, string>>({});
  private extraHasta = signal<Record<number, string>>({});

  datos = signal<DatosReporte | null>(null);
  cargandoDatos = signal(false);
  errorDatos = signal<string | null>(null);
  descargando = signal(false);
  descargadoComo = signal<string | null>(null);
  copiado = signal<'archivo' | 'asunto' | null>(null);
  /** Hoja del Excel que se ve en la vista previa. */
  hoja = signal(0);
  /** Últimos envíos marcados del entregable elegido, el más reciente primero. */
  envios = signal<EnvioEntregable[]>([]);
  confirmando = signal(false);
  marcando = signal(false);
  /** El último Excel descargado en esta visita: es lo que se marca como enviado. */
  descarga = signal<{ idEntregable: number; archivo: string; datos: DatosReporte; resumen?: string } | null>(null);
  /** La propuesta cruzada en esta visita; original es el nombre del archivo que se subió. */
  cruce = signal<{ idEntregable: number; original: string; nombre: string; resultado: CruceReporte } | null>(null);
  cruzando = signal(false);

  /** Para descartar la respuesta de una consulta que ya no es la que se está mirando. */
  private turno = 0;

  constructor(
    private service: EntregablesReportService,
    private toast: ToastService
  ) {}

  // ==================== Lista ====================

  private items = computed<ItemLista[]>(() => this.entregables().map(e => {
    const toca = tocaEn(e, this.hoy);
    return {
      e,
      toca,
      proxima: toca ? null : proximaFecha(e, this.hoy),
      linea: resumenRepeticion(e) + (e.repeticion === 'PEDIDO' || !e.horaLimite ? '' : ` · máx. ${horaTexto(e.horaLimite)}`)
    };
  }));

  listaHoy = computed(() => this.items().filter(i => i.toca));
  listaOtros = computed(() => this.items()
    .filter(i => !i.toca && i.proxima)
    .sort((a, b) => a.proxima!.getTime() - b.proxima!.getTime()));
  listaPedido = computed(() => this.items().filter(i => !i.toca && !i.proxima));

  subtitulo = computed(() => {
    const h = this.hoy;
    const dia = nombreDia(h);
    const fecha = `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${h.getDate()} de ${MESES[h.getMonth()].toLowerCase()} de ${h.getFullYear()}`;
    if (!this.seleccion()?.idSubcartera || this.cargandoLista()) return fecha;
    const total = this.entregables().length;
    if (total === 0) return fecha;
    const tocan = this.listaHoy().length;
    return `${fecha} · ${tocan ? `hoy tocan ${tocan} de ${total} entregables` : 'hoy no toca ningún entregable'}`;
  });

  // ==================== Entregable elegido ====================

  sel = computed(() => this.entregables().find(e => e.id === this.idSel()) ?? null);
  consultaSel = computed(() => {
    const e = this.sel();
    return e ? this.consultas().find(c => c.id === e.idConsulta) ?? null : null;
  });

  programacion = computed(() => {
    const e = this.sel();
    if (!e) return { resumen: '', detalle: '', toca: false };
    const toca = tocaEn(e, this.hoy);
    const proxima = toca ? null : proximaFecha(e, this.hoy);
    let detalle = 'Sin repetición: se saca cuando lo pidan.';
    if (e.repeticion !== 'PEDIDO') {
      detalle = (e.horaLimite ? `Hora límite ${horaTexto(e.horaLimite)}` : 'Sin hora límite') +
        (proxima ? ` · próximo: ${nombreDia(proxima)} ${dmy(proxima)}` : '');
    }
    return { resumen: resumenRepeticion(e), detalle, toca };
  });

  /** El reporte se arma subiendo la propuesta de castigo de FOH. */
  esCruce = computed(() => this.consultaSel()?.cruceArchivo === 'PROPUESTA_CASTIGO');

  periodo = computed<PeriodoVista>(() => {
    const e = this.sel();
    const c = this.consultaSel();
    if (!e || !c) return { extra: false, desde: null, hasta: null, regla: '', invalido: false };

    const programado = c.tipoPeriodo === 'SIN' ? { desde: null, hasta: null } : rangoProgramado(e.periodoProgramado, this.hoy);
    const regla = c.tipoPeriodo === 'SIN' ? 'Sin fechas: la foto de hoy.' : `${TEXTO_PERIODO[e.periodoProgramado]}.`;
    const extra = c.tipoPeriodo !== 'SIN' && this.modo()[e.id] === 'EXTRA';
    if (!extra) return { extra, ...programado, regla, invalido: false };

    const hasta = deIso(this.extraHasta()[e.id]) ?? programado.hasta ?? this.hoy;
    const desde = c.tipoPeriodo === 'DIA' ? hasta : (deIso(this.extraDesde()[e.id]) ?? inicioDeMes(hasta));
    return { extra, desde, hasta, regla, invalido: desde.getTime() > hasta.getTime() };
  });

  isoDesde = computed(() => { const d = this.periodo().desde; return d ? aIso(d) : ''; });
  isoHasta = computed(() => { const d = this.periodo().hasta; return d ? aIso(d) : ''; });

  periodoTexto = computed(() => {
    const p = this.periodo();
    if (!p.desde || !p.hasta) return 'Sin fechas';
    return p.desde.getTime() === p.hasta.getTime() ? dmy(p.desde) : `${dmy(p.desde)} → ${dmy(p.hasta)}`;
  });

  nombres = computed(() => {
    const e = this.sel();
    if (!e) return { archivo: '', asunto: '' };
    const fecha = fechaDelNombre(e.fechaNombre, this.periodo().hasta, this.hoy);
    const asunto = resolverPatron(e.patronAsunto, fecha);
    if (this.esCruce()) {
      // El nombre del final lleva la fecha del LOTE de la propuesta.
      const k = this.cruce();
      const lote = k && k.idEntregable === e.id ? deIso(k.resultado.lote) : null;
      return { archivo: lote ? resolverPatron(e.patronArchivo, lote) : '', asunto };
    }
    return { archivo: resolverPatron(e.patronArchivo, fecha), asunto };
  });

  avisos = computed<{ texto: string; cuidado: boolean }[]>(() => {
    const c = this.consultaSel();
    const p = this.periodo();
    if (!c) return [];
    const lista: { texto: string; cuidado: boolean }[] = [];
    if (c.nota) lista.push({ texto: c.nota, cuidado: false });
    if (p.invalido) {
      lista.push({ texto: 'Desde es posterior a Hasta: corrige las fechas para consultar.', cuidado: true });
      return lista;
    }
    if (c.avisoCortePasado && p.hasta && p.hasta.getTime() < this.hoy.getTime()) {
      lista.push({ texto: c.avisoCortePasado, cuidado: true });
    }
    if (c.avisoCruzaMes && p.desde && p.hasta &&
        (p.desde.getMonth() !== p.hasta.getMonth() || p.desde.getFullYear() !== p.hasta.getFullYear())) {
      lista.push({ texto: c.avisoCruzaMes, cuidado: true });
    }
    return lista;
  });

  // ==================== Resultado ====================

  hojas = computed(() => this.datos()?.hojas ?? []);

  /** Los datos de la hoja elegida; sin hojas, los datos tal cual. */
  private vista = computed<DatosReporte | null>(() => {
    const d = this.datos();
    const h = d?.hojas?.[this.hoja()];
    return d && h ? { ...d, columnas: h.columnas, filas: h.filas } : d;
  });

  private columnas = computed<ColumnaVista[]>(() => {
    const d = this.vista();
    if (!d) return [];
    const porcentajes = new Set((this.consultaSel()?.columnasPorcentaje ?? []).map(normalizar));
    return d.columnas.map(col => {
      const porcentaje = porcentajes.has(normalizar(col.nombre));
      const numero = porcentaje || col.tipo === 'DECIMAL' || col.tipo === 'ENTERO';
      const fecha = col.tipo === 'FECHA' || col.tipo === 'FECHA_HORA';
      return {
        nombre: col.nombre,
        tipo: col.tipo,
        porcentaje,
        alineacion: numero ? 'text-right' : (fecha ? 'text-center' : 'text-left')
      };
    });
  });

  tabla = computed(() => {
    const d = this.vista();
    if (!d) return null;
    const columnas = this.columnas();
    return {
      columnas,
      filas: d.filas.slice(0, MAX_FILAS).map(fila => fila.map((valor, i) => this.formato(valor, columnas[i])))
    };
  });

  resumenTabla = computed(() => {
    const d = this.vista();
    if (this.cargandoDatos()) return 'Consultando…';
    if (!d) return '';
    const filas = d.filas.length;
    const recorte = filas > MAX_FILAS ? ` (se muestran ${MAX_FILAS}; el Excel las lleva todas)` : '';
    return `${this.entero(filas)} ${filas === 1 ? 'fila' : 'filas'}${recorte} · ${d.columnas.length} columnas · consultado a las ${d.generadoEn}`;
  });

  totales = computed(() => {
    const d = this.vista();
    const c = this.consultaSel();
    if (!d || !c || this.cargandoDatos() || this.errorDatos()) return [];
    const indices = d.columnas.map(col => normalizar(col.nombre));
    return c.totales.map(t => {
      const i = t.columna ? indices.indexOf(normalizar(t.columna)) : -1;
      let numero: number | null = null;
      if (t.operacion === 'FILAS') {
        numero = d.filas.length;
      } else if (i >= 0) {
        const valores = d.filas.map(f => f[i]);
        if (t.operacion === 'SUMA') {
          numero = valores.reduce<number>((suma, v) => suma + (Number(v) || 0), 0);
        } else if (t.operacion === 'DISTINTOS') {
          numero = new Set(valores.filter(v => v !== null && v !== '').map(v => normalizar(String(v)))).size;
        } else {
          const buscado = normalizar(t.valor);
          numero = valores.filter(v => normalizar(v === null ? '' : String(v)) === buscado).length;
        }
      }
      let valor = '—';
      if (numero !== null) {
        valor = t.esMoneda ? `S/ ${this.decimal(numero)}` : (Number.isInteger(numero) ? this.entero(numero) : this.decimal(numero));
      }
      return { etiqueta: t.etiqueta, valor, detalle: t.detalle ?? '' };
    });
  });

  private filasDe(d: DatosReporte | null | undefined): number {
    if (!d) return 0;
    return d.hojas?.length ? d.hojas.reduce((suma, h) => suma + h.filas.length, 0) : d.filas.length;
  }

  /** Lo que se marcaría: las filas del Excel descargado, o cada hoja con las suyas si son varias. */
  resumenDescarga = computed(() => {
    if (this.descarga()?.resumen) return this.descarga()!.resumen!;
    const d = this.descarga()?.datos;
    if (d?.hojas && d.hojas.length > 1) return d.hojas.map(h => `${h.nombre} (${this.entero(h.filas.length)})`).join(' · ');
    return this.filasTexto(this.filasDe(d));
  });

  puedeMarcar = computed(() => {
    const d = this.descarga();
    return !!d && d.idEntregable === this.idSel() && this.filasDe(d.datos) > 0 && !this.marcando();
  });

  faltaDescargar = computed(() =>
    !this.descarga() && this.filasDe(this.datos()) > 0 && !this.cargandoDatos() && !this.errorDatos() &&
    !this.envioDelPeriodo());

  /** El envío más reciente marcado con el periodo que se está mirando. */
  envioDelPeriodo = computed(() => {
    const rango = this.consultaSel()?.tipoPeriodo === 'RANGO';
    return this.envios().find(v => (v.hasta ?? '') === this.isoHasta() &&
      (!rango || (v.desde ?? '') === this.isoDesde())) ?? null;
  });

  // ==================== Acciones ====================

  onSeleccion(seleccion: SeleccionSubcartera): void {
    const anterior = this.seleccion()?.idSubcartera ?? null;
    this.seleccion.set(seleccion);
    if (seleccion.idSubcartera === anterior) return;

    this.turno++;
    this.consultas.set([]);
    this.entregables.set([]);
    this.idSel.set(null);
    this.envios.set([]);
    this.limpiarResultado();
    if (seleccion.idSubcartera == null) {
      this.cargandoLista.set(false);
      return;
    }

    const idSubcartera = seleccion.idSubcartera;
    this.cargandoLista.set(true);
    forkJoin({
      consultas: this.service.getConsultas(idSubcartera),
      entregables: this.service.getEntregables(idSubcartera)
    }).subscribe({
      next: ({ consultas, entregables }) => {
        if (this.seleccion()?.idSubcartera !== idSubcartera) return;
        this.consultas.set(consultas);
        this.entregables.set(entregables);
        this.cargandoLista.set(false);
        // Arranca en lo primero que toca hoy; si hoy no toca nada, en el primero de la lista.
        const primero = this.listaHoy()[0]?.e ?? entregables[0];
        if (primero) this.elegir(primero.id);
      },
      error: (err) => {
        if (this.seleccion()?.idSubcartera !== idSubcartera) return;
        console.error('Error cargando entregables:', err);
        this.cargandoLista.set(false);
        this.toast.error(this.mensaje(err, 'No se pudieron cargar los entregables de la subcartera'));
      }
    });
  }

  elegir(id: number): void {
    if (id === this.idSel()) return;
    this.idSel.set(id);
    this.envios.set([]);
    this.service.getEnvios(id).subscribe({
      next: (envios) => { if (this.idSel() === id) this.envios.set(envios); },
      error: (err) => console.error('Error cargando los envíos del entregable:', err)
    });
    this.consultar();
  }

  cambiarModo(modo: Modo): void {
    const e = this.sel();
    if (!e || (this.modo()[e.id] ?? 'PROG') === modo) return;
    this.modo.update(m => ({ ...m, [e.id]: modo }));
    this.consultar();
  }

  /** Cambia las fechas del pedido extra; null deja la que ya estaba. */
  fijarFechas(desde: string | null, hasta: string | null): void {
    const e = this.sel();
    if (!e) return;
    if (desde !== null) this.extraDesde.update(m => ({ ...m, [e.id]: desde }));
    if (hasta !== null) this.extraHasta.update(m => ({ ...m, [e.id]: hasta }));
    this.consultar();
  }

  atajo(cual: 'hoy' | 'manana' | 'ayer' | 'semana' | 'mes' | 'mesAnterior'): void {
    const h = this.hoy;
    const ayer = sumarDias(h, -1);
    switch (cual) {
      case 'hoy': return this.fijarFechas(null, aIso(h));
      case 'manana': return this.fijarFechas(null, aIso(sumarDias(h, 1)));
      case 'ayer': return this.fijarFechas(aIso(ayer), aIso(ayer));
      // La semana empieza el lunes.
      case 'semana': return this.fijarFechas(aIso(sumarDias(h, -((h.getDay() + 6) % 7))), aIso(h));
      case 'mes': return this.fijarFechas(aIso(inicioDeMes(h)), aIso(h));
      case 'mesAnterior': {
        const fin = new Date(h.getFullYear(), h.getMonth(), 0);
        return this.fijarFechas(aIso(inicioDeMes(fin)), aIso(fin));
      }
    }
  }

  consultar(): void {
    const e = this.sel();
    const p = this.periodo();
    const turno = ++this.turno;
    this.limpiarResultado();
    if (!e || p.invalido) return;

    this.cargandoDatos.set(true);
    this.service.getDatos(e.id, p.desde ? aIso(p.desde) : null, p.hasta ? aIso(p.hasta) : null).subscribe({
      next: (datos) => {
        if (turno !== this.turno) return;
        this.datos.set(datos);
        this.cargandoDatos.set(false);
      },
      error: (err) => {
        if (turno !== this.turno) return;
        console.error('Error consultando el entregable:', err);
        this.errorDatos.set(this.mensaje(err, 'El servidor no respondió.'));
        this.cargandoDatos.set(false);
      }
    });
  }

  descargar(): void {
    const e = this.sel();
    const d = this.datos();
    if (!e || !d || this.periodo().invalido || this.descargando()) return;
    const nombre = this.nombres().archivo;

    this.descargando.set(true);
    this.descargadoComo.set(null);
    this.descarga.set(null);
    this.service.exportarExcel(e.id, d).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nombre;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        this.descargando.set(false);
        this.descargadoComo.set(nombre);
        if (this.idSel() === e.id && this.datos() === d) this.descarga.set({ idEntregable: e.id, archivo: nombre, datos: d });
      },
      error: (err) => {
        console.error('Error exportando el entregable:', err);
        this.descargando.set(false);
        this.toast.error('No se pudo generar el Excel');
      }
    });
  }

  /** Sube la propuesta de castigo, descarga el final y deja la lista cruzada lista para marcar. */
  subirPropuesta(input: HTMLInputElement): void {
    const archivo = input.files?.[0];
    input.value = '';
    const e = this.sel();
    const p = this.periodo();
    if (!archivo || !e || p.invalido || this.cruzando()) return;

    this.cruzando.set(true);
    this.cruce.set(null);
    this.descarga.set(null);
    this.descargadoComo.set(null);
    const turno = this.turno;
    this.service.cruzar(e.id, archivo, p.hasta ? aIso(p.hasta) : null).subscribe({
      next: (resultado) => {
        this.cruzando.set(false);
        if (turno !== this.turno || this.idSel() !== e.id) return;
        const lote = deIso(resultado.lote);
        const nombre = lote ? resolverPatron(e.patronArchivo, lote) : archivo.name;
        const k = { idEntregable: e.id, original: archivo.name, nombre, resultado };
        // La vista previa pasa a ser la lista con que se cruzó: es lo que se marca como enviado.
        this.datos.set(resultado.datos);
        this.cruce.set(k);
        this.guardarCruce(k);
        this.descarga.set({
          idEntregable: e.id, archivo: nombre, datos: resultado.datos,
          resumen: `${this.entero(resultado.marcados)} de ${this.entero(resultado.clientes)} clientes marcados NO CASTIGAR`
        });
        this.toast.success(`Final generado: ${this.entero(resultado.marcados)} NO CASTIGAR`);
      },
      error: (err) => {
        console.error('Error cruzando la propuesta:', err);
        this.cruzando.set(false);
        this.toast.error(this.mensaje(err, 'No se pudo cruzar la propuesta'));
      }
    });
  }

  /** Descarga el Excel final que devolvió el cruce. */
  guardarCruce(k: { nombre: string; resultado: CruceReporte }): void {
    const binario = atob(k.resultado.archivo);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    const url = window.URL.createObjectURL(new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }));
    const a = document.createElement('a');
    a.href = url;
    a.download = k.nombre;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
    this.descargadoComo.set(k.nombre);
  }

  /** 2026-11-10 → 10/11/2026 */
  loteTexto(iso: string): string {
    const d = deIso(iso);
    return d ? dmy(d) : iso;
  }

  marcarEnviado(): void {
    const e = this.sel();
    const d = this.descarga();
    if (!e || !d || d.idEntregable !== e.id || this.marcando()) return;

    this.marcando.set(true);
    this.service.marcarEnviado(e.id, d.archivo, d.datos)
      .subscribe({
        next: (envio) => {
          this.marcando.set(false);
          this.confirmando.set(false);
          // Ya quedó marcado: para marcar otra vez hay que volver a descargar.
          this.descarga.set(null);
          if (this.idSel() === e.id) this.envios.update(lista => [envio, ...lista]);
          this.toast.success('Marcado como enviado');
        },
        error: (err) => {
          console.error('Error marcando el envío:', err);
          this.marcando.set(false);
          this.toast.error(this.mensaje(err, 'No se pudo marcar como enviado'));
        }
      });
  }

  /** «25/11/2026 a las 15:20» a partir de la hora de Lima del envío. */
  cuando(v: EnvioEntregable): string {
    const d = deIso(v.fechaRegistro);
    return d ? `${dmy(d)} a las ${v.fechaRegistro.slice(11, 16)}` : v.fechaRegistro;
  }

  corte(v: EnvioEntregable): string {
    const d = deIso(v.hasta);
    return d ? `corte ${dmy(d)}` : 'sin fecha de corte';
  }

  filasTexto(n: number): string {
    return `${this.entero(n)} ${n === 1 ? 'fila' : 'filas'}`;
  }

  claseHoja(elegida: boolean): string {
    return 'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition-colors duration-150 ' +
      (elegida ? 'border-[#2563eb] bg-[#eef4ff] text-[#1d4ed8] dark:border-blue-400 dark:bg-blue-950/40 dark:text-blue-300'
               : 'border-[#d5dbe3] bg-white text-[#334155] hover:border-[#c5ccd6] hover:bg-[#2563eb]/[0.06] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300');
  }

  copiar(texto: string, cual: 'archivo' | 'asunto'): void {
    if (!navigator.clipboard) {
      this.toast.error('No se pudo copiar');
      return;
    }
    navigator.clipboard.writeText(texto).then(
      () => {
        this.copiado.set(cual);
        setTimeout(() => { if (this.copiado() === cual) this.copiado.set(null); }, 2000);
      },
      () => this.toast.error('No se pudo copiar')
    );
  }

  claseItem(elegido: boolean): string {
    return 'flex min-h-[56px] w-full items-center gap-2.5 rounded-[10px] border px-3 py-[9px] text-left ' +
      'transition-colors duration-150 ' +
      (elegido ? 'border-[#2563eb] bg-[#f5f9ff] dark:bg-blue-950/30'
               : 'border-[#e6e9ee] bg-white hover:border-[#c5ccd6] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-500');
  }

  // ==================== Formato ====================

  private formato(valor: string | number | null, columna: ColumnaVista): string {
    if (valor === null || valor === '') return '';
    if (columna.porcentaje) return `${(Number(valor) * 100).toFixed(1)}%`;
    switch (columna.tipo) {
      case 'FECHA': {
        const d = deIso(String(valor));
        return d ? dmy(d) : String(valor);
      }
      case 'FECHA_HORA': {
        const d = deIso(String(valor));
        return d ? `${dmy(d)} ${String(valor).slice(11, 16)}`.trim() : String(valor);
      }
      case 'DECIMAL': return this.decimal(Number(valor));
      case 'ENTERO': return this.entero(Number(valor));
      default: return String(valor);
    }
  }

  private decimal(n: number): string {
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  entero(n: number): string {
    return n.toLocaleString('en-US');
  }

  private limpiarResultado(): void {
    this.datos.set(null);
    this.errorDatos.set(null);
    this.cargandoDatos.set(false);
    this.descargadoComo.set(null);
    this.copiado.set(null);
    this.hoja.set(0);
    this.confirmando.set(false);
    this.descarga.set(null);
    this.cruce.set(null);
  }

  private mensaje(err: any, porDefecto: string): string {
    return err?.error?.message || err?.error?.mensaje || err?.error?.error || porDefecto;
  }
}
