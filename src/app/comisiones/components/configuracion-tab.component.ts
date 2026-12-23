import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppNumberPipe } from '@/shared/pipes/format.pipes';
import { ToastService } from '@/shared/services/toast.service';
import { ComisionesService } from '../services/comisiones.service';
import {
  BonoPeriodo,
  CandidatoAsesor,
  ConfiguracionPeriodo,
  EscalaComision,
  MetaCantidad,
  ReportePeriodo,
  RolComision,
  SupervisorCashi,
  TipoMetaCantidad,
  TipoMetrica,
  VistaPeriodo
} from '../models/comision.model';
import {
  GRUPO_INFO, METRICA_INFO, TIPOS_META, admiteContencion, codigoPeriodo, diaMes, diasHabilesEntre, mensajeError, metasParaEditar
} from '../comisiones.util';
import { CmxIconComponent } from './cmx-icon.component';

/** Fechas de un asesor en la cartera dentro del mes (yyyy-mm-dd); null = desde el día 1 / hasta fin de mes */
interface FechasCartera {
  desde: string | null;
  hasta: string | null;
}

interface Nivel {
  clave: number;
  /** Donde empieza el rango: para el primero, el % escrito; para los demás, el «hasta» del rango anterior */
  desde: number | null;
  /** El rango anterior incluye ese % (≤ 50): este empieza en «más de 50» (se guarda 50.01) */
  masDe: boolean;
  monto: number | null;
}

/**
 * % que se guarda (la escala del back solo tiene «desde», inclusivo). Si el rango anterior incluye su «hasta»
 * (≤ 50), este empieza en 50.01; el primer rango empieza en lo escrito.
 */
function desdeGuardado(n: Nivel, i: number): number | null {
  return n.desde == null ? null : i > 0 && n.masDe ? Math.round((n.desde + 0.01) * 100) / 100 : n.desde;
}

interface MetaEditable {
  tipo: TipoMetaCantidad;
  activa: boolean;
  cantidadDia: number | null;
  monto: number | null;
}

let secuencia = 0;

/**
 * Configuración del mes: métrica, asesores que participan (el personal con la subcartera asignada en el
 * mes, con meta propia si es excepción), supervisor y escala. Con contención (TR3) además: escala por
 * nivel alcanzado o por logros y metas de cantidad del asesor. En Tramo Propio cada cartera (CP Antigua,
 * CP Nueva) escribe su meta a mano y un asesor va en una sola de las dos.
 * Cada mes es independiente; "Copiar configuración" trae la métrica, la escala, las metas de cantidad y
 * los bonos del mes anterior, sin participantes. Guardar no calcula: los resultados cambian al recalcular.
 * Las metas de cantidad se escriben por día hábil.
 */
@Component({
  selector: 'cmx-configuracion-tab',
  standalone: true,
  imports: [AppNumberPipe, CmxIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cmx-cfg">
      <div>
        @if (copiadoDe()) {
          <div class="cmx-note is-info cmx-enter">
            Se copió la configuración de {{ copiadoDe() }}. Puedes cambiar lo que quieras.
            Falta elegir los asesores y el supervisor{{ grupo() ? ' y escribir la meta' : '' }} de {{ codigo() }}.
          </div>
        } @else if (esNuevo() && !soloLectura()) {
          <div class="cmx-note cmx-enter">
            <span style="flex:1;min-width:220px">¿Quieres usar la misma configuración de {{ codigoAnterior() }}? Se copia todo menos los asesores y el supervisor.</span>
            <button type="button" class="cmx-btn cmx-btn-sec" [disabled]="copiando()" (click)="copiarAnterior()">
              <cmx-icon name="copy" [size]="15" /> {{ copiando() ? 'Copiando…' : 'Copiar configuración de ' + codigoAnterior() }}
            </button>
          </div>
        }

        <!-- Meta -->
        @if (grupo(); as g) {
        <section class="cmx-card cmx-enter">
          <div class="cmx-card-h">Meta del mes de {{ grupoInfo[g] }}<em>Cada cartera de Tramo Propio tiene su propia meta: escríbela aquí</em></div>
          <div class="cmx-card-b">
            <div class="cmx-field">
              <label for="cmx-meta-grupo">Meta mensual de {{ grupoInfo[g] }} en {{ codigo() }}</label>
              <span class="cmx-money" style="max-width:240px">
                <span>S/</span>
                <input id="cmx-meta-grupo" type="number" min="0" step="100" [value]="metaAjustada()" [disabled]="soloLectura()"
                       placeholder="Ej. 40200" (input)="cambiarMetaGrupo($any($event.target).value)" />
              </span>
              <span class="cmx-muted-txt">
                Meta de toda la subcartera en el Reporte de Producción:
                {{ vista().metaInterna != null ? 'S/ ' + (vista().metaInterna! | appNumber:'1.2-2') : 'no registrada' }}.
                Aquí va solo la de {{ grupoInfo[g] }}. Sin meta no se puede calcular.
              </span>
            </div>
          </div>
        </section>
        } @else {
        <section class="cmx-card cmx-enter">
          <div class="cmx-card-h">Meta del mes<em>{{ metaAjustada() != null ? 'Cambiada solo para comisiones' : 'Viene del Reporte de Producción' }}</em></div>
          <div class="cmx-card-b cmx-metabox">
            <span class="cmx-metabox-v">S/ {{ metaDelMes() ?? 0 | appNumber:'1.2-2' }}</span>
            <span class="cmx-metabox-d">
              @if (metaAjustada() != null) {
                En el Reporte de Producción es S/ {{ vista().metaInterna ?? 0 | appNumber:'1.2-2' }}
                @if (!soloLectura()) { · <button type="button" class="cmx-btn cmx-btn-link" (click)="metaAjustada.set(null)">Usar la del Reporte de Producción</button> }
              } @else if (vista().metaInterna == null) {
                <span class="cmx-warn-txt">Falta la meta de {{ codigo() }}. Regístrala en Reportes › Producción (meta interna) para poder calcular.</span>
              } @else {
                {{ vista().nombreSubcartera }} · {{ codigo() }}
              }
            </span>
          </div>
        </section>
        }

        <!-- Métrica -->
        <section class="cmx-card cmx-enter" style="--i:1">
          <div class="cmx-card-h">Qué se mide<em>Qué cuenta para llegar a la meta</em></div>
          <div class="cmx-card-b">
            <div class="cmx-grid2">
              @for (m of metricas(); track m) {
                <label class="cmx-opt" [for]="'cmx-met-' + m">
                  <input type="radio" name="cmx-met" [id]="'cmx-met-' + m" [checked]="tipoMetrica() === m" [disabled]="soloLectura()"
                         (change)="tipoMetrica.set(m)" />
                  <span><b>{{ metricaInfo[m].etiqueta }}</b><span>{{ metricaInfo[m].descripcion }}</span>
                    @for (e of metricaInfo[m].ejemplos; track e) { <span class="cmx-opt-ej">• {{ e }}</span> }</span>
                </label>
              }
            </div>
            @if (tipoMetrica() != null) {
            <p class="cmx-formula">
              @if (tipoMetrica() === 'CONTENCION') { Cada cliente suma <b>una sola vez</b>, aunque pague varias cuotas. }
              El asesor suma sus clientes; el supervisor, los de todo el equipo.
            </p>
            }
          </div>
        </section>

        <!-- Asesores -->
        <section class="cmx-card cmx-enter" style="--i:2">
          <div class="cmx-card-h">
            Asesores que participan<em>{{ asesores().size }} de {{ disponibles() }} marcados</em>
            @if (!soloLectura() && disponibles()) {
              <button type="button" class="cmx-btn cmx-btn-link" style="margin-left:auto" (click)="marcarTodos()">Marcar todos</button>
            }
          </div>
          <div class="cmx-card-b">
            <ul class="cmx-guia">
              <li>Marca quién cobra este mes.</li>
              <li>Si estuvo solo parte del mes, su meta baja sola.</li>
              <li><b>Cambiar meta</b>: solo casos especiales (nuevo, en capacitación).</li>
              @if (grupo()) { <li>Quien está en CP Antigua y en CP Nueva suma en cada una solo sus clientes.</li> }
            </ul>

            <div class="cmx-divisor">
              <label for="cmx-divisor">Dividir la meta del mes entre</label>
              <span class="cmx-money is-short">
                <input id="cmx-divisor" type="number" min="0.01" step="0.5" [value]="divisor()" [disabled]="soloLectura()"
                       (input)="cambiarDivisor($any($event.target).value)" />
              </span>
              @if (todosConMetaPropia()) {
                <span class="cmx-divisor-r">→ no se usa: todos tienen su propia meta</span>
              } @else {
                <span class="cmx-divisor-r">→ S/ {{ metaPorAsesor() | appNumber:'1.2-2' }} para cada uno</span>
              }
            </div>

            @if (cargandoCandidatos()) {
              <div style="display:grid;gap:8px">@for (i of [1, 2, 3]; track i) { <div class="cmx-skel" style="height:34px"></div> }</div>
            } @else if (!candidatos().length) {
              <p class="cmx-muted-txt">Nadie tiene {{ vista().nombreSubcartera }} asignada en Personal en {{ codigo() }}.</p>
            } @else {
              <div class="cmx-arow is-hd" aria-hidden="true"><span>Asesor</span><span>Días en la cartera</span><span>Su meta</span><span></span></div>
              @for (u of candidatos(); track u.idUsuario) {
                @let dentro = asesores().has(u.idUsuario);
                @let propia = asesores().get(u.idUsuario);
                @let f = fechas().get(u.idUsuario);
                <div class="cmx-arow" [class.is-out]="!dentro">
                  <label class="cmx-arow-nm" [for]="'cmx-ase-' + u.idUsuario">
                    <input type="checkbox" [id]="'cmx-ase-' + u.idUsuario" [checked]="dentro" [disabled]="soloLectura()"
                           (change)="alternarAsesor(u.idUsuario)" />
                    <span>{{ u.nombre || 'Usuario ' + u.idUsuario }}</span>
                    @if (u.otraCartera) { <span class="cmx-tag cmx-tag-b" title="También trabaja en otra cartera; aquí suma solo lo de esta">Otra cartera</span> }
                  </label>
                  @if (dentro) {
                    <span class="cmx-arow-st">
                      @if (f) { {{ textoFechas(f) }} · {{ diasDe(f) }} de {{ vista().diasHabiles }} días } @else { Todo el mes · {{ vista().diasHabiles }} días }
                    </span>
                    <span class="cmx-arow-meta">
                      @if (propia != null) {
                        <span class="cmx-money">
                          <span>S/</span>
                          <input type="number" min="0" step="100" [value]="propia" [disabled]="soloLectura()"
                                 [attr.aria-label]="'Meta de ' + u.nombre" (input)="cambiarMetaPropia(u.idUsuario, $any($event.target).value)" />
                        </span>
                        @if (!soloLectura()) {
                          <button type="button" class="cmx-icon-btn" (click)="quitarMetaPropia(u.idUsuario)" title="Volver a la meta normal" aria-label="Volver a la meta normal">
                            <cmx-icon name="x" [size]="14" />
                          </button>
                        }
                      } @else {
                        <b class="cmx-num">S/ {{ (f ? metaParcial(f) : metaPorAsesor()) | appNumber:'1.2-2' }}</b>
                      }
                    </span>
                    <span class="cmx-arow-acts">
                      @if (!soloLectura()) {
                        @if (propia == null) {
                          <button type="button" class="cmx-chip" (click)="ponerMetaPropia(u.idUsuario)">Cambiar meta</button>
                        }
                        <button type="button" class="cmx-chip" [class.is-on]="editandoFechas() === u.idUsuario" (click)="alternarEdicionFechas(u.idUsuario)">Cambiar fechas</button>
                      }
                    </span>
                    @if (u.participaEn) {
                      <span class="cmx-arow-full">También en {{ u.participaEn }}: aquí suma solo los clientes de {{ grupoInfo[grupo()!] }}.</span>
                    }
                    @if (!soloLectura() && difiereDePersonal(u)) {
                      <span class="cmx-arow-full">
                        En Personal figura: {{ textoFechas({ desde: u.fechaDesde, hasta: u.fechaHasta }) }}.
                        <button type="button" class="cmx-btn cmx-btn-link" (click)="usarFechasDePersonal(u)">Usar esas fechas</button>
                      </span>
                    }
                    @if (editandoFechas() === u.idUsuario && !soloLectura()) {
                      <div class="cmx-arow-full">
                        <div class="cmx-fpanel">
                          <span class="cmx-fpanel-t">¿Qué días estuvo en la cartera?</span>
                          <label class="cmx-fpanel-f" [for]="'cmx-fd-' + u.idUsuario">Desde
                            <input [id]="'cmx-fd-' + u.idUsuario" type="date" class="cmx-fdate" [min]="primerDia()" [max]="ultimoDia()"
                                   [value]="f?.desde ?? primerDia()" (change)="cambiarFecha(u.idUsuario, 'desde', $any($event.target).value)" />
                          </label>
                          <label class="cmx-fpanel-f" [for]="'cmx-fh-' + u.idUsuario">Hasta
                            <input [id]="'cmx-fh-' + u.idUsuario" type="date" class="cmx-fdate" [min]="primerDia()" [max]="ultimoDia()"
                                   [value]="f?.hasta ?? ultimoDia()" (change)="cambiarFecha(u.idUsuario, 'hasta', $any($event.target).value)" />
                          </label>
                          <button type="button" class="cmx-btn cmx-btn-act" (click)="editandoFechas.set(null)"><cmx-icon name="check" [size]="14" /> Listo</button>
                        </div>
                      </div>
                    }
                  } @else {
                    <span class="cmx-arow-st">No participa</span><span></span><span></span>
                  }
                </div>
              }
            }
          </div>
        </section>

        <!-- Supervisor -->
        <section class="cmx-card cmx-enter" style="--i:3">
          <div class="cmx-card-h">Supervisor<em>Cobra según lo que logra todo el equipo frente a la meta del mes</em></div>
          <div class="cmx-card-b">
            <div class="cmx-field">
              <label for="cmx-supervisor">Supervisor de {{ codigo() }}</label>
              <select id="cmx-supervisor" [disabled]="soloLectura()" (change)="cambiarSupervisor($any($event.target).value)">
                <option value="" [selected]="idSupervisor() == null">Sin supervisor</option>
                @for (g of gruposSupervisores(); track g.rol) {
                  <optgroup [label]="g.rol">
                    @for (s of g.usuarios; track s.idUsuario) {
                      <option [value]="s.idUsuario" [selected]="s.idUsuario === idSupervisor()">{{ s.nombre || 'Usuario ' + s.idUsuario }}</option>
                    }
                  </optgroup>
                }
              </select>
            </div>
          </div>
        </section>

        <!-- Escala -->
        <section class="cmx-card cmx-enter" style="--i:4">
          <div class="cmx-card-h">Escala de comisión<em>Cuánto cobra cada uno según el % de su meta que logra</em></div>
          <div class="cmx-card-b">
            <ul class="cmx-guia">
              <li>Cada fila es un rango: <b>de tal % hasta tal % de su meta → cobra tanto</b>. Al cambiar el «Hasta», el rango siguiente empieza ahí.</li>
              <li>Clic en el signo del «Hasta» para cambiarlo: <b>≤ 50</b> el 50 % justo cobra en ese rango; <b>&lt; 50</b> ya cobra en el siguiente.</li>
              <li>{{ conLogros() ? 'Si pasa varios rangos, abajo eliges si cobra solo el más alto o la suma.' : 'Si pasa varios rangos, cobra solo el más alto.' }}</li>
            </ul>
            <div class="cmx-tcols">
            @for (lado of lados; track lado.rol) {
              <div>
                <h4 class="cmx-tcols-h">{{ lado.titulo }}</h4>
                @let lista = niveles(lado.rol);
                @if (lista.length) {
                  <div class="cmx-rg is-hd" aria-hidden="true"><span></span><span>De</span><span>Hasta</span><span>Cobra</span><span></span></div>
                  @if (lista[0].desde != null && lista[0].desde! > 0) {
                    <div class="cmx-rg is-cero">
                      <span class="cmx-rg-n">0</span>
                      <span class="cmx-rg-txt">0 %</span>
                      <span class="cmx-rg-txt">{{ '< ' + lista[0].desde + ' %' }}</span>
                      <span class="cmx-rg-no">No cobra</span>
                      <span></span>
                    </div>
                  }
                }
                @for (n of lista; track n.clave; let i = $index, last = $last) {
                  <div class="cmx-rg">
                    <span class="cmx-rg-n">{{ i + 1 }}</span>
                    @if (i === 0) {
                      <span class="cmx-rg-in">
                        <input type="number" min="0" max="999" step="any" [value]="n.desde" [disabled]="soloLectura()" placeholder="0"
                               [attr.aria-label]="'Rango 1: desde qué %'"
                               (input)="cambiarNivel(lado.rol, n.clave, 'desde', $any($event.target).value)" />
                        <span>%</span>
                      </span>
                    } @else {
                      <span class="cmx-rg-txt" [title]="'Empieza donde termina el rango ' + i">{{ deTexto(n) }}</span>
                    }
                    <!-- Mismo campo en todas las filas: al escribir el «Hasta» del último se crea el rango siguiente sin perder el foco -->
                    <span class="cmx-rg-in" [class.is-libre]="last" [class.is-error]="hastaInvalido(lado.rol, i)"
                          [title]="hastaInvalido(lado.rol, i) ? 'Debe ser mayor que ' + n.desde + ' %' : ''">
                      <button type="button" class="cmx-rg-sg" [disabled]="soloLectura()" (click)="cambiarSignoHasta(lado.rol, i)"
                              [title]="incluyeHasta(lado.rol, i) ? 'Incluye el número. Clic para «menor que»' : 'No incluye el número. Clic para «hasta, incluido»'"
                              [attr.aria-label]="'Rango ' + (i + 1) + ': ' + (incluyeHasta(lado.rol, i) ? 'hasta, incluido' : 'menor que') + '. Cambiar'">{{ incluyeHasta(lado.rol, i) ? '≤' : '<' }}</button>
                      <input type="number" max="999" step="any" [value]="last ? '' : lista[i + 1].desde" [disabled]="soloLectura()"
                             [placeholder]="last ? 'sin tope' : '70'" [attr.min]="n.desde ?? 0"
                             [attr.aria-label]="'Rango ' + (i + 1) + ': hasta qué %' + (last ? ' (vacío = sin tope)' : '')"
                             (input)="cambiarHasta(lado.rol, i, $any($event.target).value)" />
                      <span>%</span>
                    </span>
                    <span class="cmx-rg-in is-money">
                      <span>S/</span>
                      <input type="number" min="0" step="any" [value]="n.monto" [disabled]="soloLectura()" placeholder="200"
                             [attr.aria-label]="'Rango ' + (i + 1) + ': cuánto cobra'"
                             (input)="cambiarNivel(lado.rol, n.clave, 'monto', $any($event.target).value)" />
                    </span>
                    @if (!soloLectura()) {
                      <button type="button" class="cmx-trow-del" (click)="quitarNivel(lado.rol, n.clave)" aria-label="Quitar rango" title="Quitar rango"><cmx-icon name="x" [size]="14" /></button>
                    } @else { <span></span> }
                  </div>
                } @empty {
                  <div class="cmx-erow-vacio">
                    <span>Sin rangos: {{ lado.rol === 'ASESOR' ? 'ningún asesor' : 'el supervisor no' }} cobra comisión.</span>
                    @if (!soloLectura()) {
                      <button type="button" class="cmx-btn cmx-btn-sec" (click)="agregarNivel(lado.rol)"><cmx-icon name="plus" [size]="14" /> Agregar el primer rango</button>
                    }
                  </div>
                }
                @if (!soloLectura() && niveles(lado.rol).length) {
                  <button type="button" class="cmx-btn cmx-btn-link" style="margin-top:6px" (click)="agregarNivel(lado.rol)">
                    <cmx-icon name="plus" [size]="14" /> Agregar rango
                  </button>
                }
                @if (lado.rol === 'SUPERVISOR' && ejemploSupervisor()) {
                  <p class="cmx-erow-ej">{{ niveles(lado.rol).length > 1 ? 'Cobra solo el nivel más alto. ' : '' }}{{ ejemploSupervisor() }}</p>
                }
                @if (lado.rol === 'ASESOR' && conLogros()) {
                  <div class="cmx-pagomodo" role="radiogroup" aria-labelledby="cmx-acu-t" style="margin-top:12px">
                    <span id="cmx-acu-t" class="cmx-field-l">Si pasa varios niveles, ¿cuánto cobra?</span>
                    <label class="cmx-opt" for="cmx-acu-no">
                      <input type="radio" name="cmx-acumula" id="cmx-acu-no" [checked]="!escalaAcumulativa()" [disabled]="soloLectura()"
                             (change)="escalaAcumulativa.set(false)" />
                      <span><b>Nivel alcanzado</b><span>Solo el nivel más alto.</span>@if (ejemploEscala().nivel) { <span class="cmx-opt-ej">•{{ ejemploEscala().nivel }}</span> }</span>
                    </label>
                    <label class="cmx-opt" for="cmx-acu-si">
                      <input type="radio" name="cmx-acumula" id="cmx-acu-si" [checked]="escalaAcumulativa()" [disabled]="soloLectura()"
                             (change)="escalaAcumulativa.set(true)" />
                      <span><b>Por logros</b><span>La suma de todos los niveles que pasó.</span>@if (ejemploEscala().logros) { <span class="cmx-opt-ej">•{{ ejemploEscala().logros }}</span> }</span>
                    </label>
                  </div>
                }
              </div>
            }
            </div>
          </div>
        </section>

        <!-- Metas de cantidad (TR3: solo cuando se mide contención) -->
        @if (conLogros()) {
        <section class="cmx-card cmx-enter" style="--i:5">
          <div class="cmx-card-h">Metas de cantidad del asesor<em>Opcional · pago extra por cantidad</em></div>
          <div class="cmx-card-b">
            <ul class="cmx-guia">
              <li>Llega a la cantidad → cobra el monto. No llega → S/ 0.</li>
              <li>Ej.: 150 por día × {{ vista().diasHabiles }} días hábiles = {{ 150 * vista().diasHabiles | appNumber:'1.0-0' }} gestiones.</li>
            </ul>
            <div class="cmx-mcrow is-hd" aria-hidden="true"><span>Meta</span><span>Por día</span><span>× Días</span><span>= Debe llegar a</span><span>Paga</span></div>
            @for (m of metas(); track m.tipo; let i = $index) {
              @let t = tipoMeta(m.tipo);
              <div class="cmx-mcrow" [class.is-off]="!m.activa">
                <label [for]="'cmx-mc-' + m.tipo">
                  <input type="checkbox" [id]="'cmx-mc-' + m.tipo" [checked]="m.activa" [disabled]="soloLectura()" (change)="alternarMeta(i)" />
                  <span><b>{{ nombreMeta(t.nombre) }}</b><span>{{ t.descripcion }}</span></span>
                </label>
                @if (m.tipo === 'META') {
                  <span class="cmx-mc-fixed is-span3">Llegar al 100 % de su meta</span>
                } @else {
                  <span class="cmx-money">
                    <input type="number" min="0" step="1" [value]="m.cantidadDia" [disabled]="soloLectura() || !m.activa" placeholder="Por día"
                           [attr.aria-label]="t.nombre + ' por día'" (input)="cambiarMeta(i, 'cantidadDia', $any($event.target).value)" />
                    <span class="is-suffix">/ día</span>
                  </span>
                  <span class="cmx-mc-dnum">{{ vista().diasHabiles }}</span>
                  <span class="cmx-mc-llegar">
                    @if (m.cantidadDia != null) { {{ m.cantidadDia * vista().diasHabiles | appNumber:'1.0-0' }} <small>{{ t.unidad }}</small> } @else { — }
                  </span>
                }
                <span class="cmx-money">
                  <span>S/</span>
                  <input type="number" min="0" step="10" [value]="m.monto" [disabled]="soloLectura() || !m.activa" placeholder="Monto"
                         [attr.aria-label]="'Monto de ' + t.nombre" (input)="cambiarMeta(i, 'monto', $any($event.target).value)" />
                </span>
              </div>
            }
          </div>
        </section>
        }
      </div>

      <!-- Resumen y acciones (sin cálculo: los montos salen al recalcular) -->
      <div class="cmx-cfg-side">
        <div class="cmx-prev cmx-enter" style="--i:2">
          <div class="cmx-prev-t">{{ soloLectura() ? 'Configuración del mes (cerrado)' : 'Resumen' }}</div>
          <div class="cmx-prev-r"><span>Qué se mide</span><b class="is-txt">{{ tipoMetrica() ? metricaInfo[tipoMetrica()!].etiqueta : '—' }}</b></div>
          @if (grupo(); as g) { <div class="cmx-prev-r"><span>Cartera</span><b class="is-txt">{{ grupoInfo[g] }}</b></div> }
          <div class="cmx-prev-r"><span>Asesores</span><b>{{ asesores().size }}@if (conMetaPropiaOIngreso()) { <small class="is-txt"> ({{ conMetaPropiaOIngreso() }} con meta propia o parte del mes)</small> }</b></div>
          <div class="cmx-prev-r"><span>Supervisor</span><b class="is-txt">{{ nombreSupervisor() }}</b></div>
          <div class="cmx-prev-r"><span>Meta del mes</span><b>S/ {{ metaDelMes() ?? 0 | appNumber:'1.2-2' }}</b></div>
          <div class="cmx-prev-r"><span>Niveles del asesor</span><b>{{ nivelesAsesor().length }}</b></div>
          <div class="cmx-prev-r"><span>Niveles del supervisor</span><b>{{ nivelesSupervisor().length }}</b></div>
          @if (conLogros()) {
            <div class="cmx-prev-r"><span>Escala del asesor</span><b class="is-txt">{{ escalaAcumulativa() ? 'Por logros' : 'Nivel alcanzado' }}</b></div>
            <div class="cmx-prev-r"><span>Metas de cantidad</span><b>{{ metasActivas() }}</b></div>
          }
        </div>

        @if (faltantes().length) {
          <div class="cmx-warnbox">
            <b>Antes de guardar:</b>
            <ul style="margin:4px 0 0;padding-left:18px">@for (f of faltantes(); track f) { <li>{{ f }}</li> }</ul>
          </div>
        }

        @if (!soloLectura()) {
          <div class="cmx-cfg-actions">
            <button type="button" class="cmx-btn cmx-btn-sec" [disabled]="guardando() || !sucio()" (click)="descartar()">Descartar</button>
            <button type="button" class="cmx-btn cmx-btn-act" [disabled]="guardando() || faltantes().length > 0 || !sucio()" (click)="guardar()">
              <cmx-icon name="check" [size]="15" /> {{ guardando() ? 'Guardando…' : esNuevo() ? 'Configurar ' + codigo() : 'Guardar configuración' }}
            </button>
          </div>
        }
      </div>
    </div>
  `
})
export class ConfiguracionTabComponent {
  private readonly service = inject(ComisionesService);
  private readonly toast = inject(ToastService);

  readonly vista = input.required<VistaPeriodo>();
  readonly soloLectura = input(false);

  readonly guardado = output<ReportePeriodo>();

  readonly metricaInfo = METRICA_INFO;
  readonly grupoInfo = GRUPO_INFO;
  readonly diaMes = diaMes;
  /** Contención solo donde se puede calcular: la tabla del tramo trae la fecha de contención (si no, el recálculo falla) */
  readonly metricas = computed<TipoMetrica[]>(() => admiteContencion(this.vista()) ? ['RECAUDO', 'CONTENCION'] : ['RECAUDO']);
  readonly lados: { rol: RolComision; titulo: string }[] = [
    { rol: 'ASESOR', titulo: 'Asesor · % de su meta' },
    { rol: 'SUPERVISOR', titulo: 'Supervisor · % de la meta del equipo' }
  ];

  // Borrador
  /** null = todavía no se eligió (mes nuevo sin copiar) */
  readonly tipoMetrica = signal<TipoMetrica | null>(null);
  /** idUsuario → meta propia (null = divide la meta del mes) */
  readonly asesores = signal<Map<number, number | null>>(new Map());
  /** idUsuario → sus fechas en la cartera, solo de quien no está todo el mes (salen de Personal o de «Cambiar fechas») */
  readonly fechas = signal<Map<number, FechasCartera>>(new Map());
  /** Asesor con las fechas abiertas para corregir */
  readonly editandoFechas = signal<number | null>(null);
  readonly idSupervisor = signal<number | null>(null);
  /** En Tramo Propio, la meta de la cartera escrita a mano */
  readonly metaAjustada = signal<number | null>(null);
  /** Entre cuánto se divide la meta, escrito o guardado; null = todavía no se tocó y sigue a los asesores marcados */
  readonly divisorEscrito = signal<number | null>(null);
  readonly nivelesAsesor = signal<Nivel[]>([]);
  /** Ejemplo de «Nivel alcanzado» y «Por logros» con los niveles que el usuario escribió */
  readonly ejemploEscala = computed(() => {
    const n = this.guardados('ASESOR');
    if (n.length < 2) {
      return { nivel: '', logros: '' };
    }
    const pct = n.length > 2 ? Math.floor((n[1][0] + n[2][0]) / 2) : n[1][0] + 5;
    const llega = n.filter(x => x[0] <= pct);
    const total = llega.reduce((s, x) => s + x[1], 0);
    const soles = (v: number) => v.toLocaleString('es-PE');
    return {
      nivel: ` Ej.: con ${pct} % cobra S/ ${soles(llega[llega.length - 1][1])}.`,
      logros: ` Ej.: con ${pct} % cobra ${llega.map(x => soles(x[1])).join(' + ')} = S/ ${soles(total)}.`
    };
  });
  readonly nivelesSupervisor = signal<Nivel[]>([]);
  /** Ejemplo del supervisor con sus niveles: cobra el nivel más alto al que llega */
  readonly ejemploSupervisor = computed(() => {
    const n = this.guardados('SUPERVISOR');
    if (!n.length) {
      return '';
    }
    if (n.length === 1) {
      // Un solo rango: monto fijo desde ese % (desde 0 %, con cualquier avance)
      const monto = n[0][1].toLocaleString('es-PE');
      return n[0][0] > 0 ? `Cobra S/ ${monto} si el equipo llega al ${n[0][0]} %; si no, nada.` : `Cobra S/ ${monto} con cualquier avance del equipo.`;
    }
    const pct = Math.floor((n[n.length - 2][0] + n[n.length - 1][0]) / 2);
    const llega = n.filter(x => x[0] <= pct);
    return `Ej.: si el equipo llega al ${pct} %, cobra S/ ${llega[llega.length - 1][1].toLocaleString('es-PE')}.`;
  });
  readonly escalaAcumulativa = signal(false);
  readonly metas = signal<MetaEditable[]>(metasParaEditar([]));
  /** Bonos traídos con "Copiar configuración"; null = no se tocan los del período */
  readonly bonosCopiados = signal<BonoPeriodo[] | null>(null);
  readonly copiadoDe = signal<string | null>(null);
  /** Firma del borrador al cargarlo: para saber si hay cambios sin guardar */
  private readonly inicialFirma = signal('');

  // Catálogos
  readonly candidatos = signal<CandidatoAsesor[]>([]);
  readonly supervisores = signal<SupervisorCashi[]>([]);
  readonly cargandoCandidatos = signal(false);

  readonly guardando = signal(false);
  readonly copiando = signal(false);

  readonly codigo = computed(() => codigoPeriodo(this.vista().anio, this.vista().mes));
  readonly codigoAnterior = computed(() => {
    const v = this.vista();
    return v.mes === 1 ? codigoPeriodo(v.anio - 1, 12) : codigoPeriodo(v.anio, v.mes - 1);
  });
  readonly esNuevo = computed(() => !this.vista().reporte);
  /** Cartera de Tramo Propio; null en las demás subcarteras */
  readonly grupo = computed(() => this.vista().grupo !== 'GENERAL' ? this.vista().grupo : null);
  readonly metaDelMes = computed(() => this.grupo() ? this.metaAjustada() : this.metaAjustada() ?? this.vista().metaInterna);
  /** Candidatos que se pueden elegir */
  readonly disponibles = computed(() => this.candidatos().length);
  /** Entre cuánto se divide la meta del mes; sin escribirlo, los asesores marcados (sin los que no están todo el mes) */
  readonly divisor = computed(() => this.divisorEscrito()
    ?? Math.max([...this.asesores().keys()].filter(id => !this.fechas().has(id)).length, 1));
  readonly metaPorAsesor = computed(() => this.divisor() > 0 ? (this.metaDelMes() ?? 0) / this.divisor() : 0);
  /** Todos los asesores marcados tienen meta propia: la división de la meta del mes no se usa */
  readonly todosConMetaPropia = computed(() => this.asesores().size > 0 && [...this.asesores().values()].every(m => m != null));
  readonly conMetaPropiaOIngreso = computed(() =>
    [...this.asesores().entries()].filter(([id, m]) => m != null || this.fechas().has(id)).length);
  readonly primerDia = computed(() => `${this.vista().anio}-${String(this.vista().mes).padStart(2, '0')}-01`);
  readonly ultimoDia = computed(() => {
    const { anio, mes } = this.vista();
    return `${anio}-${String(mes).padStart(2, '0')}-${new Date(anio, mes, 0).getDate()}`;
  });
  readonly nombreSupervisor = computed(() => {
    const id = this.idSupervisor();
    return id == null ? 'Sin supervisor' : this.supervisores().find(s => s.idUsuario === id)?.nombre || 'Usuario ' + id;
  });
  readonly metasActivas = computed(() => this.metas().filter(m => m.activa).length);

  readonly gruposSupervisores = computed(() => {
    const grupos = new Map<string, SupervisorCashi[]>();
    for (const s of this.supervisores()) {
      grupos.set(s.nombreRol, [...(grupos.get(s.nombreRol) ?? []), s]);
    }
    return [...grupos.entries()].map(([rol, usuarios]) => ({ rol, usuarios }));
  });

  readonly configuracion = computed<ConfiguracionPeriodo | null>(() => {
    const tipoMetrica = this.tipoMetrica();
    if (tipoMetrica == null) {
      return null;
    }
    const v = this.vista();
    return {
      idSubcartera: v.idSubcartera,
      anio: v.anio,
      mes: v.mes,
      grupo: v.grupo,
      tipoMetrica,
      asesores: [...this.asesores().entries()].map(([idUsuario, metaManual]) => ({
        idUsuario,
        metaManual,
        fechaIngreso: this.fechas().get(idUsuario)?.desde ?? null,
        fechaHasta: this.fechas().get(idUsuario)?.hasta ?? null
      })),
      idSupervisor: this.idSupervisor(),
      metaAjustada: this.metaAjustada(),
      divisorMeta: this.divisor(),
      escalas: [
        ...this.aEscala('ASESOR'),
        ...this.aEscala('SUPERVISOR')
      ],
      // Logros y metas de cantidad solo cuando se mide contención (TR3)
      escalaAcumulativa: tipoMetrica === 'CONTENCION' && this.escalaAcumulativa(),
      metasCantidad: this.metas()
        .filter(m => tipoMetrica === 'CONTENCION' && m.activa && m.monto != null)
        .map<MetaCantidad>(m => ({ tipo: m.tipo, cantidadDia: m.tipo === 'META' ? null : m.cantidadDia, monto: m.monto! })),
      bonos: this.bonosCopiados()
    };
  });

  readonly sucio = computed(() => this.firma(this.configuracion()) !== this.inicialFirma());

  readonly faltantes = computed(() => {
    const f: string[] = [];
    if (this.tipoMetrica() == null) {
      f.push('Elige qué se mide.');
    }
    if (!this.asesores().size) {
      f.push('Marca al menos un asesor.');
    }
    if ([...this.asesores().values()].some(m => m != null && !(m > 0))) {
      f.push('Cada meta propia debe ser mayor a 0.');
    }
    const divisor = this.divisor();
    if (!(divisor > 0) || divisor > 9999.99 || Math.abs(divisor * 100 - Math.round(divisor * 100)) > 1e-6) {
      f.push('Escribe entre cuántos se divide la meta (un número mayor a 0).');
    }
    if (!this.nivelesAsesor().length) {
      f.push('Agrega un nivel a la escala del asesor.');
    }
    for (const [lado, lista] of [['asesor', this.nivelesAsesor()], ['supervisor', this.nivelesSupervisor()]] as const) {
      lista.forEach((n, i) => {
        const falta = [n.desde == null || n.desde < 0 ? 'el %' : '', n.monto == null || n.monto < 0 ? 'el monto' : ''].filter(Boolean);
        if (falta.length) {
          f.push(`Escala del ${lado}, nivel ${i + 1}: escribe ${falta.join(' y ')}.`);
        }
      });
    }
    for (const [rol, lado] of [['ASESOR', 'asesor'], ['SUPERVISOR', 'supervisor']] as const) {
      this.niveles(rol).forEach((n, i) => {
        if (this.hastaInvalido(rol, i)) {
          f.push(`Escala del ${lado}, rango ${i + 1}: el «Hasta» debe ser mayor que ${n.desde} %.`);
        }
      });
    }
    if (this.repetidos()) {
      f.push('Hay dos niveles con el mismo %: cambia o quita uno.');
    }
    const grupo = this.grupo();
    if (grupo && !((this.metaAjustada() ?? 0) > 0)) {
      f.push(`Escribe la meta del mes de ${GRUPO_INFO[grupo]}.`);
    } else if (this.metaDelMes() == null) {
      f.push('Falta la meta del mes: regístrala en Reportes › Producción (meta interna).');
    }
    if (this.conLogros() && this.metas().some(m => m.activa && (!(m.monto! > 0) || (m.tipo !== 'META' && !(m.cantidadDia! > 0))))) {
      f.push('Completa la cantidad por día y el monto de cada meta de cantidad marcada.');
    }
    return f;
  });

  constructor() {
    this.service.listarSupervisores().subscribe({
      next: s => this.supervisores.set(s),
      error: e => this.toast.error(mensajeError(e, 'No se pudieron cargar los supervisores.'))
    });

    // Cada vista (otra subcartera, otro mes, o el período recién guardado) reinicia el borrador
    effect(() => {
      const v = this.vista();
      untracked(() => this.cargarBorrador(v));
    });
  }

  /** Logros y metas de cantidad son de TR3, la única que se mide por contención */
  readonly conLogros = computed(() => this.tipoMetrica() === 'CONTENCION');

  readonly etiquetaMetrica = computed(() => {
    const t = this.tipoMetrica();
    return t ? METRICA_INFO[t].etiqueta.toLowerCase() : 'la métrica';
  });

  tipoMeta(tipo: TipoMetaCantidad) {
    return TIPOS_META.find(t => t.tipo === tipo)!;
  }

  nombreMeta(nombre: string): string {
    return nombre.replace('%MET%', this.etiquetaMetrica());
  }

  alternarMeta(i: number): void {
    this.metas.update(l => l.map((m, j) => j === i ? { ...m, activa: !m.activa } : m));
  }

  cambiarMeta(i: number, campo: 'cantidadDia' | 'monto', valor: string): void {
    const n = valor === '' ? null : Number(valor);
    this.metas.update(l => l.map((m, j) => j === i ? { ...m, [campo]: n != null && Number.isFinite(n) ? n : null } : m));
  }

  niveles(rol: RolComision): Nivel[] {
    return rol === 'ASESOR' ? this.nivelesAsesor() : this.nivelesSupervisor();
  }

  /** Días hábiles en la cartera entre sus fechas (inclusive) */
  diasDe(f: FechasCartera): number {
    const v = this.vista();
    return diasHabilesEntre(v.anio, v.mes, f.desde ? Number(f.desde.slice(8, 10)) : 1,
      f.hasta ? Number(f.hasta.slice(8, 10)) : null, v.feriados);
  }

  /** Meta de quien no está todo el mes: meta del mes ÷ divisor × sus días ÷ días hábiles del mes */
  metaParcial(f: FechasCartera): number {
    const diasMes = this.vista().diasHabiles;
    return diasMes ? this.metaPorAsesor() * this.diasDe(f) / diasMes : 0;
  }

  /** «Del 02/11 al 13/11» */
  textoFechas(f: FechasCartera): string {
    if (!f.desde && !f.hasta) {
      return 'Todo el mes';
    }
    return `Del ${diaMes(f.desde ?? this.primerDia())} al ${diaMes(f.hasta ?? this.ultimoDia())}`;
  }

  /** Las fechas de Personal, sin los extremos del mes (null = todo el mes) */
  private fechasDePersonal(u: CandidatoAsesor): FechasCartera | null {
    return u.fechaDesde || u.fechaHasta ? { desde: u.fechaDesde, hasta: u.fechaHasta } : null;
  }

  /** Las fechas del asesor marcado no son las que dice Personal */
  difiereDePersonal(u: CandidatoAsesor): boolean {
    const actual = this.fechas().get(u.idUsuario) ?? null;
    const personal = this.fechasDePersonal(u);
    return (actual?.desde ?? null) !== (personal?.desde ?? null) || (actual?.hasta ?? null) !== (personal?.hasta ?? null);
  }

  usarFechasDePersonal(u: CandidatoAsesor): void {
    this.ponerFechas(u.idUsuario, this.fechasDePersonal(u));
  }

  alternarEdicionFechas(idUsuario: number): void {
    this.editandoFechas.set(this.editandoFechas() === idUsuario ? null : idUsuario);
  }

  /** Corrige una fecha; el día 1 y el fin de mes se guardan como «sin fecha» (todo el mes) */
  cambiarFecha(idUsuario: number, campo: 'desde' | 'hasta', valor: string): void {
    const actual = this.fechas().get(idUsuario) ?? { desde: null, hasta: null };
    const limpio = !valor || (campo === 'desde' && valor <= this.primerDia()) || (campo === 'hasta' && valor >= this.ultimoDia())
      ? null : valor;
    const nuevas = { ...actual, [campo]: limpio };
    if (nuevas.desde && nuevas.hasta && nuevas.hasta < nuevas.desde) {
      this.toast.warning('La fecha final no puede ser antes de la inicial.');
      return;
    }
    if (this.diasDe(nuevas) <= 0) {
      this.toast.warning('Entre esas fechas no hay días hábiles.');
      return;
    }
    this.ponerFechas(idUsuario, nuevas.desde || nuevas.hasta ? nuevas : null);
  }

  private ponerFechas(idUsuario: number, f: FechasCartera | null): void {
    this.fechas.update(m => {
      const n = new Map(m);
      if (f) {
        n.set(idUsuario, f);
      } else {
        n.delete(idUsuario);
      }
      return n;
    });
  }

  // ==================== EDICIÓN ====================

  cambiarDivisor(valor: string): void {
    const n = Number(valor);
    this.divisorEscrito.set(valor !== '' && Number.isFinite(n) ? n : 0);
  }

  cambiarMetaGrupo(valor: string): void {
    const n = valor === '' ? null : Number(valor);
    this.metaAjustada.set(n != null && Number.isFinite(n) ? n : null);
  }

  alternarAsesor(idUsuario: number): void {
    this.asesores.update(m => {
      const n = new Map(m);
      if (n.has(idUsuario)) {
        n.delete(idUsuario);
        this.ponerFechas(idUsuario, null);
      } else {
        n.set(idUsuario, null);
        // Sus fechas en la cartera salen de Personal
        const u = this.candidatos().find(c => c.idUsuario === idUsuario);
        this.ponerFechas(idUsuario, u ? this.fechasDePersonal(u) : null);
      }
      return n;
    });
  }

  marcarTodos(): void {
    const nuevos = this.candidatos().filter(u => !this.asesores().has(u.idUsuario));
    this.asesores.update(m => {
      const n = new Map(m);
      nuevos.forEach(u => n.set(u.idUsuario, null));
      return n;
    });
    nuevos.forEach(u => this.ponerFechas(u.idUsuario, this.fechasDePersonal(u)));
  }

  ponerMetaPropia(idUsuario: number): void {
    this.asesores.update(m => new Map(m).set(idUsuario, Math.round(this.metaPorAsesor())));
  }

  cambiarMetaPropia(idUsuario: number, valor: string): void {
    const n = valor === '' ? 0 : Number(valor);
    this.asesores.update(m => new Map(m).set(idUsuario, Number.isFinite(n) ? n : 0));
  }

  quitarMetaPropia(idUsuario: number): void {
    this.asesores.update(m => new Map(m).set(idUsuario, null));
  }

  cambiarSupervisor(valor: string): void {
    this.idSupervisor.set(valor ? Number(valor) : null);
  }

  cambiarNivel(rol: RolComision, clave: number, campo: 'desde' | 'monto', valor: string): void {
    const n = valor === '' ? null : Number(valor);
    this.lista(rol).update(l => l.map(x => x.clave === clave ? { ...x, [campo]: n != null && Number.isFinite(n) ? n : null } : x));
  }

  /** El «Hasta» del rango i no es mayor que su «De» (cada rango tiene que empezar después del anterior) */
  hastaInvalido(rol: RolComision, i: number): boolean {
    const l = this.niveles(rol);
    const de = l[i]?.desde;
    const hasta = l[i + 1]?.desde;
    return de != null && hasta != null && hasta <= de;
  }

  /** Signo del «Hasta» del último rango, para el rango que se cree debajo */
  private readonly signoNuevo = signal<Record<string, boolean>>({ ASESOR: true, SUPERVISOR: true });

  /** ≤ (incluye su «Hasta») o < en el rango i: lo guarda el rango siguiente como «más de» */
  incluyeHasta(rol: RolComision, i: number): boolean {
    const sig = this.niveles(rol)[i + 1];
    return sig ? sig.masDe : this.signoNuevo()[rol] !== false;
  }

  cambiarSignoHasta(rol: RolComision, i: number): void {
    const sig = this.niveles(rol)[i + 1];
    if (sig) {
      this.lista(rol).update(l => l.map(x => x.clave === sig.clave ? { ...x, masDe: !x.masDe } : x));
    } else {
      this.signoNuevo.update(s => ({ ...s, [rol]: !this.incluyeHasta(rol, i) }));
    }
  }

  /**
   * «Hasta» del rango i: es el «De» del siguiente. En el último rango, escribirlo crea el rango de abajo; borrar el
   * «Hasta» del penúltimo quita el último si todavía no tiene monto (vuelve a «sin tope»).
   */
  cambiarHasta(rol: RolComision, i: number, valor: string): void {
    const n = valor === '' ? null : Number(valor);
    const num = n != null && Number.isFinite(n) ? n : null;
    this.lista(rol).update(l => {
      const sig = l[i + 1];
      if (!sig) {
        return num == null ? l : [...l, { clave: ++secuencia, desde: num, masDe: this.signoNuevo()[rol] !== false, monto: null }];
      }
      if (num == null && i + 1 === l.length - 1 && sig.monto == null) {
        return l.slice(0, -1);
      }
      return l.map(x => x.clave === sig.clave ? { ...x, desde: num } : x);
    });
  }

  /** «De» de un rango que no es el primero: donde terminó el anterior */
  deTexto(n: Nivel): string {
    if (n.desde == null) {
      return '…';
    }
    return n.masDe ? `> ${n.desde} %` : `≥ ${n.desde} %`;
  }

  /** [% guardado, monto] de la escala, en orden */
  private guardados(rol: RolComision): (readonly [number, number])[] {
    return this.niveles(rol)
      .map((x, i) => [desdeGuardado(x, i), x.monto] as const)
      .filter((x): x is readonly [number, number] => x[0] != null && x[1] != null)
      .map(x => [Number(x[0]), Number(x[1])] as const)
      .sort((a, b) => a[0] - b[0]);
  }

  agregarNivel(rol: RolComision): void {
    this.lista(rol).update(l => {
      if (!l.length) {
        // El primer rango empieza en 0 %; se escribe cuánto cobra
        return [{ clave: ++secuencia, desde: 0, masDe: false, monto: null }];
      }
      // Sugiere el «Hasta» del último (+10 %) y crea el rango siguiente; falta escribir cuánto cobra
      const tope = l.reduce((m, x) => Math.max(m, x.desde ?? 0), 0);
      return [...l, { clave: ++secuencia, desde: tope + 10, masDe: this.signoNuevo()[rol] !== false, monto: null }];
    });
  }

  quitarNivel(rol: RolComision, clave: number): void {
    this.lista(rol).update(l => l.filter(x => x.clave !== clave));
  }

  copiarAnterior(): void {
    const v = this.vista();
    const anio = v.mes === 1 ? v.anio - 1 : v.anio;
    const mes = v.mes === 1 ? 12 : v.mes - 1;
    this.copiando.set(true);
    this.service.obtenerVista(v.idSubcartera, anio, mes, v.grupo).subscribe({
      next: anterior => {
        this.copiando.set(false);
        const p = anterior.reporte?.periodo;
        if (!p) {
          this.toast.warning(`${codigoPeriodo(anio, mes)} no tiene configuración para copiar.`);
          return;
        }
        this.tipoMetrica.set(this.metricaValida(p.tipoMetrica));
        this.cargarEscalas(p.escalas);
        this.escalaAcumulativa.set(!!p.escalaAcumulativa);
        this.metas.set(metasParaEditar(p.metasCantidad));
        this.divisorEscrito.set(p.divisorMeta ?? null);
        // Bono SIP por persona: los % son de las personas del mes anterior; se copia por grupo para no dejar a nadie fuera
        const sipPorPersona = (p.bonos ?? []).some(b => b.tipo === 'SIP' && b.reparto === 'PERSONA');
        this.bonosCopiados.set((p.bonos ?? []).map(b => b.tipo === 'SIP' && b.reparto === 'PERSONA'
          ? { ...b, id: null, reparto: 'GRUPO', porcentajeAsesores: 60, porcentajeSupervisor: 40, porcentajes: [], excluidos: [] }
          : { ...b, id: null }));
        if (sipPorPersona) {
          this.toast.info('El Bono SIP se copió con el reparto 60 % asesores / 40 % supervisor. Si va por persona, cámbialo en Bonos.');
        }
        this.copiadoDe.set(codigoPeriodo(anio, mes));
      },
      error: e => {
        this.copiando.set(false);
        this.toast.error(mensajeError(e, 'No se pudo copiar la configuración.'));
      }
    });
  }

  descartar(): void {
    this.cargarBorrador(this.vista());
  }

  guardar(): void {
    const config = this.configuracion();
    if (!config || this.faltantes().length) {
      return;
    }
    this.guardando.set(true);
    this.service.guardarConfiguracion(config).subscribe({
      next: reporte => {
        this.guardando.set(false);
        const aviso = reporte.advertencias?.find(a => a.startsWith('No se pudo calcular'));
        if (aviso) {
          this.toast.warning(aviso);
        } else {
          this.toast.success(this.esNuevo() ? `${this.codigo()} configurado` : 'Guardado');
        }
        this.guardado.emit(reporte);
      },
      error: e => {
        this.guardando.set(false);
        this.toast.error(mensajeError(e, 'No se pudo guardar la configuración.'));
      }
    });
  }

  // ==================== INTERNOS ====================

  /** La métrica guardada o copiada, si la subcartera la admite; con una sola posible, esa */
  private metricaValida(m: TipoMetrica | null): TipoMetrica | null {
    const posibles = this.metricas();
    return m != null && posibles.includes(m) ? m : posibles.length === 1 ? posibles[0] : null;
  }

  private cargarBorrador(v: VistaPeriodo): void {
    const p = v.reporte?.periodo ?? null;
    const participantes = v.reporte?.participantes ?? [];

    this.copiadoDe.set(null);
    // Mes nuevo: sin métrica elegida; la trae "Copiar configuración" o la elige quien configura
    this.tipoMetrica.set(this.metricaValida(p?.tipoMetrica ?? null));
    this.asesores.set(new Map(participantes.filter(x => x.rol === 'ASESOR').map(x => [x.idUsuario, x.metaManual])));
    this.fechas.set(new Map(participantes
      .filter(x => x.rol === 'ASESOR' && (x.fechaIngreso || x.fechaHasta))
      .map(x => [x.idUsuario, { desde: x.fechaIngreso?.slice(0, 10) ?? null, hasta: x.fechaHasta?.slice(0, 10) ?? null }])));
    this.editandoFechas.set(null);
    this.idSupervisor.set(participantes.find(x => x.rol === 'SUPERVISOR')?.idUsuario ?? null);
    this.metaAjustada.set(p?.metaAjustada ?? null);
    this.divisorEscrito.set(p?.divisorMeta ?? null);
    this.cargarEscalas(p?.escalas ?? []);
    this.escalaAcumulativa.set(!!p?.escalaAcumulativa);
    this.metas.set(metasParaEditar(p?.metasCantidad));
    this.bonosCopiados.set(null);
    this.inicialFirma.set(this.firma(this.configuracion()));

    this.cargarCandidatos(v);
  }

  /** El personal con la subcartera en el mes (el backend agrega a quien ya participa aunque hoy no esté) */
  private cargarCandidatos(v: VistaPeriodo): void {
    this.cargandoCandidatos.set(true);
    this.candidatos.set([]);
    this.service.listarAsesores(v.idSubcartera, v.anio, v.mes, v.grupo).subscribe({
      next: candidatos => {
        if (v === this.vista()) {
          this.candidatos.set(candidatos);
        }
        this.cargandoCandidatos.set(false);
      },
      error: e => {
        this.cargandoCandidatos.set(false);
        this.toast.error(mensajeError(e, 'No se pudo cargar el personal de la subcartera.'));
      }
    });
  }

  private lista(rol: RolComision) {
    return rol === 'ASESOR' ? this.nivelesAsesor : this.nivelesSupervisor;
  }

  private cargarEscalas(escalas: EscalaComision[]): void {
    for (const rol of ['ASESOR', 'SUPERVISOR'] as RolComision[]) {
      const lista = escalas.filter(e => e.rol === rol).sort((a, b) => a.porcentajeDesde - b.porcentajeDesde);
      // Un rango que empieza en .x1 (50.01) es «más de 50»: el anterior incluye el 50
      (rol === 'ASESOR' ? this.nivelesAsesor : this.nivelesSupervisor).set(lista.map((e, i) => {
        const centesimos = Math.round(e.porcentajeDesde * 100);
        const masDe = i > 0 && centesimos % 10 === 1;
        return { clave: ++secuencia, desde: masDe ? (centesimos - 1) / 100 : e.porcentajeDesde, masDe, monto: e.montoComision };
      }));
    }
  }

  private aEscala(rol: RolComision): EscalaComision[] {
    return this.guardados(rol).map(([porcentajeDesde, montoComision]) => ({ rol, porcentajeDesde, montoComision }));
  }

  private repetidos(): boolean {
    return (['ASESOR', 'SUPERVISOR'] as RolComision[]).some(rol => {
      const desdes = this.guardados(rol).map(x => x[0]);
      return new Set(desdes).size !== desdes.length;
    });
  }

  private firma(config: ConfiguracionPeriodo | null): string {
    if (!config) {
      return '';
    }
    return JSON.stringify({ ...config, asesores: [...config.asesores].sort((a, b) => a.idUsuario - b.idUsuario) });
  }
}
