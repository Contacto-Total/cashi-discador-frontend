import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgClass } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { TarjetaDirective } from '../../shared/ui/tarjeta.directive';
import { BotonDirective } from '../../shared/ui/boton.directive';
import { LogoClienteComponent } from '../../shared/ui/logo-cliente.component';
import { ToastService } from '../../shared/services/toast.service';
import { TUI, tuiPerilla, tuiSwitch } from '../../maintenance/components/typification-ui';
import {
  ControlIntensidadService, EstadoControl, Proveedor, ProveedorCambio, Tramo, TramoCambio, UltimoMinuto
} from './control-intensidad.service';

const ABANDONO_MAXIMO_PCT = 10;

const DECISION: Record<UltimoMinuto['decision'], string> = {
  SUBE: 'Sube',
  BAJA: 'Baja',
  MANTIENE: 'Se mantiene',
  CANALES_LLENOS: 'Canales llenos'
};

const MOTIVO_CAMBIO: Record<string, string> = {
  PING: 'Automático: FreeSWITCH lo marcó caído',
  FALLAS: 'Automático: fallaban todas las llamadas',
  VUELTA: 'Automático: el principal volvió',
  MANUAL: 'Manual'
};

const CHIP = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[.6875rem] font-bold';
const CHIP_OK = CHIP + ' border-(--ok-ln) bg-(--ok-bg) text-(--ok)';
const CHIP_RO = CHIP + ' border-(--ro-ln) bg-(--ro-bg) text-(--ro)';
const CHIP_AM = CHIP + ' border-(--am-ln) bg-(--am-bg) text-(--am)';
const CHIP_GRIS = CHIP + ' border-border bg-muted text-muted-foreground';

@Component({
  selector: 'app-control-intensidad',
  standalone: true,
  imports: [NgClass, DecimalPipe, DatePipe, PageHeaderComponent,
    TarjetaDirective, BotonDirective, LogoClienteComponent],
  template: `
    <div class="font-cashi flex flex-col gap-3 text-[.875rem] leading-[1.5] text-foreground antialiased">
      <section appTarjeta class="flex flex-col gap-6 px-8 pt-6 pb-6">
        <app-page-header titulo="Control de intensidad"
                         subtitulo="Cada minuto, por tramo, 6 variables suman puntos y el puntaje decide si la intensidad sube, baja o se mantiene."></app-page-header>

        @if (estado(); as e) {
          @let r = resumen();
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div class="flex flex-col gap-1 rounded-xl border border-border bg-background p-4">
              <span [class]="TUI.label">En automático</span>
              <span class="text-[1.75rem] font-extrabold leading-none">{{ r.automaticas }} <span class="text-[1rem] font-semibold text-muted-foreground">de {{ r.total }}</span></span>
              <span class="text-[.75rem] text-muted-foreground">tramos en uso; los demás marcan con su intensidad manual</span>
            </div>
            <div class="flex flex-col gap-1 rounded-xl border border-border bg-background p-4">
              <span [class]="TUI.label">Proveedor en uso</span>
              <span class="text-[1.25rem] font-extrabold leading-tight">{{ r.proveedor ?? e.gatewayEnUso }}</span>
              <span class="text-[.75rem] text-muted-foreground">
                @if (r.llamadas !== null) {
                  {{ r.llamadas }} llamadas vivas de {{ r.canales ?? 'sin dato' }} canales
                } @else {
                  Sin medición en el último minuto
                }
              </span>
            </div>
            <div class="flex flex-col gap-1 rounded-xl border border-border bg-background p-4">
              <span [class]="TUI.label">Abandono en cola (5 min)</span>
              <span class="text-[1.75rem] font-extrabold leading-none" [ngClass]="r.abandonoPct !== null && r.abandonoPct > ABANDONO_MAXIMO_PCT ? 'text-(--ro)' : ''">
                {{ r.abandonoPct === null ? '—' : (r.abandonoPct | number:'1.0-1') + '%' }}
              </span>
              <span class="text-[.75rem] text-muted-foreground">{{ r.colgaron }} de {{ r.entraron }} colgaron en cola · meta hasta {{ ABANDONO_MAXIMO_PCT }}%</span>
            </div>
            <div class="flex flex-col gap-1 rounded-xl border border-border bg-background p-4">
              <span [class]="TUI.label">Último ajuste</span>
              <span class="text-[1.75rem] font-extrabold leading-none">{{ r.ultimaHora ? (r.ultimaHora | date:'HH:mm') : '—' }}</span>
              <span class="text-[.75rem] text-muted-foreground">Se actualiza solo cada 30 s</span>
            </div>
          </div>

          <div class="flex gap-1 border-b border-border" role="tablist">
            @for (p of PESTANAS; track p.id) {
              <button type="button" role="tab" [attr.aria-selected]="pestana() === p.id"
                      class="-mb-px border-b-2 px-4 py-2.5 text-[.875rem] font-semibold transition-colors"
                      [ngClass]="pestana() === p.id ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'"
                      (click)="pestana.set(p.id)">{{ p.texto }}</button>
            }
          </div>

          @if (pestana() === 'tramos') {
            <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
              <aside class="flex flex-col gap-3">
                <div class="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
                  <div class="grid grid-cols-2 gap-2">
                    <select [class]="TUI.inputSm + ' w-full'" aria-label="Cliente" [value]="filtroCliente()" (change)="filtroCliente.set($any($event.target).value)">
                      <option value="">Todos los clientes</option>
                      @for (c of clientes(); track c) {
                        <option [value]="c">{{ c }}</option>
                      }
                    </select>
                    <input [class]="TUI.inputSm + ' w-full'" placeholder="Buscar tramo" aria-label="Buscar tramo" [value]="filtroTexto()" (input)="filtroTexto.set($any($event.target).value)">
                  </div>
                  <div class="flex items-center justify-between text-[.75rem] text-muted-foreground">
                    <label class="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" [checked]="soloAutomaticas()" (change)="soloAutomaticas.set($any($event.target).checked)">
                      Solo automáticas
                    </label>
                    <span>{{ tramosFiltrados().length }} de {{ e.tramos.length }}</span>
                  </div>
                </div>

                @for (g of grupos(); track g.cliente) {
                  <div class="flex flex-col gap-1">
                    <div class="flex items-center gap-2 px-1 pb-1">
                      <app-logo-cliente [cliente]="g.cliente"></app-logo-cliente>
                      <span class="font-extrabold">{{ g.cliente }}</span>
                    </div>
                    @for (t of g.tramos; track t.idSubcartera) {
                      @let m = hoy(t);
                      <button type="button" (click)="seleccionar(t.idSubcartera)"
                              class="flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors"
                              [ngClass]="t.idSubcartera === tramoHistorial() ? 'border-(--ok-ln) bg-(--ok-bg)' : 'border-border bg-background hover:bg-muted'">
                        <span class="size-2.5 flex-none rounded-full" [ngClass]="t.activo ? 'bg-(--ok)' : 'bg-border'"></span>
                        <span class="min-w-0 flex-1">
                          <span class="block truncate font-bold">{{ t.nombre }}</span>
                          <span class="block truncate text-[.75rem] text-muted-foreground">{{ t.cartera ?? 'Sin cartera' }} · {{ t.activo ? 'Automático' : 'Manual' }}</span>
                        </span>
                        @if (m && m.decision !== 'MANTIENE') {
                          <span [class]="decisionChip(m)">{{ decision(m) }}</span>
                        }
                        <span class="w-9 text-right text-[1.25rem] font-extrabold tabular-nums" [ngClass]="t.activo ? '' : 'text-muted-foreground'">{{ t.activo ? t.intensidadActual : '—' }}</span>
                      </button>
                    }
                  </div>
                } @empty {
                  <p class="m-0 rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">Ningún tramo coincide con el filtro.</p>
                }
              </aside>

              @if (tramoSeleccionado(); as t) {
                @let m = hoy(t);
                <div class="flex min-w-0 flex-col gap-5 rounded-xl border border-border bg-background p-5">
                  <header class="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                    <div class="flex min-w-0 items-center gap-3">
                      <app-logo-cliente [cliente]="t.cliente ?? ''"></app-logo-cliente>
                      <div class="min-w-0">
                        <div class="truncate text-[1.125rem] font-extrabold leading-tight">{{ t.nombre }}</div>
                        <div class="text-[.75rem] text-muted-foreground">{{ t.cliente ?? 'Sin cliente' }} · {{ t.cartera ?? 'Sin cartera' }} · subcartera {{ t.idSubcartera }}</div>
                      </div>
                    </div>
                    <label class="flex items-center gap-2">
                      <span class="text-[.8125rem] font-semibold" [ngClass]="t.activo ? 'text-(--ok)' : 'text-muted-foreground'">{{ t.activo ? 'Intensidad automática' : 'Intensidad manual' }}</span>
                      <button type="button" role="switch" [class]="switchClase(t.activo)" [attr.aria-checked]="t.activo"
                              [disabled]="guardando()" [attr.aria-label]="'Intensidad automática de ' + t.nombre"
                              (click)="guardarTramo(t, { activo: !t.activo })">
                        <span [class]="perillaClase(t.activo)"></span>
                      </button>
                    </label>
                  </header>

                  <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div class="flex flex-col gap-1 rounded-lg bg-muted p-3">
                      <span [class]="TUI.label">Intensidad hoy</span>
                      <span class="text-[2rem] font-extrabold leading-none tabular-nums">{{ t.activo ? t.intensidadActual : '—' }}</span>
                      <span class="text-[.75rem] text-muted-foreground">{{ t.activo ? 'por asesor libre · piso ' + t.piso : 'usa la manual de sus campañas' }}</span>
                    </div>
                    <div class="flex flex-col gap-1 rounded-lg bg-muted p-3">
                      <span [class]="TUI.label">Última decisión</span>
                      @if (m) {
                        <span><span [class]="decisionChip(m)">{{ decision(m) }} {{ m.intensidadAnterior }} → {{ m.intensidadNueva }}</span></span>
                        <span class="text-[.75rem] text-muted-foreground">a las {{ m.fecha | date:'HH:mm' }}{{ m.cambioPct ? ' · ' + (m.cambioPct > 0 ? '+' : '') + m.cambioPct + '%' : '' }}</span>
                      } @else {
                        <span class="font-semibold text-muted-foreground">Sin decisiones hoy</span>
                      }
                    </div>
                    <div class="flex flex-col gap-1 rounded-lg bg-muted p-3">
                      <span [class]="TUI.label">Puntaje</span>
                      <span class="text-[2rem] font-extrabold leading-none tabular-nums">{{ m?.puntaje ?? '—' }}<span class="text-[.875rem] font-semibold text-muted-foreground"> / 100</span></span>
                      <div class="h-1.5 overflow-hidden rounded-full bg-background">
                        <div class="h-full rounded-full" [ngClass]="puntajeColor(m?.puntaje ?? null)" [style.width.%]="m?.puntaje ?? 0"></div>
                      </div>
                    </div>
                    <div class="flex flex-col gap-1 rounded-lg bg-muted p-3">
                      <span [class]="TUI.label">Normal del tramo</span>
                      @if (t.conHistorial) {
                        <span class="font-bold">{{ t.avanceNormal }} clientes/h</span>
                        <span class="font-bold">{{ t.contactabilidadNormalPct | number:'1.1-1' }}% contactab.</span>
                      } @else {
                        <span class="font-semibold text-muted-foreground">Se calcula al encender</span>
                      }
                    </div>
                  </div>

                  <section class="flex flex-col gap-2">
                    <h3 [class]="TUI.label + ' m-0'">Último minuto</h3>
                    @if (m) {
                      <div class="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg border border-border p-3 md:grid-cols-3">
                        <div><div [class]="TUI.label">Libres sin llamada</div><div class="font-bold" [ngClass]="m.asesoresLibresLargo === 0 ? 'text-(--ro)' : ''">{{ m.asesoresLibresLargo }} <span class="font-normal text-muted-foreground">de {{ m.asesoresDisponibles }} disponibles</span></div></div>
                        <div><div [class]="TUI.label">Abandono en cola</div><div class="font-bold" [ngClass]="m.abandonoPct !== null && m.abandonoPct > ABANDONO_MAXIMO_PCT ? 'text-(--ro)' : ''">{{ m.abandonoPct === null ? 'nadie entró' : (m.abandonoPct | number:'1.0-1') + '%' }} <span class="font-normal text-muted-foreground">({{ m.colgaronCola }} de {{ m.entraronCola }})</span></div></div>
                        <div><div [class]="TUI.label">Espera máxima</div><div class="font-bold" [ngClass]="m.esperaMaximaSeg > t.esperaMaximaSeg ? 'text-(--ro)' : ''">{{ m.esperaMaximaSeg }} s <span class="font-normal text-muted-foreground">tope {{ t.esperaMaximaSeg }} s</span></div></div>
                        <div><div [class]="TUI.label">Avance</div><div class="font-bold">{{ m.avance === null ? 'sin dato' : (m.avance | number:'1.0-0') + ' clientes/h' }} <span class="font-normal" [ngClass]="vsNormalClase(m.avance, t.avanceNormal)">{{ vsNormal(m.avance, t.avanceNormal) }}</span></div></div>
                        <div><div [class]="TUI.label">Contactabilidad</div><div class="font-bold">{{ m.contactabilidadPct === null ? 'sin dato' : (m.contactabilidadPct | number:'1.1-1') + '%' }} <span class="font-normal" [ngClass]="vsNormalClase(m.contactabilidadPct, t.contactabilidadNormalPct)">{{ vsNormal(m.contactabilidadPct, t.contactabilidadNormalPct) }}</span></div></div>
                        <div><div [class]="TUI.label">Marcadas 5 min</div><div class="font-bold" [ngClass]="m.marcadas5Min === 0 ? 'text-(--ro)' : ''">{{ m.marcadas5Min ?? '-' }} <span class="font-normal text-muted-foreground">· {{ m.campanas }} {{ m.campanas === 1 ? 'campaña' : 'campañas' }} · {{ m.llamadasProveedor ?? '-' }}/{{ m.canales ?? '-' }} canales</span></div></div>
                      </div>
                      @if (m.motivo) {
                        <p class="m-0 rounded-lg bg-muted px-3 py-2 text-[.75rem] text-muted-foreground"><span class="font-semibold text-foreground">Por qué: </span>{{ m.motivo }}</p>
                      }
                    } @else {
                      <p class="m-0 rounded-lg bg-muted px-3 py-2 text-[.8125rem] text-muted-foreground">
                        {{ t.activo ? 'Hoy todavía no decidió nada: no hay campañas activas marcando en este tramo.' : 'El tramo está en manual: no se mide ni se ajusta. Enciéndelo con el switch de arriba.' }}
                      </p>
                    }
                  </section>

                  <section class="flex flex-col gap-2">
                    <h3 [class]="TUI.label + ' m-0'">Configuración</h3>
                    <div class="flex flex-wrap items-end gap-4 rounded-lg border border-border p-3">
                      <label class="flex flex-col gap-1">
                        <span class="text-[.75rem] font-semibold">Arranque del día</span>
                        <input type="number" min="1" [class]="TUI.inputSm + ' w-24'" [value]="t.intensidadInicial" (change)="guardarTramo(t, { intensidadInicial: num($event) })">
                      </label>
                      <label class="flex flex-col gap-1">
                        <span class="text-[.75rem] font-semibold">Espera máxima (s)</span>
                        <input type="number" min="1" [class]="TUI.inputSm + ' w-24'" [value]="t.esperaMaximaSeg" (change)="guardarTramo(t, { esperaMaximaSeg: num($event) })">
                      </label>
                      <p class="m-0 flex-1 text-[.75rem] text-muted-foreground">Se guardan al salir del campo. El piso es la mitad del arranque ({{ t.piso }}).</p>
                    </div>
                  </section>

                  <section class="flex flex-col gap-2">
                    <h3 [class]="TUI.label + ' m-0'">Historial de hoy</h3>
                    @if (historial().length === 0) {
                      <p class="m-0 rounded-lg border border-dashed border-border p-5 text-center text-[.8125rem] text-muted-foreground">
                        Hoy el control todavía no decidió nada en este tramo.
                      </p>
                    } @else {
                      @let g = grafico();
                      <div class="flex flex-wrap gap-2">
                        <span [class]="CHIP_GRIS">Arrancó en {{ g.primera }}</span>
                        <span [class]="CHIP_GRIS">Máxima {{ g.maxima }}</span>
                        <span [class]="CHIP_GRIS">Ahora {{ g.ultima }}</span>
                        <span [class]="CHIP_OK">Subió {{ g.subio }}</span>
                        <span [class]="CHIP_RO">Bajó {{ g.bajo }}</span>
                        <span [class]="CHIP_GRIS">Se mantuvo {{ g.mantuvo }}</span>
                      </div>
                      <div class="rounded-lg border border-border p-3">
                        <svg [attr.viewBox]="'0 0 ' + g.ancho + ' ' + g.alto" class="h-52 w-full" role="img"
                             [attr.aria-label]="'Intensidad de hoy: de ' + g.primera + ' a ' + g.ultima">
                          @for (y of g.guias; track y.valor) {
                            <line [attr.x1]="g.izq" [attr.x2]="g.ancho" [attr.y1]="y.y" [attr.y2]="y.y" stroke="currentColor" stroke-opacity=".12" />
                            <text [attr.x]="g.izq - 6" [attr.y]="y.y + 4" text-anchor="end" font-size="11" fill="currentColor" fill-opacity=".55">{{ y.valor }}</text>
                          }
                          <polyline [attr.points]="g.linea" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
                          @for (p of g.puntos; track $index) {
                            <circle [attr.cx]="p.x" [attr.cy]="p.y" r="3.5" [attr.fill]="p.decision === 'SUBE' ? 'var(--ok)' : 'var(--ro)'" />
                          }
                          @for (x of g.horas; track $index) {
                            <text [attr.x]="x.x" [attr.y]="g.alto - 2" [attr.text-anchor]="x.ancla" font-size="11" fill="currentColor" fill-opacity=".55">{{ x.texto }}</text>
                          }
                        </svg>
                        <p class="m-0 mt-1 text-[.75rem] text-muted-foreground">Intensidad minuto a minuto. Puntos verdes: subió; rojos: bajó.</p>
                      </div>
                      <details class="rounded-lg border border-border">
                        <summary class="cursor-pointer px-3 py-2.5 text-[.8125rem] font-semibold">Ver minuto a minuto ({{ historial().length }} decisiones)</summary>
                        <div class="max-h-96 overflow-auto px-3 pb-3">
                          <table class="w-full border-collapse text-left text-[.8125rem] tabular-nums">
                            <thead class="sticky top-0 bg-background">
                              <tr [class]="TUI.label">
                                <th class="py-2 pr-3">Hora</th>
                                <th class="py-2 pr-3">Decisión</th>
                                <th class="py-2 pr-3">Puntaje</th>
                                <th class="py-2 pr-3">Libres</th>
                                <th class="py-2 pr-3">Abandono</th>
                                <th class="py-2 pr-3">Espera</th>
                                <th class="py-2 pr-3">Marcadas 5 min</th>
                                <th class="py-2">Por qué</th>
                              </tr>
                            </thead>
                            <tbody>
                              @for (h of historialReciente(); track h.fecha) {
                                <tr class="border-t border-border">
                                  <td class="py-1.5 pr-3 text-muted-foreground">{{ h.fecha | date:'HH:mm' }}</td>
                                  <td class="py-1.5 pr-3 font-bold whitespace-nowrap" [ngClass]="decisionClase(h)">{{ decision(h) }} {{ h.intensidadAnterior }} → {{ h.intensidadNueva }}</td>
                                  <td class="py-1.5 pr-3">{{ h.puntaje ?? '-' }}</td>
                                  <td class="py-1.5 pr-3">{{ h.asesoresLibresLargo }}</td>
                                  <td class="py-1.5 pr-3 whitespace-nowrap" [ngClass]="h.abandonoPct !== null && h.abandonoPct > ABANDONO_MAXIMO_PCT ? 'font-bold text-(--ro)' : ''">{{ h.abandonoPct === null ? '-' : (h.abandonoPct | number:'1.0-0') + '%' }} <span class="text-muted-foreground">({{ h.colgaronCola }}/{{ h.entraronCola }})</span></td>
                                  <td class="py-1.5 pr-3">{{ h.esperaMaximaSeg }} s</td>
                                  <td class="py-1.5 pr-3">{{ h.marcadas5Min ?? '-' }}</td>
                                  <td class="py-1.5 text-[.75rem] text-muted-foreground">{{ h.motivo }}</td>
                                </tr>
                              }
                            </tbody>
                          </table>
                        </div>
                      </details>
                    }
                  </section>
                </div>
              } @else {
                <p class="m-0 rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">Elige un tramo de la lista para ver su detalle.</p>
              }
            </div>
          } @else if (pestana() === 'proveedores') {
          <div class="flex flex-col gap-3">
            <div class="overflow-x-auto rounded-xl border border-border bg-background">
              <table class="w-full border-collapse text-left">
                <thead>
                  <tr [class]="TUI.label">
                    <th class="px-3 py-2">Nombre</th>
                    <th class="px-3 py-2">Gateway</th>
                    <th class="px-3 py-2">Prefijo</th>
                    <th class="px-3 py-2">Canales</th>
                    <th class="px-3 py-2">Prioridad</th>
                    <th class="px-3 py-2">Habilitado</th>
                    <th class="px-3 py-2"></th>
                    <th class="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of e.proveedores; track p.id) {
                    @let b = borradorProveedor(p);
                    <tr class="border-t border-border">
                      <td class="px-3 py-2"><input [class]="TUI.inputSm + ' w-28'" [value]="b.nombre" (input)="b.nombre = $any($event.target).value"></td>
                      <td class="px-3 py-2"><input [class]="TUI.inputSm + ' w-28'" [value]="b.gateway" (input)="b.gateway = $any($event.target).value"></td>
                      <td class="px-3 py-2"><input [class]="TUI.inputSm + ' w-24'" [value]="b.prefijo" (input)="b.prefijo = $any($event.target).value"></td>
                      <td class="px-3 py-2"><input type="number" min="1" [class]="TUI.inputSm + ' w-20'" [value]="b.canales ?? ''" placeholder="Sin dato" (input)="b.canales = numONulo($event)"></td>
                      <td class="px-3 py-2"><input type="number" min="1" [class]="TUI.inputSm + ' w-16'" [value]="b.prioridad" (input)="b.prioridad = num($event)"></td>
                      <td class="px-3 py-2">
                        <button type="button" role="switch" [class]="switchClase(b.habilitado)" [attr.aria-checked]="b.habilitado"
                                [attr.aria-label]="'Habilitar ' + p.nombre" (click)="b.habilitado = !b.habilitado">
                          <span [class]="perillaClase(b.habilitado)"></span>
                        </button>
                      </td>
                      <td class="px-3 py-2">
                        @if (p.enUso) {
                          <span [class]="CHIP_OK">En uso</span>
                        } @else {
                          <button type="button" appBoton="secundario" appBotonAlto="chico" [disabled]="guardando() || !p.habilitado" (click)="usar(p)">Usar este</button>
                        }
                      </td>
                      <td class="px-3 py-2 text-right">
                        <button type="button" appBoton="secundario" appBotonAlto="chico" [disabled]="guardando()" (click)="guardarProveedor(p.id, b)">Guardar</button>
                      </td>
                    </tr>
                  }
                  <tr class="border-t border-border">
                    <td class="px-3 py-2"><input [class]="TUI.inputSm + ' w-28'" placeholder="Nombre" [value]="nuevoProveedor.nombre" (input)="nuevoProveedor.nombre = $any($event.target).value"></td>
                    <td class="px-3 py-2"><input [class]="TUI.inputSm + ' w-28'" placeholder="Gateway" [value]="nuevoProveedor.gateway" (input)="nuevoProveedor.gateway = $any($event.target).value"></td>
                    <td class="px-3 py-2"><input [class]="TUI.inputSm + ' w-24'" placeholder="Prefijo" [value]="nuevoProveedor.prefijo" (input)="nuevoProveedor.prefijo = $any($event.target).value"></td>
                    <td class="px-3 py-2"><input type="number" min="1" [class]="TUI.inputSm + ' w-20'" placeholder="Sin dato" [value]="nuevoProveedor.canales ?? ''" (input)="nuevoProveedor.canales = numONulo($event)"></td>
                    <td class="px-3 py-2"><input type="number" min="1" [class]="TUI.inputSm + ' w-16'" [value]="nuevoProveedor.prioridad" (input)="nuevoProveedor.prioridad = num($event)"></td>
                    <td class="px-3 py-2" colspan="2"></td>
                    <td class="px-3 py-2 text-right">
                      <button type="button" appBoton="secundario" appBotonAlto="chico" [disabled]="guardando()" (click)="agregarProveedor()">Agregar</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="m-0 text-[.75rem] text-muted-foreground">
              Todas las llamadas (discador y manuales) salen por el proveedor en uso ({{ e.gatewayEnUso }}).
              @if (e.cambioAutomatico) {
                Cambio automático encendido: si FreeSWITCH marca caído al proveedor en uso, o en un minuto fallan el 80% o
                más de las llamadas y ninguna timbra, se pasa al siguiente por prioridad que esté habilitado y arriba.
                Si fue por caída, vuelve solo al principal cuando lleva 5 minutos arriba; si fue por fallas, se vuelve desde aquí.
              } @else {
                Cambio automático apagado: el proveedor solo se cambia desde aquí.
              }
            </p>
            @if (e.cambios.length > 0) {
              <details class="rounded-xl border border-border bg-background">
                <summary class="cursor-pointer px-4 py-3 font-semibold">Últimos cambios de proveedor ({{ e.cambios.length }})</summary>
                <div class="overflow-x-auto px-4 pb-3">
                  <table class="w-full border-collapse text-left">
                    <thead>
                      <tr [class]="TUI.label">
                        <th class="py-2 pr-3">Fecha</th>
                        <th class="py-2 pr-3">De</th>
                        <th class="py-2 pr-3">A</th>
                        <th class="py-2 pr-3">Tipo</th>
                        <th class="py-2 pr-3">Detalle</th>
                        <th class="py-2">Usuario</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (c of e.cambios; track c.fecha) {
                        <tr class="border-t border-border">
                          <td class="py-2 pr-3 text-muted-foreground">{{ c.fecha | date:'dd/MM/yyyy HH:mm:ss' }}</td>
                          <td class="py-2 pr-3">{{ c.gatewayAnterior }}</td>
                          <td class="py-2 pr-3 font-semibold">{{ c.gatewayNuevo }}</td>
                          <td class="py-2 pr-3">{{ motivoCambio(c.motivo) }}</td>
                          <td class="py-2 pr-3 text-[.75rem] text-muted-foreground">{{ c.detalle }}</td>
                          <td class="py-2">{{ c.usuario ?? '' }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            }
          </div>

          } @else {
          <div class="rounded-xl border border-border bg-background pt-4">
            <div class="flex flex-col gap-2 px-4 pb-4 text-[.8125rem] text-muted-foreground">
              <p class="m-0">
                Intensidad = llamadas por cada asesor libre. Cada día arranca en el arranque (100 / personas que contestan
                por cada 100 marcadas) y nunca baja de la mitad (el piso). Aparecen las subcarteras en uso: con campañas
                activadas o creadas en los últimos 60 días. Las apagadas marcan con la intensidad manual de sus campañas;
                al apagar un tramo, en el siguiente ciclo sus campañas vuelven a su intensidad manual.
              </p>
              <p class="m-0">
                Normal del tramo: al encender uno por primera vez, el sistema calcula su avance (clientes por hora) y su
                contactabilidad (% de marcadas que llegan a un asesor) con la mediana diaria de sus llamadas de los últimos
                60 días; necesita al menos 5 días con 200 llamadas o más. Si nunca se configuró, también calcula el arranque.
              </p>
              <p class="m-0">
                Puntos: asesor libre hace 30 s o más 30, abandono en cola de los últimos 5 min hasta 10% 35, espera máxima
                hasta la del tramo 15, llamadas vivas bajo el 90% de los canales 10, avance bajo lo normal 5 y contactabilidad
                bajo lo normal 5. Puntaje 0-29 baja 20%, 30-49 baja 10%, 50-69 se mantiene, 70-84 sube 10% y 85-100 sube 20%
                (de la intensidad actual, al menos 1, sin bajar del piso).
              </p>
              <p class="m-0">
                Reglas de seguridad: si no se marcó nada en 5 min no cambia; si el abandono pasa el 10% baja sí o sí; sin
                asesores libres no sube; con los canales llenos no sube. Solo se miden las campañas activas. Los cambios se
                guardan solos: el switch al tocarlo y los números al salir del campo.
              </p>
            </div>
          </div>
          }
        } @else {
          <p class="m-0 text-muted-foreground">Cargando…</p>
        }
      </section>
    </div>
  `
})
export class ControlIntensidadComponent implements OnInit, OnDestroy {
  private readonly servicio = inject(ControlIntensidadService);
  private readonly toast = inject(ToastService);
  private refresco?: ReturnType<typeof setInterval>;

  readonly TUI = TUI;
  readonly ABANDONO_MAXIMO_PCT = ABANDONO_MAXIMO_PCT;
  readonly CHIP_OK = CHIP_OK;
  readonly CHIP_RO = CHIP_RO;
  readonly CHIP_GRIS = CHIP_GRIS;
  readonly estado = signal<EstadoControl | null>(null);
  readonly guardando = signal(false);
  readonly tramoHistorial = signal<number | null>(null);
  readonly historial = signal<UltimoMinuto[]>([]);
  readonly filtroCliente = signal('');
  readonly filtroTexto = signal('');
  readonly soloAutomaticas = signal(false);
  readonly pestana = signal<'tramos' | 'proveedores' | 'ayuda'>('tramos');
  readonly PESTANAS = [
    { id: 'tramos' as const, texto: 'Carteras' },
    { id: 'proveedores' as const, texto: 'Proveedores de llamadas' },
    { id: 'ayuda' as const, texto: 'Cómo funciona' }
  ];

  readonly historialReciente = computed(() => [...this.historial()].reverse());

  readonly clientes = computed(() =>
    [...new Set((this.estado()?.tramos ?? []).map(t => t.cliente).filter((c): c is string => !!c))].sort());

  readonly tramosFiltrados = computed(() => {
    const cliente = this.filtroCliente();
    const texto = this.filtroTexto().trim().toLowerCase();
    return (this.estado()?.tramos ?? []).filter(t =>
      (!cliente || t.cliente === cliente)
      && (!this.soloAutomaticas() || t.activo)
      && (!texto || `${t.nombre} ${t.cartera ?? ''} ${t.idSubcartera}`.toLowerCase().includes(texto)));
  });

  readonly grupos = computed(() => {
    const mapa = new Map<string, Tramo[]>();
    for (const t of this.tramosFiltrados()) {
      const clave = t.cliente ?? 'Sin cliente';
      mapa.set(clave, [...(mapa.get(clave) ?? []), t]);
    }
    return [...mapa.entries()].map(([cliente, tramos]) => ({
      cliente,
      tramos: [...tramos].sort((a, b) => Number(b.activo) - Number(a.activo))
    }));
  });

  readonly tramoSeleccionado = computed(() =>
    (this.estado()?.tramos ?? []).find(t => t.idSubcartera === this.tramoHistorial()) ?? null);

  readonly resumen = computed(() => {
    const e = this.estado();
    const tramos = e?.tramos ?? [];
    const minutos = tramos.map(t => this.hoy(t)).filter((m): m is UltimoMinuto => m !== null);
    const ultimo = minutos.reduce<UltimoMinuto | null>((a, m) => !a || m.fecha > a.fecha ? m : a, null);
    const entraron = minutos.reduce((s, m) => s + m.entraronCola, 0);
    const colgaron = minutos.reduce((s, m) => s + m.colgaronCola, 0);
    return {
      automaticas: tramos.filter(t => t.activo).length,
      total: tramos.length,
      proveedor: e?.proveedores.find(p => p.enUso)?.nombre ?? null,
      llamadas: ultimo?.llamadasProveedor ?? null,
      canales: ultimo?.canales ?? null,
      entraron,
      colgaron,
      abandonoPct: entraron === 0 ? null : (100 * colgaron) / entraron,
      ultimaHora: ultimo?.fecha ?? null
    };
  });

  readonly grafico = computed(() => {
    const h = this.historial();
    const ancho = 640;
    const alto = 200;
    const izq = 32;
    const arriba = 8;
    const abajo = 20;
    const valores = h.map(m => m.intensidadNueva);
    const maxima = Math.max(1, ...valores);
    const tope = Math.max(2, Math.ceil(maxima * 1.15));
    const x = (i: number) => h.length <= 1 ? (izq + ancho) / 2 : izq + (i * (ancho - izq)) / (h.length - 1);
    const y = (v: number) => arriba + (alto - arriba - abajo) * (1 - v / tope);
    const hora = (i: number) => new Date(h[i].fecha).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    const horas = h.length === 0 ? [] : h.length === 1
      ? [{ x: x(0), texto: hora(0), ancla: 'middle' }]
      : [{ x: x(0), texto: hora(0), ancla: 'start' },
         { x: x(Math.floor((h.length - 1) / 2)), texto: hora(Math.floor((h.length - 1) / 2)), ancla: 'middle' },
         { x: x(h.length - 1), texto: hora(h.length - 1), ancla: 'end' }];
    return {
      ancho, alto, izq, maxima,
      guias: [0, Math.round(tope / 2), tope].map(valor => ({ valor, y: y(valor) })),
      horas,
      primera: h.length ? h[0].intensidadAnterior : 0,
      ultima: h.length ? h[h.length - 1].intensidadNueva : 0,
      linea: h.map((m, i) => `${x(i)},${y(m.intensidadNueva)}`).join(' '),
      puntos: h.flatMap((m, i) => m.decision === 'SUBE' || m.decision === 'BAJA'
        ? [{ x: x(i), y: y(m.intensidadNueva), decision: m.decision }] : []),
      subio: h.filter(m => m.decision === 'SUBE').length,
      bajo: h.filter(m => m.decision === 'BAJA').length,
      mantuvo: h.filter(m => m.decision !== 'SUBE' && m.decision !== 'BAJA').length
    };
  });

  private borradoresProveedor: Record<number, ProveedorCambio> = {};
  nuevoProveedor: ProveedorCambio = { nombre: '', gateway: '', prefijo: '', canales: null, prioridad: 3, habilitado: true };

  ngOnInit(): void {
    this.cargar();
    this.refresco = setInterval(() => this.cargar(), 30_000);
  }

  ngOnDestroy(): void {
    if (this.refresco) clearInterval(this.refresco);
  }

  hoy(t: Tramo): UltimoMinuto | null {
    const m = t.ultimoMinuto;
    return m && new Date(m.fecha).toDateString() === new Date().toDateString() ? m : null;
  }

  vsNormal(valor: number | null, normal: number | null): string {
    if (valor === null || normal === null || normal === 0) return '';
    const pct = Math.round((100 * (valor - normal)) / normal);
    return `${pct >= 0 ? '+' : ''}${pct}% vs normal`;
  }

  vsNormalClase(valor: number | null, normal: number | null): string {
    if (valor === null || normal === null) return 'text-muted-foreground';
    return valor >= normal ? 'text-(--ok)' : 'text-(--am)';
  }

  puntajeColor(puntaje: number | null): string {
    if (puntaje === null) return 'bg-muted-foreground';
    if (puntaje < 30) return 'bg-(--ro)';
    if (puntaje < 50) return 'bg-(--am)';
    if (puntaje < 70) return 'bg-muted-foreground';
    return 'bg-(--ok)';
  }

  decisionChip(m: UltimoMinuto): string {
    if (m.decision === 'SUBE') return CHIP_OK;
    if (m.decision === 'BAJA') return CHIP_RO;
    if (m.decision === 'CANALES_LLENOS') return CHIP_AM;
    return CHIP_GRIS;
  }

  borradorProveedor(p: Proveedor): ProveedorCambio {
    return this.borradoresProveedor[p.id] ??= {
      nombre: p.nombre, gateway: p.gateway, prefijo: p.prefijo, canales: p.canales, prioridad: p.prioridad,
      habilitado: p.habilitado
    };
  }

  num(evento: Event): number {
    return Number((evento.target as HTMLInputElement).value);
  }

  numONulo(evento: Event): number | null {
    const texto = (evento.target as HTMLInputElement).value.trim();
    return texto === '' ? null : Number(texto);
  }

  switchClase(on: boolean): string {
    return tuiSwitch(on);
  }

  perillaClase(on: boolean): string {
    return tuiPerilla(on);
  }

  decision(m: UltimoMinuto): string {
    return DECISION[m.decision] ?? m.decision;
  }

  decisionClase(m: UltimoMinuto): string {
    if (m.decision === 'SUBE') return 'text-(--ok)';
    if (m.decision === 'BAJA' || m.decision === 'CANALES_LLENOS') return 'text-(--ro)';
    return '';
  }

  motivoCambio(motivo: string): string {
    return MOTIVO_CAMBIO[motivo] ?? motivo;
  }

  guardarTramo(t: Tramo, cambio: Partial<TramoCambio>): void {
    const datos: TramoCambio = {
      activo: t.activo, intensidadInicial: t.intensidadInicial, esperaMaximaSeg: t.esperaMaximaSeg, ...cambio
    };
    if (!Number.isInteger(datos.intensidadInicial) || datos.intensidadInicial < 1
        || !Number.isInteger(datos.esperaMaximaSeg) || datos.esperaMaximaSeg < 1) {
      this.toast.warning('El arranque y la espera deben ser números enteros mayores que cero');
      this.cargar();
      return;
    }
    this.guardando.set(true);
    this.servicio.guardarTramo(t.idSubcartera, datos).subscribe({
      next: guardado => {
        this.estado.update(e => e && { ...e, tramos: e.tramos.map(x => x.idSubcartera === guardado.idSubcartera ? guardado : x) });
        this.toast.success(cambio.activo === undefined ? `${guardado.nombre}: guardado`
          : guardado.activo ? `${guardado.nombre}: intensidad automática encendida` : `${guardado.nombre}: intensidad manual`);
        this.guardando.set(false);
      },
      error: (err: HttpErrorResponse) => { this.fallo(err); this.cargar(); }
    });
  }

  guardarProveedor(id: number, b: ProveedorCambio): void {
    this.guardando.set(true);
    this.servicio.guardarProveedor(id, b).subscribe({
      next: p => {
        this.toast.success(`Proveedor ${p.nombre} guardado`);
        this.estado.update(e => e && { ...e, proveedores: e.proveedores.map(x => x.id === p.id ? p : x) });
        delete this.borradoresProveedor[id];
        this.guardando.set(false);
        this.cargar();
      },
      error: (err: HttpErrorResponse) => this.fallo(err)
    });
  }

  agregarProveedor(): void {
    this.guardando.set(true);
    this.servicio.crearProveedor(this.nuevoProveedor).subscribe({
      next: p => {
        this.toast.success(`Proveedor ${p.nombre} agregado`);
        this.nuevoProveedor = { nombre: '', gateway: '', prefijo: '', canales: null, prioridad: 3, habilitado: true };
        this.guardando.set(false);
        this.cargar();
      },
      error: (err: HttpErrorResponse) => this.fallo(err)
    });
  }

  usar(p: Proveedor): void {
    if (!confirm(`¿Pasar todas las llamadas a ${p.nombre} (${p.gateway})?`)) return;
    this.guardando.set(true);
    this.servicio.usarProveedor(p.id).subscribe({
      next: () => {
        this.toast.success(`Las llamadas salen ahora por ${p.nombre}`);
        this.guardando.set(false);
        this.cargar();
      },
      error: (err: HttpErrorResponse) => this.fallo(err)
    });
  }

  seleccionar(idSubcartera: number): void {
    if (this.tramoHistorial() === idSubcartera) return;
    this.historial.set([]);
    this.tramoHistorial.set(idSubcartera);
    this.cargarHistorial();
  }

  private cargar(): void {
    this.servicio.estado().subscribe({
      next: e => {
        this.estado.set(e);
        if (this.tramoHistorial() === null && e.tramos.length > 0) {
          this.tramoHistorial.set((e.tramos.find(t => t.activo) ?? e.tramos[0]).idSubcartera);
        }
        this.cargarHistorial();
      },
      error: (err: HttpErrorResponse) => this.fallo(err)
    });
  }

  private cargarHistorial(): void {
    const id = this.tramoHistorial();
    if (id === null) return;
    this.servicio.historial(id).subscribe({
      next: h => { if (this.tramoHistorial() === id) this.historial.set(h); },
      error: (err: HttpErrorResponse) => this.fallo(err)
    });
  }

  private fallo(err: HttpErrorResponse): void {
    this.guardando.set(false);
    this.toast.error(err.error?.error ?? 'No se pudo completar la operación');
  }
}
