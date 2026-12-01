import { Component, OnDestroy, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import * as XLSX from 'xlsx';
import { AlcanceBloqueo, BlacklistCashiService, FilaCarga, VistaPrevia } from './blacklist-cashi.service';
import { MOTIVO_MAX, chipTipo, errorTexto, iconoTipo, plural, tipoTexto, bloquearScrollFondo, liberarScrollFondo,
} from './blacklist-formato';
import { ToastService } from '../../shared/services/toast.service';

/** Igual que el nombre que arma el back para la plantilla. */
function slug(s: string): string {
  return (s || '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

type Filtro = 'todas' | 'ok' | 'mal';

/** REQ-043: carga masiva en tres pasos: plantilla, archivo y revisión. */
@Component({
  selector: 'app-carga-masiva',
  standalone: true,
  imports: [FormsModule, LucideAngularModule],
  template: `
  <div class="fixed inset-0 z-[1000] overscroll-contain flex items-center justify-center bg-slate-950/40 p-4" (click)="cerrar.emit()">
    <div class="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
      (click)="$event.stopPropagation()" role="dialog" aria-label="Carga masiva">
      <header class="flex items-center gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
        <h2 class="text-base font-semibold">Carga masiva</h2>
        <ol class="hidden flex-1 items-center justify-center gap-2 text-xs sm:flex">
          @for (p of pasos; track p.n) {
            <li class="flex items-center gap-1.5" [class]="pasoActual() >= p.n ? 'font-medium text-slate-900 dark:text-slate-100' : 'text-slate-400'">
              <span class="grid size-5 place-items-center rounded-full text-[11px]"
                [class]="pasoActual() > p.n ? 'bg-emerald-600 text-white' : pasoActual() === p.n ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'bg-slate-200 dark:bg-slate-700'">
                @if (pasoActual() > p.n) { <lucide-angular name="check" [size]="11" [strokeWidth]="3"></lucide-angular> } @else { {{ p.n }} }</span>
              {{ p.texto }}
              @if (p.n < 3) { <span class="mx-1 h-px w-8 bg-slate-200 dark:bg-slate-700"></span> }
            </li>
          }
        </ol>
        <button type="button" (click)="cerrar.emit()" class="ml-auto rounded-lg p-[6px] text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label="Cerrar">
          <lucide-angular name="x" [size]="18"></lucide-angular></button>
      </header>

      @if (!vista()) {
        <!-- 1 Plantilla · 2 Archivo -->
        <div class="grid gap-5 overflow-y-auto overscroll-contain px-6 py-6 md:grid-cols-2">
          <section class="flex flex-col rounded-2xl bg-slate-50 p-5 dark:bg-slate-800/60">
            <p class="flex items-center gap-2 text-sm font-semibold"><span [class]="numero">1</span> Llena la plantilla</p>
            <button type="button" (click)="descargarPlantilla()" [disabled]="bajando()"
              class="mt-[16px] flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-left ring-1 ring-slate-200 hover:ring-emerald-600 disabled:opacity-50 dark:bg-slate-900 dark:ring-slate-700">
              <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                <lucide-angular [name]="bajando() ? 'loader-2' : 'file-spreadsheet'" [size]="20" [class.animate-spin]="bajando()"></lucide-angular></span>
              <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium" [title]="nombrePlantilla()">{{ nombrePlantilla() }}</span>
                <span class="text-xs text-slate-500">Excel con lista desplegable</span></span>
              <lucide-angular name="download" [size]="18" class="text-emerald-700 dark:text-emerald-400"></lucide-angular>
            </button>
            <div class="mt-[16px] grid grid-cols-5 gap-1.5 text-center text-[11px]">
              @for (c of columnas; track c.nombre) {
                <div class="rounded-lg bg-white px-1 py-2 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700" [title]="c.ayuda">
                  <p class="font-semibold">{{ c.nombre }}</p><p class="mt-0.5 leading-tight text-slate-500">{{ c.corto }}</p></div>
              }
            </div>
            <p class="mt-auto pt-4 text-[11px] text-slate-500">Una fila = un bloqueo · máx. 5,000 · las filas grises son ejemplo</p>
          </section>

          <section class="flex flex-col gap-4">
            <p class="flex items-center gap-2 text-sm font-semibold"><span [class]="numero">2</span> Súbela</p>
            @if (puedeEntidad) {
              <div class="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-800">
                @for (a of alcances; track a.id) {
                  <button type="button" (click)="alcance.set(a.id)" [title]="a.ayuda"
                    class="rounded-md px-2 py-1.5" [class]="alcance() === a.id ? 'bg-white font-semibold shadow-sm dark:bg-slate-700' : 'text-slate-500'">{{ a.texto }}</button>
                }
              </div>
            }
            <label class="flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-10 text-center transition-colors"
              [class]="arrastrando() ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30' : 'border-slate-300 hover:border-emerald-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'"
              (dragover)="$event.preventDefault(); arrastrando.set(true)" (dragleave)="arrastrando.set(false)" (drop)="soltar($event)">
              <span class="grid size-12 place-items-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800">
                <lucide-angular [name]="leyendo() ? 'loader-2' : 'upload'" [size]="22" [class.animate-spin]="leyendo()"></lucide-angular></span>
              <span class="text-sm font-medium">{{ leyendo() ? 'Revisando…' : 'Arrastra el archivo o haz clic' }}</span>
              <span class="text-xs text-slate-500">.xlsx o .csv</span>
              <input type="file" accept=".xlsx,.csv" class="hidden" (change)="elegirArchivo($event)" [disabled]="leyendo()" />
            </label>
          </section>
        </div>
      } @else {
        @let v = vista()!;
        <!-- 3 Revisión -->
        <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 px-6 py-3 dark:border-slate-800">
          <lucide-angular name="file-spreadsheet" [size]="18" class="text-emerald-700 dark:text-emerald-400"></lucide-angular>
          <span class="min-w-0 max-w-64 truncate text-sm font-medium" [title]="v.archivo">{{ v.archivo }}</span>
          <button type="button" (click)="cambiarArchivo()" class="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">Cambiar</button>
          <div class="ml-auto inline-flex rounded-lg bg-slate-100 p-0.5 text-sm dark:bg-slate-800">
            @for (f of filtros(); track f.id) {
              <button type="button" (click)="filtro.set(f.id)" class="inline-flex items-center gap-1.5 rounded-md px-3 py-1"
                [class]="filtro() === f.id ? 'bg-white font-semibold shadow-sm dark:bg-slate-700' : 'text-slate-500'">
                @if (f.punto) { <span class="size-1.5 rounded-full" [class]="f.punto"></span> }
                {{ f.texto }} <span class="text-xs font-normal text-slate-400">{{ f.n }}</span></button>
            }
          </div>
        </div>

        <div class="min-h-0 flex-1 overflow-auto overscroll-contain">
          <table class="w-full min-w-[820px] text-left text-sm">
            <thead class="sticky top-0 z-10 bg-white text-[10px] uppercase tracking-wider text-slate-500 shadow-[0_1px_0_0_rgb(226_232_240)] dark:bg-slate-900 dark:shadow-[0_1px_0_0_rgb(30_41_59)]">
              <tr><th class="w-14 px-4 py-2.5 font-semibold" title="Fila del Excel">Fila</th><th class="px-3 py-2.5 font-semibold">DNI</th>
                <th class="px-3 py-2.5 font-semibold">Cliente</th><th class="px-3 py-2.5 font-semibold">Qué</th>
                <th class="px-3 py-2.5 font-semibold">Contacto</th><th class="px-3 py-2.5 font-semibold">Motivo</th>
                <th class="px-3 py-2.5 font-semibold">Hasta</th><th class="w-10 px-3 py-2.5"></th></tr>
            </thead>
            <tbody>
              @for (f of filasVisibles(); track f.fila) {
                <tr class="align-top" [class]="f.observacion ? 'bg-rose-50/40 dark:bg-rose-950/10' : f.aviso ? '' : 'border-b border-slate-100 dark:border-slate-800'">
                  <td class="px-4 py-2 tabular-nums text-slate-400">{{ f.fila }}</td>
                  <td class="px-3 py-2 font-medium tabular-nums" [class]="marca(f, 'dni')">{{ f.dni || '—' }}</td>
                  <td class="max-w-48 truncate px-3 py-2" [class]="f.cliente ? '' : 'text-slate-400'" [title]="f.cliente || ''">{{ f.cliente || '—' }}</td>
                  <td class="px-3 py-2" [class]="marca(f, 'tipo')">
                    @if (esTipo(f.tipo)) { <span [class]="chipTipo(f.tipo)"><lucide-angular [name]="iconoTipo(f.tipo)" [size]="12"></lucide-angular> {{ tipoTexto(f.tipo) }}</span> }
                    @else { {{ f.tipo || '—' }} }</td>
                  <td class="max-w-44 truncate px-3 py-2" [class]="marca(f, 'contacto')" [title]="f.contacto">{{ f.contacto || '—' }}</td>
                  <td class="max-w-56 truncate px-3 py-2" [class]="marca(f, 'motivo')" [title]="f.motivo">{{ f.motivo || '—' }}</td>
                  <td class="whitespace-nowrap px-3 py-2" [class]="marca(f, 'hasta')">{{ f.hasta || 'Sin fecha' }}</td>
                  <td class="px-3 py-2">
                    <lucide-angular [name]="f.seCarga ? 'circle-check' : 'circle-alert'" [size]="16" [class]="f.seCarga ? 'text-emerald-600' : 'text-rose-600'"
                      [title]="f.seCarga ? 'Se carga' : 'No se carga'"></lucide-angular></td>
                </tr>
                @if (f.aviso) {
                  <tr class="border-b border-slate-100 dark:border-slate-800">
                    <td></td><td colspan="7" class="px-3 pb-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                      <lucide-angular name="info" [size]="13" class="mr-1 inline align-[-2px]"></lucide-angular>{{ f.aviso }}</td>
                  </tr>
                }
                @if (f.observacion) {
                  <tr class="border-b border-slate-100 bg-rose-50/40 dark:border-slate-800 dark:bg-rose-950/10">
                    <td></td><td colspan="7" class="px-3 pb-2 text-xs font-medium text-rose-600 dark:text-rose-400">{{ f.observacion }}</td>
                  </tr>
                }
              } @empty {
                <tr><td colspan="8" class="px-4 py-10 text-center text-slate-500">{{ filtro() === 'mal' ? 'Todo está bien.' : 'Sin filas.' }}</td></tr>
              }
            </tbody>
          </table>
        </div>

        <footer class="flex flex-wrap items-center gap-3 border-t border-slate-100 px-6 py-3 dark:border-slate-800">
          @if (v.noSeCargan) {
            <button type="button" (click)="descargarObservadas()" title="Descarga las filas con error para corregirlas"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
              <lucide-angular name="download" [size]="15"></lucide-angular> Errores ({{ v.noSeCargan }})</button>
          }
          <p class="text-xs text-slate-500 dark:text-slate-400">
            @if (v.seCargan) {
              {{ resumenTipos(v) }} · {{ alcance() === 'ENTIDAD' ? 'toda la entidad' : soloSubcartera || 'esta subcartera' }}
            } @else { Corrige los errores y vuelve a subirlo. }
          </p>
          <button type="button" (click)="cargar()" [disabled]="!v.seCargan || cargando()"
            class="ml-auto rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-rose-800 disabled:opacity-40">
            {{ cargando() ? 'Cargando…' : 'Cargar ' + plural(v.seCargan, 'bloqueo', 'bloqueos') }}</button>
        </footer>
      }
    </div>
  </div>
  `,
})
export class CargaMasivaComponent implements OnDestroy {
  @Input({ required: true }) idSubcartera!: number;
  @Input() puedeEntidad = false;
  @Input() nombreEntidad = '';
  @Input() nombreSubcartera = '';
  @Input() nombreCartera = '';
  @Input() soloSubcartera = '';
  @Output() cerrar = new EventEmitter<void>();
  @Output() cargado = new EventEmitter<void>();

  readonly pasos = [{ n: 1, texto: 'Plantilla' }, { n: 2, texto: 'Archivo' }, { n: 3, texto: 'Revisión' }];
  readonly columnas = [
    { nombre: 'DNI', corto: 'Obligatorio', ayuda: 'Debe estar en la subcartera (o en la entidad, si eliges entidad)' },
    { nombre: 'Tipo', corto: 'Lista', ayuda: 'Cliente, Teléfono o Correo' },
    { nombre: 'Contacto', corto: 'Tel. o correo', ayuda: 'Vacío si el tipo es Cliente; debe ser del cliente' },
    { nombre: 'Motivo', corto: `5–${MOTIVO_MAX}`, ayuda: `Obligatorio, de 5 a ${MOTIVO_MAX} caracteres` },
    { nombre: 'Hasta', corto: 'Opcional', ayuda: 'dd/mm/aaaa; vacío = sin fecha de fin' },
  ];
  readonly alcances: { id: AlcanceBloqueo; texto: string; ayuda: string }[] = [
    { id: 'SUBCARTERA', texto: 'Esta subcartera', ayuda: 'Solo en la subcartera elegida' },
    { id: 'ENTIDAD', texto: 'Toda la entidad', ayuda: 'En todas las carteras de la entidad' },
  ];
  readonly numero = 'grid size-5 place-items-center rounded-full bg-slate-900 text-[11px] font-semibold text-white dark:bg-slate-100 dark:text-slate-900';

  readonly alcance = signal<AlcanceBloqueo>('SUBCARTERA');
  readonly archivo = signal<File | null>(null);
  readonly vista = signal<VistaPrevia | null>(null);
  readonly filtro = signal<Filtro>('todas');
  readonly leyendo = signal(false);
  readonly cargando = signal(false);
  readonly bajando = signal(false);
  readonly arrastrando = signal(false);

  readonly pasoActual = computed(() => (this.vista() ? 3 : this.archivo() ? 2 : 1));
  readonly nombrePlantilla = computed(() =>
    `plantilla_blacklist_${slug(this.nombreEntidad)}_${slug(this.nombreCartera)}_${slug(this.soloSubcartera)}.xlsx`);
  readonly filtros = computed(() => {
    const v = this.vista();
    return [
      { id: 'todas' as Filtro, texto: 'Todas', n: v?.leidas ?? 0, punto: '' },
      { id: 'ok' as Filtro, texto: 'Se cargan', n: v?.seCargan ?? 0, punto: 'bg-emerald-500' },
      { id: 'mal' as Filtro, texto: 'Con error', n: v?.noSeCargan ?? 0, punto: 'bg-rose-500' },
    ];
  });
  readonly filasVisibles = computed<FilaCarga[]>(() => {
    const v = this.vista();
    if (!v) return [];
    const f = this.filtro();
    return f === 'ok' ? v.filas.filter(x => x.seCarga) : f === 'mal' ? v.filas.filter(x => !x.seCarga) : v.filas;
  });

  readonly plural = plural;
  readonly tipoTexto = tipoTexto;
  readonly chipTipo = chipTipo;
  readonly iconoTipo = iconoTipo;

  constructor(private readonly api: BlacklistCashiService, private readonly toast: ToastService) {
    bloquearScrollFondo();
  }

  ngOnDestroy(): void {
    liberarScrollFondo();
  }

  descargarPlantilla(): void {
    this.bajando.set(true);
    this.api.plantilla(this.idSubcartera).subscribe({
      next: r => {
        this.bajando.set(false);
        const cd = r.headers.get('Content-Disposition') ?? '';
        const nombre = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? this.nombrePlantilla());
        this.guardarBlob(r.body!, nombre);
      },
      error: err => { this.bajando.set(false); this.toast.error(errorTexto(err, 'No se pudo descargar la plantilla.')); },
    });
  }

  elegirArchivo(e: Event): void {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) this.revisar(f);
  }

  soltar(e: DragEvent): void {
    e.preventDefault();
    this.arrastrando.set(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) this.revisar(f);
  }

  private revisar(f: File): void {
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      this.toast.warning('Sube un .xlsx o .csv.');
      return;
    }
    this.archivo.set(f);
    this.leyendo.set(true);
    this.api.vistaPrevia(this.idSubcartera, this.alcance(), f).subscribe({
      next: v => {
        this.leyendo.set(false);
        this.filtro.set(v.noSeCargan ? 'mal' : 'todas');
        this.vista.set(v);
      },
      error: err => { this.leyendo.set(false); this.archivo.set(null); this.toast.error(errorTexto(err, 'No se pudo leer el archivo.')); },
    });
  }

  cambiarArchivo(): void {
    this.vista.set(null);
    this.archivo.set(null);
  }

  cargar(): void {
    const f = this.archivo();
    if (!f) return;
    this.cargando.set(true);
    this.api.cargar(this.idSubcartera, this.alcance(), f).subscribe({
      next: r => {
        this.cargando.set(false);
        this.toast.success(`${plural(r.registrados, 'bloqueo registrado', 'bloqueos registrados')}.`);
        this.cargado.emit();
      },
      error: err => { this.cargando.set(false); this.toast.error(errorTexto(err, 'No se pudo cargar.')); },
    });
  }

  resumenTipos(v: VistaPrevia): string {
    return [
      v.clientes ? plural(v.clientes, 'cliente', 'clientes') : '',
      v.telefonos ? plural(v.telefonos, 'teléfono', 'teléfonos') : '',
      v.correos ? plural(v.correos, 'correo', 'correos') : '',
    ].filter(Boolean).join(', ');
  }

  /** Las filas con error, con su observación, para corregirlas y volver a subirlas. */
  descargarObservadas(): void {
    const v = this.vista();
    if (!v) return;
    const filas = v.filas.filter(f => !f.seCarga).map(f => ({
      DNI: f.dni, 'Tipo de bloqueo': tipoTexto(f.tipo), Contacto: f.contacto, Motivo: f.motivo, Hasta: f.hasta,
      Error: f.observacion ?? '', 'Fila original': f.fila,
    }));
    const hoja = XLSX.utils.json_to_sheet(filas);
    hoja['!cols'] = [{ wch: 12 }, { wch: 14 }, { wch: 26 }, { wch: 40 }, { wch: 12 }, { wch: 46 }, { wch: 10 }];
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Errores');
    const datos = XLSX.write(libro, { bookType: 'xlsx', type: 'array' });
    const base = (v.archivo || 'bloqueos').replace(/\.(xlsx|csv)$/i, '');
    this.guardarBlob(new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${base}_errores.xlsx`);
  }

  esTipo(t: string): boolean {
    return t === 'CLIENTE' || t === 'TELEFONO' || t === 'CORREO';
  }

  marca(f: FilaCarga, campo: string): string {
    return f.campoObservado === campo ? 'font-medium text-rose-700 underline decoration-rose-300 decoration-wavy underline-offset-4 dark:text-rose-300' : '';
  }

  private guardarBlob(blob: Blob, nombre: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
