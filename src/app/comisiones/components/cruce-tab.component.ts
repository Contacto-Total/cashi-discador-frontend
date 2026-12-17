import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppNumberPipe, AppDateTimePipe } from '@/shared/pipes/format.pipes';
import { ToastService } from '@/shared/services/toast.service';
import { concat, last } from 'rxjs';
import { ComisionesService } from '../services/comisiones.service';
import { CasoCruce, CruceComision, EstadoCasoCruce, NuevoCasoCruce, ReportePeriodo, TipoCasoCruce } from '../models/comision.model';
import { Paginado, codigoPeriodo, descargar, mensajeError, nombreArchivo, nombreConGrupo } from '../comisiones.util';
import { CmxIconComponent } from './cmx-icon.component';

type TipoAviso = 'REPROMESA' | 'CONTROVERSIA' | 'OTRO';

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
        <p>Para usar el cruce, agrega el Bono por LTD o por PKM en la pestaña Bonos y pulsa Recalcular.</p>
      </div>
    } @else if (cruce(); as c) {
      <div class="cmx-note cmx-enter" [class.is-info]="c.estado !== 'APROBADO'" [class.is-ok]="c.estado === 'APROBADO'">
        @if (c.estado === 'APROBADO') {
          <span><b>Cruce aprobado</b> por {{ c.aprobadoPor }} el {{ c.fechaAprobacion | appDateTime }}. Ya no se puede modificar (para corregir algo, reábrelo). Ya puedes descargar el Excel para el banco.</span>
        } @else {
          <span class="cmx-cpasos">
            <b>Revisa las LTD y PKM del mes antes de pagar los bonos</b>
            <ol>
              <li>Descarga la lista y pásala a los supervisores.</li>
              <li>Corrige: marca lo que no corresponde y agrega lo que falta. Los bonos se recalculan solos.</li>
              <li>Aprueba el cruce y descarga el Excel para el banco.</li>
            </ol>
          </span>
        }
      </div>

      <div class="cmx-kpis cmx-enter" style="--i:1" [style.grid-template-columns]="'repeat(' + (tipos().length + 1) + ', minmax(0, 1fr))'">
        @for (t of tipos(); track t) {
          <div class="cmx-kpi">
            <div class="cmx-kpi-l">{{ t }} que corresponden</div>
            <div class="cmx-kpi-v">{{ resumen()[t].corresponde }}<small> de {{ resumen()[t].total }}</small></div>
            <div class="cmx-kpi-d">@if (resumen()[t].porRevisar) { <b class="cmx-warn-txt">{{ resumen()[t].porRevisar }} {{ resumen()[t].porRevisar === 1 ? 'cliente' : 'clientes' }} por revisar</b> · }{{ resumen()[t].noCorresponde }} no corresponden · {{ resumen()[t].duplicados }} duplicados</div>
          </div>
        }
        <div class="cmx-kpi" [class.is-warn]="porRevisar() > 0">
          <div class="cmx-kpi-l">Por revisar</div>
          <div class="cmx-kpi-v">{{ porRevisar() }}</div>
          <div class="cmx-kpi-d">{{ porRevisar() ? (porRevisar() === 1 ? 'Cliente con más de una asesora: elige a quién se le paga' : 'Clientes con más de una asesora: elige a quién se le paga') : 'Nada pendiente' }}</div>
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
                      [title]="c.estado !== 'APROBADO' ? 'Se habilita cuando el cruce está aprobado' : ''" (click)="excel(true)">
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
                        [title]="porRevisar() > 0 ? 'Primero revisa los casos pendientes' : ''" (click)="aprobar()">
                  <cmx-icon name="lock" [size]="14" /> Aprobar cruce
                </button>
              }
            }
          </span>
        </div>
        <div class="cmx-card-b">
          @if (avisos().controversias || avisos().repromesas) {
            <div class="cmx-cavisos">
              @if (avisos().controversias; as n) {
                <div class="cmx-caviso is-bad">
                  <cmx-icon name="alert" [size]="16" />
                  <span><b>{{ n }} {{ n === 1 ? 'controversia' : 'controversias' }}: falta decidir a quién se le paga</b>
                    El mismo cliente aparece con más de una asesora. Pulsa «Revisar» y marca cuál corresponde; no se puede aprobar el cruce hasta decidirlo.</span>
                  <button type="button" class="cmx-btn cmx-btn-sec" (click)="verAviso('CONTROVERSIA')">Ver {{ n === 1 ? 'la controversia' : 'las controversias' }}</button>
                </div>
              }
              @if (avisos().repromesas; as n) {
                <div class="cmx-caviso is-warn">
                  <cmx-icon name="info" [size]="16" />
                  <span><b>{{ n }} {{ n === 1 ? 'repromesa' : 'repromesas' }}: se cuenta 1 LTD por cliente</b>
                    La misma deuda se pagó en partes con dos o más promesas de la misma asesora. Cashi ya dejó como «Corresponde» la del último pago y las demás como «Duplicado». Revísalo si no son la misma deuda.</span>
                  <button type="button" class="cmx-btn cmx-btn-sec" (click)="verAviso('REPROMESA')">Ver {{ n === 1 ? 'la repromesa' : 'las repromesas' }}</button>
                </div>
              }
            </div>
          }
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
            <select aria-label="Aviso" (change)="filtroAviso.set($any($event.target).value)">
              <option value="" [selected]="!filtroAviso()">Todos los avisos</option>
              <option value="CONTROVERSIA" [selected]="filtroAviso() === 'CONTROVERSIA'">Controversias</option>
              <option value="REPROMESA" [selected]="filtroAviso() === 'REPROMESA'">Repromesas</option>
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
                @for (k of pagina.filas(); track k.id) {
                  <tr [class.is-muted]="k.estado === 'NO_CORRESPONDE' || k.estado === 'DUPLICADO'" [class.is-controversia]="aviso(k)?.tipo === 'CONTROVERSIA' && k.estado === 'POR_REVISAR'">
                    <td><span class="cmx-tag" [class.cmx-tag-b]="k.tipo === 'LTD'" [class.cmx-tag-s]="k.tipo === 'PKM'">{{ k.tipo }}</span></td>
                    <td>{{ k.nombreAsesor }}</td>
                    <td class="is-mono">{{ k.documentoCliente }}</td>
                    <td>{{ k.nombreCliente }}</td>
                    <td>{{ fecha(k.fechaPago) }}</td>
                    <td class="n">{{ k.montoPago != null ? 'S/ ' + (k.montoPago | appNumber:'1.2-2') : '—' }}</td>
                    <td>{{ k.concepto }}</td>
                    <td>{{ canal(k.canalPago) }}</td>
                    <td>
                      <span class="cmx-tag {{ estadoInfo(k.estado).clase }}">{{ estadoInfo(k.estado).etiqueta }}</span>
                      @if (k.estado === 'NO_CORRESPONDE') { <span class="cmx-muted-txt"> · {{ k.seFactura ? 'se factura' : 'no se factura' }}</span> }
                      @if (k.motivo) { <div class="cmx-muted-txt">{{ k.motivo }}</div> }
                      @if (k.manual) { <div class="cmx-muted-txt">Agregado a mano</div> }
                      @if (aviso(k); as a) {
                        <div class="cmx-raviso" [class.is-bad]="a.tipo === 'CONTROVERSIA'" [class.is-warn]="a.tipo === 'REPROMESA'">
                          <b>{{ a.titulo }}</b><span>{{ a.texto }}</span>
                        </div>
                      }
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
          @if (pagina.total()) {
            <div class="cmx-pager">
              <label>Mostrar
                <select [value]="pagina.tamano()" (change)="pagina.cambiarTamano($any($event.target).value)">
                  @for (t of pagina.tamanos; track t) { <option [value]="t" [selected]="t === pagina.tamano()">{{ t }}</option> }
                </select>
                por página</label>
              <span class="cmx-pager-sp"></span>
              <span class="cmx-pager-info">{{ pagina.desde() }}–{{ pagina.hasta() }} de {{ pagina.total() }} · página {{ pagina.pagina() }} de {{ pagina.paginas() }}</span>
              <button type="button" class="cmx-dbtn" [disabled]="pagina.pagina() === 1" (click)="pagina.mover(-1)">‹ Anterior</button>
              <button type="button" class="cmx-dbtn" [disabled]="pagina.pagina() === pagina.paginas()" (click)="pagina.mover(1)">Siguiente ›</button>
            </div>
          }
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
            @if (repetidos(k); as r) {
              <p class="cmx-pn" style="margin:0">
                @if (aviso(k)?.tipo === 'CONTROVERSIA') { <b>Controversia:</b> este cliente aparece con más de una asesora y se le paga a una sola. }
                @else { Este cliente aparece {{ r + 1 }} veces. }
                @if (estadoNuevo() === 'CORRESPONDE') { Al guardar, {{ r === 1 ? 'el otro caso pasa' : 'los otros pasan' }} a «Duplicado». }
                @else if (estadoNuevo() === 'DUPLICADO' && r === 1) { Al guardar, el otro caso pasa a «Corresponde». }
              </p>
            }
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
  readonly filtroAviso = signal<TipoAviso | ''>('');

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
        duplicados: l.filter(c => c.estado === 'DUPLICADO').length,
        porRevisar: new Set(l.filter(c => c.estado === 'POR_REVISAR').map(c => this.documento(c.documentoCliente))).size
      };
    };
    return { LTD: de('LTD'), PKM: de('PKM') };
  });
  /** Clientes (no casos) por revisar: un cliente repetido se resuelve con una sola decisión */
  readonly porRevisar = computed(() => new Set((this.cruce()?.casos ?? []).filter(c => c.estado === 'POR_REVISAR')
    .map(c => c.tipo + '|' + this.documento(c.documentoCliente))).size);

  readonly filtrados = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    const tipo = this.filtroTipo();
    const estado = this.filtroEstado();
    return (this.cruce()?.casos ?? []).filter(c =>
      (tipo === 'TODOS' || c.tipo === tipo)
      && (!estado || c.estado === estado)
      && (!this.filtroAviso() || this.aviso(c)?.tipo === this.filtroAviso())
      && (!q || [c.nombreAsesor, c.documentoCliente, c.nombreCliente].some(x => x?.toLowerCase().includes(q))));
  });
  /** La tabla de casos, de a 10 / 15 / 20 */
  readonly pagina = new Paginado(this.filtrados);

  /** Los casos de cada cliente por tipo: con 2 o más hay repromesa (misma asesora) o controversia (asesoras distintas) */
  readonly grupos = computed(() => {
    const m = new Map<string, CasoCruce[]>();
    for (const c of this.cruce()?.casos ?? []) {
      const clave = c.tipo + '|' + this.documento(c.documentoCliente);
      m.set(clave, [...(m.get(clave) ?? []), c]);
    }
    return m;
  });

  /** Clientes con repromesa y con controversia sin decidir (una por cliente, no por caso) */
  readonly avisos = computed(() => {
    const casos = this.cruce()?.casos ?? [];
    const clientes = (t: TipoAviso, soloPendientes: boolean) => new Set(casos
      .filter(c => this.aviso(c)?.tipo === t && (!soloPendientes || c.estado === 'POR_REVISAR'))
      .map(c => c.tipo + '|' + this.documento(c.documentoCliente))).size;
    return { repromesas: clientes('REPROMESA', false), controversias: clientes('CONTROVERSIA', true) };
  });

  readonly nuevoValido = computed(() => {
    const n = this.nuevo();
    return !!n && n.idUsuario != null && !!n.documentoCliente.trim() && !!n.motivo.trim();
  });

  constructor() {
    // Otra búsqueda o filtro: de vuelta a la primera página
    effect(() => {
      this.busqueda(); this.filtroTipo(); this.filtroEstado(); this.filtroAviso();
      untracked(() => this.pagina.reiniciar());
    });
    // Se vuelve a leer al cambiar de período o con cada recálculo
    effect(() => {
      const p = this.reporte().periodo;
      void p.fechaCalculo;
      untracked(() => this.cargar());
    });
  }

  /**
   * El aviso de Cashi en palabras claras, a partir de su nota:
   * «Repromesa · misma deuda: …» (misma asesora, vale 1 LTD) o «Controversia: …» (asesoras distintas, se decide a quién pagar)
   */
  aviso(k: CasoCruce): { tipo: TipoAviso; titulo: string; texto: string } | null {
    const grupo = this.grupos().get(k.tipo + '|' + this.documento(k.documentoCliente)) ?? [];
    if (grupo.length > 1) {
      const asesoras = new Set(grupo.map(c => c.idUsuario));
      if (k.tipo === 'LTD' && asesoras.size === 1) {
        const total = grupo.reduce((t, c) => t + (c.montoPago ?? 0), 0);
        return {
          tipo: 'REPROMESA',
          titulo: k.estado === 'CORRESPONDE' ? 'Repromesa · esta es la LTD que cuenta' : 'Repromesa · ya se contó en la otra promesa',
          texto: `Misma deuda pagada en partes: ${grupo.length} promesas, S/ ${total.toFixed(2)} pagados en total. Vale 1 LTD.`
        };
      }
      const nombres = [...new Set(grupo.map(c => c.nombreAsesor ?? 'Sin nombre'))].join(' y ');
      const pendiente = grupo.some(c => c.estado === 'POR_REVISAR');
      return {
        tipo: 'CONTROVERSIA',
        titulo: pendiente ? 'Controversia · elige a quién se le paga' : 'Controversia · decidida',
        texto: `El cliente aparece con ${nombres}. Se le paga a una sola.`
      };
    }
    const n = k.nota;
    if (!n || n.startsWith('Aparece ') || n.startsWith('Repromesa') || n.startsWith('Controversia')) {
      return null;
    }
    return { tipo: 'OTRO', titulo: 'Aviso', texto: n };
  }

  verAviso(t: TipoAviso): void {
    this.filtroEstado.set('');
    this.filtroAviso.set(t);
  }

  estadoInfo(e: EstadoCasoCruce) {
    return ESTADOS[e] ?? ESTADOS.POR_REVISAR;
  }

  ayudaEstado(e: EstadoCasoCruce): string {
    switch (e) {
      case 'CORRESPONDE': return 'Cuenta para su bono.';
      case 'NO_CORRESPONDE': return 'No cuenta para su bono. Escribe el motivo.';
      default: return 'Es el mismo cliente de otro caso: no cuenta.';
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
    const id = this.reporte().periodo.id;
    const estado = this.estadoNuevo();
    const peticiones = [this.service.revisarCasoCruce(id, k.id, { estado, motivo: this.motivo().trim() || null, seFactura: this.seFactura() })];
    // Un cliente repetido se resuelve con una sola decisión: si este corresponde, los otros pendientes son duplicados;
    // si este es duplicado y queda uno solo pendiente, ese es el que corresponde
    const otros = this.repetidosPendientes(k);
    if (estado === 'CORRESPONDE') {
      otros.forEach(o => peticiones.push(this.service.revisarCasoCruce(id, o.id,
        { estado: 'DUPLICADO', motivo: o.idUsuario === k.idUsuario ? 'Repromesa: la misma deuda pagada en partes cuenta como 1 LTD'
            : 'Controversia: se le paga a ' + (k.nombreAsesor ?? 'otra asesora'), seFactura: false })));
    } else if (estado === 'DUPLICADO' && otros.length === 1) {
      peticiones.push(this.service.revisarCasoCruce(id, otros[0].id, { estado: 'CORRESPONDE', motivo: null, seFactura: true }));
    }
    const extra = peticiones.length > 1 ? ' (y su repetido)' : '';
    this.ejecutar(concat(...peticiones).pipe(last()), 'Caso actualizado' + extra + ' · bonos recalculados', () => this.revisando.set(null));
  }

  /** Cuántos otros casos pendientes tiene el mismo cliente (0 = no está repetido) */
  repetidos(k: CasoCruce): number {
    return this.repetidosPendientes(k).length;
  }

  /** Los otros casos del mismo cliente y tipo que nadie revisó todavía */
  private repetidosPendientes(k: CasoCruce): CasoCruce[] {
    const doc = this.documento(k.documentoCliente);
    return (this.cruce()?.casos ?? []).filter(c => c.id !== k.id && c.tipo === k.tipo && c.estado === 'POR_REVISAR'
      && this.documento(c.documentoCliente) === doc);
  }

  private documento(d: string | null): string {
    return (d ?? '').trim().toUpperCase().replace(/^0+/, '');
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

  /** 2026-11-12 → 12/11/2026 */
  fecha(iso: string | null): string {
    return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—';
  }

  /** FINANCIERA_OH → Financiera Oh; las siglas (BCP) quedan en mayúsculas */
  canal(c: string | null): string {
    if (!c) {
      return '—';
    }
    const siglas = ['BCP', 'BBVA', 'IBK', 'BN', 'CMAC'];
    return c.split(/[_\s]+/).map(w => siglas.includes(w.toUpperCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  }
}
