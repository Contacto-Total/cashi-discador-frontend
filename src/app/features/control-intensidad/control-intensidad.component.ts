import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgClass } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { LucideAngularModule } from 'lucide-angular';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { TituloTarjetaComponent } from '../../shared/ui/titulo-tarjeta.component';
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
  imports: [NgClass, DecimalPipe, DatePipe, LucideAngularModule, PageHeaderComponent, TituloTarjetaComponent,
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

          <div class="flex flex-col gap-4">
            <app-titulo-tarjeta titulo="Tramos"></app-titulo-tarjeta>
            <div class="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-background p-3">
              <label class="flex flex-col gap-1">
                <span [class]="TUI.label">Cliente</span>
                <select [class]="TUI.inputSm + ' w-52'" [value]="filtroCliente()" (change)="filtroCliente.set($any($event.target).value)">
                  <option value="">Todos</option>
                  @for (c of clientes(); track c) {
                    <option [value]="c">{{ c }}</option>
                  }
                </select>
              </label>
              <label class="flex flex-col gap-1">
                <span [class]="TUI.label">Buscar</span>
                <input [class]="TUI.inputSm + ' w-56'" placeholder="Tramo o cartera" [value]="filtroTexto()" (input)="filtroTexto.set($any($event.target).value)">
              </label>
              <label class="flex h-[34px] cursor-pointer items-center gap-2">
                <input type="checkbox" [checked]="soloAutomaticas()" (change)="soloAutomaticas.set($any($event.target).checked)">
                <span>Solo automáticas</span>
              </label>
              <span class="ml-auto text-[.8125rem] text-muted-foreground">{{ tramosFiltrados().length }} de {{ e.tramos.length }} tramos</span>
            </div>

            @for (g of grupos(); track g.cliente) {
              <div class="flex flex-col gap-3">
                <div class="flex items-center gap-2">
                  <app-logo-cliente [cliente]="g.cliente"></app-logo-cliente>
                  <span class="text-[1rem] font-extrabold">{{ g.cliente }}</span>
                  <span [class]="CHIP_GRIS">{{ g.tramos.length }} {{ g.tramos.length === 1 ? 'tramo' : 'tramos' }}</span>
                </div>
                <div class="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                  @for (t of g.tramos; track t.idSubcartera) {
                    @let m = hoy(t);
                    <article class="flex flex-col gap-4 rounded-xl border bg-background p-4"
                             [ngClass]="t.activo ? 'border-(--ok-ln)' : 'border-border'">
                      <header class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                          <div class="truncate text-[.9375rem] font-extrabold">{{ t.nombre }}</div>
                          <div class="text-[.75rem] text-muted-foreground">{{ t.cartera ?? 'Sin cartera' }} · subcartera {{ t.idSubcartera }}</div>
                        </div>
                        <div class="flex flex-none items-center gap-2">
                          <span class="text-[.75rem] font-semibold" [ngClass]="t.activo ? 'text-(--ok)' : 'text-muted-foreground'">{{ t.activo ? 'Automático' : 'Manual' }}</span>
                          <button type="button" role="switch" [class]="switchClase(t.activo)" [attr.aria-checked]="t.activo"
                                  [disabled]="guardando()" [attr.aria-label]="'Intensidad automática de ' + t.nombre"
                                  (click)="guardarTramo(t, { activo: !t.activo })">
                            <span [class]="perillaClase(t.activo)"></span>
                          </button>
                        </div>
                      </header>

                      <div class="flex items-end justify-between gap-3">
                        <div class="flex flex-col">
                          <span [class]="TUI.label">Intensidad hoy</span>
                          <span class="text-[2.25rem] font-extrabold leading-none tabular-nums">{{ t.activo ? t.intensidadActual : '—' }}</span>
                          <span class="text-[.75rem] text-muted-foreground">{{ t.activo ? 'llamadas por asesor libre · piso ' + t.piso : 'usa la intensidad manual de sus campañas' }}</span>
                        </div>
                        @if (m) {
                          <div class="flex flex-col items-end gap-1">
                            <span [class]="decisionChip(m)">{{ decision(m) }} {{ m.intensidadAnterior }} → {{ m.intensidadNueva }}</span>
                            <span class="text-[.75rem] text-muted-foreground">{{ m.fecha | date:'HH:mm' }}</span>
                          </div>
                        }
                      </div>

                      @if (m) {
                        <div class="flex flex-col gap-1">
                          <div class="flex items-center justify-between text-[.75rem]">
                            <span [class]="TUI.label">Puntaje</span>
                            <span class="font-bold">{{ m.puntaje ?? '-' }} / 100</span>
                          </div>
                          <div class="h-2 overflow-hidden rounded-full bg-muted">
                            <div class="h-full rounded-full" [ngClass]="puntajeColor(m.puntaje)" [style.width.%]="m.puntaje ?? 0"></div>
                          </div>
                          <div class="flex justify-between text-[.625rem] text-muted-foreground"><span>baja</span><span>se mantiene</span><span>sube</span></div>
                        </div>
                        <dl class="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                          <div><dt [class]="TUI.label">Libres sin llamada</dt><dd class="m-0 font-bold" [ngClass]="m.asesoresLibresLargo === 0 ? 'text-(--ro)' : ''">{{ m.asesoresLibresLargo }} <span class="font-normal text-muted-foreground">de {{ m.asesoresDisponibles }}</span></dd></div>
                          <div><dt [class]="TUI.label">Abandono en cola</dt><dd class="m-0 font-bold" [ngClass]="m.abandonoPct !== null && m.abandonoPct > ABANDONO_MAXIMO_PCT ? 'text-(--ro)' : ''">{{ m.abandonoPct === null ? 'nadie entró' : (m.abandonoPct | number:'1.0-1') + '%' }} <span class="font-normal text-muted-foreground">({{ m.colgaronCola }}/{{ m.entraronCola }})</span></dd></div>
                          <div><dt [class]="TUI.label">Espera máx.</dt><dd class="m-0 font-bold" [ngClass]="m.esperaMaximaSeg > t.esperaMaximaSeg ? 'text-(--ro)' : ''">{{ m.esperaMaximaSeg }} s <span class="font-normal text-muted-foreground">tope {{ t.esperaMaximaSeg }}</span></dd></div>
                          <div><dt [class]="TUI.label">Avance</dt><dd class="m-0 font-bold">{{ m.avance === null ? 'sin dato' : (m.avance | number:'1.0-0') }} <span class="font-normal" [ngClass]="vsNormalClase(m.avance, t.avanceNormal)">{{ vsNormal(m.avance, t.avanceNormal) }}</span></dd></div>
                          <div><dt [class]="TUI.label">Contactabilidad</dt><dd class="m-0 font-bold">{{ m.contactabilidadPct === null ? 'sin dato' : (m.contactabilidadPct | number:'1.1-1') + '%' }} <span class="font-normal" [ngClass]="vsNormalClase(m.contactabilidadPct, t.contactabilidadNormalPct)">{{ vsNormal(m.contactabilidadPct, t.contactabilidadNormalPct) }}</span></dd></div>
                          <div><dt [class]="TUI.label">Marcadas 5 min</dt><dd class="m-0 font-bold" [ngClass]="m.marcadas5Min === 0 ? 'text-(--ro)' : ''">{{ m.marcadas5Min ?? '-' }} <span class="font-normal text-muted-foreground">· {{ m.campanas }} {{ m.campanas === 1 ? 'campaña' : 'campañas' }}</span></dd></div>
                        </dl>
                        @if (m.motivo) {
                          <p class="m-0 rounded-lg bg-muted px-3 py-2 text-[.75rem] text-muted-foreground">{{ m.motivo }}</p>
                        }
                      } @else {
                        <p class="m-0 rounded-lg bg-muted px-3 py-2 text-[.75rem] text-muted-foreground">
                          {{ t.activo ? 'Hoy todavía no decidió nada: no hay campañas activas marcando en este tramo.' : 'Apagado: no se mide ni se ajusta.' }}
                        </p>
                      }

                      <footer class="flex flex-wrap items-end gap-3 border-t border-border pt-3">
                        <label class="flex flex-col gap-1">
                          <span [class]="TUI.label">Arranque</span>
                          <input type="number" min="1" [class]="TUI.inputSm + ' w-20'" [value]="t.intensidadInicial" [attr.aria-label]="'Arranque de ' + t.nombre" (change)="guardarTramo(t, { intensidadInicial: num($event) })">
                        </label>
                        <label class="flex flex-col gap-1">
                          <span [class]="TUI.label">Espera máx. (s)</span>
                          <input type="number" min="1" [class]="TUI.inputSm + ' w-20'" [value]="t.esperaMaximaSeg" [attr.aria-label]="'Espera máxima de ' + t.nombre" (change)="guardarTramo(t, { esperaMaximaSeg: num($event) })">
                        </label>
                        <div class="flex flex-col gap-1">
                          <span [class]="TUI.label">Normal del tramo</span>
                          @if (t.conHistorial) {
                            <span class="h-[34px] leading-[34px]">{{ t.avanceNormal }} clientes/h · {{ t.contactabilidadNormalPct | number:'1.1-1' }}%</span>
                          } @else {
                            <span class="h-[34px] leading-[34px] text-muted-foreground">Se calcula al encender</span>
                          }
                        </div>
                        @if (t.activo || t.ultimoMinuto) {
                          <button type="button" appBoton="secundario" appBotonAlto="chico" class="ml-auto"
                                  [ngClass]="t.idSubcartera === tramoHistorial() ? 'ring-2 ring-(--ok-ln)' : ''"
                                  (click)="verHistorial(t.idSubcartera)">Ver historial</button>
                        }
                      </footer>
                    </article>
                  }
                </div>
              </div>
            } @empty {
              <p class="m-0 rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">Ningún tramo coincide con el filtro.</p>
            }
          </div>

          <div id="historial-intensidad" class="flex flex-col gap-3">
            <app-titulo-tarjeta [titulo]="'Historial de hoy' + (tramoSeleccionado() ? ' · ' + tramoSeleccionado()!.nombre : '')"></app-titulo-tarjeta>
            @if (tramosConControl().length > 1) {
              <div class="flex flex-wrap gap-2">
                @for (t of tramosConControl(); track t.idSubcartera) {
                  <button type="button" appBoton="secundario" appBotonAlto="chico"
                          [ngClass]="t.idSubcartera === tramoHistorial() ? 'font-bold ring-2 ring-(--ok-ln)' : ''"
                          (click)="verHistorial(t.idSubcartera)">{{ t.nombre }}</button>
                }
              </div>
            }
            @if (historial().length === 0) {
              <p class="m-0 rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">
                Hoy el control todavía no decidió nada en este tramo (apagado, o sin campañas activas marcando).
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
              <div class="rounded-xl border border-border bg-background p-3">
                <svg [attr.viewBox]="'0 0 ' + g.ancho + ' ' + g.alto" class="h-56 w-full" role="img"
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
              <details class="rounded-xl border border-border bg-background">
                <summary class="cursor-pointer px-4 py-3 font-semibold">Ver minuto a minuto ({{ historial().length }} decisiones)</summary>
                <div class="max-h-96 overflow-auto px-4 pb-3">
                  <table class="w-full border-collapse text-left tabular-nums">
                    <thead class="sticky top-0 bg-background">
                      <tr [class]="TUI.label">
                        <th class="py-2 pr-3">Hora</th>
                        <th class="py-2 pr-3">Decisión</th>
                        <th class="py-2 pr-3">Puntaje</th>
                        <th class="py-2 pr-3">Cambio</th>
                        <th class="py-2 pr-3">Libres</th>
                        <th class="py-2 pr-3">Abandono en cola</th>
                        <th class="py-2 pr-3">Espera máx.</th>
                        <th class="py-2 pr-3">Llamadas / canales</th>
                        <th class="py-2 pr-3">Marcadas 5 min</th>
                        <th class="py-2">Por qué</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (m of historialReciente(); track m.fecha) {
                        <tr class="border-t border-border">
                          <td class="py-1.5 pr-3 text-muted-foreground">{{ m.fecha | date:'HH:mm' }}</td>
                          <td class="py-1.5 pr-3 font-bold" [ngClass]="decisionClase(m)">{{ decision(m) }} {{ m.intensidadAnterior }} → {{ m.intensidadNueva }}</td>
                          <td class="py-1.5 pr-3">{{ m.puntaje ?? '-' }}</td>
                          <td class="py-1.5 pr-3">{{ m.cambioPct === null ? '-' : (m.cambioPct > 0 ? '+' : '') + m.cambioPct + '%' }}</td>
                          <td class="py-1.5 pr-3">{{ m.asesoresLibresLargo }}</td>
                          <td class="py-1.5 pr-3" [ngClass]="m.abandonoPct !== null && m.abandonoPct > ABANDONO_MAXIMO_PCT ? 'font-bold text-(--ro)' : ''">
                            {{ m.abandonoPct === null ? 'nadie entró' : (m.abandonoPct | number:'1.0-0') + '%' }}
                            <span class="text-muted-foreground">({{ m.colgaronCola }} de {{ m.entraronCola }})</span>
                          </td>
                          <td class="py-1.5 pr-3">{{ m.esperaMaximaSeg }} s</td>
                          <td class="py-1.5 pr-3">{{ m.llamadasProveedor ?? 'sin dato' }} / {{ m.canales ?? 'sin dato' }}</td>
                          <td class="py-1.5 pr-3">{{ m.marcadas5Min ?? '-' }}</td>
                          <td class="py-1.5 text-[.75rem] text-muted-foreground">{{ m.motivo }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            }
          </div>

          <div class="flex flex-col gap-3">
            <app-titulo-tarjeta titulo="Proveedores de llamadas"></app-titulo-tarjeta>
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

          <details class="rounded-xl border border-border bg-background">
            <summary class="cursor-pointer px-4 py-3 font-semibold">¿Cómo funciona la intensidad automática?</summary>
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
          </details>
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

  readonly tramosConControl = computed(() => (this.estado()?.tramos ?? []).filter(t => t.activo || t.ultimoMinuto));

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

  verHistorial(idSubcartera: number): void {
    this.tramoHistorial.set(idSubcartera);
    this.cargarHistorial();
    document.getElementById('historial-intensidad')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private cargar(): void {
    this.servicio.estado().subscribe({
      next: e => {
        this.estado.set(e);
        const conControl = e.tramos.filter(t => t.activo || t.ultimoMinuto);
        if (this.tramoHistorial() === null && conControl.length > 0) {
          this.tramoHistorial.set((conControl.find(t => t.activo) ?? conControl[0]).idSubcartera);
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
