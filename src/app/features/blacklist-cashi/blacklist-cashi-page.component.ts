import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { Subject, debounceTime } from 'rxjs';
import { BlacklistCashiService, CarteraOpcion, Contexto, EntidadOpcion, PaginaPersonas } from './blacklist-cashi.service';
import {
  chipTipo, contactoTexto, errorTexto, estadoDetalle, estadoTexto, fechaCorta, iconoTipo, iniciales, plural,
  puntoEstado, subtipo, tipoTexto
} from './blacklist-formato';
import { NuevoBloqueoComponent } from './nuevo-bloqueo.component';
import { CargaMasivaComponent } from './carga-masiva.component';
import { PersonaBloqueosComponent } from './persona-bloqueos.component';
import { ToastService } from '../../shared/services/toast.service';

type Vista = 'VIGENTES' | 'HISTORIAL';
const CLAVE_SUBCARTERA = 'blacklist.subcartera';

/**
 * REQ-043: Blacklist. Clientes, teléfonos y correos que no se contactan por llamadas, bots, SMS
 * ni WhatsApp; en toda la entidad o en una subcartera.
 */
@Component({
  selector: 'app-blacklist-cashi-page',
  standalone: true,
  imports: [FormsModule, LowerCasePipe, LucideAngularModule, NuevoBloqueoComponent, CargaMasivaComponent,
    PersonaBloqueosComponent],
  template: `
  <main class="min-h-screen bg-white px-4 py-6 text-slate-900 sm:px-8 dark:bg-slate-950 dark:text-slate-100">
    <div class="mx-auto max-w-[1400px]">
        <!-- Cabecera -->
        <header class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 class="text-[26px] font-semibold leading-tight tracking-tight">Blacklist</h1>
            <p class="mt-[4px] text-sm text-slate-500 dark:text-slate-400">No se llaman ni se les escribe por ningún canal.</p>
          </div>
          @if (contexto()?.puedeRegistrar && subcarteraId()) {
            <div class="flex gap-2">
              <button type="button" (click)="abrirCarga.set(true)" title="Subir muchos bloqueos desde Excel"
                class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">
                <lucide-angular name="file-spreadsheet" [size]="16"></lucide-angular> Carga masiva
              </button>
              <button type="button" (click)="bloquearA('')"
                class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-800">
                <lucide-angular name="plus" [size]="16"></lucide-angular> Nuevo bloqueo
              </button>
            </div>
          }
        </header>

        <!-- Inquilino › cartera › subcartera -->
        <div class="mt-[20px] flex flex-wrap items-end gap-2">
          <label class="flex flex-col gap-1">
            <span [class]="etiqueta">Inquilino</span>
            <select [ngModel]="entidadId()" (ngModelChange)="elegirEntidad($event)" [class]="claseSelect">
              @for (e of contexto()?.entidades ?? []; track e.id) { <option [ngValue]="e.id">{{ e.nombre }}</option> }
            </select>
          </label>
          <span class="pb-2 text-slate-300 dark:text-slate-600">›</span>
          <label class="flex flex-col gap-1">
            <span [class]="etiqueta">Cartera</span>
            <select [ngModel]="carteraId()" (ngModelChange)="elegirCartera($event)" [class]="claseSelect">
              @for (c of carteras(); track c.id) { <option [ngValue]="c.id">{{ c.nombre }}</option> }
            </select>
          </label>
          <span class="pb-2 text-slate-300 dark:text-slate-600">›</span>
          <label class="flex flex-col gap-1">
            <span [class]="etiqueta">Subcartera</span>
            <select [ngModel]="subcarteraId()" (ngModelChange)="elegirSubcartera($event)" [class]="claseSelect">
              @for (s of subcarteras(); track s.id) { <option [ngValue]="s.id">{{ s.nombre }}</option> }
            </select>
          </label>
        </div>

        @if (contexto() && !contexto()!.entidades.length) {
          <p class="mt-[32px] rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">
            Tu usuario no tiene subcarteras asignadas.
          </p>
        }

        @if (subcarteraId()) {
          <!-- Pestañas, búsqueda y filtros -->
          <div class="mt-[20px] flex flex-wrap items-center gap-3">
            <div class="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-900">
              @for (v of vistas; track v.id) {
                <button type="button" (click)="cambiarVista(v.id)" class="rounded-md px-3 py-1.5 text-sm" [title]="v.ayuda"
                  [class]="vista() === v.id ? 'bg-white font-semibold shadow-sm dark:bg-slate-800' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'">
                  {{ v.texto }} <span class="ml-1 text-xs font-normal text-slate-400">{{ v.id === 'VIGENTES' ? (pagina()?.vigentes ?? '·') : (pagina()?.historial ?? '·') }}</span>
                </button>
              }
            </div>
            <label class="flex w-full max-w-sm items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 focus-within:border-emerald-600 focus-within:bg-white dark:border-slate-700 dark:bg-slate-900">
              <lucide-angular name="search" [size]="15" class="shrink-0 text-slate-400"></lucide-angular>
              <input type="search" [ngModel]="busqueda()" (ngModelChange)="buscar($event)" placeholder="Nombre, DNI, teléfono o correo"
                class="w-full border-0 !bg-transparent py-2 text-sm shadow-none outline-none placeholder:text-slate-400 focus:ring-0" />
            </label>
            <div class="relative ml-auto">
              <button type="button" (click)="filtrosAbiertos.set(!filtrosAbiertos())"
                class="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium"
                [class]="filtrosActivos() ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'">
                <lucide-angular name="sliders-horizontal" [size]="15"></lucide-angular> Filtros
                @if (filtrosActivos()) { <span class="rounded-full bg-emerald-700 px-1.5 text-[11px] text-white">{{ filtrosActivos() }}</span> }
              </button>
              @if (filtrosAbiertos()) {
                <div class="absolute right-0 z-30 mt-[8px] w-64 rounded-xl border border-slate-200 bg-white p-[12px] shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <p [class]="etiqueta">Tipo</p>
                  <div class="mt-1.5 flex flex-wrap gap-1.5">
                    @for (o of filtrosTipo; track o.id) {
                      <button type="button" (click)="filtroTipo.set(o.id); recargar(0)" [class]="pastilla(filtroTipo() === o.id)">{{ o.texto }}</button>
                    }
                  </div>
                  <p [class]="etiqueta + ' mt-[12px]'">Dónde</p>
                  <div class="mt-1.5 flex flex-wrap gap-1.5">
                    @for (o of filtrosAlcance; track o.id) {
                      <button type="button" (click)="filtroAlcance.set(o.id); recargar(0)" [class]="pastilla(filtroAlcance() === o.id)">{{ o.texto }}</button>
                    }
                  </div>
                </div>
              }
            </div>
          </div>

          <!-- Lista: una fila por persona -->
          <div class="mt-[16px] overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table class="w-full min-w-[820px] text-left text-sm">
              <thead class="border-b border-slate-200 bg-slate-50/70 text-[10px] uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th class="px-4 py-2.5 font-semibold">Cliente</th>
                  <th class="px-3 py-2.5 font-semibold">Qué tiene bloqueado</th>
                  <th class="px-3 py-2.5 font-semibold">Dónde</th>
                  <th class="px-3 py-2.5 font-semibold">Hasta</th>
                  <th class="px-3 py-2.5 font-semibold">Último cambio</th>
                  <th class="w-8"></th>
                </tr>
              </thead>
              <tbody [class.opacity-60]="cargando() && pagina()">
                @if (cargando() && !pagina()) {
                  @for (i of [1,2,3,4,5]; track i) {
                    <tr class="border-b border-slate-100 dark:border-slate-800"><td colspan="6" class="px-4 py-4">
                      <div class="h-6 animate-pulse rounded bg-slate-100 dark:bg-slate-800" [style.width.%]="90 - i * 8"></div></td></tr>
                  }
                }
                @for (p of pagina()?.items ?? []; track p.documento) {
                  <tr (click)="abrirPersona(p.documento, p.nombreCliente)" class="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <td class="px-4 py-3">
                      <div class="flex items-center gap-3">
                        <span class="grid size-9 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
                          [class]="p.vigentes ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'">{{ iniciales(p.nombreCliente) }}</span>
                        <div class="min-w-0">
                          <p class="max-w-64 truncate font-medium" [title]="p.nombreCliente || ''">{{ p.nombreCliente || 'Sin nombre aquí' }}</p>
                          <p class="text-xs text-slate-500 dark:text-slate-400">DNI {{ p.documento }}</p>
                        </div>
                      </div>
                    </td>
                    <td class="px-3 py-3">
                      @if (!p.vigentes) {
                        <span class="text-xs text-slate-400">Nada vigente</span>
                      } @else if (p.cliente) {
                        <span [class]="chipTipo('CLIENTE')"><lucide-angular name="user-x" [size]="12"></lucide-angular> Todo el cliente</span>
                      } @else {
                        <div class="flex flex-wrap gap-1.5">
                          @if (p.telefonos) { <span [class]="chipTipo('TELEFONO')"><lucide-angular name="phone-off" [size]="12"></lucide-angular> {{ plural(p.telefonos, 'teléfono', 'teléfonos') }}</span> }
                          @if (p.correos) { <span [class]="chipTipo('CORREO')"><lucide-angular name="mail" [size]="12"></lucide-angular> {{ plural(p.correos, 'correo', 'correos') }}</span> }
                        </div>
                      }
                    </td>
                    <td class="px-3 py-3">
                      @if (p.entidad) {
                        <span class="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700 ring-1 ring-sky-100 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-900"
                          title="Todas las carteras de la entidad"><lucide-angular name="building-2" [size]="12"></lucide-angular> Toda la entidad</span>
                      } @else if (p.vigentes) { <span class="text-slate-700 dark:text-slate-300">Esta subcartera</span> }
                      @else { <span class="text-slate-400">—</span> }
                    </td>
                    <td class="px-3 py-3">
                      @if (!p.vigentes) { <span class="text-slate-400">—</span> }
                      @else { <span class="tabular-nums">{{ p.sinFecha ? 'Sin fecha' : fechaCorta(p.hasta) }}</span> }
                    </td>
                    <td class="px-3 py-3">
                      <p class="tabular-nums">{{ fechaCorta(p.ultimo) }}</p>
                      <p class="text-xs text-slate-500 dark:text-slate-400">{{ (p.usuario || '—') | lowercase }}</p>
                    </td>
                    <td class="pr-3 text-slate-300 dark:text-slate-600"><lucide-angular name="chevron-right" [size]="16"></lucide-angular></td>
                  </tr>
                }
                @if (!cargando() && pagina() && !pagina()!.items.length) {
                  <tr><td colspan="6" class="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                    <lucide-angular name="shield-check" [size]="22" class="mx-auto mb-[8px] block text-slate-300"></lucide-angular>
                    {{ busqueda() || filtroTipo() || filtroAlcance() ? 'Sin resultados.' : (vista() === 'VIGENTES' ? 'Nadie bloqueado aquí.' : 'Sin bloqueos.') }}
                  </td></tr>
                }
              </tbody>
            </table>
            @if (pagina(); as p) {
              @if (p.total > 0) {
                <div class="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <span>{{ p.pagina * p.tamano + 1 }}–{{ p.pagina * p.tamano + p.items.length }} de {{ p.total }}</span>
                  @if (p.total > p.tamano) {
                    <div class="flex gap-1">
                      <button type="button" [disabled]="p.pagina === 0" (click)="recargar(p.pagina - 1)"
                        class="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800" aria-label="Página anterior">
                        <lucide-angular name="chevron-left" [size]="16"></lucide-angular></button>
                      <button type="button" [disabled]="(p.pagina + 1) * p.tamano >= p.total" (click)="recargar(p.pagina + 1)"
                        class="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800" aria-label="Página siguiente">
                        <lucide-angular name="chevron-right" [size]="16"></lucide-angular></button>
                    </div>
                  }
                </div>
              }
            }
          </div>
        }
    </div>

    @if (persona() && subcarteraId()) {
      <app-persona-bloqueos [documento]="persona()!.documento" [nombreInicial]="persona()!.nombre" [idSubcartera]="subcarteraId()!"
        [nombreSubcartera]="nombreSubcartera()" [puedeRegistrar]="!!contexto()?.puedeRegistrar" [puedeEntidad]="!!contexto()?.puedeEntidad"
        (cerrar)="persona.set(null)" (cambiado)="recargar()"></app-persona-bloqueos>
    }
    @if (abrirNuevo() && subcarteraId()) {
      <app-nuevo-bloqueo [idSubcartera]="subcarteraId()!" [puedeEntidad]="!!contexto()?.puedeEntidad" [dniInicial]="dniNuevo()"
        [entidades]="contexto()?.entidades ?? []"
        (cerrar)="abrirNuevo.set(false)" (registrado)="alBloquear($event)"></app-nuevo-bloqueo>
    }
    @if (abrirCarga() && subcarteraId()) {
      <app-carga-masiva [idSubcartera]="subcarteraId()!" [puedeEntidad]="!!contexto()?.puedeEntidad"
        [nombreEntidad]="entidadActual()?.nombre ?? ''" [nombreCartera]="carteraActual()?.nombre ?? ''"
        [nombreSubcartera]="nombreSubcartera()" [soloSubcartera]="subcarteraActual()?.nombre ?? ''"
        (cerrar)="abrirCarga.set(false)" (cargado)="alRegistrar()"></app-carga-masiva>
    }
  </main>
  `,
})
export class BlacklistCashiPageComponent implements OnInit, OnDestroy {
  readonly vistas: { id: Vista; texto: string; ayuda: string }[] = [
    { id: 'VIGENTES', texto: 'Vigentes', ayuda: 'Bloqueos en curso' },
    { id: 'HISTORIAL', texto: 'Historial', ayuda: 'Todos, también los vencidos y desbloqueados' },
  ];
  readonly filtrosTipo = [{ id: '', texto: 'Todos' }, { id: 'CLIENTE', texto: 'Cliente' }, { id: 'TELEFONO', texto: 'Teléfono' }, { id: 'CORREO', texto: 'Correo' }];
  readonly filtrosAlcance = [{ id: '', texto: 'Todos' }, { id: 'ENTIDAD', texto: 'Entidad' }, { id: 'SUBCARTERA', texto: 'Subcartera' }];
  readonly etiqueta = 'text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';
  readonly claseSelect = 'w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

  readonly contexto = signal<Contexto | null>(null);
  readonly entidadId = signal<number | null>(null);
  readonly carteraId = signal<number | null>(null);
  readonly subcarteraId = signal<number | null>(null);

  readonly vista = signal<Vista>('VIGENTES');
  readonly busqueda = signal('');
  readonly filtroTipo = signal('');
  readonly filtroAlcance = signal('');
  readonly pagina = signal<PaginaPersonas | null>(null);
  readonly cargando = signal(false);
  readonly persona = signal<{ documento: string; nombre: string | null } | null>(null);
  readonly dniNuevo = signal('');

  readonly abrirNuevo = signal(false);
  readonly abrirCarga = signal(false);
  readonly filtrosAbiertos = signal(false);
  readonly filtrosActivos = computed(() => (this.filtroTipo() ? 1 : 0) + (this.filtroAlcance() ? 1 : 0));


  readonly entidadActual = computed<EntidadOpcion | undefined>(() =>
    this.contexto()?.entidades.find(e => e.id === this.entidadId()));
  readonly carteras = computed<CarteraOpcion[]>(() => this.entidadActual()?.carteras ?? []);
  readonly carteraActual = computed(() => this.carteras().find(c => c.id === this.carteraId()));
  readonly subcarteras = computed(() => this.carteraActual()?.subcarteras ?? []);
  readonly subcarteraActual = computed(() => this.subcarteras().find(s => s.id === this.subcarteraId()));
  readonly nombreSubcartera = computed(() => {
    const c = this.carteraActual();
    const s = this.subcarteraActual();
    return c && s ? `${c.nombre} · ${s.nombre}` : '';
  });

  private readonly busquedas = new Subject<string>();
  private orden = 0;

  readonly fechaCorta = fechaCorta;
  readonly iniciales = iniciales;
  readonly tipoTexto = tipoTexto;
  readonly contactoTexto = contactoTexto;
  readonly estadoDetalle = estadoDetalle;
  readonly estadoTexto = estadoTexto;
  readonly subtipo = subtipo;
  readonly plural = plural;
  readonly chipTipo = chipTipo;
  readonly iconoTipo = iconoTipo;
  readonly puntoEstado = puntoEstado;

  constructor(private readonly api: BlacklistCashiService, private readonly toast: ToastService) {
    this.busquedas.pipe(debounceTime(250)).subscribe(() => this.recargar(0));
  }

  ngOnInit(): void {
    // La lista de la última subcartera arranca a la vez que el contexto, sin esperarlo.
    let guardada: number | null = null;
    try { guardada = Number(localStorage.getItem(CLAVE_SUBCARTERA)) || null; } catch { /* sin almacenamiento */ }
    if (guardada) {
      this.subcarteraId.set(guardada);
      this.recargar(0);
    }
    this.api.contexto().subscribe({
      next: c => {
        this.contexto.set(c);
        let hallada = false;
        for (const e of c.entidades) for (const ca of e.carteras) for (const s of ca.subcarteras) {
          if (s.id === guardada) { this.entidadId.set(e.id); this.carteraId.set(ca.id); hallada = true; }
        }
        if (!hallada) {
          this.pagina.set(null);
          this.subcarteraId.set(null);
          if (c.entidades.length) this.elegirEntidad(c.entidades[0].id);
        }
      },
      error: err => this.toast.error(errorTexto(err, 'No se pudo abrir la Blacklist.')),
    });
  }

  ngOnDestroy(): void {
    this.busquedas.complete();
  }

  elegirEntidad(id: number): void {
    this.entidadId.set(id);
    this.elegirCartera(this.carteras()[0]?.id ?? null);
  }

  elegirCartera(id: number | null): void {
    this.carteraId.set(id);
    this.elegirSubcartera(this.subcarteras()[0]?.id ?? null);
  }

  elegirSubcartera(id: number | null): void {
    this.subcarteraId.set(id);
    try { if (id) localStorage.setItem(CLAVE_SUBCARTERA, String(id)); } catch { /* sin almacenamiento */ }
    this.persona.set(null);
    this.pagina.set(null);
    this.recargar(0);
  }

  cambiarVista(v: Vista): void {
    this.vista.set(v);
    this.recargar(0);
  }

  buscar(q: string): void {
    this.busqueda.set(q);
    this.busquedas.next(q);
  }

  recargar(pagina = this.pagina()?.pagina ?? 0): void {
    const id = this.subcarteraId();
    if (!id) { this.pagina.set(null); return; }
    const orden = ++this.orden;
    this.cargando.set(true);
    this.api.personas({
      idSubcartera: id, vista: this.vista(), q: this.busqueda().trim(), tipo: this.filtroTipo(),
      alcance: this.filtroAlcance(), pagina, tamano: 10,
    }).subscribe({
      next: p => { if (orden === this.orden) { this.pagina.set(p); this.cargando.set(false); } },
      error: err => { if (orden === this.orden) this.cargando.set(false); this.toast.error(errorTexto(err, 'No se pudo cargar la lista.')); },
    });
  }

  abrirPersona(documento: string, nombre: string | null): void {
    this.persona.set({ documento, nombre });
  }

  /** Nuevo bloqueo; desde la ficha de una persona viene con su DNI ya buscado. */
  bloquearA(dni: string): void {
    this.dniNuevo.set(dni);
    this.abrirNuevo.set(true);
  }

  /** Tras un nuevo bloqueo: la lista pasa a esa subcartera y se abre la ficha de la persona. */
  alBloquear(e: { idSubcartera: number; documento: string }): void {
    this.abrirNuevo.set(false);
    this.vista.set('VIGENTES');
    if (e.idSubcartera !== this.subcarteraId()) {
      for (const en of this.contexto()?.entidades ?? []) for (const ca of en.carteras) for (const x of ca.subcarteras) {
        if (x.id === e.idSubcartera) { this.entidadId.set(en.id); this.carteraId.set(ca.id); }
      }
      this.elegirSubcartera(e.idSubcartera);
    } else {
      this.recargar(0);
    }
    this.persona.set({ documento: e.documento, nombre: null });
  }

  alRegistrar(): void {
    this.abrirNuevo.set(false);
    this.abrirCarga.set(false);
    this.vista.set('VIGENTES');
    this.recargar(0);
  }

  pastilla(activa: boolean): string {
    return 'rounded-full border px-3 py-1 text-sm ' + (activa
      ? 'border-emerald-600 bg-emerald-50 font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
      : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800');
  }
}
