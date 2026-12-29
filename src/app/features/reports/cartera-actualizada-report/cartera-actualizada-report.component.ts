import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { Subscription, timer, switchMap, takeWhile } from 'rxjs';
import { ComisionesService } from '../../../comisiones/services/comisiones.service';
import { Cartera, Inquilino, Subcartera } from '../../../comisiones/models/comision.model';
import { AppNumberPipe } from '@/shared/pipes/format.pipes';
import { CargaCartera, CarteraActualizadaReportService, EstadoDescarga, OpcionDescarga } from './cartera-actualizada-report.service';

/** Máximo de días por consulta y por descarga (REQ-2026-0049). */
const MAX_DIAS = 31;

/**
 * REQ-2026-0049: Reportes > Cartera actualizada. Lista las carteras que se subieron en un rango de
 * días y descarga, por cada día marcado, el mismo archivo que se subió más las columnas de gestión.
 */
@Component({
  selector: 'app-cartera-actualizada-report',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, AppNumberPipe],
  template: `
    <div class="min-h-screen bg-gray-100 dark:bg-gray-900 p-4 md:p-6">
      <div class="mb-6">
        <h1 class="text-2xl font-bold text-gray-800 dark:text-white flex items-center gap-3">
          <lucide-angular name="file-spreadsheet" [size]="28" class="text-purple-500"></lucide-angular>
          Cartera actualizada
        </h1>
        <p class="text-gray-500 dark:text-gray-400 mt-1">
          Descarga la cartera que se subió cada día, con las columnas de gestión
        </p>
      </div>

      <!-- Filtros -->
      <div class="bg-white dark:bg-gray-800 rounded-xl shadow-md p-4 mb-4">
        <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4 items-end">
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Proveedor *</label>
            <select [(ngModel)]="idProveedor" (ngModelChange)="onProveedorChange($event)" class="campo">
              <option [ngValue]="null">Seleccione</option>
              @for (p of proveedores(); track p.id) {
                <option [ngValue]="p.id">{{ p.nombreInquilino }}</option>
              }
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Cartera *</label>
            <select [(ngModel)]="idCartera" (ngModelChange)="onCarteraChange($event)" [disabled]="!idProveedor" class="campo">
              <option [ngValue]="null">Seleccione</option>
              @for (c of carteras(); track c.id) {
                <option [ngValue]="c.id">{{ c.nombreCartera }}</option>
              }
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Subcartera *</label>
            <select [(ngModel)]="idSubcartera" (ngModelChange)="onSubcarteraChange($event)" [disabled]="!idCartera" class="campo">
              <option [ngValue]="null">Seleccione</option>
              @for (s of subcarteras(); track s.id) {
                <option [ngValue]="s.id">{{ s.nombreSubcartera }}</option>
              }
            </select>
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Desde *</label>
            <input type="date" [(ngModel)]="desde" class="campo" />
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Hasta *</label>
            <input type="date" [(ngModel)]="hasta" class="campo" />
          </div>
          <div>
            <button type="button" (click)="buscar()" [disabled]="buscando() || descargando() || !idSubcartera"
              class="w-full px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium
                     disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
              <lucide-angular name="search" [size]="16"></lucide-angular>
              {{ buscando() ? 'Buscando...' : 'Buscar' }}
            </button>
          </div>
        </div>
        @if (error()) {
          <p class="mt-3 text-sm text-red-600 dark:text-red-400">{{ error() }}</p>
        }
      </div>

      <!-- Última cartera cargada -->
      @if (idSubcartera && ultimaConsultada()) {
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-md px-4 py-3 mb-4 text-sm text-gray-700 dark:text-gray-300">
          @if (ultima(); as u) {
            <span class="font-semibold text-gray-800 dark:text-white mr-3">Última cartera cargada</span>
            <span class="mr-4"><span class="text-gray-500 mr-1.5">Fecha de la cartera:</span>{{ fecha(u.fechaCartera) }}</span>
            <span class="mr-4"><span class="text-gray-500 mr-1.5">Subida el:</span>{{ fechaHora(u.fechaSubida) }}</span>
            <span><span class="text-gray-500 mr-1.5">Archivo:</span>{{ u.nombreArchivo || '-' }}</span>
          } @else {
            <span class="text-gray-500">Todavía no hay carteras guardadas en esta subcartera.</span>
          }
        </div>
      }

      <!-- Carteras del rango -->
      @if (buscado()) {
        <div class="bg-white dark:bg-gray-800 rounded-xl shadow-md overflow-hidden">
          <div class="flex flex-wrap gap-1 px-4 pt-3 border-b border-gray-200 dark:border-gray-700" role="tablist">
            @for (o of OPCIONES; track o.valor) {
              <button type="button" role="tab" [attr.aria-selected]="opcion() === o.valor" (click)="elegirOpcion(o.valor)"
                [disabled]="descargando()"
                class="px-4 py-2 -mb-px text-sm font-medium border-b-2 transition-colors disabled:cursor-not-allowed"
                [class.border-purple-600]="opcion() === o.valor" [class.text-purple-700]="opcion() === o.valor"
                [class.dark:text-purple-300]="opcion() === o.valor"
                [class.border-transparent]="opcion() !== o.valor" [class.text-gray-500]="opcion() !== o.valor"
                [class.hover:text-gray-700]="opcion() !== o.valor" [class.dark:text-gray-400]="opcion() !== o.valor">
                {{ o.texto }}
                <span class="ml-1.5 px-1.5 py-0.5 rounded text-xs bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">{{ delTipo(o.valor).length }}</span>
              </button>
            }
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-gray-200 dark:border-gray-700">
            <span class="text-sm text-gray-600 dark:text-gray-400">
              {{ opcionActual().detalle }} · {{ visibles().length }} {{ visibles().length === 1 ? 'cartera' : 'carteras' }} · {{ marcadas().size }} marcadas
            </span>
            <button type="button" (click)="descargar()" [disabled]="marcadas().size === 0 || descargando()"
              class="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium text-sm
                     disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2">
              <lucide-angular name="download" [size]="16"></lucide-angular>
              {{ textoDescarga() }}
            </button>
          </div>

          <p class="px-4 py-2 text-xs text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
            Se descarga en CSV (separado por punto y coma). Para ver completas las cuentas y los códigos largos en Excel,
            ábrelo desde Datos &gt; Desde texto/CSV y marca esas columnas como Texto.
          </p>

          @if (descarga(); as d) {
            <div class="px-4 py-2 text-sm border-b border-gray-200 dark:border-gray-700"
              [class.text-gray-600]="d.estado === 'PROCESANDO'" [class.dark:text-gray-300]="d.estado === 'PROCESANDO'"
              [class.text-green-700]="d.estado === 'LISTO'" [class.text-red-600]="d.estado === 'ERROR'">
              {{ d.estado === 'ERROR' && d.avisos.length ? 'No se pudo armar ningún archivo.' : d.mensaje }}
              @for (a of d.avisos; track $index) {
                <div class="text-amber-700 dark:text-amber-400">{{ a }}</div>
              }
            </div>
          }

          @if (visibles().length === 0) {
            <p class="px-4 py-8 text-center text-gray-500 dark:text-gray-400 text-sm">{{ opcionActual().vacio }}</p>
          } @else {
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead class="bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs uppercase">
                  <tr>
                    <th class="px-3 py-2 w-10 text-left">
                      <input type="checkbox" [checked]="todasMarcadas()" (change)="marcarTodas($any($event.target).checked)" />
                    </th>
                    <th class="px-3 py-2 text-left">Fecha de la cartera</th>
                    @if (opcion() === 'GESTION') {
                      <th class="px-3 py-2 text-left">Tipo</th>
                    }
                    <th class="px-3 py-2 text-left">Archivo</th>
                    <th class="px-3 py-2 text-left">Subida el</th>
                    <th class="px-3 py-2 text-right">Registros</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-700 text-gray-700 dark:text-gray-300">
                  @for (c of visibles(); track c.id) {
                    <tr class="hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer" (click)="alternar(c.id)">
                      <td class="px-3 py-2"><input type="checkbox" [checked]="marcadas().has(c.id)" (click)="$event.stopPropagation(); alternar(c.id)" /></td>
                      <td class="px-3 py-2">{{ fecha(c.fechaCartera) }}</td>
                      @if (opcion() === 'GESTION') {
                        <td class="px-3 py-2">{{ c.tipo === 'INICIAL' ? 'Inicial' : 'Diaria' }}</td>
                      }
                      <td class="px-3 py-2">{{ c.nombreArchivo || '-' }}</td>
                      <td class="px-3 py-2">{{ fechaHora(c.fechaSubida) }}</td>
                      <td class="px-3 py-2 text-right">{{ c.registros | appNumber }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .campo {
      width: 100%; padding: 0.5rem 0.75rem; border: 1px solid rgb(209 213 219); border-radius: 0.5rem;
      background: white; color: rgb(17 24 39);
    }
    .campo:disabled { opacity: .5; cursor: not-allowed; }
    :host-context(.dark) .campo { background: rgb(55 65 81); border-color: rgb(75 85 99); color: white; }
  `]
})
export class CarteraActualizadaReportComponent implements OnInit, OnDestroy {
  private readonly comisiones = inject(ComisionesService);
  private readonly service = inject(CarteraActualizadaReportService);

  proveedores = signal<Inquilino[]>([]);
  carteras = signal<Cartera[]>([]);
  subcarteras = signal<Subcartera[]>([]);
  idProveedor: number | null = null;
  idCartera: number | null = null;
  idSubcartera: number | null = null;
  desde = '';
  hasta = '';

  ultima = signal<CargaCartera | null>(null);
  ultimaConsultada = signal(false);
  cargas = signal<CargaCartera[]>([]);
  marcadas = signal<Set<number>>(new Set());
  buscando = signal(false);
  buscado = signal(false);
  error = signal<string | null>(null);
  descarga = signal<EstadoDescarga | null>(null);
  descargando = computed(() => this.descarga()?.estado === 'PROCESANDO');
  /**
   * Una pestaña por tipo de descarga, cada una con solo las cargas que le sirven: Asignación = carga
   * inicial tal como se subió; Diaria = carga diaria tal como se subió; con gestión = lo que pidió Rita.
   */
  readonly OPCIONES: { valor: OpcionDescarga; texto: string; detalle: string; vacio: string }[] = [
    { valor: 'ASIGNACION', texto: 'Asignación (inicial)', detalle: 'El archivo de la carga inicial, tal como se subió',
      vacio: 'No se subió ninguna carga inicial en ese rango.' },
    { valor: 'DIARIA', texto: 'Diaria', detalle: 'El archivo de cada carga diaria, tal como se subió',
      vacio: 'No se subió ninguna carga diaria en ese rango.' },
    { valor: 'GESTION', texto: 'Cartera con gestión', detalle: 'El archivo subido más las columnas de gestión',
      vacio: 'No se subieron carteras en ese rango.' }
  ];
  opcion = signal<OpcionDescarga>('GESTION');
  opcionActual = computed(() => this.OPCIONES.find(o => o.valor === this.opcion())!);
  visibles = computed(() => this.delTipo(this.opcion()));
  todasMarcadas = computed(() => this.visibles().length > 0 && this.marcadas().size === this.visibles().length);
  textoDescarga = computed(() => {
    if (this.descargando()) return 'Preparando...';
    return this.marcadas().size > 1 ? 'Descargar (.zip)' : 'Descargar CSV';
  });

  private sondeo?: Subscription;

  ngOnInit(): void {
    const hoy = this.iso(new Date());
    this.desde = hoy;
    this.hasta = hoy;
    this.comisiones.obtenerInquilinos().subscribe({
      next: data => this.proveedores.set(data),
      error: err => console.error('Error cargando proveedores:', err)
    });
  }

  ngOnDestroy(): void {
    this.sondeo?.unsubscribe();
  }

  onProveedorChange(id: number | null): void {
    this.idCartera = null;
    this.carteras.set([]);
    this.onCarteraChange(null);
    if (id) {
      this.comisiones.obtenerCarteras(id).subscribe({ next: data => this.carteras.set(data) });
    }
  }

  onCarteraChange(id: number | null): void {
    this.idSubcartera = null;
    this.subcarteras.set([]);
    this.onSubcarteraChange(null);
    if (id) {
      this.comisiones.obtenerSubcarteras(id).subscribe({ next: data => this.subcarteras.set(data) });
    }
  }

  onSubcarteraChange(id: number | null): void {
    this.limpiarResultado();
    this.ultima.set(null);
    this.ultimaConsultada.set(false);
    if (id) {
      this.service.ultima(id).subscribe({
        next: u => { this.ultima.set(u); this.ultimaConsultada.set(true); },
        error: err => this.error.set(this.mensaje(err, 'No se pudo leer la última cartera cargada.'))
      });
    }
  }

  buscar(): void {
    // Una búsqueda nueva, válida o no, quita la anterior: la tabla siempre es la de las fechas elegidas
    this.limpiarResultado();
    const problema = this.validar();
    if (problema) {
      this.error.set(problema);
      return;
    }
    this.buscando.set(true);
    this.service.cargas(this.idSubcartera!, this.desde, this.hasta).subscribe({
      next: data => {
        this.cargas.set(data);
        this.buscado.set(true);
        this.buscando.set(false);
      },
      error: err => {
        this.error.set(this.mensaje(err, 'No se pudo consultar las carteras.'));
        this.buscando.set(false);
      }
    });
  }

  private validar(): string | null {
    if (!this.idSubcartera) return 'Elige la subcartera.';
    if (!this.desde || !this.hasta) return 'Elige las fechas desde y hasta.';
    if (this.hasta < this.desde) return 'La fecha hasta no puede ser anterior a la fecha desde.';
    if (this.dias(this.desde, this.hasta) > MAX_DIAS) {
      return `El rango no puede pasar de ${MAX_DIAS} días. Elige un rango menor.`;
    }
    return null;
  }

  alternar(id: number): void {
    const s = new Set(this.marcadas());
    s.has(id) ? s.delete(id) : s.add(id);
    this.marcadas.set(s);
  }

  /** Las cargas que sirven para esa descarga: con gestión sirve cualquiera. */
  delTipo(o: OpcionDescarga): CargaCartera[] {
    if (o === 'ASIGNACION') return this.cargas().filter(c => c.tipo === 'INICIAL');
    if (o === 'DIARIA') return this.cargas().filter(c => c.tipo !== 'INICIAL');
    return this.cargas();
  }

  /** Al cambiar de pestaña se quitan las marcas y el resultado anterior, para no bajar lo de otra pestaña. */
  elegirOpcion(o: OpcionDescarga): void {
    if (o === this.opcion() || this.descargando()) return;
    this.sondeo?.unsubscribe();
    this.opcion.set(o);
    this.marcadas.set(new Set());
    this.descarga.set(null);
  }

  marcarTodas(marcar: boolean): void {
    this.marcadas.set(marcar ? new Set(this.visibles().map(c => c.id)) : new Set());
  }

  descargar(): void {
    if (!this.idSubcartera || this.marcadas().size === 0) return;
    // En el orden de la tabla, para que el zip salga ordenado por fecha
    const ids = this.visibles().filter(c => this.marcadas().has(c.id)).map(c => c.id);
    if (ids.length === 0) return;
    this.sondeo?.unsubscribe();
    this.service.iniciarDescarga(this.idSubcartera, ids, [this.opcion()]).subscribe({
      next: d => {
        this.descarga.set(d);
        this.sondeo = timer(3000, 3000).pipe(
          switchMap(() => this.service.estadoDescarga(d.id)),
          takeWhile(e => e.estado === 'PROCESANDO', true)
        ).subscribe({
          next: e => {
            this.descarga.set(e);
            if (e.estado === 'LISTO') this.bajarArchivo(e);
          },
          error: err => this.descarga.set({ ...d, estado: 'ERROR', mensaje: this.mensaje(err, 'Se perdió la descarga. Vuelve a intentarlo.') })
        });
      },
      error: err => this.descarga.set({
        id: '', estado: 'ERROR', avisos: [], nombreArchivo: null,
        mensaje: this.mensaje(err, 'No se pudo iniciar la descarga.')
      })
    });
  }

  private bajarArchivo(e: EstadoDescarga): void {
    this.service.archivo(e.id).subscribe({
      next: resp => {
        const url = URL.createObjectURL(resp.body as Blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = e.nombreArchivo || 'cartera.csv';
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.descarga.set({ ...e, estado: 'ERROR', mensaje: 'El archivo ya no está disponible. Vuelve a descargarlo.' })
    });
  }

  private limpiarResultado(): void {
    this.sondeo?.unsubscribe();
    this.cargas.set([]);
    this.marcadas.set(new Set());
    this.buscado.set(false);
    this.descarga.set(null);
    this.error.set(null);
  }

  fecha(iso: string | null): string {
    if (!iso) return '-';
    const [y, m, d] = iso.substring(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }

  fechaHora(iso: string | null): string {
    if (!iso) return '-';
    return `${this.fecha(iso)} ${iso.substring(11, 16)}`;
  }

  private iso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private dias(desde: string, hasta: string): number {
    return Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1;
  }

  private mensaje(err: any, porDefecto: string): string {
    return err?.error?.message || porDefecto;
  }
}
