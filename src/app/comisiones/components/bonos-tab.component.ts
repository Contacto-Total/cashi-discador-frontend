import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { ToastService } from '@/shared/services/toast.service';
import { ComisionesService } from '../services/comisiones.service';
import { BonoPeriodo, NivelBono, ReportePeriodo, TipoBono } from '../models/comision.model';
import {
  DESCRIPCION_BONO, FORMAS_PAGO, METRICA_INFO, MINIMO_SIP, ORIGENES_LTD, PRESETS_BONO, PresetBono, TIPOS_BONO, bonoDePreset, codigoPeriodo, formaPagoBono,
  bonosDeCartera, mensajeError, modoPagoBono, nombreBono, nombreOferta
} from '../comisiones.util';
import { CmxIconComponent } from './cmx-icon.component';
import { SipBonoComponent } from './sip-bono.component';

/**
 * Bonos del período: solo configuración. Lo que cobra cada uno sale en Resultados (columna Bonos)
 * y en su Sustento. Cada bono de asesor tiene su lista de quién lo recibe (los nuevos entran por
 * defecto); el de supervisor va al supervisor del período.
 */
@Component({
  selector: 'cmx-bonos-tab',
  standalone: true,
  imports: [CmxIconComponent, SipBonoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `

    <section class="cmx-card cmx-enter" style="--i:1">
      <div class="cmx-card-h">
        Bonos de {{ codigo() }}<em>Solo para este mes. Al guardar, se recalcula solo</em>
      </div>
      <div class="cmx-card-b">
        @for (b of borrador(); track $index; let i = $index) {
          @let abierta = abierto() === i;
          @let conFalta = tieneFalta(b);
          <div class="cmx-bcard" [class.is-off]="!b.activo" [class.is-open]="abierta">
            <div class="cmx-bcard-h">
              <input type="checkbox" class="cmx-bon-chk" [checked]="b.activo" [disabled]="soloLectura()" (change)="cambiar(i, { activo: !b.activo })"
                     [attr.aria-label]="(b.activo ? 'Apagar ' : 'Activar ') + nombre(b)" [title]="b.activo ? 'Activo: desmarca para que no pague este mes' : 'Apagado: no paga este mes'" />
              <button type="button" class="cmx-btog" (click)="alternar(i)" [attr.aria-expanded]="abierta">
                <b>{{ tipos[b.tipo] }}</b>
                <span class="cmx-bdesc">{{ descripcion[b.tipo] }}</span>
                <span class="cmx-bres">{{ b.activo ? resumen(b) : 'Apagado · no paga este mes' }}</span>
                @if (conFalta) { <span class="cmx-tag cmx-tag-v">Falta completar</span> }
              </button>
              @if (b.tipo === 'SIP') {
                <span class="cmx-tag cmx-tag-b">Asesores y supervisor</span>
              } @else {
                <span class="cmx-tag" [class.cmx-tag-a]="b.aplica === 'ASESOR'" [class.cmx-tag-b]="b.aplica === 'SUPERVISOR'">
                  {{ b.aplica === 'ASESOR' ? 'Asesor' : 'Supervisor' }}
                </span>
              }
              <select class="cmx-bpay" [value]="formaPago(b)" [disabled]="soloLectura()" [attr.aria-label]="'Cómo se paga ' + nombre(b)"
                      (change)="cambiar(i, { formaPago: $any($event.target).value })">
                @for (f of formasPago; track f[0]) { <option [value]="f[0]" [selected]="f[0] === formaPago(b)">Se paga en {{ f[1] }}</option> }
              </select>
              @if (!soloLectura()) {
                <button type="button" class="cmx-bdel" (click)="quitar(i)" [attr.aria-label]="'Quitar ' + nombre(b)"><cmx-icon name="x" [size]="14" /></button>
              }
              <button type="button" class="cmx-bchev" (click)="alternar(i)" [attr.aria-label]="(abierta ? 'Cerrar ' : 'Editar ') + nombre(b)">
                {{ abierta ? 'Cerrar' : (soloLectura() ? 'Ver' : 'Editar') }} <span aria-hidden="true">▾</span>
              </button>
            </div>
            @if (abierta) {
            @if (!aplica(b.tipo)) {
              <div class="cmx-warnbox" style="margin:12px 16px 0">{{ carteraTexto() }} no lleva {{ tipos[b.tipo] }}: no pagará nada. Quítalo.</div>
            }
            @if (b.tipo === 'SIP') {
              <cmx-sip-bono [bono]="b" [periodo]="reporte().periodo" [participantes]="reporte().participantes" [soloLectura]="soloLectura()"
                            (cambio)="cambiar(i, $event)" (aviso)="avisar($event)" />
            } @else {
            <div class="cmx-bcard-b">
              <!-- Quién lo recibe -->
              @if (b.aplica === 'ASESOR') {
                <div>
                  <div class="cmx-bsub">Quién lo recibe · {{ recibenDe(b) }} de {{ asesores().length }} asesores</div>
                  <div class="cmx-borig">
                    @for (a of asesores(); track a.idUsuario) {
                      <label>
                        <input type="checkbox" [checked]="!b.excluidos.includes(a.idUsuario)" [disabled]="soloLectura()" (change)="alternarExcluido(i, a.idUsuario)" />
                        {{ a.nombre }}
                      </label>
                    } @empty {
                      <span class="cmx-muted-txt">Todavía no hay asesores en el periodo: márcalos en la pestaña Comisiones.</span>
                    }
                  </div>
                  <p class="cmx-pn">
                    Quien se agregue después también lo recibe. Desmarca a quien no le corresponda.
                    @if (b.porPuesto) { El 1° y el 2° puesto se deciden solo entre quienes lo reciben. }
                  </p>
                </div>
              } @else {
                <div>
                  <div class="cmx-bsub">Quién lo recibe</div>
                  <p class="cmx-pn" style="margin:0">
                    El supervisor del periodo: {{ supervisor() || 'todavía no hay (elígelo en la pestaña Comisiones)' }}. Para que no lo reciba, desmarca el bono.
                  </p>
                </div>
              }

              @if (b.tipo === 'LTD') {
                <div>
                  <div class="cmx-bsub">Qué ofertas LTD cuentan · una LTD cuenta en el mes en que el cliente paga su última cuota</div>
                  <div class="cmx-borig">
                    @for (o of origenesLtd; track o) {
                      <label>
                        <input type="checkbox" [checked]="b.origenes.includes(o)" [disabled]="soloLectura()" (change)="alternarOrigen(i, o)" />{{ oferta(o) }}
                      </label>
                    }
                  </div>
                  @if (b.aplica === 'SUPERVISOR') { <p class="cmx-pn">Se cuentan las LTD de todo el equipo.</p> }
                </div>
              }
              @if (b.tipo === 'PKM') {
                <p class="cmx-hint">
                  <span>Un cliente es PKM si, <b>sumando sus pagos del mes</b>, pagó toda su deuda vencida (el monto PKM que manda el banco en la cartera).
                  @if (b.aplica === 'SUPERVISOR') { Se cuentan los PKM de todo el equipo. }</span>
                </p>
              }
              @if (b.tipo === 'LTD' || b.tipo === 'PKM') {
                @let porCada = modoPago(b) === 'POR_CADA';
                <div>
                  <div class="cmx-bsub">Cómo paga</div>
                  <div class="cmx-grid2">
                    <label class="cmx-opt" [for]="'cmx-bm-c-' + i">
                      <input type="radio" [name]="'cmx-bmodo-' + i" [id]="'cmx-bm-c-' + i" [checked]="porCada" [disabled]="soloLectura()"
                             (change)="cambiar(i, { modoPago: 'POR_CADA' })" />
                      <span><b>Por cada {{ b.tipo }}</b><span>Cada {{ b.tipo }} se paga al monto del nivel al que llegó.</span></span>
                    </label>
                    <label class="cmx-opt" [for]="'cmx-bm-f-' + i">
                      <input type="radio" [name]="'cmx-bmodo-' + i" [id]="'cmx-bm-f-' + i" [checked]="!porCada" [disabled]="soloLectura()"
                             (change)="cambiar(i, { modoPago: 'FIJO' })" />
                      <span><b>Monto fijo</b><span>Cobra una sola vez el monto del nivel al que llegó.</span></span>
                    </label>
                  </div>
                </div>
                <p class="cmx-hint"><span>{{ ejemplo(b) }} Solo cuentan los casos marcados «Corresponde» en la pestaña Cruce LTD/PKM.</span></p>
              } @else {
                <p class="cmx-hint"><span>Los niveles van en <b>soles</b>, no en %. Paga solo el nivel más alto al que llega.</span></p>
                @if (b.aplica === 'ASESOR') {
                  <div>
                    <div class="cmx-bsub">¿Contra qué se mide?</div>
                    <div class="cmx-grid2">
                      <label class="cmx-opt" [for]="'cmx-bb-p-' + i">
                        <input type="radio" [name]="'cmx-bbase-' + i" [id]="'cmx-bb-p-' + i" [checked]="!b.baseTotal" [disabled]="soloLectura()"
                               (change)="cambiar(i, { baseTotal: false })" />
                        <span><b>Lo que logró cada uno</b><span>Cada asesor con lo suyo.</span></span>
                      </label>
                      <label class="cmx-opt" [for]="'cmx-bb-t-' + i">
                        <input type="radio" [name]="'cmx-bbase-' + i" [id]="'cmx-bb-t-' + i" [checked]="b.baseTotal" [disabled]="soloLectura()"
                               (change)="cambiar(i, { baseTotal: true })" />
                        <span><b>Lo que logró el equipo</b><span>Todos cobran si el equipo llega al nivel.</span></span>
                      </label>
                    </div>
                    <label class="cmx-bsw" [for]="'cmx-bpu-' + i">
                      <input type="checkbox" [id]="'cmx-bpu-' + i" [checked]="b.porPuesto" [disabled]="soloLectura()" (change)="cambiar(i, { porPuesto: !b.porPuesto })" />
                      Paga por puesto: solo el 1° y el 2° (por mayor {{ metrica() }})
                    </label>
                    @if (!b.baseTotal) {
                      <label class="cmx-bsw cmx-bsw-meta" [for]="'cmx-bms-' + i">
                        <input type="checkbox" [id]="'cmx-bms-' + i" [checked]="b.requiereMetaSubcartera" [disabled]="soloLectura()"
                               (change)="cambiar(i, { requiereMetaSubcartera: !b.requiereMetaSubcartera })" />
                        <span><b>Solo si el equipo llega al 100 % de la meta del mes</b><span>Si el equipo no llega, nadie cobra este bono.</span></span>
                      </label>
                      <!-- INC-010: % mínimo de la meta individual del asesor -->
                      @let minimo = b.porcentajeMetaIndividual ?? null;
                      <div class="cmx-bsw cmx-bsw-meta cmx-bsw-ind">
                        <input type="checkbox" [id]="'cmx-bmi-' + i" [checked]="minimo !== null" [disabled]="soloLectura()"
                               (change)="cambiar(i, { porcentajeMetaIndividual: minimo !== null ? null : MINIMO_INDIVIDUAL })" />
                        <span>
                          <b>
                            <label [for]="'cmx-bmi-' + i">Solo si el asesor llega al</label>
                            <span class="cmx-money is-short">
                              <input type="number" min="1" max="999" step="1" [value]="minimo ?? MINIMO_INDIVIDUAL"
                                     [disabled]="soloLectura() || minimo === null" aria-label="Porcentaje de su meta individual"
                                     (input)="cambiarMinimoIndividual(i, $any($event.target).value)" />
                              <span class="is-suffix">%</span>
                            </span>
                            <label [for]="'cmx-bmi-' + i">de su meta individual</label>
                          </b>
                          <span>Quien no llega a ese % no cobra este bono, aunque pase el nivel.</span>
                        </span>
                      </div>
                    }
                  </div>
                }
              }

              <!-- Niveles -->
              @let puestos = b.porPuesto && b.aplica === 'ASESOR' && b.tipo === 'SOBRE';
              <div>
                <div class="cmx-bsub">{{ b.tipo === 'SOBRE' ? 'Niveles: desde cuántos soles → cuánto paga' : 'Niveles: desde ' + (b.tipo === 'PKM' ? 'cuántos PKM' : 'cuántas LTD') + ' → cuánto paga' }}{{ puestos ? ' del 1° y del 2° puesto' : '' }}</div>
                @for (n of b.niveles; track $index; let j = $index) {
                  <div class="cmx-brow">
                    desde
                    <span class="cmx-money">
                      @if (b.tipo === 'SOBRE') { <span>S/</span> }
                      <input type="number" min="0" [step]="b.tipo === 'SOBRE' ? 1000 : 1" [value]="n.desde" [disabled]="soloLectura()"
                             [attr.aria-label]="'Nivel ' + (j + 1) + ': desde'" (input)="cambiarNivel(i, j, 'desde', $any($event.target).value)" />
                      @if (b.tipo !== 'SOBRE') { <span class="is-suffix">{{ b.tipo }}</span> }
                    </span>
                    → {{ puestos ? '1°' : '' }}
                    <span class="cmx-money">
                      <span>S/</span>
                      <input type="number" min="0" step="5" [value]="n.monto" [disabled]="soloLectura()"
                             [attr.aria-label]="'Nivel ' + (j + 1) + ': bono' + (b.tipo !== 'SOBRE' && modoPago(b) === 'POR_CADA' ? ' por cada ' + b.tipo : '')"
                             (input)="cambiarNivel(i, j, 'monto', $any($event.target).value)" />
                    </span>
                    @if (b.tipo !== 'SOBRE' && modoPago(b) === 'POR_CADA') { por cada {{ b.tipo }} }
                    @if (puestos) {
                      2°
                      <span class="cmx-money">
                        <span>S/</span>
                        <input type="number" min="0" step="5" [value]="n.montoSegundo" [disabled]="soloLectura()"
                               [attr.aria-label]="'Nivel ' + (j + 1) + ': bono del 2° puesto'" (input)="cambiarNivel(i, j, 'montoSegundo', $any($event.target).value)" />
                      </span>
                    }
                    @if (!soloLectura()) {
                      <button type="button" class="cmx-bdel" (click)="quitarNivel(i, j)" aria-label="Quitar nivel"><cmx-icon name="x" [size]="14" /></button>
                    }
                  </div>
                } @empty {
                  <div class="cmx-brow cmx-muted-txt">Sin niveles todavía.</div>
                }
                @if (!soloLectura()) {
                  <button type="button" class="cmx-btn cmx-btn-link" style="margin-top:6px" (click)="agregarNivel(i)">
                    <cmx-icon name="plus" [size]="14" /> Agregar nivel
                  </button>
                }
              </div>
            </div>
            }
            }
          </div>
        } @empty {
          @if (permitidos().length) {
            <p class="cmx-muted-txt">Este mes no tiene bonos. Elige uno abajo y pulsa «Agregar bono».</p>
          } @else {
            <p class="cmx-muted-txt">{{ carteraTexto() }} no lleva bonos en tarjeta de alimentos: solo cobra su comisión.</p>
          }
        }

        @if (!soloLectura()) {
          @if (disponibles().length) {
            <div class="cmx-baddrow">
              <select aria-label="Bono a agregar" (change)="nuevo.set($any($event.target).value)">
                @for (p of disponibles(); track p.clave) {
                  <option [value]="p.clave" [selected]="p.clave === nuevoElegido()">{{ p.etiqueta }}</option>
                }
              </select>
              <button type="button" class="cmx-btn cmx-btn-sec" (click)="agregar()"><cmx-icon name="plus" [size]="15" /> Agregar bono</button>
            </div>
          }
          @if (faltantes().length) {
            <div class="cmx-warnbox"><b>Antes de guardar:</b><ul>@for (f of faltantes(); track f) { <li>{{ f }}</li> }</ul></div>
          }
          <!-- Sin bonos posibles ni guardados no hay nada que guardar: los botones solo confundían -->
          @if (permitidos().length || borrador().length || sucio()) {
          <div class="cmx-bactions" [class.is-pend]="sucio()">
            @if (sucio()) { <span class="cmx-bpend" role="status"><b>Tienes cambios sin guardar.</b> Pulsa «Guardar bonos» para que cuenten.</span> }
            <button type="button" class="cmx-btn cmx-btn-sec" [disabled]="!sucio() || guardando()" (click)="descartar()">Descartar</button>
            <button type="button" class="cmx-btn cmx-btn-act" [disabled]="!sucio() || guardando() || faltantes().length > 0" (click)="guardar()">
              <cmx-icon name="check" [size]="15" /> {{ guardando() ? 'Guardando…' : 'Guardar bonos' }}
            </button>
          </div>
          }
        }
      </div>
    </section>
  `
})
export class BonosTabComponent {
  private readonly service = inject(ComisionesService);
  private readonly toast = inject(ToastService);

  readonly reporte = input.required<ReportePeriodo>();
  readonly soloLectura = input(false);
  /** Si la subcartera tiene clientes PKM (Tramo 3): sin eso no se ofrece el Bono por PKM */
  readonly admitePkm = input(true);

  readonly guardado = output<ReportePeriodo>();

  readonly tipos = TIPOS_BONO;
  readonly descripcion = DESCRIPCION_BONO;
  readonly oferta = nombreOferta;
  readonly origenesLtd = ORIGENES_LTD;
  readonly nombre = nombreBono;
  readonly formaPago = formaPagoBono;
  readonly modoPago = modoPagoBono;
  readonly formasPago = Object.entries(FORMAS_PAGO);

  readonly borrador = signal<BonoPeriodo[]>([]);
  readonly nuevo = signal<PresetBono | null>(null);
  readonly guardando = signal(false);
  /** Bono que se está editando (uno a la vez); los demás se ven como una fila con su resumen */
  readonly abierto = signal<number | null>(null);
  /** Período y bonos guardados con los que se armó el borrador */
  private base = '';

  readonly codigo = computed(() => codigoPeriodo(this.reporte().periodo.anio, this.reporte().periodo.mes));
  readonly metrica = computed(() => METRICA_INFO[this.reporte().periodo.tipoMetrica].etiqueta.toLowerCase());
  readonly asesores = computed(() => this.reporte().participantes
    .filter(p => p.rol === 'ASESOR')
    .sort((a, b) => a.nombre.localeCompare(b.nombre)));
  readonly supervisor = computed(() => this.reporte().participantes.find(p => p.rol === 'SUPERVISOR')?.nombre ?? null);

  readonly guardados = computed(() => this.limpiar(this.reporte().periodo.bonos ?? []));
  readonly sucio = computed(() => JSON.stringify(this.limpiar(this.borrador())) !== JSON.stringify(this.guardados()));

  /** Tramo Propio (CP Antigua / CP Nueva): sin bonos en tarjeta de alimentos (REQ-092) */
  readonly tramoPropio = computed(() => (this.reporte().periodo.grupo ?? 'GENERAL') !== 'GENERAL');

  /** Presets que todavía no están en el borrador */
  readonly disponibles = computed(() => PRESETS_BONO.filter(p => {
    const b = bonoDePreset(p.clave);
    if (!this.aplica(b.tipo)) {
      return false;
    }
    return !this.borrador().some(x => x.tipo === b.tipo && x.aplica === b.aplica);
  }));
  readonly nuevoElegido = computed(() => {
    const d = this.disponibles();
    return d.some(p => p.clave === this.nuevo()) ? this.nuevo()! : d[0]?.clave ?? null;
  });

  readonly faltantes = computed(() => {
    const f: string[] = [];
    for (const b of this.borrador()) {
      const n = nombreBono(b);
      if (!b.niveles.length) {
        f.push(`${n}: agrega al menos un nivel.`);
      } else if (b.niveles.some(x => x.desde == null || x.monto == null || x.desde < 0 || x.monto < 0)) {
        f.push(`${n}: completa el «desde» y el monto de cada nivel.`);
      } else if (new Set(b.niveles.map(x => x.desde)).size !== b.niveles.length) {
        f.push(`${n}: hay dos niveles con el mismo «desde».`);
      }
      if (b.tipo === 'LTD' && !b.origenes.length) {
        f.push(`${n}: marca al menos una oferta LTD.`);
      }
      if (b.tipo === 'SIP') {
        f.push(...this.faltantesSip(b));
      }
    }
    return f;
  });

  constructor() {
    // Otro período, o bonos guardados distintos (y sin cambios pendientes): se rearma el borrador
    effect(() => {
      const p = this.reporte().periodo;
      const clave = p.id + '|' + JSON.stringify(this.guardados());
      untracked(() => {
        const otroPeriodo = !this.base.startsWith(p.id + '|');
        if (otroPeriodo || (clave !== this.base && !this.sucio())) {
          this.descartar();
        }
        this.base = clave;
      });
    });
  }

  /** Bonos de esta cartera (reunión de comisiones) */
  readonly permitidos = computed(() => bonosDeCartera(this.reporte().periodo.nombreSubcartera, this.reporte().periodo.grupo));

  /** Si el bono se paga en esta cartera (PKM además necesita clientes PKM) */
  aplica(tipo: TipoBono): boolean {
    return this.permitidos().includes(tipo) && (tipo !== 'PKM' || this.admitePkm());
  }

  carteraTexto(): string {
    return this.tramoPropio() ? 'Tramo Propio' : this.reporte().periodo.nombreSubcartera;
  }

  avisar(a: { ok: boolean; texto: string }): void {
    if (a.ok) {
      this.toast.success(a.texto);
    } else {
      this.toast.error(a.texto);
    }
  }

  /** Bono SIP: rangos desde un % mayor que 0, bono mayor que 0 y reparto que suma 100 % */
  private faltantesSip(b: BonoPeriodo): string[] {
    const f: string[] = [];
    if (b.niveles.some(x => x.desde != null && (x.desde <= 0 || x.desde > 999.99))) {
      f.push('Bono SIP: cada rango debe empezar en un % mayor que 0.');
    }
    if (b.niveles.some(x => x.monto != null && x.monto <= 0)) {
      f.push('Bono SIP: el bono de cada rango tiene que ser mayor que 0.');
    }
    const enRango = (x: number | null | undefined) => x != null && x >= 0 && x <= 100;
    if (b.reparto === 'PERSONA') {
      const pct = this.porcentajesVigentes(b);
      const suma = Math.round(pct.reduce((s, r) => s + (r.porcentaje ?? 0), 0) * 100) / 100;
      if (pct.some(r => !enRango(r.porcentaje))) {
        f.push('Bono SIP: cada % va de 0 a 100.');
      } else if (suma !== 100) {
        f.push(`Bono SIP: los % suman ${suma} %; tienen que sumar 100 %.`);
      }
    } else {
      const a = b.porcentajeAsesores;
      const sup = b.porcentajeSupervisor;
      if (!enRango(a) || !enRango(sup)) {
        f.push('Bono SIP: escribe el % de los asesores y del supervisor (de 0 a 100).');
      } else if (Math.round((a! + sup!) * 100) / 100 !== 100) {
        f.push(`Bono SIP: asesores y supervisor suman ${a! + sup!} %; tienen que sumar 100 %.`);
      } else if (!this.supervisor() && sup! > 0) {
        f.push('Bono SIP: no hay supervisor en el periodo, así que su % debe ser 0.');
      }
      const minimo = b.porcentajeMetaIndividual;
      if (minimo != null && (minimo <= 0 || minimo > 999)) {
        f.push('Bono SIP: el mínimo de la meta individual va de 1 a 999 %.');
      }
    }
    return f;
  }

  /** % por persona solo de quienes siguen en el período */
  private porcentajesVigentes(b: BonoPeriodo): { idUsuario: number; porcentaje: number }[] {
    const ids = new Set(this.reporte().participantes.map(p => p.idUsuario));
    return (b.porcentajes ?? []).filter(r => ids.has(r.idUsuario));
  }

  alternar(i: number): void {
    this.abierto.update(a => a === i ? null : i);
  }

  /** Una línea con lo principal del bono, para verlo sin abrirlo */
  resumen(b: BonoPeriodo): string {
    const niveles = b.niveles.length ? `${b.niveles.length} ${b.niveles.length === 1 ? 'nivel' : 'niveles'}` : 'sin niveles';
    if (b.tipo === 'SIP') {
      const reparto = b.reparto === 'PERSONA' ? 'reparto por persona' : `asesores ${b.porcentajeAsesores ?? 0} % · supervisor ${b.porcentajeSupervisor ?? 0} %`;
      return `${b.niveles.length} rangos · ${reparto}`;
    }
    const quien = b.aplica === 'ASESOR' ? `${this.recibenDe(b)} de ${this.asesores().length} asesores` : this.supervisor() ?? 'sin supervisor';
    const modo = b.tipo === 'LTD' || b.tipo === 'PKM' ? (modoPagoBono(b) === 'POR_CADA' ? `Por cada ${b.tipo}` : 'Monto fijo') : 'En soles';
    return `${modo} · ${niveles} · ${quien}`;
  }

  tieneFalta(b: BonoPeriodo): boolean {
    const n = nombreBono(b);
    return this.faltantes().some(f => f.startsWith(n + ':') || (b.tipo === 'SIP' && f.startsWith('Bono SIP:')));
  }

  recibenDe(b: BonoPeriodo): number {
    return this.asesores().filter(a => !b.excluidos.includes(a.idUsuario)).length;
  }

  /** Ejemplo con el primer nivel + 6 (asesor: 10 → 16 × 15 = 240; supervisor: 75 → S/ 300) */
  ejemplo(b: BonoPeriodo): string {
    const n = b.niveles.filter(x => x.desde != null && x.monto != null).sort((x, y) => x.desde - y.desde);
    if (!n.length) {
      return '';
    }
    const cantidad = n[0].desde + 6;
    const nivel = n.filter(x => x.desde <= cantidad).pop()!;
    const de = b.aplica === 'SUPERVISOR' ? ' de su equipo' : '';
    return modoPagoBono(b) === 'POR_CADA'
      ? `Ejemplo: con ${cantidad} ${b.tipo}${de} cobra ${cantidad} × S/ ${nivel.monto} = S/ ${cantidad * nivel.monto}.`
      : `Ejemplo: con ${cantidad} ${b.tipo}${de} cobra S/ ${nivel.monto}.`;
  }

  /** INC-010: porcentaje que se propone al marcar «Solo si el asesor llega al … % de su meta individual» */
  readonly MINIMO_INDIVIDUAL = MINIMO_SIP;

  cambiarMinimoIndividual(i: number, valor: string): void {
    const n = Number(valor);
    this.cambiar(i, { porcentajeMetaIndividual: valor === '' || !Number.isFinite(n) ? this.MINIMO_INDIVIDUAL : n });
  }

  cambiar(i: number, cambio: Partial<BonoPeriodo>): void {
    this.borrador.update(l => l.map((b, j) => j === i ? { ...b, ...cambio } : b));
  }

  alternarExcluido(i: number, idUsuario: number): void {
    const b = this.borrador()[i];
    this.cambiar(i, {
      excluidos: b.excluidos.includes(idUsuario) ? b.excluidos.filter(x => x !== idUsuario) : [...b.excluidos, idUsuario]
    });
  }

  alternarOrigen(i: number, origen: string): void {
    const b = this.borrador()[i];
    this.cambiar(i, {
      origenes: b.origenes.includes(origen) ? b.origenes.filter(x => x !== origen) : ORIGENES_LTD.filter(o => o === origen || b.origenes.includes(o))
    });
  }

  cambiarNivel(i: number, j: number, campo: keyof NivelBono, valor: string): void {
    const n = valor === '' ? null : Number(valor);
    const b = this.borrador()[i];
    this.cambiar(i, {
      niveles: b.niveles.map((x, k) => k === j ? { ...x, [campo]: n != null && Number.isFinite(n) ? n : null } : x)
    });
  }

  agregarNivel(i: number): void {
    const b = this.borrador()[i];
    const tope = b.niveles.reduce((m, x) => Math.max(m, x.desde ?? 0), 0);
    const monto = b.niveles.reduce((m, x) => Math.max(m, x.monto ?? 0), 0);
    const paso = b.tipo === 'SOBRE' ? 10000 : 10;
    this.cambiar(i, { niveles: [...b.niveles, { desde: tope + paso, monto: monto || 50, montoSegundo: null }] });
  }

  quitarNivel(i: number, j: number): void {
    const b = this.borrador()[i];
    this.cambiar(i, { niveles: b.niveles.filter((_, k) => k !== j) });
  }

  quitar(i: number): void {
    this.borrador.update(l => l.filter((_, j) => j !== i));
    this.abierto.set(null);
  }

  agregar(): void {
    const clave = this.nuevoElegido();
    if (!clave) {
      return;
    }
    this.borrador.update(l => [...l, bonoDePreset(clave)]);
    this.abierto.set(this.borrador().length - 1);
    this.toast.info('Bono agregado · revisa los niveles y pulsa «Guardar bonos»');
  }

  descartar(): void {
    this.borrador.set(structuredClone(this.reporte().periodo.bonos ?? []));
  }

  guardar(): void {
    if (!this.sucio() || this.faltantes().length) {
      return;
    }
    this.guardando.set(true);
    this.service.guardarBonos(this.reporte().periodo.id, this.limpiar(this.borrador())).subscribe({
      next: reporte => {
        this.guardando.set(false);
        // El servidor recrea los bonos con ids nuevos: el borrador pasa a ser lo guardado, o seguiría «sin guardar»
        this.borrador.set(structuredClone(reporte.periodo.bonos ?? []));
        const aviso = reporte.advertencias?.find(a => a.startsWith('No se pudo calcular'));
        if (aviso) {
          this.toast.warning(aviso);
        } else {
          this.toast.success(`Bonos de ${this.codigo()} guardados`);
        }
        this.guardado.emit(reporte);
      },
      error: e => {
        this.guardando.set(false);
        this.toast.error(mensajeError(e, 'No se pudieron guardar los bonos.'));
      }
    });
  }

  /** Forma comparable y lista para enviar: niveles ordenados, sin campos que no aplican */
  private limpiar(bonos: BonoPeriodo[]): BonoPeriodo[] {
    return bonos.map(b => {
      const sobreAsesor = b.tipo === 'SOBRE' && b.aplica === 'ASESOR';
      const porPuesto = sobreAsesor && !!b.porPuesto;
      const sip = b.tipo === 'SIP';
      const porPersona = sip && b.reparto === 'PERSONA';
      return {
        id: b.id ?? null,
        tipo: b.tipo,
        aplica: sip ? null : b.aplica,
        activo: !!b.activo,
        origenes: b.tipo === 'LTD' ? [...(b.origenes ?? [])].sort() : [],
        baseTotal: sobreAsesor && !!b.baseTotal,
        porPuesto,
        requiereMetaSubcartera: sobreAsesor && !b.baseTotal && !!b.requiereMetaSubcartera,
        porcentajeMetaIndividual: (sobreAsesor && !b.baseTotal) || (sip && !porPersona) ? b.porcentajeMetaIndividual ?? null : null,
        excluidos: b.aplica === 'ASESOR' || (sip && !porPersona) ? [...(b.excluidos ?? [])].sort((x, y) => x - y) : [],
        niveles: [...b.niveles]
          .sort((x, y) => (x.desde ?? 0) - (y.desde ?? 0))
          .map(n => ({ desde: n.desde, monto: n.monto, montoSegundo: porPuesto ? n.montoSegundo ?? null : null })),
        reparto: !sip ? null : porPersona ? 'PERSONA' : 'GRUPO',
        porcentajeAsesores: sip && !porPersona ? b.porcentajeAsesores ?? null : null,
        porcentajeSupervisor: sip && !porPersona ? b.porcentajeSupervisor ?? null : null,
        porcentajes: porPersona
          ? this.porcentajesVigentes(b).filter(r => r.porcentaje > 0).map(r => ({ idUsuario: r.idUsuario, porcentaje: r.porcentaje }))
            .sort((x, y) => x.idUsuario - y.idUsuario)
          : [],
        repartoAsesores: sip && !porPersona ? b.repartoAsesores ?? 'IGUALES' : null,
        modoPago: b.tipo === 'LTD' || b.tipo === 'PKM' ? modoPagoBono(b) : null,
        formaPago: formaPagoBono(b)
      };
    });
  }
}
