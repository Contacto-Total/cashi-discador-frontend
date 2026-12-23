import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AppNumberPipe, AppDateTimePipe } from '@/shared/pipes/format.pipes';
import { ToastService } from '@/shared/services/toast.service';
import { ComisionesService } from '../services/comisiones.service';
import { BonoAdicional, ReportePeriodo } from '../models/comision.model';
import { mensajeError } from '../comisiones.util';
import { CmxIconComponent } from './cmx-icon.component';

/**
 * Bonos adicionales (REQ-092, reunión del 17/12/2026): extras que Rita da por fuera de las reglas (por ejemplo, una
 * campaña del día). Cada uno lleva persona, monto, motivo y forma de pago; se suma a los bonos de la persona y se ve
 * en su sustento. Agregar o quitar uno recalcula el período.
 */
@Component({
  selector: 'cmx-bonos-adicionales',
  standalone: true,
  imports: [CmxIconComponent, AppNumberPipe, AppDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="cmx-card cmx-enter" style="--i:3;margin-top:16px">
      <div class="cmx-card-h cmx-cruce-h">
        <span>Bonos adicionales <span class="cmx-count">{{ bonos().length }}</span></span>
        @if (!soloLectura()) {
          <button type="button" class="cmx-btn cmx-btn-sec" style="margin-left:auto" [disabled]="ocupado()" (click)="abrir()"><cmx-icon name="plus" [size]="14" /> Agregar bono adicional</button>
        }
      </div>
      <div class="cmx-card-b">
        <p class="cmx-hint" style="margin-top:0"><span>Extras que no salen de una regla, por ejemplo una campaña del día. Se suman a los bonos de la persona y se ven en su sustento con el motivo.</span></p>
        <div class="cmx-tablewrap">
          <table class="cmx-table">
            <thead>
              <tr><th>Persona</th><th class="n">Monto</th><th>Forma de pago</th><th>Motivo</th><th>Registrado por</th><th></th></tr>
            </thead>
            <tbody>
              @for (b of bonos(); track b.id) {
                <tr>
                  <td>{{ b.nombreParticipante }}</td>
                  <td class="n">S/ {{ b.monto | appNumber:'1.2-2' }}</td>
                  <td>{{ b.formaPago === 'EFECTIVO' ? 'Efectivo' : 'Tarjeta de alimentos' }}</td>
                  <td>{{ b.motivo }}</td>
                  <td>{{ b.creadoPor || '—' }}<div class="cmx-muted-txt">{{ b.fechaCreacion | appDateTime }}</div></td>
                  <td class="n">
                    @if (!soloLectura()) {
                      <button type="button" class="cmx-btn cmx-btn-link" [disabled]="ocupado()" (click)="quitar(b)">Quitar</button>
                    }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="empty">Sin bonos adicionales en este mes.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>

    @if (nuevo(); as n) {
      <div class="cmx-scrim cmx-modal-scrim" (click)="nuevo.set(null)">
        <div class="cmx-modal" role="dialog" aria-modal="true" aria-labelledby="cmx-ba-titulo" (click)="$event.stopPropagation()">
          <div class="cmx-modal-h">
            <div>
              <div class="cmx-eyebrow">Bono adicional</div>
              <b id="cmx-ba-titulo">Agregar un extra con su motivo</b>
            </div>
            <button type="button" class="cmx-icon-btn" (click)="nuevo.set(null)" aria-label="Cerrar"><cmx-icon name="x" [size]="16" /></button>
          </div>
          <div class="cmx-modal-b">
            <div class="cmx-grid2">
              <div class="cmx-field">
                <label for="cmx-ba-persona">Persona</label>
                <select id="cmx-ba-persona" (change)="cambiar({ idUsuario: +$any($event.target).value || null })">
                  <option value="" [selected]="n.idUsuario == null">Elige a quién</option>
                  @for (p of personas(); track p.idUsuario) { <option [value]="p.idUsuario" [selected]="n.idUsuario === p.idUsuario">{{ p.nombre }}</option> }
                </select>
              </div>
              <div class="cmx-field">
                <label for="cmx-ba-monto">Monto (S/)</label>
                <input id="cmx-ba-monto" type="number" min="0" step="5" [value]="n.monto ?? ''"
                       (input)="cambiar({ monto: $any($event.target).value === '' ? null : +$any($event.target).value })" />
              </div>
              <div class="cmx-field">
                <label for="cmx-ba-forma">Forma de pago</label>
                <select id="cmx-ba-forma" (change)="cambiar({ formaPago: $any($event.target).value })">
                  <option value="TARJETA_ALIMENTOS" [selected]="n.formaPago === 'TARJETA_ALIMENTOS'">Tarjeta de alimentos</option>
                  <option value="EFECTIVO" [selected]="n.formaPago === 'EFECTIVO'">Efectivo</option>
                </select>
              </div>
            </div>
            <div class="cmx-field">
              <label for="cmx-ba-motivo">Motivo</label>
              <textarea id="cmx-ba-motivo" rows="3" maxlength="300" placeholder="Ej.: campaña del 14/11, recaudó más de S/ 5,500 en el día"
                        [value]="n.motivo" (input)="cambiar({ motivo: $any($event.target).value })"></textarea>
            </div>
          </div>
          <div class="cmx-modal-f">
            <button type="button" class="cmx-btn cmx-btn-sec" (click)="nuevo.set(null)">Cancelar</button>
            <button type="button" class="cmx-btn cmx-btn-act" [disabled]="ocupado() || !valido()" (click)="guardar()">
              <cmx-icon name="check" [size]="15" /> {{ ocupado() ? 'Recalculando…' : 'Agregar y recalcular' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  host: { '(document:keydown.escape)': 'nuevo.set(null)' }
})
export class BonosAdicionalesComponent {
  private readonly service = inject(ComisionesService);
  private readonly toast = inject(ToastService);

  readonly reporte = input.required<ReportePeriodo>();
  readonly soloLectura = input(false);
  /** Cada cambio recalcula: la página vuelve a cargar los resultados */
  readonly recalculado = output<void>();

  readonly bonos = signal<BonoAdicional[]>([]);
  readonly ocupado = signal(false);
  readonly nuevo = signal<{ idUsuario: number | null; monto: number | null; motivo: string; formaPago: 'EFECTIVO' | 'TARJETA_ALIMENTOS' } | null>(null);

  readonly personas = computed(() => [...this.reporte().participantes].sort((a, b) => a.nombre.localeCompare(b.nombre)));
  readonly valido = computed(() => {
    const n = this.nuevo();
    return !!n && n.idUsuario != null && (n.monto ?? 0) > 0 && !!n.motivo.trim();
  });

  constructor() {
    effect(() => {
      const id = this.reporte().periodo.id;
      void this.reporte().periodo.fechaCalculo;
      untracked(() => this.service.bonosAdicionales(id).subscribe({
        next: l => this.bonos.set(l),
        error: e => this.toast.error(mensajeError(e, 'No se pudieron cargar los bonos adicionales.'))
      }));
    });
  }

  abrir(): void {
    this.nuevo.set({ idUsuario: null, monto: null, motivo: '', formaPago: 'TARJETA_ALIMENTOS' });
  }

  cambiar(cambio: Partial<NonNullable<ReturnType<typeof this.nuevo>>>): void {
    this.nuevo.update(n => n ? { ...n, ...cambio } : n);
  }

  guardar(): void {
    const n = this.nuevo();
    if (!n || !this.valido()) {
      return;
    }
    this.ejecutar(this.service.agregarBonoAdicional(this.reporte().periodo.id,
      { idUsuario: n.idUsuario!, monto: n.monto!, motivo: n.motivo.trim(), formaPago: n.formaPago }), 'Bono adicional agregado · recalculado');
  }

  quitar(b: BonoAdicional): void {
    if (!confirm(`¿Quitar el bono adicional de S/ ${b.monto} a ${b.nombreParticipante}?`)) {
      return;
    }
    this.ejecutar(this.service.quitarBonoAdicional(this.reporte().periodo.id, b.id), 'Bono adicional quitado · recalculado');
  }

  private ejecutar(peticion: ReturnType<ComisionesService['bonosAdicionales']>, exito: string): void {
    this.ocupado.set(true);
    peticion.subscribe({
      next: l => {
        this.ocupado.set(false);
        this.bonos.set(l);
        this.nuevo.set(null);
        this.toast.success(exito);
        this.recalculado.emit();
      },
      error: e => {
        this.ocupado.set(false);
        this.toast.error(mensajeError(e, 'No se pudo guardar el bono adicional.'));
      }
    });
  }
}
