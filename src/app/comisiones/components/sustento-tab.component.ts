import { ChangeDetectionStrategy, Component, DestroyRef, Signal, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { AppNumberPipe } from '@/shared/pipes/format.pipes';
import { ComisionesService } from '../services/comisiones.service';
import { Observable, Subscription, catchError, forkJoin, of } from 'rxjs';
import { ClienteContenido, DetalleComision, EscalaComision, LineaDesglose, PagoSustento, ReportePeriodo, VistaSustento } from '../models/comision.model';
import { Paginado, CUADRE_INFO, DiaDetalle, GRUPO_INFO, MESES, METRICA_INFO, MOTIVO_INFO, PARCIAL_EN_ESPERA, agruparContenidosPorDia, agruparPagosPorDia, agruparPorDia, diaMes, mensajeError, nombreOferta, siguienteTramo, tramosDe, truncar2, fechasEnCartera } from '../comisiones.util';
import { CmxIconComponent } from './cmx-icon.component';

interface Persona {
  clave: number | 'sup';
  nombre: string;
  esSupervisor: boolean;
  meta: number | null;
  metaPropia: boolean;
  /** No está todo el mes en la cartera: "del 02/11 al 13/11: 10 de 21 días hábiles" */
  ingreso: string | null;
  logrado: number;
  porcentaje: number | null;
  nivel: number | null;
  comision: number;
  bonos: number;
  desglose: LineaDesglose[];
  tramos: EscalaComision[];
  filas: DetalleComision[];
}

/** Un pago o cliente del sustento, con lo que mira el filtro */
interface ClienteFiltrable {
  documentoCliente: string | null;
  nombreCliente: string | null;
  celularCliente?: string | null;
}

/** Filtro del Día a día: números = DNI o celular (aunque sea una parte); letras = palabras del nombre */
interface Criterio {
  numero: string | null;
  palabras: string[];
}

/** Día del Día a día con el filtro puesto: total = pagos o clientes del día sin filtrar */
type DiaVista = DiaDetalle & { total?: number };

/** Letra a letra sin tildes y en minúsculas, con el mismo largo que el texto (para marcar lo que coincide) */
function plano(texto: string): string {
  return [...texto].map(c => c.normalize('NFD')[0].toLowerCase()).join('');
}

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

const W = 780;
const H = 270;
const L = 58;
const R = 18;
const T = 16;
const B = 28;


/**
 * Sustento del período por persona. En CONTENCION, el supervisor ve todos los clientes contenidos del mes
 * por fecha de contención; los asesores conservan el detalle de sus pagos por fecha de banco.
 */
@Component({
  selector: 'cmx-sustento-tab',
  standalone: true,
  imports: [AppNumberPipe, CmxIconComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #paginador let-pg>
      @if (pg.total()) {
        <div class="cmx-pager">
          <label>Mostrar
            <select [value]="pg.tamano()" (change)="pg.cambiarTamano($any($event.target).value)">
              @for (t of pg.tamanos; track t) { <option [value]="t" [selected]="t === pg.tamano()">{{ t }}</option> }
            </select>
            por página</label>
          <span class="cmx-pager-sp"></span>
          <span class="cmx-pager-info">{{ pg.desde() }}–{{ pg.hasta() }} de {{ pg.total() }} · página {{ pg.pagina() }} de {{ pg.paginas() }}</span>
          <button type="button" class="cmx-dbtn" [disabled]="pg.pagina() === 1" (click)="pg.mover(-1)">‹ Anterior</button>
          <button type="button" class="cmx-dbtn" [disabled]="pg.pagina() === pg.paginas()" (click)="pg.mover(1)">Siguiente ›</button>
        </div>
      }
    </ng-template>

    <ng-template #marcado let-texto let-campo="campo">@for (s of partes(texto, campo); track $index) {@if (s.marca) {<mark>{{ s.texto }}</mark>} @else {<ng-container>{{ s.texto }}</ng-container>}}</ng-template>
    <ng-template #dniCelular let-c>
      <ng-container *ngTemplateOutlet="marcado; context: { $implicit: c.documentoCliente || '—', campo: 'numero' }" />
      @if (c.celularCliente) { <span class="cmx-role"><ng-container *ngTemplateOutlet="marcado; context: { $implicit: c.celularCliente, campo: 'numero' }" /></span> }
    </ng-template>

    @if (cargando() && !filas().length) {
      <div style="display:grid;gap:12px">
        <div class="cmx-skel" style="height:34px;max-width:520px"></div>
        <div class="cmx-skel" style="height:260px"></div>
      </div>
    } @else if (error()) {
      <div class="cmx-empty">
        <span class="cmx-empty-mark"><cmx-icon name="alert" [size]="20" /></span>
        <b>No se pudo cargar el sustento</b>
        <p>{{ error() }}</p>
        <button type="button" class="cmx-btn cmx-btn-sec" (click)="cargar()">Reintentar</button>
      </div>
    } @else if (!personas().length) {
      <div class="cmx-empty">
        <span class="cmx-empty-mark"><cmx-icon name="users" [size]="20" /></span>
        <b>Nadie participa en este periodo</b>
        <p>Elige a los asesores en la pestaña Comisiones.</p>
      </div>
    } @else {
      @if (personas().length > 1) {
        <div class="cmx-who" role="group" aria-label="Persona">
          @for (p of personas(); track p.clave) {
            @if (p.esSupervisor) { <span class="cmx-who-sep" aria-hidden="true"></span> }
            <button type="button" [class.is-sup]="p.esSupervisor" [attr.aria-pressed]="p.clave === persona().clave"
                    (click)="elegir(p.clave)">{{ p.nombre }}{{ p.esSupervisor ? ' · supervisor' : '' }}</button>
          }
        </div>
      }

      @if (persona(); as p) {
        <section class="cmx-block cmx-enter" aria-labelledby="cmx-sus-nombre">
          <div class="cmx-block-head">
            <h3 id="cmx-sus-nombre" class="cmx-block-title">{{ p.nombre }}</h3>
            <span class="cmx-block-desc">
              @if (p.esSupervisor) {
                @if (porCapital()) {
                  Suma la deuda de todos los clientes contenidos del mes, los gestione quien sea. Meta: S/ {{ p.meta | appNumber:'1.2-2' }}.
                } @else {
                  @if (cartera(); as c) {
                    Suma todos los pagos del mes de los clientes de {{ c }}, los gestione quien sea. Meta: S/ {{ p.meta | appNumber:'1.2-2' }}.
                  } @else {
                    Suma todos los pagos del mes de la subcartera, los gestione quien sea. Meta: S/ {{ p.meta | appNumber:'1.2-2' }}.
                  }
                }
              } @else {
                Su meta: S/ {{ p.meta | appNumber:'1.2-2' }}{{ p.metaPropia ? ' (meta cambiada)' : '' }}{{ p.ingreso ? ' · ' + p.ingreso : '' }}
              }
            </span>
          </div>
          <div class="cmx-reads is-top">
            <div>
              <div class="cmx-reads-l">Su meta</div>
              <div class="cmx-reads-v">S/ {{ p.meta | appNumber:'1.2-2' }}</div>
              <div class="cmx-reads-d">{{ p.esSupervisor ? 'La del mes, de todo el equipo' : p.metaPropia ? 'Meta cambiada' : p.ingreso ? 'Por los días que estuvo' : 'La meta del mes dividida' }}</div>
            </div>
            <div>
              <div class="cmx-reads-l">{{ p.esSupervisor ? 'Logró el equipo' : 'Logró' }}</div>
              <div class="cmx-reads-v">S/ {{ p.logrado | appNumber:'1.2-2' }}</div>
              <div class="cmx-reads-d"><b>{{ truncar2(p.porcentaje) | appNumber:'1.2-2' }} %</b> de su meta</div>
            </div>
            <div>
              <div class="cmx-reads-l">Nivel alcanzado</div>
              <div class="cmx-reads-v">{{ p.nivel != null && p.comision ? p.nivel + ' % → S/ ' + (p.comision | appNumber:'1.2-2') : 'Ninguno' }}</div>
              <div class="cmx-reads-d">
                @if (siguiente(); as s) { Faltan S/ {{ s.falta | appNumber:'1.2-2' }} para {{ s.desde }} % } @else { Llegó al último nivel }
              </div>
            </div>
            <div>
              <div class="cmx-reads-l">A pagar</div>
              <div class="cmx-reads-v">S/ {{ p.comision + p.bonos | appNumber:'1.2-2' }}</div>
              <div class="cmx-reads-d">
                Comisión S/ {{ p.comision | appNumber:'1.2-2' }}@if (p.bonos) { + bonos S/ {{ p.bonos | appNumber:'1.2-2' }} }
              </div>
            </div>
          </div>
          <div class="cmx-legend">
            <span><i></i>{{ metrica().acumulado }} por {{ p.esSupervisor && porCapital() ? 'fecha de contención' : 'fecha de pago' }}</span>
            @if (grafico(); as g) {
              @if (g.lineas.length) {
                <span><i class="is-tramo"></i>Niveles@if (g.compacto) {:@for (l of g.lineas; track l.desde) { <b [class.is-hit]="l.hit">{{ l.hit ? '✓' : '' }}{{ l.desde }} % → S/ {{ l.monto | appNumber:'1.0-0' }}</b> } } @else { de comisión (✓ = ya lo pasó)}</span>
              }
            }
            @if (grafico()?.pendiente; as pe) { <span><i class="is-corte"></i>{{ p.esSupervisor && porCapital() ? 'Contenidos' : 'Pagos del banco' }} hasta el {{ pe.hasta }}</span> }
          </div>
          <div style="padding:6px 14px 8px">
            @if (grafico(); as g) {
              <div class="cmx-ch-wrap">
              <svg class="cmx-chart" [attr.viewBox]="'0 0 ' + g.w + ' ' + g.h" role="img"
                   [attr.aria-label]="'Avance de ' + p.nombre + ' sobre su meta por ' + (p.esSupervisor && porCapital() ? 'fecha de contención' : 'fecha de pago')"
                   (pointermove)="apuntar($event)" (pointerdown)="apuntar($event)" (pointerleave)="activo.set(null)">
                <defs>
                  <linearGradient id="cmx-ch-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stop-color="#059669" stop-opacity=".22" />
                    <stop offset="1" stop-color="#059669" stop-opacity="0" />
                  </linearGradient>
                </defs>
                <!-- Rayas guía y eje Y -->
                @for (e of g.ejeY; track e.v) {
                  <line class="cmx-ch-grid" [class.is-base]="e.cero" [attr.x1]="g.l" [attr.x2]="g.xFin" [attr.y1]="e.y" [attr.y2]="e.y" />
                  <text class="cmx-ch-axis" [attr.x]="g.l - 8" [attr.y]="e.y + 3.5" text-anchor="end">{{ e.v }} %</text>
                }
                @for (e of g.ejeX; track e.d) {
                  <line class="cmx-ch-grid is-v" [attr.x1]="e.x" [attr.x2]="e.x" [attr.y1]="g.t" [attr.y2]="g.base" />
                }
                <!-- Días que el banco todavía no reporta -->
                @if (g.pendiente; as pe) {
                  <rect class="cmx-ch-pend" [attr.x]="pe.x" [attr.y]="g.t" [attr.width]="pe.w" [attr.height]="g.alto" />
                  <line class="cmx-ch-corte is-pend" [attr.x1]="pe.x" [attr.x2]="pe.x" [attr.y1]="g.t" [attr.y2]="g.base" />
                }
                @for (z of g.fuera; track z.titulo) {
                  <rect class="cmx-ch-zona" [attr.x]="z.x" [attr.y]="g.t" [attr.width]="z.w" [attr.height]="g.alto" />
                  <line class="cmx-ch-corte" [attr.x1]="z.corte" [attr.x2]="z.corte" [attr.y1]="g.t" [attr.y2]="g.base" />
                  <text class="cmx-ch-zona-t" [attr.x]="z.x + z.w / 2" [attr.y]="g.t + 12" text-anchor="middle">{{ z.titulo }}</text>
                }
                <!-- Niveles de comisión -->
                @for (l of g.lineas; track l.desde) {
                  <line class="cmx-ch-tramo" [class.is-hit]="l.hit" [attr.x1]="g.l" [attr.x2]="g.xFin" [attr.y1]="l.y" [attr.y2]="l.y" />
                  @if (!g.compacto) {
                  <text class="cmx-ch-label" [class.is-hit]="l.hit" [attr.x]="g.l + 8" [attr.y]="l.yEtiqueta - 5">{{ l.hit ? '✓ ' : '' }}{{ l.desde }} % · S/ {{ l.monto | appNumber:'1.0-0' }}</text>
                  }
                }
                @for (e of g.ejeX; track e.d) {
                  <text class="cmx-ch-axis" [class.is-fuera]="e.fuera" [class.is-hoy]="e.hoy" [attr.x]="e.x" [attr.y]="g.h - 8" text-anchor="middle">{{ e.t }}</text>
                }
                @if (g.linea) {
                  <path class="cmx-ch-area" [attr.d]="g.area" />
                  <path class="cmx-ch-line" [attr.d]="g.linea" />
                  <circle class="cmx-ch-dot" [attr.cx]="g.fin.x" [attr.cy]="g.fin.y" r="4.5" />
                  <text class="cmx-ch-fin" [attr.x]="g.fin.x - 9" [attr.y]="g.fin.y < g.t + 22 ? g.fin.y + 18 : g.fin.y - 10" text-anchor="end">{{ truncar2(p.porcentaje) | appNumber:'1.2-2' }} %</text>
                }
                @if (punto(); as pt) {
                  <line class="cmx-ch-guide" [attr.x1]="pt.x" [attr.x2]="pt.x" [attr.y1]="g.t" [attr.y2]="g.base" />
                  <circle class="cmx-ch-hdot" [attr.cx]="pt.x" [attr.cy]="pt.y" r="4.5" />
                }
              </svg>
              @if (punto(); as pt) {
                @let d = pt.dia;
                <div class="cmx-ch-tip" role="status" [class.is-left]="pt.x > g.w * .6" [class.is-below]="pt.y < g.h * .35"
                     [style.left.%]="pt.x / g.w * 100" [style.top.%]="pt.y / g.h * 100">
                  <b>{{ diaSemana(d.fecha) }} {{ diaMes(d.fecha) }}</b>
                  @if (d.clientes) {
                    <span>{{ d.clientes.length }} {{ d.clientes.length === 1 ? 'cliente contenido' : 'clientes contenidos' }} · capital S/ {{ d.monto | appNumber:'1.2-2' }}</span>
                    @if (d.etiqueta) { <span class="is-soft">{{ d.etiqueta }}</span> }
                  } @else if (porCapital()) {
                    <span>{{ pt.contenidos }} {{ pt.contenidos === 1 ? 'cliente contenido' : 'clientes contenidos' }} · capital S/ {{ d.monto | appNumber:'1.2-2' }}</span>
                    <span class="is-soft">Ese día pagaron S/ {{ pt.pagado | appNumber:'1.2-2' }} ({{ d.pagos.length }} {{ d.pagos.length === 1 ? 'pago' : 'pagos' }})</span>
                  } @else {
                    <span>Ese día: {{ pt.pagos }} {{ pt.pagos === 1 ? 'pago' : 'pagos' }} por S/ {{ d.monto | appNumber:'1.2-2' }}</span>
                  }
                  @if (pt.fuera) { <span class="is-soft">{{ pt.fuera }}</span> }
                  <span>Lleva S/ {{ d.acumulado | appNumber:'1.2-2' }} de S/ {{ p.meta | appNumber:'1.2-2' }} · <b>{{ truncar2(d.porcentaje) | appNumber:'1.2-2' }} %</b></span>
                  @let nv = nivelAl(p, d.porcentaje ?? 0, d.acumulado);
                  <span [class.is-ok]="nv.alcanzado">{{ nv.actual }}</span>
                  @if (nv.siguiente) { <span class="is-soft">{{ nv.siguiente }}</span> }
                </div>
              }
              </div>
            }
          </div>
          @if (mostrarDesglose() && p.desglose.length) {
            @let bonos = vistaDesglose() === 'BONO';
            <div class="cmx-brk">
              <div class="cmx-block-head" style="border-bottom:1px solid var(--cmx-line)">
                <span class="cmx-block-title">Detalle de lo que cobra</span>
                <span class="cmx-block-desc">{{ bonos ? 'aparte de la comisión' : tituloDesglose(p) }}</span>
                <span class="cmx-segctl cmx-brk-sel" role="group" aria-label="Qué parte ver">
                  <button type="button" [attr.aria-pressed]="!bonos" (click)="vistaDesglose.set('COMISION')">Comisiones · S/ {{ p.comision | appNumber:'1.2-2' }}</button>
                  <button type="button" [attr.aria-pressed]="bonos" (click)="vistaDesglose.set('BONO')">Bonos · S/ {{ p.bonos | appNumber:'1.2-2' }}</button>
                </span>
              </div>
              @for (l of p.desglose; track $index) {
                @if ((l.tipo === 'BONO') === bonos) {
                  <div class="cmx-brk-r" [class.ok]="l.cumple">
                    <span class="ic" aria-hidden="true">{{ l.cumple ? '✓' : '·' }}</span>
                    <span class="k">
                      <b>{{ l.nombre }}
                        @if (l.tipo === 'BONO' && l.formaPago) {
                          <span class="cmx-tag" [class.cmx-tag-v]="l.formaPago === 'TARJETA_ALIMENTOS'" [class.cmx-tag-s]="l.formaPago !== 'TARJETA_ALIMENTOS'">
                            {{ l.formaPago === 'TARJETA_ALIMENTOS' ? 'Tarjeta de alimentos' : 'Efectivo' }}
                          </span>
                        }
                      </b>
                      <span>{{ l.detalle }}</span>
                    </span>
                    <span class="a">{{ l.cumple ? 'S/ ' + (l.monto | appNumber:'1.2-2') : '—' }}</span>
                  </div>
                }
              }
              @if (bonos && !tieneBonos(p)) {
                <div class="cmx-brk-r"><span class="ic"></span><span class="k"><span>No tiene bonos configurados en este periodo.</span></span><span class="a"></span></div>
              }
              <div class="cmx-brk-r tot ok">
                <span class="ic"></span>
                <span class="k">
                  <b>{{ bonos ? 'Total de bonos' : 'Total de comisión' }}</b>
                  @if (bonos) {
                    @let fp = bonosPorPago(p);
                    @if (fp.tarjeta > 0) { <span>Efectivo S/ {{ fp.efectivo | appNumber:'1.2-2' }} · Tarjeta de alimentos S/ {{ fp.tarjeta | appNumber:'1.2-2' }}</span> }
                  }
                </span>
                <span class="a">S/ {{ (bonos ? p.bonos : p.comision) | appNumber:'1.2-2' }}</span>
              </div>
            </div>
          }
        </section>

        <section class="cmx-block cmx-enter" style="--i:1" aria-labelledby="cmx-sus-dias" [class.cmx-flt-on]="!!criterio()">
          <div class="cmx-block-head">
            <h3 id="cmx-sus-dias" class="cmx-block-title">Día a día</h3>
            <span class="cmx-block-desc">
              @if (p.esSupervisor && porCapital()) {
                Por fecha de contención. Los que ya venían contenidos aparecen el día 1.
              } @else {
                Por fecha de pago.@if (porCapital()) { Cada cliente contenido suma su deuda el día de su primer pago. }
              }
            </span>
          </div>
          <div class="cmx-flt" role="search">
            <label class="cmx-flt-f">
              <cmx-icon name="search" [size]="15" />
              <input type="text" autocomplete="off" maxlength="60" placeholder="Filtrar por DNI, nombre o celular"
                     aria-label="Filtrar por DNI, nombre o celular" [value]="filtro()" (input)="filtrar($any($event.target).value)" />
              @if (filtro()) {
                <button type="button" class="cmx-flt-x" aria-label="Quitar filtro" (click)="filtrar('')"><cmx-icon name="x" [size]="14" /></button>
              }
            </label>
            <span class="cmx-flt-h" aria-live="polite">@if (resumenFiltro(); as r) { <b>{{ r.cuenta }}</b>{{ r.resto }} }</span>
          </div>
          <div class="cmx-tw">
            <table class="cmx-table">
              <thead>
                <tr>
                  <th scope="col">{{ p.esSupervisor && porCapital() ? 'Fecha de contención' : 'Fecha de pago' }}</th>
                  <th scope="col" class="n">{{ porCapital() ? 'Capital del día' : 'Monto del día' }}</th>
                  <th scope="col" class="n">Acumulado</th>
                  <th scope="col" class="n">% de la meta</th>
                  <th scope="col">Nivel</th>
                  <th scope="col"><span class="sr-only">{{ p.esSupervisor && porCapital() ? 'Clientes' : 'Pagos' }}</span></th>
                </tr>
              </thead>
              <tbody>
                @for (d of paginaDias.filas(); track d.fecha) {
                  <tr [class.is-open]="abierto(d.fecha)">
                    <td class="n" style="text-align:left">{{ diaMes(d.fecha) }}@if (d.etiqueta) { <span class="cmx-tag">{{ d.etiqueta }}</span> }</td>
                    <td class="n">{{ d.monto | appNumber:'1.2-2' }}</td>
                    <td class="n">{{ d.acumulado | appNumber:'1.2-2' }}</td>
                    <td class="n">{{ truncar2(d.porcentaje) | appNumber:'1.2-2' }} %</td>
                    <td [class.is-good]="d.sube">
                      @if (d.nivel && d.nivel.montoComision) { {{ d.sube ? '▲ ' : '' }}{{ d.nivel.porcentajeDesde }} % · S/ {{ d.nivel.montoComision | appNumber:'1.0-0' }} } @else { — }
                    </td>
                    <td style="text-align:right">
                      <button type="button" class="cmx-dbtn" [attr.aria-expanded]="abierto(d.fecha)" (click)="alternarDia(d.fecha)">
                        {{ etiquetaDia(d) }}
                        <span class="cmx-chev" [class.is-open]="abierto(d.fecha)"><cmx-icon name="chevron-down" [size]="13" /></span>
                      </button>
                    </td>
                  </tr>
                  @if (abierto(d.fecha)) {
                    <tr class="cmx-det">
                      <td colspan="6">
                        <div class="cmx-det-in">
                          @if (d.clientes; as clientes) {
                            <div class="cmx-tw">
                              <table class="cmx-table">
                                <thead><tr><th scope="col">DNI y celular</th><th scope="col">Cliente</th><th scope="col" class="n">Capital</th></tr></thead>
                                <tbody>
                                  @for (cliente of clientes; track cliente.documentoCliente) {
                                    <tr>
                                      <td><ng-container *ngTemplateOutlet="dniCelular; context: { $implicit: cliente }" /></td>
                                      <td><ng-container *ngTemplateOutlet="marcado; context: { $implicit: cliente.nombreCliente || '—', campo: 'nombre' }" /></td>
                                      <td class="n">{{ cliente.capitalAsignado ?? 0 | appNumber:'1.2-2' }}</td>
                                    </tr>
                                  }
                                </tbody>
                              </table>
                            </div>
                          } @else if (d.pagosSustento; as pagosDia) {
                            <div class="cmx-tw">
                              <table class="cmx-table">
                                <thead>
                                  <tr>
                                    <th scope="col">Banco</th>
                                    <th scope="col">Asesor</th>
                                    <th scope="col">Cliente</th>
                                    <th scope="col">DNI y celular</th>
                                    <th scope="col" class="n">N° gestión</th>
                                    <th scope="col" class="n">Monto</th>
                                    <th scope="col">¿Suma al asesor?</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  @for (pg of pagosDia; track pg.conciliacionId) {
                                    <tr>
                                      <td><span class="cmx-src">{{ origen(pg) }}</span></td>
                                      <td>{{ pg.nombreAgenteGestion || '—' }}</td>
                                      <td><ng-container *ngTemplateOutlet="marcado; context: { $implicit: pg.nombreCliente || '—', campo: 'nombre' }" /></td>
                                      <td class="n" style="text-align:left"><ng-container *ngTemplateOutlet="dniCelular; context: { $implicit: pg }" /></td>
                                      <td class="n">{{ pg.idGestion }}</td>
                                      <td class="n">{{ pg.montoAplicado | appNumber:'1.2-2' }}</td>
                                      <td [class.na]="pg.motivoExclusion" [attr.title]="detalleCuadre(pg)">
                                        {{ pg.motivoExclusion ? 'No suma: ' + motivo(pg) : 'Suma' }}
                                        @if (esParcial(pg)) { <span class="cmx-src is-warn" [title]="TITULO_PARCIAL">pago incompleto</span> }
                                      </td>
                                    </tr>
                                  }
                                </tbody>
                              </table>
                            </div>
                          } @else {
                          <div class="cmx-tw">
                            <table class="cmx-table">
                              <thead>
                                <tr>
                                  <th scope="col">Hora</th>
                                  <th scope="col">Banco</th>
                                  @if (p.esSupervisor) { <th scope="col">Asesor</th> }
                                  <th scope="col">Cliente</th>
                                  <th scope="col">DNI y celular</th>
                                  <th scope="col" class="n">N° gestión</th>
                                  <th scope="col" class="n">Cuota</th>
                                  @if (porCapital()) {
                                    <th scope="col">Oferta</th>
                                    <th scope="col" class="n">Monto de la oferta</th>
                                    <th scope="col" class="n">Monto prometido</th>
                                    <th scope="col">Fecha de contención</th>
                                    <th scope="col" class="n">Pagado</th>
                                    <th scope="col" class="n">Capital que suma</th>
                                  } @else {
                                    <th scope="col" class="n">Monto</th>
                                  }
                                </tr>
                              </thead>
                              <tbody>
                                @for (pg of pagosOrdenados(d); track pg.conciliacionId) {
                                  <tr>
                                    <td class="n" style="text-align:left" [class.na]="!pg.horaBanco">
                                      @if (pg.horaBanco) { {{ pg.horaBanco }} } @else { <span title="El archivo de Financiera OH no trae hora">—</span> }
                                    </td>
                                    <td><span class="cmx-src">{{ origen(pg) }}</span></td>
                                    @if (p.esSupervisor) { <td>{{ pg.nombreAsesor }}</td> }
                                    <td>
                                      <ng-container *ngTemplateOutlet="marcado; context: { $implicit: pg.nombreCliente || '—', campo: 'nombre' }" />
                                      @if (esParcial(pg)) { <span class="cmx-src is-warn" [title]="TITULO_PARCIAL">pago incompleto</span> }
                                    </td>
                                    <td class="n" style="text-align:left"><ng-container *ngTemplateOutlet="dniCelular; context: { $implicit: pg }" /></td>
                                    <td class="n">{{ pg.idGestion }}</td>
                                    <td class="n">{{ pg.numeroCuota }}</td>
                                    @if (porCapital()) {
                                      @let suma = d.sumas.get(pg.conciliacionId) ?? 0;
                                      @let montoLibre = !pg.origenPdp && pg.montoBase == null;
                                      <td [attr.title]="montoLibre ? 'El asesor registró la promesa con un monto libre, sin usar una oferta de la cartera' : null">{{ montoLibre ? 'Monto libre' : nombreOferta(pg.origenPdp) }}</td>
                                      <td class="n">{{ montoLibre ? 'No aplica' : pg.montoBase != null ? (pg.montoBase | appNumber:'1.2-2') : '—' }}</td>
                                      <td class="n" [attr.title]="pg.baja30 != null ? 'Baja 30: S/ ' + (pg.baja30 | appNumber:'1.2-2') + ' (' + pg.baja30Fuente + ')' : null">{{ pg.montoPromesa != null ? (pg.montoPromesa | appNumber:'1.2-2') : '—' }}</td>
                                      <td class="n" style="text-align:left">{{ pg.fechaContencion ? diaMes(pg.fechaContencion) : '—' }}</td>
                                      <td class="n" style="color:var(--cmx-ink-3)">{{ pg.recaudo ?? 0 | appNumber:'1.2-2' }}</td>
                                      <td class="n" [class.na]="suma <= 0">
                                        @if (suma > 0) { {{ suma | appNumber:'1.2-2' }} }
                                        @else if (yaSumo(pg)) { <span title="Su capital ya se sumó con su primer pago del mes; no se suma dos veces">ya sumó</span> }
                                        @else { <span title="El banco no envió el capital de este cliente en la cartera">sin capital</span> }
                                      </td>
                                    } @else {
                                      <td class="n">{{ pg.recaudo ?? 0 | appNumber:'1.2-2' }}</td>
                                    }
                                  </tr>
                                }
                              </tbody>
                            </table>
                          </div>
                          }
                        </div>
                      </td>
                    </tr>
                  }
                } @empty {
                  @if (criterio()) {
                    <tr>
                      <td colspan="6" class="empty">
                        @if (mostrarNoSuman() && noSumanVista().length) {
                          Ningún pago que suma coincide. Los que coinciden están abajo, en <b>Pagos que no suman</b>.
                        } @else {
                          Ningún {{ p.esSupervisor && porCapital() ? 'cliente' : 'pago' }} coincide con "{{ filtro().trim() }}" {{ mostrarNoSuman() ? 'en el sustento de ' + p.nombre : 'en tu sustento' }}.
                        }
                        @if (enOtraPersona(); as o) {
                          Sí está en el sustento de <b>{{ o.nombre }}</b>.
                          <button type="button" class="cmx-dbtn" style="margin-left:8px" (click)="elegir(o.clave)">Ver en {{ o.nombre }}</button>
                        }
                      </td>
                    </tr>
                  } @else {
                    <tr><td colspan="6" class="empty">{{ p.esSupervisor && porCapital() ? 'El banco todavía no marcó clientes contenidos este mes.' : p.esSupervisor ? 'Todavía no hay pagos este mes.' : 'Todavía no hay pagos que sumen en este periodo.' }}</td></tr>
                  }
                }
              </tbody>
            </table>
          </div>
          <ng-container *ngTemplateOutlet="paginador; context: { $implicit: paginaDias }" />
        </section>

        @if (p.esSupervisor && porCapital()) {
          <section class="cmx-block cmx-enter" style="--i:2" aria-labelledby="cmx-sus-contenidos">
            <div class="cmx-block-head">
              <h3 id="cmx-sus-contenidos" class="cmx-block-title">Clientes contenidos del mes ({{ criterio() ? contenidosVista().length + ' de ' + contenidos().length : contenidos().length }})</h3>
              <span class="cmx-block-desc">Total S/ {{ totalContenidos() | appNumber:'1.2-2' }}</span>
            </div>
            @if (contenidosDesactualizados()) {
              <p class="cmx-block-desc" role="status" style="padding:0 14px">
                La tabla del mes cambió después del último recálculo: recalcula el período para actualizar el logrado.
              </p>
            }
            <div class="cmx-tw">
              <table class="cmx-table">
                <thead>
                  <tr><th scope="col">DNI y celular</th><th scope="col">Cliente</th><th scope="col">Fecha de contención</th><th scope="col" class="n">Capital</th></tr>
                </thead>
                <tbody>
                  @for (cliente of paginaContenidos.filas(); track cliente.documentoCliente) {
                    <tr>
                      <td><ng-container *ngTemplateOutlet="dniCelular; context: { $implicit: cliente }" /></td>
                      <td><ng-container *ngTemplateOutlet="marcado; context: { $implicit: cliente.nombreCliente || '—', campo: 'nombre' }" /></td>
                      <td>{{ cliente.fechaContencion ? diaMes(cliente.fechaContencion) : 'Ya venía contenido' }}</td>
                      <td class="n">{{ cliente.capitalAsignado ?? 0 | appNumber:'1.2-2' }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="4" class="empty">{{ criterio() ? 'Ningún cliente contenido coincide con el filtro.' : 'El banco todavía no marcó clientes contenidos este mes.' }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <ng-container *ngTemplateOutlet="paginador; context: { $implicit: paginaContenidos }" />
          </section>
        }

        @if (mostrarNoSuman() && noSuman().length) {
          <section class="cmx-block cmx-enter" style="--i:3" aria-labelledby="cmx-sus-nosuman">
            <div class="cmx-block-head">
              <h3 id="cmx-sus-nosuman" class="cmx-block-title">Pagos que no suman{{ p.esSupervisor && !porCapital() && !cartera() ? ' a los asesores' : '' }} ({{ criterio() ? noSumanVista().length + ' de ' + noSuman().length : noSuman().length }})</h3>
              <span class="cmx-block-desc">
                @if (p.esSupervisor && porCapital()) {
                  Pagos del mes que no suman a los asesores, con su motivo. Igual cuentan para su meta de pagos.
                } @else if (p.esSupervisor && cartera()) {
                  Pagos del mes de clientes que no son de {{ cartera() }}: no suman a lo tuyo como supervisor.
                } @else if (p.esSupervisor) {
                  Pagos del mes que no suman a los asesores. A ti, como supervisor, sí te suman.
                } @else {
                  Pagos del mes que no te suman, con su motivo.@if (porCapital()) { Igual cuentan para tu meta de pagos. }
                }
              </span>
            </div>
            <div class="cmx-tw">
              <table class="cmx-table">
                <thead>
                  <tr>
                    <th scope="col">Fecha de pago</th>
                    @if (p.esSupervisor) { <th scope="col">Asesor</th> }
                    <th scope="col">Cliente</th>
                    <th scope="col">DNI y celular</th>
                    <th scope="col" class="n">N° gestión</th>
                    <th scope="col">Fecha de la promesa</th>
                    <th scope="col" class="n">Monto</th>
                    @if (porCapital()) {
                      <th scope="col" class="n">Monto prometido</th>
                      <th scope="col" class="n">Baja 30</th>
                      <th scope="col">Fecha de contención</th>
                    }
                    <th scope="col">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  @for (pg of paginaNoSuman.filas(); track pg.conciliacionId) {
                    <tr>
                      <td class="n" style="text-align:left">{{ diaMes(pg.fechaBanco) }}</td>
                      @if (p.esSupervisor) { <td>{{ pg.nombreAgenteGestion || '—' }}</td> }
                      <td><ng-container *ngTemplateOutlet="marcado; context: { $implicit: pg.nombreCliente || '—', campo: 'nombre' }" /></td>
                      <td class="n" style="text-align:left"><ng-container *ngTemplateOutlet="dniCelular; context: { $implicit: pg }" /></td>
                      <td class="n">{{ pg.idGestion }}</td>
                      <td class="n" style="text-align:left">{{ pg.fechaGestion ? diaMes(pg.fechaGestion.slice(0, 10)) : '—' }}</td>
                      <td class="n">{{ pg.montoAplicado | appNumber:'1.2-2' }}</td>
                      @if (porCapital()) {
                        <td class="n">{{ pg.montoPromesa != null ? (pg.montoPromesa | appNumber:'1.2-2') : '—' }}</td>
                        <td class="n" [attr.title]="pg.baja30Fuente">{{ pg.baja30 != null ? (pg.baja30 | appNumber:'1.2-2') : '—' }}</td>
                        <td class="n" style="text-align:left">{{ pg.fechaContencion ? diaMes(pg.fechaContencion) : '—' }}</td>
                      }
                      <td [attr.title]="detalleCuadre(pg)">{{ motivo(pg) }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="12" class="empty">Ningún pago que no suma coincide con el filtro.</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <ng-container *ngTemplateOutlet="paginador; context: { $implicit: paginaNoSuman }" />
          </section>
        }
      }
    }

  `
})
export class SustentoTabComponent {
  private readonly service = inject(ComisionesService);
  private carga: Subscription | null = null;

  readonly reporte = input.required<ReportePeriodo>();
  readonly vista = input.required<VistaSustento>();
  /** De dónde sale el detalle pago a pago; por defecto, el del período completo (módulo de comisiones) */
  readonly fuenteDetalle = input<(idPeriodo: number) => Observable<DetalleComision[]>>();
  /** De dónde salen los pagos que no suman; por defecto, todos los del período (módulo de comisiones) */
  readonly fuentePagos = input<(idPeriodo: number) => Observable<PagoSustento[]>>();
  /** De dónde salen los clientes contenidos; por defecto, los del módulo de comisiones */
  readonly fuenteContenidos = input<(idPeriodo: number) => Observable<ClienteContenido[]>>();
  /** Cómo se arma lo que cobra */
  readonly mostrarDesglose = input(true);
  /** Pagos que no suman: los ve el responsable de comisiones y, en Mis comisiones, el supervisor */
  readonly mostrarNoSuman = input(true);
  /** Persona elegida: id de usuario del asesor o 'sup' */
  readonly seleccion = model<number | 'sup' | null>(null);

  readonly diaMes = diaMes;
  readonly truncar2 = truncar2;

  readonly filas = signal<DetalleComision[]>([]);
  readonly pagos = signal<PagoSustento[]>([]);
  readonly contenidos = signal<ClienteContenido[]>([]);
  private readonly contenidosDisponibles = signal(false);
  readonly totalContenidos = computed(() => this.contenidos().reduce((total, c) => total + (c.capitalAsignado ?? 0), 0));
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly abiertos = signal<Set<string>>(new Set());
  /** Parte del desglose a la vista */
  readonly vistaDesglose = signal<'COMISION' | 'BONO'>('COMISION');

  readonly metrica = computed(() => METRICA_INFO[this.reporte().periodo.tipoMetrica]);
  /** Contención: suma el capital asignado del cliente, no lo pagado */
  readonly porCapital = computed(() => this.reporte().periodo.tipoMetrica === 'CONTENCION');
  /** Cartera de Tramo Propio (CP Antigua o CP Nueva): el supervisor solo suma los pagos de los clientes de su cartera */
  readonly cartera = computed(() => {
    const grupo = this.reporte().periodo.grupo;
    return grupo !== 'GENERAL' ? GRUPO_INFO[grupo] : null;
  });

  /** Tramo Propio: el cliente del pago es de la cartera del periodo (por su periodo de compra) */
  private deLaCartera(pg: PagoSustento): boolean {
    return pg.cartera === this.reporte().periodo.grupo;
  }

  readonly personas = computed<Persona[]>(() => {
    const r = this.reporte();
    const escalas = r.periodo.escalas;
    const filas = this.filas();
    const asesores = r.participantes
      .filter(p => p.rol === 'ASESOR')
      .sort((a, b) => b.logrado - a.logrado)
      .map<Persona>(a => ({
        clave: a.idUsuario,
        nombre: a.nombre,
        esSupervisor: false,
        meta: a.metaIndividual,
        metaPropia: a.metaManual != null,
        ingreso: a.fechaIngreso || a.fechaHasta
          ? `${fechasEnCartera(a.fechaIngreso, a.fechaHasta, r.periodo.anio, r.periodo.mes)!.toLowerCase()}: ${a.diasHabiles} de ${r.periodo.diasHabiles} días hábiles` : null,
        logrado: a.logrado,
        porcentaje: a.porcentajeCumplimiento,
        nivel: a.porcentajeTramo,
        comision: a.montoComision,
        bonos: a.montoBonos ?? 0,
        desglose: a.desglose ?? [],
        tramos: tramosDe(escalas, 'ASESOR'),
        filas: filas.filter(f => f.idUsuario === a.idUsuario)
      }));
    const sup = r.participantes.find(p => p.rol === 'SUPERVISOR');
    return sup
      ? [...asesores, {
          clave: 'sup' as const,
          nombre: sup.nombre,
          esSupervisor: true,
          meta: sup.metaIndividual ?? r.periodo.metaDelMes,
          metaPropia: false,
          ingreso: null,
          logrado: sup.logrado,
          porcentaje: sup.porcentajeCumplimiento,
          nivel: sup.porcentajeTramo,
          comision: sup.montoComision,
          bonos: sup.montoBonos ?? 0,
          desglose: sup.desglose ?? [],
          tramos: tramosDe(escalas, 'SUPERVISOR'),
          filas
        }]
      : asesores;
  });

  tituloDesglose(p: Persona): string {
    const lineas = p.desglose;
    const partes = [lineas.some(l => l.tipo === 'LOGRO') ? 'por logros' : p.esSupervisor ? 'comisión por la escala' : 'nivel alcanzado'];
    if (lineas.some(l => l.tipo === 'META')) {
      partes.push('metas de cantidad');
    }
    return partes.join(' + ');
  }

  /** Bonos cobrados en efectivo y en tarjeta de alimentos (REQ-092) */
  bonosPorPago(p: Persona): { efectivo: number; tarjeta: number } {
    const cobrados = p.desglose.filter(l => l.tipo === 'BONO' && l.cumple);
    const suma = (lineas: LineaDesglose[]) => Math.round(lineas.reduce((s, l) => s + (l.monto ?? 0), 0) * 100) / 100;
    return {
      efectivo: suma(cobrados.filter(l => l.formaPago !== 'TARJETA_ALIMENTOS')),
      tarjeta: suma(cobrados.filter(l => l.formaPago === 'TARJETA_ALIMENTOS'))
    };
  }

  tieneBonos(p: Persona): boolean {
    return p.desglose.some(l => l.tipo === 'BONO');
  }

  /** Equipo del supervisor en RECAUDO (en Mis comisiones se cuenta en el detalle) */
  readonly totalAsesores = computed(() => {
    const n = this.reporte().participantes.filter(p => p.rol === 'ASESOR').length;
    return n || new Set(this.filas().map(f => f.idUsuario)).size;
  });

  readonly persona = computed(() => {
    const lista = this.personas();
    return lista.find(p => p.clave === this.seleccion()) ?? lista[0] ?? null;
  });

  /** El sustento es una consulta actual; el logrado corresponde al último recálculo */
  readonly contenidosDesactualizados = computed(() => {
    const p = this.persona();
    return !!p?.esSupervisor && this.porCapital() && this.contenidosDisponibles()
      && Math.round(this.totalContenidos() * 100) !== Math.round(p.logrado * 100);
  });

  /** Pagos que no suman: los de las gestiones del asesor o, para el supervisor, todos; en Tramo Propio, los de clientes fuera de su cartera */
  readonly noSuman = computed<PagoSustento[]>(() => {
    const p = this.persona();
    if (!p) {
      return [];
    }
    if (p.esSupervisor && !this.porCapital() && this.cartera()) {
      return this.pagos().filter(pg => !this.deLaCartera(pg));
    }
    return this.pagos().filter(pg => pg.motivoExclusion != null && (p.esSupervisor || pg.idAgenteGestion === p.clave));
  });

  readonly dias = computed<DiaDetalle[]>(() => {
    const p = this.persona();
    if (!p) {
      return [];
    }
    if (p.esSupervisor && this.porCapital()) {
      const periodo = this.reporte().periodo;
      const primerDiaMes = `${periodo.anio}-${String(periodo.mes).padStart(2, '0')}-01`;
      return agruparContenidosPorDia(this.contenidos(), primerDiaMes, p.meta, p.tramos);
    }
    if (p.esSupervisor) {
      // RECAUDO: al supervisor le suman todos los pagos conciliados; en Tramo Propio, solo los de los clientes de su cartera
      const pagos = this.cartera() ? this.pagos().filter(pg => this.deLaCartera(pg)) : this.pagos();
      return agruparPagosPorDia(pagos, p.meta, p.tramos);
    }
    return agruparPorDia(p.filas, p.meta, p.tramos);
  });

  /** Texto del filtro del Día a día: DNI, nombre o celular */
  readonly filtro = signal('');
  /** Con filtro, los días que quedan se abren solos: aquí van los que se cerraron a mano */
  private readonly cerrados = signal<Set<string>>(new Set());

  readonly criterio = computed<Criterio | null>(() => {
    const texto = this.filtro().trim();
    if (!texto) {
      return null;
    }
    const digitos = texto.replace(/[\s-]/g, '');
    return /^\d+$/.test(digitos)
      ? { numero: digitos, palabras: [] }
      : { numero: null, palabras: plano(texto).split(/\s+/).filter(Boolean) };
  });

  private coincide(c: ClienteFiltrable): boolean {
    const k = this.criterio();
    if (!k) {
      return true;
    }
    if (k.numero) {
      return !!c.documentoCliente?.includes(k.numero) || !!c.celularCliente?.includes(k.numero);
    }
    const nombre = plano(c.nombreCliente ?? '');
    return k.palabras.every(w => nombre.includes(w));
  }

  /**
   * Día a día con el filtro: solo los días con algún pago (o cliente) que coincide y, dentro, solo esos.
   * Los montos del día no cambian: el filtro elige qué ver, no recalcula.
   */
  readonly diasVista = computed<DiaVista[]>(() => {
    const dias = this.dias();
    if (!this.criterio()) {
      return dias;
    }
    return dias
      .map(d => ({
        ...d,
        total: this.itemsDia(d).length,
        pagos: d.pagos.filter(pg => this.coincide(pg)),
        pagosSustento: d.pagosSustento?.filter(pg => this.coincide(pg)),
        clientes: d.clientes?.filter(c => this.coincide(c))
      }))
      .filter(d => this.itemsDia(d).length);
  });

  readonly contenidosVista = computed(() => this.criterio() ? this.contenidos().filter(c => this.coincide(c)) : this.contenidos());
  readonly noSumanVista = computed(() => this.criterio() ? this.noSuman().filter(pg => this.coincide(pg)) : this.noSuman());

  /** "3 pagos de 1 cliente en 2 días" junto al filtro */
  readonly resumenFiltro = computed(() => {
    if (!this.criterio()) {
      return null;
    }
    const dias = this.diasVista();
    const items: ClienteFiltrable[] = dias.flatMap(d => this.itemsDia(d));
    if (!items.length) {
      return null;
    }
    const clientes = plural(new Set(items.map(i => i.documentoCliente)).size, 'cliente', 'clientes');
    const porClientes = dias.some(d => d.clientes);
    return {
      cuenta: porClientes ? clientes : plural(items.length, 'pago', 'pagos'),
      resto: `${porClientes ? '' : ' de ' + clientes} en ${plural(dias.length, 'día', 'días')}. Los montos de cada día no cambian.`
    };
  });

  /** Sin nada en la persona elegida: otro asesor que sí tiene pagos de ese cliente (solo en Comisiones) */
  readonly enOtraPersona = computed<Persona | null>(() => {
    const p = this.persona();
    if (!p || p.esSupervisor || !this.criterio() || !this.mostrarNoSuman() || this.diasVista().length || this.noSumanVista().length) {
      return null;
    }
    return this.personas().find(o => !o.esSupervisor && o.clave !== p.clave
      && (o.filas.some(f => this.coincide(f))
        || this.pagos().some(pg => pg.motivoExclusion != null && pg.idAgenteGestion === o.clave && this.coincide(pg)))) ?? null;
  });

  /** Texto partido en lo que coincide con el filtro y lo que no, para marcarlo */
  partes(texto: string, campo: 'numero' | 'nombre'): { texto: string; marca: boolean }[] {
    const k = this.criterio();
    if (!k || (campo === 'numero') !== !!k.numero) {
      return [{ texto, marca: false }];
    }
    const letras = [...texto];
    const base = plano(texto);
    const marca = letras.map(() => false);
    for (const w of k.numero ? [k.numero] : k.palabras) {
      for (let i = base.indexOf(w); w && i >= 0; i = base.indexOf(w, i + w.length)) {
        for (let j = i; j < i + w.length; j++) {
          marca[j] = true;
        }
      }
    }
    const partes: { texto: string; marca: boolean }[] = [];
    letras.forEach((letra, i) => {
      const ultima = partes[partes.length - 1];
      if (ultima && ultima.marca === marca[i]) {
        ultima.texto += letra;
      } else {
        partes.push({ texto: letra, marca: marca[i] });
      }
    });
    return partes;
  }

  filtrar(texto: string): void {
    this.filtro.set(texto);
    this.cerrados.set(new Set());
    this.paginaDias.reiniciar();
    this.paginaContenidos.reiniciar();
    this.paginaNoSuman.reiniciar();
  }

  private itemsDia(d: DiaDetalle): ClienteFiltrable[] {
    return d.clientes ?? d.pagosSustento ?? d.pagos;
  }

  abierto(fecha: string): boolean {
    return this.criterio() ? !this.cerrados().has(fecha) : this.abiertos().has(fecha);
  }

  etiquetaDia(d: DiaVista): string {
    if (this.abierto(d.fecha)) {
      return 'Ocultar';
    }
    const n = this.itemsDia(d).length;
    if (d.total != null) {
      return `Ver ${n} de ${d.total} ${d.clientes ? 'clientes' : 'pagos'}`;
    }
    return d.clientes ? `Ver clientes (${n})` : `Ver pagos (${n})`;
  }

  readonly paginaDias = new Paginado(this.diasVista);
  readonly paginaContenidos = new Paginado(this.contenidosVista);
  readonly paginaNoSuman = new Paginado(this.noSumanVista);

  /** Día del gráfico bajo el cursor (fecha ISO) */
  readonly activo = signal<string | null>(null);

  /** Punto del gráfico con lo que representa ese día: capital de los contenidos o pagos */
  readonly punto = computed(() => {
    const fecha = this.activo();
    const punto = fecha ? this.grafico()?.porDia.find(q => q.dia.fecha === fecha) : null;
    if (!punto) {
      return null;
    }
    const d = punto.dia;
    return {
      ...punto,
      contenidos: d.pagos.filter(pg => (d.sumas.get(pg.conciliacionId) ?? 0) > 0).length,
      pagado: d.pagos.reduce((total, pg) => total + (pg.recaudo ?? 0), 0),
      pagos: (d.pagosSustento ?? d.pagos).length,
      fuera: this.fueraDelMes(d.fecha)
    };
  });

  /** "Fecha de octubre: el banco lo cuenta en setiembre" si la fecha no es del mes del período */
  private fueraDelMes(fecha: string): string | null {
    const v = this.vista();
    const mes = Number(fecha.slice(5, 7));
    if (Number(fecha.slice(0, 4)) === v.anio && mes === v.mes) {
      return null;
    }
    return `Fecha de ${MESES[mes - 1].toLowerCase()}: el banco lo cuenta en ${MESES[v.mes - 1].toLowerCase()}`;
  }

  /** Elige el día con datos más cercano al cursor */
  apuntar(evento: PointerEvent): void {
    const puntos = this.grafico()?.porDia ?? [];
    if (!puntos.length) {
      return;
    }
    const caja = (evento.currentTarget as SVGSVGElement).getBoundingClientRect();
    const x = (evento.clientX - caja.left) / caja.width * W;
    const cercano = puntos.reduce((mejor, q) => Math.abs(q.x - x) < Math.abs(mejor.x - x) ? q : mejor);
    this.activo.set(cercano.dia.fecha);
  }

  readonly siguiente = computed(() => {
    const p = this.persona();
    return p ? siguienteTramo(p.tramos, p.nivel, p.logrado, p.meta) : null;
  });

  /** Geometría del gráfico: eje X en días del mes, eje Y en % de la meta de la persona */
  readonly grafico = computed(() => {
    /** Marcas del eje Y con paso redondo (50, 100, 500, 1,000…): unas 4, sin amontonarse */
    const ejeY = (tope: number): number[] => {
      const bruto = tope / 4;
      const pot = 10 ** Math.floor(Math.log10(bruto));
      const paso = [1, 2, 2.5, 5, 10].map(m => m * pot).find(m => m >= bruto) ?? 10 * pot;
      const marcas: number[] = [];
      for (let v = 0; v <= tope + 1e-9; v += paso) {
        marcas.push(Math.round(v));
      }
      return marcas;
    };
    const p = this.persona();
    const v = this.vista();
    if (!p) {
      return null;
    }
    const diasMes = new Date(v.anio, v.mes, 0).getDate();
    const dias = this.dias();
    const ultimaFecha = p.esSupervisor && this.porCapital() ? dias.at(-1)?.fecha : v.pagos.ultimaFechaBanco;
    // El último pago puede tener fecha banco del mes siguiente: entonces el mes ya no tiene días pendientes
    const mesIso = `${v.anio}-${String(v.mes).padStart(2, '0')}`;
    const ultimo = ultimaFecha?.startsWith(mesIso) ? Number(ultimaFecha.slice(8, 10)) : 0;
    // Día de cada fecha contado desde el 1 del mes: 02/10 en setiembre es el día 32, no el 2. Los pagos que el
    // banco cuenta en el mes con fecha de otro mes alargan el eje hacia ese lado.
    const inicioMes = Date.UTC(v.anio, v.mes - 1, 1);
    const diaDe = (fecha: string) =>
      Math.round((Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - 1, Number(fecha.slice(8, 10))) - inicioMes) / 864e5) + 1;
    const posiciones = dias.map(d => diaDe(d.fecha));
    const primero = Math.min(1, ...posiciones);
    const ultimoEje = Math.max(diasMes, ...posiciones);
    const niveles = p.tramos.filter(t => t.porcentajeDesde > 0);
    const porcentajeContenidos = p.esSupervisor && this.porCapital() ? dias.at(-1)?.porcentaje ?? 0 : 0;
    const maxP = Math.max(p.porcentaje ?? 0, porcentajeContenidos, 110, niveles.length ? niveles[niveles.length - 1].porcentajeDesde + 10 : 0) * 1.06;
    const x = (d: number) => L + (d - primero) / (ultimoEje - primero) * (W - L - R);
    const y = (pct: number) => T + (1 - pct / maxP) * (H - T - B);
    const base = y(0);

    const lineas = niveles.map(t => ({ desde: t.porcentajeDesde, monto: t.montoComision, y: y(t.porcentajeDesde), yEtiqueta: y(t.porcentajeDesde), hit: (p.porcentaje ?? 0) >= t.porcentajeDesde }));
    // Si los niveles quedan pegados entre sí o al 0 (porcentajes muy altos), sus montos van en la leyenda
    const compacto = lineas.some((l, i) => i > 0 && lineas[i - 1].y - l.y < 14) || (lineas.length > 0 && base - lineas[0].y < 16);

    const puntos: [number, number][] = [];
    const porDia: { x: number; y: number; dia: DiaDetalle }[] = [];
    if (dias.length && p.meta) {
      puntos.push([x(posiciones[0]), base]);
      for (const [i, d] of dias.entries()) {
        const punto = { x: x(posiciones[i]), y: y(d.acumulado / p.meta * 100), dia: d };
        puntos.push([punto.x, punto.y]);
        porDia.push(punto);
      }
    }
    const linea = puntos.map((q, j) => (j ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
    const fin = puntos.length ? { x: puntos[puntos.length - 1][0], y: puntos[puntos.length - 1][1] } : { x: 0, y: 0 };

    const mesActual = ultimo > 0 && ultimo < diasMes;
    const dd = (d: number) => String(d).padStart(2, '0') + '/' + String(v.mes).padStart(2, '0');
    const corto = (fecha: string) => MESES[Number(fecha.slice(5, 7)) - 1].slice(0, 3).toUpperCase() + '.';
    const fuera: { x: number; w: number; corte: number; titulo: string }[] = [];
    const ejeFuera: { d: number; x: number; t: string; fuera: boolean }[] = [];
    if (primero < 1) {
      const corte = x(0.5);
      fuera.push({ x: L, w: corte - L, corte, titulo: corto(dias[0].fecha) });
      ejeFuera.push({ d: primero, x: x(primero), t: diaMes(dias[0].fecha), fuera: true });
    }
    if (ultimoEje > diasMes) {
      const corte = x(diasMes + 0.5);
      const ultimaFuera = dias[dias.length - 1].fecha;
      fuera.push({ x: corte, w: W - R - corte, corte, titulo: corto(ultimaFuera) });
      ejeFuera.push({ d: ultimoEje, x: x(ultimoEje), t: diaMes(ultimaFuera), fuera: true });
    }
    return {
      w: W, h: H, l: L, t: T, base, alto: H - T - B, xFin: W - R,
      lineas,
      compacto,
      porDia,
      ejeY: ejeY(maxP / 1.06).map(val => ({ v: val.toLocaleString('en-US'), y: y(val), cero: val === 0 })),
      ejeX: [
        // Si una fecha de fuera queda pegada a una del mes (01/10 junto al 30/09), se muestra solo la de fuera
        ...[1, 8, 15, 22, diasMes]
          .filter(d => ejeFuera.every(e => Math.abs(e.x - x(d)) >= 34) && (!mesActual || Math.abs(x(ultimo) - x(d)) >= 34))
          .map(d => ({ d, x: x(d), t: dd(d), fuera: false, hoy: false })),
        ...ejeFuera.map(e => ({ ...e, hoy: false })),
        ...(mesActual ? [{ d: ultimo + 0.01, x: x(ultimo), t: dd(ultimo), fuera: false, hoy: true }] : [])
      ],
      fuera,
      pendiente: mesActual ? { x: x(ultimo), w: x(diasMes) - x(ultimo), hasta: dd(ultimo) } : null,
      linea: puntos.length ? linea : '',
      area: puntos.length ? linea + ' L' + fin.x.toFixed(1) + ' ' + base.toFixed(1) + ' Z' : '',
      fin
    };
  });

  private readonly idPeriodo = computed(() => this.reporte().periodo.id);
  private readonly fechaCalculo = computed(() => this.reporte().periodo.fechaCalculo);
  private periodoCargado: number | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.carga?.unsubscribe());
    // El refresco automático trae otro objeto de reporte cada minuto: solo se vuelve a cargar si cambió el
    // período o hubo un recálculo. Un recálculo del mismo período carga sin vaciar ni cerrar lo abierto.
    effect(() => {
      const id = this.idPeriodo();
      this.fechaCalculo();
      untracked(() => this.cargar(id !== this.periodoCargado));
    });
  }

  cargar(reiniciar = true): void {
    this.carga?.unsubscribe();
    this.cargando.set(true);
    this.error.set(null);
    if (reiniciar) {
      this.filas.set([]);
      this.pagos.set([]);
      this.contenidos.set([]);
      this.contenidosDisponibles.set(false);
      this.abiertos.set(new Set());
      this.filtro.set('');
      this.cerrados.set(new Set());
      this.activo.set(null);
      this.paginaDias.reiniciar();
      this.paginaContenidos.reiniciar();
      this.paginaNoSuman.reiniciar();
    }
    const fuente = this.fuenteDetalle() ?? ((id: number) => this.service.obtenerDetalle(id));
    const fuentePagos = this.fuentePagos() ?? ((id: number) => this.service.obtenerPagos(id));
    const fuenteContenidos = this.fuenteContenidos() ?? ((id: number) => this.service.obtenerContenidos(id));
    const id = this.reporte().periodo.id;
    this.periodoCargado = id;
    // Los pagos excluidos y los contenidos son complementos: si fallan, el sustento se ve igual.
    this.carga = forkJoin({
      filas: fuente(id),
      pagos: fuentePagos(id).pipe(catchError(() => of<PagoSustento[]>([]))),
      contenidos: this.porCapital() && this.reporte().participantes.some(p => p.rol === 'SUPERVISOR')
        ? fuenteContenidos(id).pipe(catchError(() => of(null))) : of<ClienteContenido[]>([])
    }).subscribe({
      next: ({ filas, pagos, contenidos }) => {
        this.filas.set(filas);
        this.pagos.set(pagos);
        this.contenidos.set(contenidos ?? []);
        this.contenidosDisponibles.set(contenidos != null);
        this.cargando.set(false);
      },
      error: e => {
        this.cargando.set(false);
        // Si falla una recarga en segundo plano, se queda lo que ya se ve
        if (reiniciar || !this.filas().length) {
          this.error.set(mensajeError(e, 'Revisa tu conexión e intenta de nuevo.'));
        }
      }
    });
  }

  motivo(pg: PagoSustento): string {
    return pg.motivoExclusion ? MOTIVO_INFO[pg.motivoExclusion] ?? pg.motivoExclusion : '';
  }

  readonly TITULO_PARCIAL = 'El banco reportó menos de lo registrado. Suma, pero hay que revisarlo';

  /** Nombre legible de la oferta de la cartera de la que salió el monto de la promesa */
  readonly nombreOferta = nombreOferta;

  /** Por qué el cliente no cuadra con el consolidado (título de la celda); null si cuadra o no se revisó */
  detalleCuadre(pg: PagoSustento): string | null {
    return pg.resultadoCuadre && pg.resultadoCuadre !== 'CUADRA' ? CUADRE_INFO[pg.resultadoCuadre] ?? pg.resultadoCuadre : null;
  }

  /** Pago que llegó incompleto y espera el resto: suma, con observación */
  esParcial(pg: { categoriaPago?: string | null }): boolean {
    return pg.categoriaPago === PARCIAL_EN_ESPERA;
  }

  elegir(clave: number | 'sup'): void {
    this.seleccion.set(clave);
    this.abiertos.set(new Set());
    this.cerrados.set(new Set());
    this.activo.set(null);
    this.paginaDias.reiniciar();
    this.paginaContenidos.reiniciar();
    this.paginaNoSuman.reiniciar();
  }

  alternarDia(fecha: string): void {
    // Con filtro se anotan los que se cierran; sin filtro, los que se abren
    (this.criterio() ? this.cerrados : this.abiertos).update(s => {
      const n = new Set(s);
      if (n.has(fecha)) {
        n.delete(fecha);
      } else {
        n.add(fecha);
      }
      return n;
    });
  }

  pagosOrdenados(d: DiaDetalle): DetalleComision[] {
    return [...d.pagos].sort((a, b) => (a.horaBanco ?? '99').localeCompare(b.horaBanco ?? '99') || a.conciliacionId - b.conciliacionId);
  }

  /** El cliente ya tuvo antes un pago que suma en lo que se está viendo: su capital sumó ahí */
  yaSumo(d: DetalleComision): boolean {
    return (this.persona()?.filas ?? []).some(f => f.documentoCliente === d.documentoCliente
      && (f.fechaBanco < d.fechaBanco || (f.fechaBanco === d.fechaBanco && f.conciliacionId < d.conciliacionId)));
  }

  /** bcp_pago_detalle.banco: FINANCIERA_OH para los archivos de FOH; el banco (BCP…) para los CREP */
  origen(d: { banco: string | null }): string {
    const banco = (d.banco || '').toUpperCase();
    return banco === 'FINANCIERA_OH' ? 'FOH' : banco || '—';
  }


  /** 12/11 → «jue.» para el detalle del gráfico */
  diaSemana(iso: string): string {
    const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
    return ['dom.', 'lun.', 'mar.', 'mié.', 'jue.', 'vie.', 'sáb.'][d.getDay()];
  }

  /** En qué nivel de la escala iba ese día y cuánto le faltaba para el siguiente */
  nivelAl(p: { tramos: { porcentajeDesde: number; montoComision: number }[]; meta: number | null }, pct: number, acumulado: number):
    { actual: string; siguiente: string | null; alcanzado: boolean } {
    const niveles = [...p.tramos].filter(t => t.porcentajeDesde > 0).sort((a, b) => a.porcentajeDesde - b.porcentajeDesde);
    const hecho = niveles.filter(t => pct >= t.porcentajeDesde).pop();
    const prox = niveles.find(t => pct < t.porcentajeDesde);
    const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return {
      actual: hecho ? `Ya pasó el ${hecho.porcentajeDesde} %: cobra S/ ${fmt(hecho.montoComision)}` : 'Todavía no llega a ningún nivel',
      siguiente: prox && p.meta ? `Le faltan S/ ${fmt(Math.max(p.meta * prox.porcentajeDesde / 100 - acumulado, 0))} para el ${prox.porcentajeDesde} % (S/ ${fmt(prox.montoComision)})` : null,
      alcanzado: !!hecho
    };
  }
}
