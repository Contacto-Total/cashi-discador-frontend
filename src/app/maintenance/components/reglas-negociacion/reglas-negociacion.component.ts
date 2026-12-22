import { ChangeDetectionStrategy, Component, OnInit, computed, inject, output, signal } from '@angular/core';
import { NgClass } from '@angular/common';
import { forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { LucideAngularModule } from 'lucide-angular';
import { MenuPermissionService } from '../../../core/services/menu-permission.service';
import { ToastService } from '../../../shared/services/toast.service';
import { BotonDirective } from '../../../shared/ui/boton.directive';
import { NombrePropioPipe } from '../../../shared/ui/nombre-propio.pipe';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { EtiquetaSubcartera, PanelSubcarterasComponent, SubcarteraPanel } from '../../../shared/ui/panel-subcarteras.component';
import { TarjetaDirective } from '../../../shared/ui/tarjeta.directive';
import { TenantService } from '../../services/tenant.service';
import { PortfolioService } from '../../services/portfolio.service';
import { MontoCatalogo, ReglasNegociacionService } from '../../services/reglas-negociacion.service';

/** Una subcartera a la que se le pueden configurar montos. */
interface Ambito {
  cliente: string;
  cartera: string;
  subId: number;
  subcartera: string;
  idInquilino: number;
  idCartera: number;
}

/** Un monto tal como se edita: si se ofrece, en qué días del mes y hasta cuántas cuotas. */
interface Fila extends MontoCatalogo {
  ofrece: boolean;
  dias: string;
  cuotas: string;
}

/** Los plazos que el bot propone con ese tope: con cuatro o menos, de uno en uno. */
const PELDANOS = [2, 6, 12, 18];
const CORTOS = [2, 3, 4];

@Component({
  selector: 'app-reglas-negociacion',
  standalone: true,
  imports: [NgClass, LucideAngularModule, BotonDirective, TarjetaDirective, PageHeaderComponent, PanelSubcarterasComponent, NombrePropioPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'cashi-pantalla @container/reglas flex min-h-0 flex-1 flex-col gap-3' },
  templateUrl: './reglas-negociacion.component.html'
})
export class ReglasNegociacionComponent implements OnInit {
  private readonly api = inject(ReglasNegociacionService);
  private readonly clientesApi = inject(TenantService);
  private readonly carterasApi = inject(PortfolioService);
  private readonly subsApi = inject(PortfolioService);
  private readonly menusAcc = inject(MenuPermissionService);
  private readonly toast = inject(ToastService);

  /** Dentro de Bot de voz, vuelve a las colas. */
  readonly volver = output<void>();
  readonly LISTA = 'h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-[.875rem] text-foreground';

  readonly ambito = signal<Ambito[]>([]);
  readonly sub = signal<number>(0);
  readonly filas = signal<Fila[]>([]);
  readonly minSoles = signal<string>('');
  readonly minDolares = signal<string>('');
  /** Cuántas veces la primera cuota supera a las siguientes; vacío = sin cuota de entrada. */
  readonly veces = signal<string>('');
  readonly dias = signal<string>('');
  readonly redondeo = signal<string>('');
  readonly calendario = signal<string>('');
  readonly diasPorDefecto = signal<number>(2);
  readonly cargando = signal(false);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);
  /** Lo guardado, para saber si hay cambios sin comparar campo a campo. */
  private readonly original = signal<string>('');

  readonly actual = computed(() => this.ambito().find(a => a.subId === this.sub()) ?? null);
  readonly clientes = computed(() => [...new Set(this.ambito().map(a => a.cliente))]);
  readonly carteras = computed(() => [...new Set(this.ambito().filter(a => a.cliente === this.actual()?.cliente).map(a => a.cartera))]);
  readonly deLaCartera = computed(() => this.ambito().filter(a => a.cliente === this.actual()?.cliente && a.cartera === this.actual()?.cartera));

  readonly panelSubs = computed<SubcarteraPanel[]>(() =>
    this.ambito().map(a => ({ id: a.subId, cliente: a.cliente, cartera: a.cartera, subcartera: a.subcartera })));
  readonly etiquetasPanel = computed(() => {
    const etiquetas: Record<number, EtiquetaSubcartera> = {};
    const id = this.sub();
    if (id) {
      const total = this.filas().length;
      const n = this.filas().filter(f => f.ofrece).length;
      etiquetas[id] = { texto: total ? `${n} de ${total}` : 'sin montos', tono: 'neutra' };
    }
    return etiquetas;
  });

  /** Las que se ofrecen, de mayor a menor importe no se sabe aquí: manda el orden del catálogo. */
  readonly ofrecidos = computed(() => this.filas().filter(f => f.ofrece));
  /** La cartera cobra en dólares si trabaja con los importes de cancelación del banco. */
  readonly conDolares = computed(() => this.filas().some(f => f.campo.startsWith('importe_cancelacion')));
  readonly cambios = computed(() => this.serializar() !== this.original());
  readonly invalido = computed(() => this.ofrecidos().some(f => !this.diasBien(f.dias) || !this.cuotasBien(f.cuotas)));
  readonly resumen = computed(() => {
    if (this.invalido()) return 'Revisa los días y las cuotas de los montos que se ofrecen';
    if (!this.cambios()) return 'Sin cambios';
    return 'Cambios sin guardar';
  });

  puede(accion: 'VER' | 'EDITAR'): boolean {
    return this.menusAcc.puede('BOT_VOZ', accion);
  }

  ngOnInit(): void {
    this.cargarAmbito();
  }

  private cargarAmbito(): void {
    this.cargando.set(true);
    const activo = (v: unknown) => Number(v) !== 0;
    forkJoin({
      clientes: this.clientesApi.getAllTenants(),
      subs: this.subsApi.getAllSubPortfolios(),
      trabajadas: this.api.getSubcarterasConReglas()
    }).pipe(
      switchMap(({ clientes, subs: todas, trabajadas }) => {
        const ids = new Set(trabajadas);
        const subs = todas.filter(s => ids.has(s.id));
        const activos = clientes.filter(c => activo(c.isActive));
        const carteras$ = activos.map(c => this.carterasApi.getPortfoliosByTenant(c.id).pipe(catchError(() => of([]))));
        return (carteras$.length ? forkJoin(carteras$) : of([])).pipe(map(porCliente => ({ activos, porCliente, subs })));
      })
    ).subscribe({
      next: ({ activos, porCliente, subs }) => {
        const ambito: Ambito[] = [];
        activos.forEach((c, i) => (porCliente[i] ?? []).forEach(p => subs
          .filter(s => s.portfolioId === p.id && activo(s.isActive))
          .forEach(s => ambito.push({
            cliente: c.tenantName, cartera: p.portfolioName, subId: s.id,
            subcartera: s.subPortfolioName, idInquilino: c.id, idCartera: p.id
          }))));
        ambito.sort((a, b) => a.cliente.localeCompare(b.cliente, 'es') || a.subcartera.localeCompare(b.subcartera, 'es'));
        this.ambito.set(ambito);
        this.cargando.set(false);
        if (ambito.length) this.elegirSub(ambito[0].subId);
        else this.error.set('No hay subcarteras a las que puedas acceder.');
      },
      error: () => {
        this.cargando.set(false);
        this.error.set('No se pudieron cargar las subcarteras.');
      }
    });
  }

  private cargarMontos(): void {
    const a = this.actual();
    if (!a) return;
    this.cargando.set(true);
    this.error.set(null);
    this.api.getReglas(a.subId, a.idInquilino, a.idCartera).subscribe({
      next: datos => {
        const guardado = this.parsear(datos.escalonesCastigo || '');
        this.filas.set((datos.montos || []).map(m => ({
          ...m,
          ofrece: !!guardado[m.campo],
          dias: guardado[m.campo]?.dias ?? '',
          cuotas: guardado[m.campo]?.cuotas ?? ''
        })));
        this.minSoles.set(datos.pagoMinimo == null ? '' : String(datos.pagoMinimo));
        this.minDolares.set(datos.pagoMinimoDolares == null ? '' : String(datos.pagoMinimoDolares));
        this.veces.set(datos.vecesPrimeraCuota == null ? '' : String(datos.vecesPrimeraCuota));
        this.dias.set(datos.diasPrimeraCuota == null ? '' : String(datos.diasPrimeraCuota));
        this.redondeo.set(datos.reparto ?? '');
        this.calendario.set(datos.calendario ?? '');
        this.diasPorDefecto.set(datos.diasPorDefecto ?? 2);
        this.original.set(this.serializar());
        this.cargando.set(false);
      },
      error: () => {
        this.cargando.set(false);
        this.filas.set([]);
        this.error.set('No se pudieron cargar las reglas de esta subcartera.');
      }
    });
  }

  /** `capital@1-7:18` → días y cuotas de cada campo. */
  private parsear(texto: string): Record<string, { dias: string; cuotas: string }> {
    const out: Record<string, { dias: string; cuotas: string }> = {};
    for (const token of texto.split(',')) {
      let resto = token.trim();
      if (!resto) continue;
      let cuotas = '';
      const puntos = resto.lastIndexOf(':');
      if (puntos > 0) {
        cuotas = resto.slice(puntos + 1).trim();
        resto = resto.slice(0, puntos).trim();
      }
      const [campo, dias] = resto.split('@');
      if (campo) out[campo] = { dias: dias ?? '', cuotas };
    }
    return out;
  }

  /** Lo que se guarda, y a la vez la huella con la que se detectan los cambios. */
  private serializar(): string {
    const escalones = this.filas().filter(f => f.ofrece).map(f => {
      const dias = f.dias.trim();
      const cuotas = f.cuotas.trim();
      return `${f.campo}${dias ? '@' + dias : ''}${cuotas ? ':' + cuotas : ''}`;
    }).join(',');
    return [escalones, this.minSoles().trim(), this.minDolares().trim(),
            this.veces().trim(), this.dias().trim(), this.redondeo(), this.calendario()].join('|');
  }

  diasBien(valor: string): boolean {
    const v = (valor || '').trim();
    return !v || /^\d{1,2}(-\d{1,2})?$/.test(v);
  }

  cuotasBien(valor: string): boolean {
    const v = (valor || '').trim();
    return !v || (/^\d{1,2}$/.test(v) && +v >= 1 && +v <= 48);
  }

  /**
   * Solo el capital entra por días del mes: es lo único que el flujo resuelve así.
   * Si otro monto ya los trae guardados se deja editarlos, para no borrar en silencio
   * una configuración que alguien puso a mano.
   */
  porDias(f: Fila): boolean {
    return f.campo === 'capital' || !!f.dias.trim();
  }

  orden(f: Fila): number {
    return this.ofrecidos().indexOf(f) + 1;
  }

  /** La cifra de un campo de texto, o null si está vacío o a medio escribir. */
  private cifra(valor: string): number | null {
    const n = parseFloat(String(valor ?? '').replace(',', '.'));
    return isFinite(n) ? n : null;
  }

  /** La cartera cobra cuota de entrada: la primera vale más que las siguientes. */
  readonly conEntrada = computed(() => (this.cifra(this.veces()) ?? 0) > 0);
  /** La cuota de entrada es de las carteras de la financiera; el banco reparte en partes iguales. */
  readonly usaEntrada = computed(() => !this.conDolares());

  /** Con una deuda de ejemplo, qué entrada saldría y cuánto cada cuota siguiente. */
  readonly ejemplo = computed(() => {
    const k = this.cifra(this.veces()) ?? 0;
    if (k <= 0) return null;
    const total = 10000, n = 12;
    const primera = k * total / (n - 1 + k);
    return { primera, resto: (total - primera) / (n - 1), n };
  });

  moneda(valor: number): string {
    return 'S/ ' + valor.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /** En qué cuotas repartiría ese tope, con la cuota mínima puesta. */
  reparto(f: Fila): string {
    const tope = +(f.cuotas || 0) || 18;
    const piso = +(this.minSoles() || 0);
    const tabla = tope <= 4 ? CORTOS : PELDANOS;
    const pasos = tabla.filter(n => n <= tope);
    if (!pasos.includes(tope)) pasos.push(tope);
    return pasos.length && piso >= 0 ? pasos.join(' · ') : 'pago único';
  }

  elegirCliente(cliente: string): void {
    const primera = this.ambito().find(a => a.cliente === cliente);
    if (primera) this.elegirSub(primera.subId);
  }

  elegirCartera(cartera: string): void {
    const primera = this.ambito().find(a => a.cliente === this.actual()?.cliente && a.cartera === cartera);
    if (primera) this.elegirSub(primera.subId);
  }

  elegirSub(id: number | string): void {
    const n = Number(id);
    if (!n || n === this.sub()) {
      if (n) return;
      return;
    }
    this.sub.set(n);
    this.cargarMontos();
  }

  ofrecer(f: Fila, si: boolean): void {
    if (si && !f.enFlujo) return;
    this.filas.update(filas => filas.map(x => x.campo === f.campo ? { ...x, ofrece: si } : x));
  }

  cambiarDias(f: Fila, valor: string): void {
    this.filas.update(filas => filas.map(x => x.campo === f.campo ? { ...x, dias: valor } : x));
  }

  cambiarCuotas(f: Fila, valor: string): void {
    this.filas.update(filas => filas.map(x => x.campo === f.campo ? { ...x, cuotas: valor } : x));
  }

  descartar(): void {
    this.cargarMontos();
  }

  guardar(): void {
    const a = this.actual();
    if (!a || this.invalido()) return;
    this.guardando.set(true);
    const escalones = this.serializar().split('|')[0];
    this.api.guardar(a.subId, {
      escalonesCastigo: escalones,
      pagoMinimo: this.cifra(this.minSoles()),
      pagoMinimoDolares: this.cifra(this.minDolares()),
      vecesPrimeraCuota: this.cifra(this.veces()),
      diasPrimeraCuota: this.cifra(this.dias()),
      reparto: this.redondeo() || null,
      calendario: this.calendario() || null
    }).subscribe({
      next: () => {
        this.guardando.set(false);
        this.original.set(this.serializar());
        this.toast.success('Reglas guardadas');
      },
      error: (err) => {
        this.guardando.set(false);
        this.toast.error(err?.error?.error || 'No se pudieron guardar las reglas');
      }
    });
  }
}
