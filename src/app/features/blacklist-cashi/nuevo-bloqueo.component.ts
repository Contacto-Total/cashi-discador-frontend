import { Component, OnDestroy, EventEmitter, Input, OnInit, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { AlcanceBloqueo, BlacklistCashiService, CarteraOpcion, ContactoCliente, EntidadOpcion, Ficha } from './blacklist-cashi.service';
import {
  MOTIVO_MAX, contactabilidad, errorTexto, fechaCorta, finDeMes, hoyIso, iniciales, subtipo, sumarDias, telefono,
  bloquearScrollFondo, liberarScrollFondo,
} from './blacklist-formato';
import { ToastService } from '../../shared/services/toast.service';

/**
 * REQ-043: nuevo bloqueo. Arriba dónde está el cliente; a la izquierda a quién y qué; a la
 * derecha dónde aplica, por qué y hasta cuándo, con el resumen de lo que se va a guardar.
 */
@Component({
  selector: 'app-nuevo-bloqueo',
  standalone: true,
  imports: [FormsModule, LucideAngularModule],
  template: `
  <div class="fixed inset-0 z-[1000] overscroll-contain flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]" (click)="cerrar.emit()">
    <div class="flex max-h-[92vh] w-full max-w-[980px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5 dark:bg-slate-900"
      (click)="$event.stopPropagation()" role="dialog" aria-label="Nuevo bloqueo">

      <header class="flex items-center gap-3 px-6 pb-4 pt-5">
        <span class="grid size-10 place-items-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300">
          <lucide-angular name="ban" [size]="20"></lucide-angular></span>
        <div class="flex-1">
          <h2 class="text-lg font-semibold leading-tight">Nuevo bloqueo</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">Ese contacto deja de usarse en llamadas, bots, SMS y WhatsApp.</p>
        </div>
        <button type="button" (click)="cerrar.emit()" class="grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label="Cerrar">
          <lucide-angular name="x" [size]="18"></lucide-angular></button>
      </header>

      <!-- Dónde está el cliente -->
      <div class="grid gap-3 border-y border-slate-100 bg-slate-50/80 px-6 py-3 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
        <label class="flex flex-col gap-1">
          <span [class]="etiqueta">Inquilino</span>
          <select [ngModel]="entId()" (ngModelChange)="elegirEntidad($event)" [class]="claseSelect">
            @for (e of entidades; track e.id) { <option [ngValue]="e.id">{{ e.nombre }}</option> }
          </select>
        </label>
        <label class="flex flex-col gap-1">
          <span [class]="etiqueta">Cartera</span>
          <select [ngModel]="carId()" (ngModelChange)="elegirCartera($event)" [class]="claseSelect">
            @for (c of carteras(); track c.id) { <option [ngValue]="c.id">{{ c.nombre }}</option> }
          </select>
        </label>
        <label class="flex flex-col gap-1">
          <span [class]="etiqueta">Subcartera</span>
          <select [ngModel]="subId()" (ngModelChange)="elegirSubcartera($event)" [class]="claseSelect">
            @for (x of subcarteras(); track x.id) { <option [ngValue]="x.id">{{ x.nombre }}</option> }
          </select>
        </label>
      </div>

      <div class="grid min-h-0 flex-1 overflow-y-auto overscroll-contain md:grid-cols-[1.1fr_1fr] md:overflow-hidden">
        <!-- A quién y qué -->
        <section class="flex min-h-0 flex-col gap-5 px-6 py-5 md:overflow-y-auto overscroll-contain">
          <div>
            <p [class]="titulo">Cliente</p>
            <form class="mt-[8px] flex h-11 items-stretch overflow-hidden rounded-xl bg-white ring-1 ring-slate-300 focus-within:ring-2 focus-within:ring-emerald-600 dark:bg-slate-800 dark:ring-slate-700"
              (submit)="$event.preventDefault(); buscar()">
              <span class="grid w-11 shrink-0 place-items-center text-slate-400"><lucide-angular name="search" [size]="18"></lucide-angular></span>
              <input [ngModel]="q()" (ngModelChange)="q.set($event)" name="q" placeholder="DNI, teléfono o correo" autocomplete="off" autofocus
                class="min-w-0 flex-1 border-0 !bg-transparent text-sm shadow-none outline-none focus:ring-0" />
              @if (q()) {
                <button type="button" (click)="limpiar()" class="grid w-9 shrink-0 place-items-center text-slate-400 hover:text-slate-700" aria-label="Limpiar">
                  <lucide-angular name="x" [size]="16"></lucide-angular></button>
              }
              <button type="submit" [disabled]="!q().trim() || buscando() || !subId()"
                class="inline-flex shrink-0 items-center gap-1.5 bg-emerald-700 px-5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:bg-slate-300 dark:disabled:bg-slate-700">
                <lucide-angular [name]="buscando() ? 'loader-2' : 'search'" [size]="16" [class.animate-spin]="buscando()"></lucide-angular> Buscar</button>
            </form>
          </div>

          @if (!cliente() && !resultados().length) {
            <div class="grid flex-1 place-items-center rounded-2xl border border-dashed border-slate-200 px-6 py-10 text-center dark:border-slate-700">
              <div>
                <span class="mx-auto grid size-12 place-items-center rounded-full bg-slate-100 text-slate-400 dark:bg-slate-800">
                  <lucide-angular [name]="sinResultado() ? 'search-x' : 'user-search'" [size]="22"></lucide-angular></span>
                <p class="mt-[10px] text-sm font-medium">{{ sinResultado() || 'Busca al cliente' }}</p>
                <p class="mt-1 text-xs text-slate-500">Por DNI, teléfono o correo · Enter o «Buscar»</p>
              </div>
            </div>
          }

          @if (resultados().length > 1 && !cliente()) {
            <div>
              <p class="text-xs text-slate-500">Ese dato está en {{ resultados().length }} clientes. Elige uno:</p>
              <div class="mt-[8px] space-y-2">
                @for (r of resultados(); track r.idCliente) {
                  <button type="button" (click)="elegir(r)" class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ring-1 ring-slate-200 hover:bg-slate-50 hover:ring-emerald-600 dark:ring-slate-700 dark:hover:bg-slate-800">
                    <span [class]="avatar">{{ iniciales(r.nombre) }}</span>
                    <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium">{{ r.nombre }}</span><span class="text-xs text-slate-500">DNI {{ r.documento }}</span></span>
                    <lucide-angular name="chevron-right" [size]="16" class="text-slate-400"></lucide-angular>
                  </button>
                }
              </div>
            </div>
          }

          @if (cliente(); as c) {
            <div class="flex items-center gap-3 rounded-xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
              <span [class]="avatar">{{ iniciales(c.nombre) }}</span>
              <div class="min-w-0 flex-1"><p class="truncate text-sm font-semibold">{{ c.nombre }}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400">DNI {{ c.documento }} · {{ libres(c) }} de {{ todos(c).length }} contactos libres</p></div>
              @if (c.idBloqueoCliente) {
                <span class="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300" title="Puedes bloquear sus teléfonos o correos por su propio motivo">Cliente bloqueado</span>
              } @else if (resultados().length > 1) {
                <button type="button" (click)="cliente.set(null)" class="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">Cambiar</button>
              }
            </div>

            <div>
              <p [class]="titulo">Qué bloquear</p>
              <div class="mt-[8px] grid h-10 grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm dark:bg-slate-800">
                <button type="button" (click)="modo.set('contacto')" [class]="segmento(modo() === 'contacto')">
                  <lucide-angular name="phone-off" [size]="15"></lucide-angular> Teléfono o correo</button>
                <button type="button" (click)="modo.set('cliente')" [class]="segmento(modo() === 'cliente')" [disabled]="!!c.idBloqueoCliente"
                  [title]="c.idBloqueoCliente ? 'Ya tiene todo el cliente bloqueado' : ''" class="disabled:cursor-not-allowed disabled:opacity-40">
                  <lucide-angular name="user-x" [size]="15"></lucide-angular> Todo el cliente</button>
              </div>

              @if (modo() === 'contacto') {
                <ul class="mt-[10px] divide-y divide-slate-100 overflow-hidden rounded-xl ring-1 ring-slate-200 dark:divide-slate-800 dark:ring-slate-700">
                  @for (t of todos(c); track t.tipo + t.valor) {
                    <li>
                      <button type="button" [disabled]="propio(t)" (click)="alternar(t)"
                        class="flex w-full items-center gap-3 px-3.5 py-2.5 text-left disabled:cursor-not-allowed"
                        [class]="elegidos().has(clave(t)) ? 'bg-rose-50/70 dark:bg-rose-950/30' : propio(t) ? 'bg-slate-50/70 dark:bg-slate-800/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800'">
                        <span [class]="casilla(elegidos().has(clave(t)), propio(t))">
                          @if (elegidos().has(clave(t))) { <lucide-angular name="check" [size]="12" [strokeWidth]="3"></lucide-angular> }</span>
                        <lucide-angular [name]="t.tipo === 'CORREO' ? 'mail' : 'phone'" [size]="15" class="shrink-0 text-slate-400"></lucide-angular>
                        <span class="min-w-0 flex-1">
                          <span class="block truncate text-sm font-medium tabular-nums" [class.text-slate-400]="propio(t)">{{ t.tipo === 'CORREO' ? t.valor : telefono(t.valor) }}</span>
                          <span class="block truncate text-xs text-slate-500">{{ etiquetaContacto(t) }}</span>
                        </span>
                        @if (propio(t)) { <span class="shrink-0 rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">Ya bloqueado</span> }
                        @else if (t.porCliente) { <span class="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-700 dark:text-slate-300" title="Hoy lo cubre el bloqueo del cliente; puedes darle su propio bloqueo">Por el cliente</span> }
                      </button>
                    </li>
                  } @empty { <li class="px-3.5 py-3 text-sm text-slate-500">Sin teléfonos ni correos activos.</li> }
                </ul>
              } @else {
                <p class="mt-[10px] rounded-xl bg-rose-50/70 px-3.5 py-3 text-sm text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/30 dark:text-rose-200 dark:ring-rose-900">
                  Se bloquean sus {{ todos(c).length }} contactos y no se le contacta por ningún canal.</p>
              }
            </div>
          }
        </section>

        <!-- Dónde, por qué y hasta cuándo -->
        <section class="flex min-h-0 flex-col gap-5 border-slate-100 bg-slate-50/60 px-6 py-5 md:overflow-y-auto overscroll-contain md:border-l dark:border-slate-800 dark:bg-slate-900"
          [class.opacity-50]="!cliente()" [class.pointer-events-none]="!cliente()">
          <div>
            <p [class]="titulo">Dónde aplica</p>
            @if (puedeEntidad) {
              <div class="mt-[8px] grid grid-cols-2 gap-2">
                <button type="button" (click)="alcance.set('SUBCARTERA')" [class]="opcionGrande(alcance() === 'SUBCARTERA')">
                  <span class="block text-sm font-semibold">Esta subcartera</span>
                  <span class="block truncate text-xs text-slate-500">{{ soloSub() }}</span></button>
                <button type="button" (click)="alcance.set('ENTIDAD')" [class]="opcionGrande(alcance() === 'ENTIDAD')">
                  <span class="block text-sm font-semibold">Toda la entidad</span>
                  <span class="block truncate text-xs text-slate-500">Todas las carteras de {{ nombreEnt() }}</span></button>
              </div>
            } @else {
              <p class="mt-[8px] rounded-xl bg-white px-3.5 py-2.5 text-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">Solo en {{ nombreSub() }}</p>
            }
          </div>

          <div>
            <label for="motivoBloqueo" class="flex items-baseline justify-between">
              <span [class]="titulo">Motivo <span class="text-rose-600">*</span></span>
              <span class="text-[11px] text-slate-400">Obligatorio · {{ motivo().length }}/{{ motivoMax }}</span>
            </label>
            <input id="motivoBloqueo" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" (blur)="motivoTocado.set(true)"
              [maxlength]="motivoMax" required autocomplete="off" placeholder="Ej.: contestó un familiar"
              class="mt-[8px] h-10 w-full rounded-xl border-0 bg-white px-3.5 text-sm shadow-none ring-1 focus:outline-none focus:ring-2 focus:ring-emerald-600 dark:bg-slate-800"
              [class]="motivoFalta() ? 'ring-rose-400' : 'ring-slate-300 dark:ring-slate-700'" />
            @if (motivoFalta()) { <p class="mt-1 text-xs text-rose-600">Escribe el motivo (mínimo 5 caracteres).</p> }
          </div>

          <div>
            <p [class]="titulo">Hasta cuándo</p>
            <div class="mt-[8px] flex flex-wrap gap-2">
              @for (o of opciones; track o.id) {
                <button type="button" (click)="elegirFecha(o.id)" [class]="pastilla(opcion() === o.id)">{{ o.texto }}</button>
              }
            </div>
            @if (opcion() === 'otra') {
              <input type="date" [min]="manana" [ngModel]="fechaFin()" (ngModelChange)="fechaFin.set($event)"
                class="mt-[8px] h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" />
            }
          </div>

          @if (cliente() && (sinTelefonosLibres() || modo() === 'cliente')) {
            <p class="flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:ring-amber-900">
              <lucide-angular name="triangle-alert" [size]="16" class="mt-0.5 shrink-0"></lucide-angular>
              {{ modo() === 'cliente' ? 'No se le contactará por ningún canal.' : 'Es su último teléfono libre: ya no se le podrá llamar.' }}
            </p>
          }

          @if (cliente()) {
            <dl class="mt-auto grid grid-cols-3 gap-2 rounded-xl bg-white p-3 text-xs ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
              <div><dt class="text-slate-400">Qué</dt><dd class="truncate font-semibold">{{ queTexto() }}</dd></div>
              <div><dt class="text-slate-400">Dónde</dt><dd class="truncate font-semibold">{{ alcance() === 'ENTIDAD' && puedeEntidad ? 'Toda la entidad' : 'Subcartera' }}</dd></div>
              <div><dt class="text-slate-400">Hasta</dt><dd class="truncate font-semibold">{{ opcion() === 'nuevo' ? 'Sin fecha' : (fechaFin() ? fechaCorta(fechaFin()) : '—') }}</dd></div>
            </dl>
          }
        </section>
      </div>

      <footer class="flex items-center gap-3 border-t border-slate-100 px-6 py-3.5 dark:border-slate-800">
        <p class="min-w-0 flex-1 truncate text-xs text-slate-500 dark:text-slate-400">
          @if (falta()) { <lucide-angular name="info" [size]="13" class="mr-1 inline align-[-2px]"></lucide-angular>{{ falta() }} }</p>
        <button type="button" (click)="cerrar.emit()" class="h-10 rounded-xl px-4 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Cancelar</button>
        <button type="button" (click)="guardar()" [disabled]="!!falta() || guardando()"
          class="inline-flex h-10 items-center gap-2 rounded-xl bg-rose-700 px-5 text-sm font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-40">
          <lucide-angular [name]="guardando() ? 'loader-2' : 'ban'" [size]="16" [class.animate-spin]="guardando()"></lucide-angular> {{ textoBoton() }}</button>
      </footer>
    </div>
  </div>
  `,
})
export class NuevoBloqueoComponent implements OnInit, OnDestroy {
  /** La subcartera elegida en la pantalla: es la inicial; aquí se puede cambiar. */
  @Input({ required: true }) idSubcartera!: number;
  /** Inquilinos, carteras y subcarteras del usuario (el mismo contexto de la pantalla). */
  @Input() entidades: EntidadOpcion[] = [];
  @Input() puedeEntidad = false;
  /** Si viene, se busca solo. */
  @Input() dniInicial = '';
  @Output() cerrar = new EventEmitter<void>();
  /** Guardado: en qué subcartera y de quién, para abrir su ficha. */
  @Output() registrado = new EventEmitter<{ idSubcartera: number; documento: string }>();

  readonly motivoMax = MOTIVO_MAX;
  readonly opciones = [
    { id: '15', texto: '15 días' }, { id: '30', texto: '30 días' }, { id: 'mes', texto: 'Fin de mes' },
    { id: 'nuevo', texto: 'Sin fecha' }, { id: 'otra', texto: 'Otra fecha' },
  ];
  readonly manana = sumarDias(1);
  readonly etiqueta = 'text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';
  readonly titulo = 'text-sm font-semibold text-slate-800 dark:text-slate-100';
  readonly claseSelect = 'h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';
  readonly avatar = 'grid size-9 shrink-0 place-items-center rounded-full bg-white text-xs font-semibold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700';

  readonly entId = signal<number | null>(null);
  readonly carId = signal<number | null>(null);
  readonly subId = signal<number | null>(null);
  readonly carteras = computed<CarteraOpcion[]>(() => this.entidades.find(e => e.id === this.entId())?.carteras ?? []);
  readonly subcarteras = computed(() => this.carteras().find(c => c.id === this.carId())?.subcarteras ?? []);
  readonly nombreEnt = computed(() => this.entidades.find(e => e.id === this.entId())?.nombre ?? '');
  readonly soloSub = computed(() => this.subcarteras().find(x => x.id === this.subId())?.nombre ?? '');
  readonly nombreSub = computed(() => {
    const c = this.carteras().find(x => x.id === this.carId());
    return c && this.soloSub() ? `${c.nombre} · ${this.soloSub()}` : '';
  });

  readonly q = signal('');
  readonly buscando = signal(false);
  readonly resultados = signal<Ficha[]>([]);
  readonly sinResultado = signal<string | null>(null);
  readonly cliente = signal<Ficha | null>(null);
  readonly modo = signal<'contacto' | 'cliente'>('contacto');
  readonly elegidos = signal<Set<string>>(new Set());
  readonly alcance = signal<AlcanceBloqueo>('SUBCARTERA');
  readonly motivo = signal('');
  readonly opcion = signal<string>('nuevo');
  readonly fechaFin = signal('');
  readonly guardando = signal(false);
  readonly motivoTocado = signal(false);
  readonly motivoFalta = computed(() => this.motivoTocado() && this.motivo().trim().length < 5);

  readonly sinTelefonosLibres = computed(() => {
    const c = this.cliente();
    if (!c || this.modo() !== 'contacto') return false;
    if (c.idBloqueoCliente) return false;
    const libres = c.telefonos.filter(t => !t.bloqueado);
    return libres.length > 0 && libres.every(t => this.elegidos().has(this.clave(t)));
  });

  readonly falta = computed(() => {
    const c = this.cliente();
    if (!this.subId()) return 'Elige la subcartera';
    if (!c) return 'Busca al cliente';
    if (c.idBloqueoCliente && this.modo() === 'cliente') return 'Ya tiene todo el cliente bloqueado';
    if (this.modo() === 'contacto' && !this.elegidos().size) return 'Marca qué bloquear';
    if (this.motivo().trim().length < 5) return 'Escribe el motivo';
    if (this.opcion() !== 'nuevo' && (!this.fechaFin() || this.fechaFin() <= hoyIso())) return 'Elige una fecha futura';
    return '';
  });

  readonly queTexto = computed(() => {
    if (this.modo() === 'cliente') return 'Todo el cliente';
    const tels = [...this.elegidos()].filter(k => k.startsWith('T:')).length;
    const mails = this.elegidos().size - tels;
    return [tels ? `${tels} teléfono${tels > 1 ? 's' : ''}` : '', mails ? `${mails} correo${mails > 1 ? 's' : ''}` : '']
      .filter(Boolean).join(' y ') || '—';
  });

  readonly textoBoton = computed(() => {
    if (this.guardando()) return 'Guardando…';
    if (this.modo() === 'cliente') return 'Bloquear cliente';
    const n = this.elegidos().size;
    return n > 1 ? `Bloquear ${n}` : 'Bloquear';
  });

  readonly iniciales = iniciales;
  readonly telefono = telefono;
  readonly fechaCorta = fechaCorta;

  constructor(private readonly api: BlacklistCashiService, private readonly toast: ToastService) {
    bloquearScrollFondo();
  }

  ngOnDestroy(): void {
    liberarScrollFondo();
  }

  ngOnInit(): void {
    // Arranca en la subcartera elegida en la pantalla.
    for (const e of this.entidades) for (const c of e.carteras) for (const x of c.subcarteras) {
      if (x.id === this.idSubcartera) { this.entId.set(e.id); this.carId.set(c.id); this.subId.set(x.id); }
    }
    if (!this.subId() && this.entidades.length) this.elegirEntidad(this.entidades[0].id);
    if (this.dniInicial) {
      this.q.set(this.dniInicial);
      this.buscar();
    }
  }

  elegirEntidad(id: number): void {
    this.entId.set(id);
    this.elegirCartera(this.carteras()[0]?.id ?? null);
  }

  elegirCartera(id: number | null): void {
    this.carId.set(id);
    this.elegirSubcartera(this.subcarteras()[0]?.id ?? null);
  }

  /** Otra subcartera: lo buscado era de la anterior, se vuelve a buscar ahí. */
  elegirSubcartera(id: number | null): void {
    this.subId.set(id);
    const q = this.q().trim();
    this.resultados.set([]);
    this.cliente.set(null);
    this.sinResultado.set(null);
    if (q && id) this.buscar();
  }

  limpiar(): void {
    this.q.set('');
    this.resultados.set([]);
    this.cliente.set(null);
    this.sinResultado.set(null);
  }

  buscar(): void {
    const q = this.q().trim();
    if (!q || !this.subId()) return;
    this.buscando.set(true);
    this.sinResultado.set(null);
    this.cliente.set(null);
    this.resultados.set([]);
    this.api.buscarClientes(this.subId()!, q).subscribe({
      next: r => {
        this.buscando.set(false);
        this.resultados.set(r);
        if (!r.length) this.sinResultado.set(`No está en ${this.nombreSub()}`);
        if (r.length === 1) this.elegir(r[0]);
      },
      error: err => { this.buscando.set(false); this.toast.error(errorTexto(err, 'No se pudo buscar.')); },
    });
  }

  /** El dato buscado viene ya marcado, si es un teléfono o correo del cliente. */
  elegir(f: Ficha): void {
    this.cliente.set(f);
    const q = this.q().trim().toLowerCase().replace(/[\s-]/g, '').replace(/^\+?51(?=9\d{8}$)/, '');
    const marcado = this.todos(f).find(x => !this.propio(x) && x.valor.toLowerCase().replace(/[\s-]/g, '') === q);
    this.elegidos.set(marcado ? new Set([this.clave(marcado)]) : new Set());
    this.modo.set('contacto');
  }

  /** Tiene su propio bloqueo vigente: no se puede volver a bloquear. Los «por el cliente» sí. */
  propio(c: ContactoCliente): boolean {
    return c.bloqueado && !c.porCliente;
  }

  todos(f: Ficha): ContactoCliente[] {
    return [...f.telefonos, ...f.correos];
  }

  libres(f: Ficha): number {
    return this.todos(f).filter(x => !x.bloqueado).length;
  }

  etiquetaContacto(c: ContactoCliente): string {
    if (c.tipo === 'CORREO') return 'Correo';
    return subtipo(c.subtipo) + (c.estadoContactabilidad ? ' · ' + contactabilidad(c.estadoContactabilidad) : '');
  }

  clave(c: ContactoCliente): string {
    return (c.tipo === 'CORREO' ? 'C:' : 'T:') + c.valor;
  }

  alternar(c: ContactoCliente): void {
    const s = new Set(this.elegidos());
    const k = this.clave(c);
    s.has(k) ? s.delete(k) : s.add(k);
    this.elegidos.set(s);
  }

  elegirFecha(id: string): void {
    this.opcion.set(id);
    this.fechaFin.set(id === '15' ? sumarDias(15) : id === '30' ? sumarDias(30) : id === 'mes' ? finDeMes() : '');
  }

  segmento(activo: boolean): string {
    return 'inline-flex items-center justify-center gap-1.5 rounded-lg ' + (activo
      ? 'bg-white font-semibold shadow-sm ring-1 ring-slate-200 dark:bg-slate-700 dark:ring-slate-600'
      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200');
  }

  opcionGrande(activa: boolean): string {
    return 'min-w-0 rounded-xl px-3.5 py-2.5 text-left ring-1 ' + (activa
      ? 'bg-emerald-50/70 ring-2 ring-emerald-600 dark:bg-emerald-950/30'
      : 'bg-white ring-slate-200 hover:ring-slate-300 dark:bg-slate-800 dark:ring-slate-700');
  }

  pastilla(activa: boolean): string {
    return 'h-9 rounded-full border px-3.5 text-sm ' + (activa
      ? 'border-emerald-600 bg-emerald-50 font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
      : 'border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700');
  }

  /** Casilla redonda: roja con visto si está marcada; gris si ya está bloqueado. */
  casilla(activa: boolean, bloqueado: boolean): string {
    return 'grid size-5 shrink-0 place-items-center rounded-full ' + (activa
      ? 'bg-rose-600 text-white'
      : bloqueado ? 'bg-slate-200 dark:bg-slate-700' : 'border-2 border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900');
  }

  guardar(): void {
    const c = this.cliente();
    this.motivoTocado.set(true);
    if (!c || this.falta()) return;
    const elegidos = [...this.elegidos()];
    const idSubcartera = this.subId()!;
    this.guardando.set(true);
    this.api.registrar({
      idSubcartera,
      documento: c.documento,
      cliente: this.modo() === 'cliente',
      telefonos: this.modo() === 'cliente' ? [] : elegidos.filter(k => k.startsWith('T:')).map(k => k.slice(2)),
      correos: this.modo() === 'cliente' ? [] : elegidos.filter(k => k.startsWith('C:')).map(k => k.slice(2)),
      alcance: this.puedeEntidad ? this.alcance() : 'SUBCARTERA',
      motivo: this.motivo().trim(),
      fechaFin: this.opcion() === 'nuevo' ? null : this.fechaFin(),
    }).subscribe({
      next: r => {
        this.guardando.set(false);
        if (r.registrados) this.toast.success(r.registrados === 1 ? 'Bloqueado.' : `${r.registrados} bloqueos registrados.`);
        r.omitidos.forEach(o => this.toast.warning(o));
        if (r.registrados) this.registrado.emit({ idSubcartera, documento: c.documento });
      },
      error: err => { this.guardando.set(false); this.toast.error(errorTexto(err, 'No se pudo bloquear.')); },
    });
  }
}
