import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppNumberPipe, AppDateTimePipe } from '@/shared/pipes/format.pipes';
import { ToastService } from '@/shared/services/toast.service';
import { ComisionesService } from '../services/comisiones.service';
import { CasoCruce, CruceComision, EstadoCasoCruce, NuevoCasoCruce, ReportePeriodo, TipoCasoCruce } from '../models/comision.model';
import { codigoPeriodo, descargar, mensajeError, nombreArchivo, nombreConGrupo } from '../comisiones.util';
import { CmxIconComponent } from './cmx-icon.component';

const ESTADOS: Record<EstadoCasoCruce, { etiqueta: string; clase: string }> = {
  POR_REVISAR: { etiqueta: 'Por revisar', clase: 'cmx-tag-v' },
  CORRESPONDE: { etiqueta: 'Corresponde', clase: 'cmx-tag-d' },
  NO_CORRESPONDE: { etiqueta: 'No corresponde', clase: 'cmx-tag-off' },
  DUPLICADO: { etiqueta: 'Duplicado', clase: 'cmx-tag-off' }
};

/**
 * Cruce de LTD y PKM (REQ-092): Cashi lista los LTD y PKM del mes; se marca cada caso (corresponde, no corresponde con
 * su motivo, duplicado) o se agregan los que faltan, y cada cambio recalcula. Quien tiene «Aprobar cruce» lo aprueba
 * (ya no cambia) y recién ahí sale el Excel para el banco.
 */
@Component({
  selector: 'cmx-cruce-tab',
  standalone: true,
  imports: [CmxIconComponent, AppNumberPipe, AppDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!conBonos()) {
      <div class="cmx-empty cmx-enter">
        <span class="cmx-empty-mark"><cmx-icon name="layers" [size]="20" /></span>
        <b>{{ codigo() }} no tiene Bono por LTD ni por PKM</b>
        <p>El cruce lista los LTD y PKM del mes cuando el periodo tiene alguno de esos bonos.</p>
      </div>
    } @else if (cruce(); as c) {
      <div class="cmx-note cmx-enter" [class.is-info]="c.estado !== 'APROBADO'" [class.is-ok]="c.estado === 'APROBADO'">
        @if (c.estado === 'APROBADO') {
          <span><b>Cruce aprobado</b> por {{ c.aprobadoPor }} el {{ c.fechaAprobacion | appDateTime }}. Ya no cambia al recalcular; ya puedes descargar el Excel para el banco.</span>
        } @else {
          <span>Cashi lista los LTD y PKM que encontró en el mes. Marca los que <b>no corresponden</b> o agrega los que faltan: cada cambio
            recalcula los bonos. Cuando esté revisado, apruébalo para descargar el Excel para el banco.</span>
        }
      </div>

      <div class="cmx-kpis cmx-enter" style="--i:1">
        @for (t of tipos(); track t) {
          <div class="cmx-kpi">
            <div class="cmx-kpi-l">{{ t }} que corresponden</div>
            <div class="cmx-kpi-v">{{ resumen()[t].corresponde }}<small> de {{ resumen()[t].total }}</small></div>
            <div class="cmx-kpi-d">{{ resumen()[t].noCorresponde }} no corresponden · {{ resumen()[t].duplicados }} duplicados</div>
          </div>
        }
        <div class="cmx-kpi" [class.is-warn]="porRevisar() > 0">
          <div class="cmx-kpi-l">Por revisar</div>
          <div class="cmx-kpi-v">{{ porRevisar() }}</div>
          <div class="cmx-kpi-d">{{ porRevisar() ? 'Clientes que aparecen más de una vez' : 'Nada pendiente' }}</div>
        </div>
      </div>

      <section class="cmx-card cmx-enter" style="--i:2">
        <div class="cmx-card-h cmx-cruce-h">
          <span>Casos de {{ codigo() }}</span>
          <span class="cmx-cruce-acts">
            @if (puedeExportar()) {
              <button type="button" class="cmx-btn cmx-btn-sec" [disabled]="ocupado()" (click)="excel(false)">
                <cmx-icon name="download" [size]="14" /> Descargar para revisión
              </button>
              <button type="button" class="cmx-btn cmx-btn-sec" [disabled]="ocupado() || c.estado !== 'APROBADO'"
                      [title]="c.estado !== 'APROBADO' ? 'Sale cuando el cruce está aprobado' : ''" (click)="excel(true)">
                <cmx-icon name="download" [size]="14" /> Excel para el banco
              </button>
            }
            @if (c.editable && puedeEditar()) {
              <button type="button" class="cmx-btn cmx-btn-sec" [disabled]="ocupado()" (click)="abrirNuevo()"><cmx-icon name="plus" [size]="14" /> Agregar caso</button>
            }
            @if (puedeAprobar() && periodoAbierto()) {
              @if (c.estado === 'APROBADO') {
                <button type="button" class="cmx-btn cmx-btn-sec" [disabled]="ocupado()" (click)="reabrir()"><cmx-icon name="unlock" [size]="14" /> Reabrir cruce</button>
              } @else {
                <button type="button" class="cmx-btn cmx-btn-act" [disabled]="ocupado() || porRevisar() > 0"
                        [title]="porRevisar() > 0 ? 'Quedan casos por revisar' : ''" (click)="aprobar()">
                  <cmx-icon name="lock" [size]="14" /> Aprobar cruce
                </button>
              }
            }
          </span>
        </div>
        <div class="cmx-card-b">
          <div class="cmx-cruce-tools">
            <div class="cmx-search" style="margin:0;flex:1">
              <span class="cmx-search-ic"><cmx-icon name="search" [size]="14" /></span>
              <input type="search" placeholder="Buscar asesor, DNI o cliente" aria-label="Buscar en el cruce" [value]="busqueda()"
                     (input)="busqueda.set($any($event.target).value)" />
            </div>
            <span class="cmx-sip-seg" role="group" aria-label="Tipo">
              @for (t of ['TODOS', 'LTD', 'PKM']; track t) {
                <button type="button" [attr.aria-pressed]="filtroTipo() === t" (click)="filtroTipo.set($any(t))">{{ t === 'TODOS' ? 'Todos' : t }}</button>
              }
            </span>
            <select aria-label="Estado" (change)="filtroEstado.set($any($event.target).value)">
              <option value="">Todos los estados</option>
              @for (e of estados; track e[0]) { <option [value]="e[0]" [selected]="filtroEstado() === e[0]">{{ e[1].etiqueta }}</option> }
            </select>
          </div>
          <div class="cmx-tablewrap">
            <table class="cmx-table">
              <thead>
                <tr>
                  <th>Tipo</th><th>Asesor</th><th>DNI</th><th>Cliente</th><th>Fecha de pago</th><th class="n">Monto</th>
                  <th>Concepto</th><th>Canal</th><th>Estado</th><th></th>
                </tr>
              </thead>
              <tbody>
                @for (k of filtrados(); track k.id) {
                  <tr [class.is-muted]="k.estado === 'NO_CORRESPONDE' || k.estado === 'DUPLICADO'">
                    <td><span class="cmx-tag" [class.cmx-tag-b]="k.tipo === 'LTD'" [class.cmx-tag-s]="k.tipo === 'PKM'">{{ k.tipo }}</span></td>
                    <td>{{ k.nombreAsesor }}</td>
                    <td class="is-mono">{{ k.documentoCliente }}</td>
                    <td>{{ k.nombreCliente }}</td>
                    <td>{{ k.fechaPago ?? '—' }}</td>
                    <td class="n">{{ k.montoPago != null ? 'S/ ' + (k.montoPago | appNumber:'1.2-2') : '—' }}</td>
                    <td>{{ k.concepto }}</td>
                    <td>{{ k.canalPago ?? '—' }}</td>
                    <td>
                      <span class="cmx-tag {{ estadoInfo(k.estado).clase }}">{{ estadoInfo(k.estado).etiqueta }}</span>
                      @if (k.estado === 'NO_CORRESPONDE') { <span class="cmx-muted-txt"> · {{ k.seFactura ? 'se factura' : 'no se factura' }}</span> }
                      @if (k.motivo) { <div class="cmx-muted-txt">{{ k.motivo }}</div> }
                      @if (k.manual) { <div class="cmx-muted-txt">Agregado a mano</div> }
                      @if (k.nota) { <div class="cmx-warn-txt">{{ k.nota }}</div> }
                    </td>
                    <td class="n">
                      @if (c.editable && puedeEditar()) {
                        <button type="button" class="cmx-btn cmx-btn-link" [disabled]="ocupado()" (click)="abrirRevision(k)">Revisar</button>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="10" class="empty">{{ c.casos.length ? 'Ningún caso con ese filtro.' : 'Sin casos todavía: pulsa Recalcular para que Cashi los busque.' }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      </section>
    } @else {
      <div style="display:grid;gap:12px">
        <div class="cmx-skel" style="height:70px"></div>
        <div class="cmx-skel" style="height:220px"></div>
      </div>
    }

    <!-- Revisar un caso -->
    @if (revisando(); as k) {
      <div class="cmx-scrim cmx-modal-scrim" (click)="revisando.set(null)">
        <div class="cmx-modal" role="dialog" aria-modal="true" aria-labelledby="cmx-cr-titulo" (click)="$event.stopPropagation()">
          <div class="cmx-modal-h">
            <div>
              <div class="cmx-eyebrow">{{ k.tipo }} · {{ k.nombreAsesor }}</div>
              <b id="cmx-cr-titulo">{{ k.nombreCliente || k.documentoCliente }}</b>
            </div>
            <button type="button" class="cmx-icon-btn" (click)="revisando.set(null)" aria-label="Cerrar"><cmx-icon name="x" [size]="16" /></button>
          </div>
          <div class="cmx-modal-b">
            <fieldset class="cmx-fieldset">
              @for (e of opcionesRevision; track e) {
                <label class="cmx-opt" [for]="'cmx-cr-' + e">
                  <input type="radio" name="cmx-cr-estado" [id]="'cmx-cr-' + e" [checked]="estadoNuevo() === e" (change)="estadoNuevo.set(e)" />
                  <span><b>{{ estadoInfo(e).etiqueta }}</b><span>{{ ayudaEstado(e) }}</span></span>
                </label>
              }
            </fieldset>
            <div class="cmx-field">
              <label for="cmx-cr-motivo">Motivo{{ estadoNuevo() === 'NO_CORRESPONDE' ? '' : ' (opcional)' }}</label>
              <textarea id="cmx-cr-motivo" rows="3" maxlength="300" [value]="motivo()" (input)="motivo.set($any($event.target).value)"></textarea>
            </div>
            @if (estadoNuevo() === 'NO_CORRESPONDE') {
              <label class="cmx-bsw" for="cmx-cr-factura">
                <input type="checkbox" id="cmx-cr-factura" [checked]="seFactura()" (change)="seFactura.set(!seFactura())" />
                Igual se factura al banco (no se paga a la asesora)
              </label>
            }
          </div>
          <div class="cmx-modal-f">
            <button type="button" class="cmx-btn cmx-btn-sec" (click)="revisando.set(null)">Cancelar</button>
            <button type="button" class="cmx-btn cmx-btn-act" [disabled]="ocupado() || (estadoNuevo() === 'NO_CORRESPONDE' && !motivo().trim())"
                    (click)="guardarRevision(k)">
              <cmx-icon name="check" [size]="15" /> {{ ocupado() ? 'Recalculando…' : 'Guardar y recalcular' }}
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Agregar un caso -->
    @if (nuevo(); as n) {
      <div class="cmx-scrim cmx-modal-scrim" (click)="nuevo.set(null)">
        <div class="cmx-modal" role="dialog" aria-modal="true" aria-labelledby="cmx-cn-titulo" (click)="$event.stopPropagation()">
          <div class="cmx-modal-h">
            <div>
              <div class="cmx-eyebrow">{{ codigo() }}</div>
              <b id="cmx-cn-titulo">Agregar caso que Cashi no encontró</b>
            </div>
            <button type="button" class="cmx-icon-btn" (click)="nuevo.set(null)" aria-label="Cerrar"><cmx-icon name="x" [size]="16" /></button>
          </div>
          <div class="cmx-modal-b">
            <div class="cmx-grid2">
              <div class="cmx-field">
                <label for="cmx-cn-tipo">Tipo</label>
                <select id="cmx-cn-tipo" (change)="cambiarNuevo({ tipo: $any($event.target).value })">
                  @for (t of tipos(); track t) { <option [value]="t" [selected]="n.tipo === t">{{ t }}</option> }
                </select>
              </div>
              <div class="cmx-field">
                <label for="cmx-cn-asesor">Asesor</label>
                <select id="cmx-cn-asesor" (change)="cambiarNuevo({ idUsuario: +$any($event.target).value || null })">
                  <option value="" [selected]="n.idUsuario == null">Elige el asesor</option>
                  @for (a of asesores(); track a.idUsuario) { <option [value]="a.idUsuario" [selected]="n.idUsuario === a.idUsuario">{{ a.nombre }}</option> }
                </select>
              </div>
              <div class="cmx-field">
                <label for="cmx-cn-doc">DNI del cliente</label>
                <input id="cmx-cn-doc" [value]="n.documentoCliente" (input)="cambiarNuevo({ documentoCliente: $any($event.target).value })" />
              </div>
              <div class="cmx-field">
                <label for="cmx-cn-cli">Cliente (opcional)</label>
                <input id="cmx-cn-cli" [value]="n.nombreCliente ?? ''" (input)="cambiarNuevo({ nombreCliente: $any($event.target).value })" />
              </div>
              <div class="cmx-field">
                <label for="cmx-cn-fecha">Fecha de pago</label>
                <input id="cmx-cn-fecha" type="date" class="cmx-fdate" [value]="n.fechaPago ?? ''" (change)="cambiarNuevo({ fechaPago: $any($event.target).value || null })" />
              </div>
              <div class="cmx-field">
                <label for="cmx-cn-monto">Monto de pago (S/)</label>
                <input id="cmx-cn-monto" type="number" min="0" step="0.01" [value]="n.montoPago ?? ''"
                       (input)="cambiarNuevo({ montoPago: $any($event.target).value === '' ? null : +$any($event.target).value })" />
              </div>
              <div class="cmx-field">
                <label for="cmx-cn-canal">Canal de pago (opcional)</label>
                <input id="cmx-cn-canal" [value]="n.canalPago ?? ''" (input)="cambiarNuevo({ canalPago: $any($event.target).value })" />
              </div>
              @if (n.tipo === 'LTD') {
                <div class="cmx-field">
                  <label for="cmx-cn-concepto">Concepto</label>
                  <select id="cmx-cn-concepto" (change)="cambiarNuevo({ concepto: $any($event.target).value })">
                    @for (o of ['LTD', 'LTD ESPECIAL']; track o) { <option [value]="o" [selected]="n.concepto === o">{{ o }}</option> }
                  </select>
                </div>
              }
            </div>
            <div class="cmx-field">
              <label for="cmx-cn-motivo">Por qué se agrega</label>
              <textarea id="cmx-cn-motivo" rows="3" maxlength="300" [value]="n.motivo" (input)="cambiarNuevo({ motivo: $any($event.target).value })"></textarea>
            </div>
          </div>
          <div class="cmx-modal-f">
            <button type="button" class="cmx-btn cmx-btn-sec" (click)="nuevo.set(null)">Cancelar</button>
            <button type="button" class="cmx-btn cmx-btn-act" [disabled]="ocupado() || !nuevoValido()" (click)="guardarNuevo()">
              <cmx-icon name="plus" [size]="15" /> {{ ocupado() ? 'Recalculando…' : 'Agregar y recalcular' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  host: { '(document:keydown.escape)': 'revisando.set(null); nuevo.set(null)' }
})
export class CruceTabComponent {
  private readonly service = inject(ComisionesService);
  private readonly toast = inject(ToastService);

  readonly reporte = input.required<ReportePeriodo>();
  readonly puedeEditar = input(false);
  readonly puedeAprobar = input(false);
  readonly puedeExportar = input(false);
  readonly periodoAbierto = input(false);

  /** Cada cambio recalcula: la página vuelve a cargar los resultados */
  readonly recalculado = output<void>();

  readonly estados = Object.entries(ESTADOS) as [EstadoCasoCruce, { etiqueta: string; clase: string }][];
  readonly opcionesRevision: EstadoCasoCruce[] = ['CORRESPONDE', 'NO_CORRESPONDE', 'DUPLICADO'];

  readonly cruce = signal<CruceComision | null>(null);
  readonly ocupado = signal(false);
  readonly busqueda = signal('');
  readonly filtroTipo = signal<'TODOS' | TipoCasoCruce>('TODOS');
  readonly filtroEstado = signal<EstadoCasoCruce | ''>('');

  readonly revisando = signal<CasoCruce | null>(null);
  readonly estadoNuevo = signal<EstadoCasoCruce>('CORRESPONDE');
  readonly motivo = signal('');
  readonly seFactura = signal(false);
  readonly nuevo = signal<NuevoCasoCruce | null>(null);

  readonly codigo = computed(() => codigoPeriodo(this.reporte().periodo.anio, this.reporte().periodo.mes));
  readonly tipos = computed<TipoCasoCruce[]>(() => {
    const bonos = (this.reporte().periodo.bonos ?? []).filter(b => b.activo);
    return (['LTD', 'PKM'] as TipoCasoCruce[]).filter(t => bonos.some(b => b.tipo === t));
  });
  readonly conBonos = computed(() => this.tipos().length > 0);
  readonly asesores = computed(() => this.reporte().participantes.filter(p => p.rol === 'ASESOR')
    .sort((a, b) => a.nombre.localeCompare(b.nombre)));

  readonly resumen = computed(() => {
    const casos = this.cruce()?.casos ?? [];
    const de = (t: TipoCasoCruce) => {
      const l = casos.filter(c => c.tipo === t);
      return {
        total: l.length,
        corresponde: l.filter(c => c.estado === 'CORRESPONDE').length,
        noCorresponde: l.filter(c => c.estado === 'NO_CORRESPONDE').length,
        duplicados: l.filter(c => c.estado === 'DUPLICADO').length
      };
    };
    return { LTD: de('LTD'), PKM: de('PKM') };
  });
  readonly porRevisar = computed(() => (this.cruce()?.casos ?? []).filter(c => c.estado === 'POR_REVISAR').length);

  readonly filtrados = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    const tipo = this.filtroTipo();
    const estado = this.filtroEstado();
    return (this.cruce()?.casos ?? []).filter(c =>
      (tipo === 'TODOS' || c.tipo === tipo)
      && (!estado || c.estado === estado)
      && (!q || [c.nombreAsesor, c.documentoCliente, c.nombreCliente].some(x => x?.toLowerCase().includes(q))));
  });

  readonly nuevoValido = computed(() => {
    const n = this.nuevo();
    return !!n && n.idUsuario != null && !!n.documentoCliente.trim() && !!n.motivo.trim();
  });

  constructor() {
    // Se vuelve a leer al cambiar de período o con cada recálculo
    effect(() => {
      const p = this.reporte().periodo;
      void p.fechaCalculo;
      untracked(() => this.cargar());
    });
  }

  estadoInfo(e: EstadoCasoCruce) {
    return ESTADOS[e] ?? ESTADOS.POR_REVISAR;
  }

  ayudaEstado(e: EstadoCasoCruce): string {
    switch (e) {
      case 'CORRESPONDE': return 'Cuenta para su bono.';
      case 'NO_CORRESPONDE': return 'No cuenta para su bono. Escribe el motivo.';
      default: return 'El mismo cliente ya está en otro caso: este no cuenta.';
    }
  }

  cargar(): void {
    if (!this.conBonos()) {
      return;
    }
    this.service.obtenerCruce(this.reporte().periodo.id).subscribe({
      next: c => this.cruce.set(c),
      error: e => this.toast.error(mensajeError(e, 'No se pudo cargar el cruce.'))
    });
  }

  abrirRevision(k: CasoCruce): void {
    this.estadoNuevo.set(k.estado === 'POR_REVISAR' ? 'CORRESPONDE' : k.estado);
    this.motivo.set(k.motivo ?? '');
    this.seFactura.set(!!k.seFactura);
    this.revisando.set(k);
  }

  guardarRevision(k: CasoCruce): void {
    this.ejecutar(this.service.revisarCasoCruce(this.reporte().periodo.id, k.id, {
      estado: this.estadoNuevo(), motivo: this.motivo().trim() || null, seFactura: this.seFactura()
    }), 'Caso actualizado · bonos recalculados', () => this.revisando.set(null));
  }

  abrirNuevo(): void {
    this.nuevo.set({
      tipo: this.tipos()[0], idUsuario: null, documentoCliente: '', nombreCliente: null, fechaPago: null, montoPago: null,
      concepto: this.tipos()[0], canalPago: null, motivo: ''
    });
  }

  cambiarNuevo(cambio: Partial<NuevoCasoCruce>): void {
    this.nuevo.update(n => {
      if (!n) {
        return n;
      }
      const sig = { ...n, ...cambio };
      if (cambio.tipo) {
        sig.concepto = cambio.tipo;
      }
      return sig;
    });
  }

  guardarNuevo(): void {
    const n = this.nuevo();
    if (!n || !this.nuevoValido()) {
      return;
    }
    this.ejecutar(this.service.agregarCasoCruce(this.reporte().periodo.id, n), 'Caso agregado · bonos recalculados', () => this.nuevo.set(null));
  }

  aprobar(): void {
    this.ejecutar(this.service.aprobarCruce(this.reporte().periodo.id), 'Cruce aprobado');
  }

  reabrir(): void {
    this.ejecutar(this.service.reabrirCruce(this.reporte().periodo.id), 'Cruce reabierto');
  }

  excel(banco: boolean): void {
    const p = this.reporte().periodo;
    this.ocupado.set(true);
    this.service.exportarExcelCruce(p.id, banco).subscribe({
      next: blob => {
        this.ocupado.set(false);
        descargar(blob, nombreArchivo(banco ? 'Cruce_LTD_PKM_banco' : 'Cruce_LTD_PKM_revision', nombreConGrupo(p.nombreSubcartera, p.grupo), this.codigo()));
      },
      error: e => {
        this.ocupado.set(false);
        this.toast.error(mensajeError(e, 'No se pudo generar el Excel del cruce.'));
      }
    });
  }

  private ejecutar(peticion: ReturnType<ComisionesService['obtenerCruce']>, exito: string, despues?: () => void): void {
    this.ocupado.set(true);
    peticion.subscribe({
      next: c => {
        this.ocupado.set(false);
        this.cruce.set(c);
        despues?.();
        this.toast.success(exito);
        this.recalculado.emit();
      },
      error: e => {
        this.ocupado.set(false);
        this.toast.error(mensajeError(e, 'No se pudo guardar el cruce.'));
      }
    });
  }
}
