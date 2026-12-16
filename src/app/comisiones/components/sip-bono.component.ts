import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { BonoPeriodo, NivelBono, ParticipanteComision, PeriodoComision } from '../models/comision.model';
import { FORMAS_PAGO, MINIMO_SIP, codigoPeriodo, formaPagoBono, truncar2 } from '../comisiones.util';
import { CmxIconComponent } from './cmx-icon.component';

/** Un participante en el reparto del Bono SIP, con su % y lo que recibiría */
interface FilaReparto {
  idUsuario: number;
  nombre: string;
  esSupervisor: boolean;
  recibe: boolean;
  porcentaje: number;
  monto: number | null;
  /** Asesor marcado que no llega al mínimo de su meta individual (con el último recálculo) */
  noLlega?: boolean;
}

/**
 * Cuerpo de la tarjeta del Bono SIP (REQ-092): resumen del mes, (1) tabla de SIP (escribir o cargar desde Excel) y
 * (2) reparto por grupo o por persona, con lo que recibiría cada uno según el último recálculo.
 */
@Component({
  selector: 'cmx-sip-bono',
  standalone: true,
  imports: [CmxIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cmx-bcard-b">
      <!-- Tabla de SIP -->
      <div>
        <div class="cmx-sip-th">
          <div class="cmx-bsub" style="margin:0">Tabla de SIP: desde qué % de la Meta SIP → cuánto paga</div>
          @if (!soloLectura()) {
            <span class="cmx-sip-acts2">
              <button type="button" class="cmx-btn cmx-btn-link" (click)="descargarPlantilla()"><cmx-icon name="download" [size]="14" /> Plantilla Excel</button>
              <label class="cmx-btn cmx-btn-link">
                <cmx-icon name="upload" [size]="14" /> Cargar Excel de SIP
                <input type="file" accept=".xlsx,.xls,.csv" hidden (change)="cargar($event)" />
              </label>
            </span>
          }
        </div>
        @for (n of bono().niveles; track $index; let j = $index) {
          <div class="cmx-brow">
            desde
            <span class="cmx-money is-short">
              <input type="number" min="0" max="999.99" step="1" [value]="n.desde" [disabled]="soloLectura()"
                     [attr.aria-label]="'Nivel ' + (j + 1) + ': desde %'" (input)="cambiarNivel(j, 'desde', $any($event.target).value)" />
              <span class="is-suffix">%</span>
            </span>
            →
            <span class="cmx-money">
              <span>S/</span>
              <input type="number" min="0" step="100" [value]="n.monto" [disabled]="soloLectura()"
                     [attr.aria-label]="'Nivel ' + (j + 1) + ': bono'" (input)="cambiarNivel(j, 'monto', $any($event.target).value)" />
            </span>
            @if (j === rangoMes()) { <span class="cmx-sip-pill">Este mes</span> }
            @if (!soloLectura()) {
              <button type="button" class="cmx-bdel" (click)="quitarNivel(j)" aria-label="Quitar nivel"><cmx-icon name="x" [size]="14" /></button>
            }
          </div>
        } @empty {
          <div class="cmx-brow cmx-muted-txt">Sin niveles todavía: escríbelos o carga el Excel de SIP.</div>
        }
        @if (!soloLectura()) {
          <button type="button" class="cmx-btn cmx-btn-link" style="margin-top:6px" (click)="agregarNivel()"><cmx-icon name="plus" [size]="14" /> Agregar nivel</button>
        }
        <p class="cmx-pn" style="margin:4px 0 0">Paga solo el nivel más alto al que llega el equipo. El sobrecumplimiento es otro bono.</p>
      </div>

      <!-- Cómo se reparte -->
      <div>
        <div class="cmx-bsub">Cómo se reparte</div>
        <div class="cmx-grid2">
          <label class="cmx-opt">
            <input type="radio" [name]="'cmx-sip-rep'" [checked]="!porPersona()" [disabled]="soloLectura()" (change)="cambiarReparto('GRUPO')" />
            <span><b>Por grupo</b><span>Un % para los asesores y otro para el supervisor</span></span>
          </label>
          <label class="cmx-opt">
            <input type="radio" [name]="'cmx-sip-rep'" [checked]="porPersona()" [disabled]="soloLectura()" (change)="cambiarReparto('PERSONA')" />
            <span><b>Por persona</b><span>Escribes el % de cada uno (suma 100 %)</span></span>
          </label>
        </div>
        @if (!porPersona()) {
          <div class="cmx-sip-split">
            Asesores
            <span class="cmx-money is-short">
              <input type="number" min="0" max="100" step="5" [value]="bono().porcentajeAsesores" [disabled]="soloLectura()"
                     aria-label="% para los asesores" (input)="cambiarGrupo('porcentajeAsesores', $any($event.target).value)" />
              <span class="is-suffix">%</span>
            </span>
            · Supervisor
            <span class="cmx-money is-short">
              <input type="number" min="0" max="100" step="5" [value]="bono().porcentajeSupervisor" [disabled]="soloLectura()"
                     aria-label="% para el supervisor" (input)="cambiarGrupo('porcentajeSupervisor', $any($event.target).value)" />
              <span class="is-suffix">%</span>
            </span>
          </div>
          <div class="cmx-grid2" style="margin-top:8px">
            <label class="cmx-opt">
              <input type="radio" [name]="'cmx-sip-ase'" [checked]="!segunAvance()" [disabled]="soloLectura()" (change)="cambio.emit({ repartoAsesores: 'IGUALES' })" />
              <span><b>Partes iguales</b><span>La parte de los asesores se divide igual</span></span>
            </label>
            <label class="cmx-opt">
              <input type="radio" [name]="'cmx-sip-ase'" [checked]="segunAvance()" [disabled]="soloLectura()" (change)="cambio.emit({ repartoAsesores: 'AVANCE' })" />
              <span><b>Según su avance</b><span>Recibe más quien avanzó más en su meta</span></span>
            </label>
          </div>
          <div class="cmx-sip-split" style="margin-top:8px">
            Solo recibe el asesor que llega al
            <span class="cmx-money is-short">
              <input type="number" min="1" max="999" step="5" [value]="minimo()" [disabled]="soloLectura()"
                     aria-label="% mínimo de su meta individual" (input)="cambiarMinimo($any($event.target).value)" />
              <span class="is-suffix">%</span>
            </span>
            de su meta. Si no llega, su parte va a los demás.
          </div>
        }
      </div>

      <!-- Cómo va el mes -->
      <div>
        <div class="cmx-bsub">Cómo va el mes</div>
        <div class="cmx-sip-now">
          <div>
            <span class="cmx-sip-lbl">Meta SIP</span>
            <b class="cmx-sip-big">{{ metaSip() != null ? soles(metaSip()!) : '—' }}</b>
            <span class="cmx-sip-sub">{{ metaSip() != null ? 'Del Reporte de Producción' : sinGuardar() ? 'Se ve al guardar el bono' : 'Falta: sin ella no paga' }}</span>
          </div>
          <div>
            <span class="cmx-sip-lbl">Logró el equipo</span>
            <b class="cmx-sip-big">{{ total() != null ? soles(total()!) : '—' }}</b>
            <span class="cmx-sip-sub">{{ total() != null ? 'Al último recálculo' : 'Recalcula para verlo' }}</span>
          </div>
          <div>
            <span class="cmx-sip-lbl">Alcance</span>
            <b class="cmx-sip-big">{{ alcance() != null ? alcance() + ' %' : '—' }}</b>
            <span class="cmx-sip-sub">{{ textoRango() }}</span>
          </div>
          <div [class.is-ok]="bonoMes() > 0">
            <span class="cmx-sip-lbl">Bono a repartir</span>
            <b class="cmx-sip-big">{{ alcance() != null ? soles(bonoMes()) : '—' }}</b>
            <span class="cmx-sip-sub">{{ formaPago() }}</span>
          </div>
        </div>
        @if (metaSip() == null && sinGuardar()) {
          <p class="cmx-pn" style="margin:6px 0 0">Pulsa «Guardar bonos» para traer la Meta SIP y lo que logró el equipo.</p>
        } @else if (metaSip() == null) {
          <p class="cmx-pn" style="margin:6px 0 0">La Meta SIP se escribe en Reportes › Producción › Configuración de meta.</p>
        }
      </div>

      <!-- Quién lo recibe -->
      <div>
        <div class="cmx-bsub">Quién lo recibe</div>
        <table class="cmx-table">
          <thead>
            <tr>
              @if (!porPersona()) { <th style="width:34px"></th> }
              <th>Participante</th><th>Rol</th><th class="n">% del bono</th><th class="n">Recibe</th>
            </tr>
          </thead>
          <tbody>
            @for (f of filas(); track f.idUsuario) {
              <tr [class.is-muted]="!f.recibe || f.noLlega">
                @if (!porPersona()) {
                  <td>
                    @if (!f.esSupervisor) {
                      <input type="checkbox" [checked]="f.recibe" [disabled]="soloLectura()" [attr.aria-label]="'Recibe ' + f.nombre"
                             (change)="alternarAsesor(f.idUsuario)" />
                    }
                  </td>
                }
                <td>{{ f.nombre }}@if (f.noLlega) { <span class="cmx-muted-txt"> · no llega al {{ minimo() }} %</span> }</td>
                <td><span class="cmx-tag" [class.cmx-tag-a]="!f.esSupervisor" [class.cmx-tag-b]="f.esSupervisor">{{ f.esSupervisor ? 'Supervisor' : 'Asesor' }}</span></td>
                <td class="n">
                  @if (porPersona()) {
                    <span class="cmx-money is-short">
                      <input type="number" min="0" max="100" step="5" [value]="f.porcentaje" [disabled]="soloLectura()"
                             [attr.aria-label]="'% de ' + f.nombre" (input)="cambiarPersona(f.idUsuario, $any($event.target).value)" />
                      <span class="is-suffix">%</span>
                    </span>
                  } @else {
                    {{ f.recibe && !f.noLlega ? f.porcentaje + ' %' : '—' }}
                  }
                </td>
                <td class="n">{{ f.monto != null && f.recibe && !f.noLlega ? soles(f.monto) : '—' }}</td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="empty">Todavía no hay participantes en el periodo.</td></tr>
            }
          </tbody>
          <tfoot>
            <tr class="cmx-sip-tot">
              @if (!porPersona()) { <td></td> }
              <td>Total</td><td></td>
              <td class="n" [class.is-bad]="sumaPorcentajes() !== 100">{{ sumaPorcentajes() }} %{{ sumaPorcentajes() === 100 ? ' ✓' : '' }}</td>
              <td class="n">{{ alcance() != null ? soles(sumaMontos()) : '—' }}</td>
            </tr>
          </tfoot>
        </table>
        <p class="cmx-pn">
          {{ porPersona() ? 'Quien se agregue después entra con 0 %.' : 'Quien se agregue después entra marcado; desmárcalo si no le corresponde.' }}
          @if (total() == null) { Lo que recibe cada uno se ve después de recalcular. }
        </p>
      </div>
    </div>
  `
})
export class SipBonoComponent {
  readonly bono = input.required<BonoPeriodo>();
  readonly periodo = input.required<PeriodoComision>();
  readonly participantes = input.required<ParticipanteComision[]>();
  readonly soloLectura = input(false);

  readonly cambio = output<Partial<BonoPeriodo>>();
  /** Mensaje de la carga del Excel (éxito o error) */
  readonly aviso = output<{ ok: boolean; texto: string }>();

  /** Bono SIP recién agregado: la Meta SIP llega recién al guardarlo */
  readonly sinGuardar = computed(() => this.bono().id == null);
  readonly metaSip = computed(() => this.periodo().metaSip ?? null);
  readonly total = computed(() => this.periodo().totalSubcartera ?? null);
  readonly porPersona = computed(() => this.bono().reparto === 'PERSONA');
  readonly segunAvance = computed(() => this.bono().repartoAsesores === 'AVANCE');
  readonly minimo = computed(() => this.bono().porcentajeMetaIndividual ?? MINIMO_SIP);
  readonly formaPago = computed(() => FORMAS_PAGO[formaPagoBono(this.bono())]);

  /** Rangos válidos ordenados por «desde» */
  readonly tabla = computed(() => this.bono().niveles
    .filter(n => n.desde != null && n.monto != null)
    .sort((a, b) => a.desde - b.desde));

  /** total ÷ Meta SIP × 100, cortado a 2 decimales (como el backend) */
  readonly alcance = computed(() => {
    const meta = this.metaSip();
    const total = this.total();
    return meta && meta > 0 && total != null ? truncar2(total * 100 / meta) : null;
  });

  /** La barra llega hasta el mayor entre 100 %, el último rango + 10 y el alcance */
  readonly escalaBarra = computed(() => Math.max(100, ...this.tabla().map(n => n.desde + 10), this.alcance() ?? 0));
  readonly anchoBarra = computed(() => Math.min(100, Math.max(0, (this.alcance() ?? 0) * 100 / this.escalaBarra())));

  /** Índice (en bono().niveles) del rango en que cae el alcance; -1 si no llega a ninguno */
  readonly rangoMes = computed(() => {
    const a = this.alcance();
    if (a == null) {
      return -1;
    }
    let mejor = -1;
    this.bono().niveles.forEach((n, j) => {
      if (n.desde != null && a >= n.desde && (mejor < 0 || n.desde > this.bono().niveles[mejor].desde)) {
        mejor = j;
      }
    });
    return mejor;
  });

  readonly bonoMes = computed(() => {
    const j = this.rangoMes();
    return j >= 0 ? this.bono().niveles[j].monto ?? 0 : 0;
  });

  readonly textoRango = computed(() => {
    const a = this.alcance();
    if (a == null) {
      return this.metaSip() == null ? (this.sinGuardar() ? 'Se ve al guardar el bono' : 'Sin Meta SIP') : 'Recalcula para verlo';
    }
    const j = this.rangoMes();
    if (j < 0) {
      return 'No llega al primer rango';
    }
    const h = this.hasta(j);
    return 'Rango ' + this.bono().niveles[j].desde + ' %' + (h === 'a más' ? ' a más' : ' – ' + h.replace('hasta ', ''));
  });

  readonly filas = computed<FilaReparto[]>(() => {
    const b = this.bono();
    const lista = [...this.participantes()].sort((x, y) =>
      x.rol === y.rol ? x.nombre.localeCompare(y.nombre) : x.rol === 'ASESOR' ? -1 : 1);
    const bonoMes = this.alcance() != null ? this.bonoMes() : null;
    if (this.porPersona()) {
      const pct = new Map((b.porcentajes ?? []).map(r => [r.idUsuario, r.porcentaje]));
      return lista.map(p => {
        const porcentaje = pct.get(p.idUsuario) ?? 0;
        return {
          idUsuario: p.idUsuario, nombre: p.nombre, esSupervisor: p.rol === 'SUPERVISOR', recibe: porcentaje > 0, porcentaje,
          monto: bonoMes != null ? redondear(bonoMes * porcentaje / 100) : null
        };
      });
    }
    // Con el último recálculo: quién llega al mínimo de su meta individual y su avance
    const minimo = this.minimo();
    const avance = (p: ParticipanteComision) => p.porcentajeCumplimiento ?? 0;
    const llega = (p: ParticipanteComision) => !p.calculado || avance(p) >= minimo;
    const marcados = lista.filter(p => p.rol === 'ASESOR' && !b.excluidos.includes(p.idUsuario));
    const cobran = marcados.filter(llega);
    const sumaAvance = cobran.reduce((s, p) => s + avance(p), 0);
    const pctA = b.porcentajeAsesores ?? 0;
    const pctS = b.porcentajeSupervisor ?? 0;
    const parte = (p: ParticipanteComision) => !cobran.length ? 0
      : this.segunAvance() && sumaAvance > 0 ? avance(p) / sumaAvance : 1 / cobran.length;
    return lista.map(p => {
      const esSupervisor = p.rol === 'SUPERVISOR';
      const recibe = esSupervisor || !b.excluidos.includes(p.idUsuario);
      const noLlega = !esSupervisor && recibe && !llega(p);
      const porcentaje = esSupervisor ? pctS : noLlega ? 0 : redondear(pctA * parte(p));
      const monto = bonoMes == null ? null
        : esSupervisor ? redondear(bonoMes * pctS / 100) : noLlega ? 0 : redondear(bonoMes * pctA / 100 * parte(p));
      return { idUsuario: p.idUsuario, nombre: p.nombre, esSupervisor, recibe, porcentaje, monto, noLlega };
    });
  });

  readonly sumaPorcentajes = computed(() => {
    const b = this.bono();
    const suma = this.porPersona()
      ? (b.porcentajes ?? []).filter(r => this.participantes().some(p => p.idUsuario === r.idUsuario))
        .reduce((s, r) => s + (r.porcentaje ?? 0), 0)
      : (b.porcentajeAsesores ?? 0) + (b.porcentajeSupervisor ?? 0);
    return redondear(suma);
  });

  readonly sumaMontos = computed(() => redondear(this.filas().filter(f => f.recibe && !f.noLlega).reduce((s, f) => s + (f.monto ?? 0), 0)));

  soles(valor: number): string {
    return 'S/ ' + valor.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /** «hasta X %»: el «desde» del rango siguiente; el último, «a más» */
  hasta(j: number): string {
    const desde = this.bono().niveles[j]?.desde;
    const siguientes = this.bono().niveles.map(n => n.desde).filter(d => d != null && desde != null && d > desde);
    return siguientes.length ? 'hasta ' + Math.min(...siguientes) + ' %' : 'a más';
  }

  cambiarMinimo(valor: string): void {
    const n = Number(valor);
    this.cambio.emit({ porcentajeMetaIndividual: valor === '' || !Number.isFinite(n) ? MINIMO_SIP : n });
  }

  cambiarNivel(j: number, campo: keyof NivelBono, valor: string): void {
    const n = valor === '' ? null : Number(valor);
    this.cambio.emit({
      niveles: this.bono().niveles.map((x, k) => k === j ? { ...x, [campo]: n != null && Number.isFinite(n) ? n : null } : x)
    });
  }

  agregarNivel(): void {
    const niveles = this.bono().niveles;
    const tope = niveles.reduce((m, x) => Math.max(m, x.desde ?? 0), 0);
    const monto = niveles.reduce((m, x) => Math.max(m, x.monto ?? 0), 0);
    this.cambio.emit({ niveles: [...niveles, { desde: tope + 5, monto: monto || 500, montoSegundo: null }] });
  }

  quitarNivel(j: number): void {
    this.cambio.emit({ niveles: this.bono().niveles.filter((_, k) => k !== j) });
  }

  cambiarReparto(reparto: 'GRUPO' | 'PERSONA'): void {
    if (reparto === this.bono().reparto) {
      return;
    }
    if (reparto === 'GRUPO') {
      this.cambio.emit({
        reparto, porcentajeAsesores: this.bono().porcentajeAsesores ?? 60, porcentajeSupervisor: this.bono().porcentajeSupervisor ?? 40,
        repartoAsesores: this.bono().repartoAsesores ?? 'IGUALES', porcentajeMetaIndividual: this.bono().porcentajeMetaIndividual ?? MINIMO_SIP
      });
      return;
    }
    // Por persona arranca con lo que da el reparto por grupo, para no empezar de cero
    const filas = this.filas();
    this.cambio.emit({
      reparto,
      porcentajes: filas.filter(f => f.recibe && f.porcentaje > 0).map(f => ({ idUsuario: f.idUsuario, porcentaje: f.porcentaje }))
    });
  }

  cambiarGrupo(campo: 'porcentajeAsesores' | 'porcentajeSupervisor', valor: string): void {
    const n = valor === '' ? null : Number(valor);
    this.cambio.emit({ [campo]: n != null && Number.isFinite(n) ? n : null });
  }

  alternarAsesor(idUsuario: number): void {
    const ex = this.bono().excluidos;
    this.cambio.emit({ excluidos: ex.includes(idUsuario) ? ex.filter(x => x !== idUsuario) : [...ex, idUsuario] });
  }

  cambiarPersona(idUsuario: number, valor: string): void {
    const n = valor === '' ? 0 : Number(valor);
    const resto = (this.bono().porcentajes ?? []).filter(r => r.idUsuario !== idUsuario);
    this.cambio.emit({ porcentajes: Number.isFinite(n) && n > 0 ? [...resto, { idUsuario, porcentaje: n }] : resto });
  }

  descargarPlantilla(): void {
    const filas = this.tabla().length ? this.tabla() : [{ desde: 80, monto: 700 }];
    const hoja = XLSX.utils.aoa_to_sheet([['Desde (%)', 'Bono (S/)'], ...filas.map(n => [n.desde, n.monto])]);
    hoja['!cols'] = [{ wch: 14 }, { wch: 14 }];
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Tabla SIP');
    const datos = XLSX.write(libro, { bookType: 'xlsx', type: 'array' });
    const p = this.periodo();
    saveAs(new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `Tabla_SIP_${codigoPeriodo(p.anio, p.mes)}.xlsx`);
  }

  async cargar(evento: Event): Promise<void> {
    const entrada = evento.target as HTMLInputElement;
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) {
      return;
    }
    try {
      const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
      const filas = XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[libro.SheetNames[0]], { header: 1, defval: '', raw: true });
      const resultado = leerTablaSip(filas);
      if ('error' in resultado) {
        this.aviso.emit({ ok: false, texto: resultado.error });
        return;
      }
      this.cambio.emit({ niveles: resultado.niveles.map(n => ({ ...n, montoSegundo: null })) });
      this.aviso.emit({ ok: true, texto: `Tabla de SIP cargada: ${resultado.niveles.length} rangos · revisa y guarda` });
    } catch {
      this.aviso.emit({ ok: false, texto: 'No se pudo leer el archivo. Usa la plantilla (.xlsx).' });
    }
  }
}

function redondear(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

/** Número de una celda: 80, «80%», «80% - 85%» (toma el primero), «1,200», «S/ 1,200.00» */
function numeroCelda(valor: unknown): number | null {
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? valor : null;
  }
  const m = String(valor ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/**
 * Tabla de SIP de la hoja: la cabecera tiene una columna con «desde» o «alcance» y otra con «bono». Si todos los
 * «desde» son ≤ 1 se leen como fracción (celdas con formato %) y se pasan a %.
 */
export function leerTablaSip(filas: unknown[][]): { niveles: { desde: number; monto: number }[] } | { error: string } {
  const normal = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const cab = filas.findIndex(f => f.some(c => /desde|alcance/.test(normal(c))) && f.some(c => /bono/.test(normal(c))));
  if (cab < 0) {
    return { error: 'El archivo no tiene las columnas «Desde (%)» y «Bono (S/)». Descarga la plantilla.' };
  }
  const colDesde = filas[cab].findIndex(c => /desde|alcance/.test(normal(c)));
  const colBono = filas[cab].findIndex(c => /bono/.test(normal(c)));
  const leidas: { fila: number; desde: number | null; monto: number | null }[] = [];
  for (let i = cab + 1; i < filas.length; i++) {
    const f = filas[i];
    if (normal(f[colDesde]) === '' && normal(f[colBono]) === '') {
      continue;
    }
    leidas.push({ fila: i + 1, desde: numeroCelda(f[colDesde]), monto: numeroCelda(f[colBono]) });
  }
  if (!leidas.length) {
    return { error: 'El archivo no tiene rangos debajo de la cabecera.' };
  }
  const fraccion = leidas.every(l => l.desde != null && l.desde > 0 && l.desde <= 1);
  const niveles: { desde: number; monto: number }[] = [];
  for (const l of leidas) {
    const desde = l.desde != null && fraccion ? redondear(l.desde * 100) : l.desde;
    if (desde == null || desde <= 0 || desde > 999.99) {
      return { error: `Fila ${l.fila}: el «desde» tiene que ser un % mayor que 0.` };
    }
    if (l.monto == null || l.monto <= 0) {
      return { error: `Fila ${l.fila}: el bono tiene que ser un monto mayor que 0.` };
    }
    if (niveles.some(n => n.desde === desde)) {
      return { error: `Fila ${l.fila}: el «desde» ${desde} % está repetido.` };
    }
    niveles.push({ desde: redondear(desde), monto: redondear(l.monto) });
  }
  return { niveles: niveles.sort((a, b) => a.desde - b.desde) };
}
