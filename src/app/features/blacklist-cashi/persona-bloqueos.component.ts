import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, computed, signal } from '@angular/core';
import { LowerCasePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { forkJoin } from 'rxjs';
import { BlacklistCashiService, Bloqueo, ContactoCliente, Ficha, Movimiento } from './blacklist-cashi.service';
import {
  MOTIVO_MAX, bloquearScrollFondo, chipTipo, contactabilidad, contactoTexto, errorTexto, estadoDetalle, estadoTexto,
  fechaCorta, finDeMes, hoyIso, iconoTipo, iniciales, liberarScrollFondo, puntoEstado, subtipo, sumarDias, telefono,
  tipoTexto
} from './blacklist-formato';
import { ToastService } from '../../shared/services/toast.service';

/** Qué se está haciendo y sobre qué: una sola acción abierta a la vez, en el lugar donde se pidió. */
type Accion =
  | { tipo: 'bloquear'; clave: string; contacto: ContactoCliente | null }   // contacto null = todo el cliente
  | { tipo: 'desbloquear'; clave: string; bloqueo: Bloqueo }
  | { tipo: 'fecha'; clave: string; bloqueo: Bloqueo };

const CLAVE_CLIENTE = 'cliente';

/**
 * REQ-043: una persona. A la izquierda, el resumen y el bloqueo de todo el cliente; a la
 * derecha, cada teléfono y correo con su estado y su acción en la misma fila. La historia
 * completa va en otra pestaña.
 */
@Component({
  selector: 'app-persona-bloqueos',
  standalone: true,
  imports: [FormsModule, LowerCasePipe, NgTemplateOutlet, LucideAngularModule],
  template: `
  <div class="fixed inset-0 z-[1000] flex items-center justify-center overscroll-contain bg-slate-950/45 p-4 backdrop-blur-[2px]" (click)="cerrar.emit()">
    <div class="flex h-[min(660px,92vh)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5 dark:bg-slate-900"
      (click)="$event.stopPropagation()" role="dialog" aria-label="Bloqueos del cliente">

      <div class="grid min-h-0 flex-1 md:grid-cols-[300px_1fr]">
        <!-- Resumen y bloqueo de todo el cliente -->
        <aside class="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain border-slate-100 bg-slate-50 p-6 md:border-r dark:border-slate-800 dark:bg-slate-900">
          <div>
            <span class="grid size-12 place-items-center rounded-full bg-white text-sm font-semibold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">{{ iniciales(nombre()) }}</span>
            <p class="mt-[12px] text-base font-semibold leading-snug">{{ nombre() || 'Sin nombre' }}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400">DNI {{ documento }}</p>
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">{{ nombreSubcartera }}</p>
          </div>

          @if (ficha(); as f) {
            <div>
              <div class="flex items-baseline justify-between text-xs">
                <span class="font-medium text-slate-600 dark:text-slate-300">Contactos libres</span>
                <span class="font-semibold tabular-nums">{{ libres(f) }} / {{ todos(f).length }}</span>
              </div>
              <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div class="h-full rounded-full bg-emerald-500 transition-all" [style.width.%]="todos(f).length ? libres(f) * 100 / todos(f).length : 0"></div>
              </div>
            </div>

            <!-- Todo el cliente -->
            @if (bloqueoCliente(); as bc) {
              <div class="rounded-2xl p-4 ring-2 transition" [class]="abierta(claveCliente) ? 'bg-white ring-emerald-500 dark:bg-slate-800' : 'bg-rose-600 text-white ring-rose-600'">
                @if (!abierta(claveCliente)) {
                  <p class="flex items-center gap-2 text-sm font-semibold"><lucide-angular name="user-x" [size]="16"></lucide-angular> Todo el cliente bloqueado</p>
                  <p class="mt-1 text-xs text-rose-100" [title]="bc.motivo || ''">{{ bc.motivo }}</p>
                  <p class="mt-[2px] text-xs text-rose-100">{{ estadoDetalle(bc) }} · {{ bc.alcance === 'ENTIDAD' ? 'toda la entidad' : 'esta subcartera' }}</p>
                  @if (puedeModificar(bc)) {
                    <div class="mt-[12px] flex gap-2">
                      <button type="button" (click)="abrir({ tipo: 'desbloquear', clave: claveCliente, bloqueo: bc })"
                        class="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-white text-xs font-semibold text-rose-700 hover:bg-rose-50">
                        <lucide-angular name="shield-check" [size]="14"></lucide-angular> Desbloquear</button>
                      <button type="button" (click)="abrir({ tipo: 'fecha', clave: claveCliente, bloqueo: bc })" title="Cambiar hasta cuándo"
                        class="grid size-8 place-items-center rounded-lg bg-rose-500 text-white hover:bg-rose-400">
                        <lucide-angular name="calendar-days" [size]="15"></lucide-angular></button>
                    </div>
                  }
                } @else {
                  <ng-container *ngTemplateOutlet="formulario"></ng-container>
                }
              </div>
            } @else if (puedeRegistrar) {
              <div class="rounded-2xl p-4 ring-1 transition" [class]="abierta(claveCliente) ? 'bg-white ring-2 ring-rose-400 dark:bg-slate-800' : 'bg-white ring-slate-200 dark:bg-slate-800 dark:ring-slate-700'">
                @if (!abierta(claveCliente)) {
                  <p class="text-sm font-semibold">Todo el cliente</p>
                  <p class="mt-1 text-xs text-slate-500">No se le contactaría por ningún canal.</p>
                  <button type="button" (click)="abrir({ tipo: 'bloquear', clave: claveCliente, contacto: null })"
                    class="mt-[12px] inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50 dark:text-rose-300 dark:ring-rose-900 dark:hover:bg-rose-950/40">
                    <lucide-angular name="user-x" [size]="14"></lucide-angular> Bloquear todo el cliente</button>
                } @else {
                  <ng-container *ngTemplateOutlet="formulario"></ng-container>
                }
              </div>
            }

            <p class="mt-auto flex items-start gap-1.5 text-[11px] text-slate-400">
              <lucide-angular name="building-2" [size]="12" class="mt-px shrink-0"></lucide-angular>
              {{ f.nombreInquilino }} › {{ f.nombreCartera }} › {{ f.nombreSubcartera }}</p>
          } @else {
            <div class="space-y-3">@for (i of [1,2]; track i) { <div class="h-20 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800"></div> }</div>
          }
        </aside>

        <!-- Contactos e historial -->
        <section class="flex min-h-0 flex-col">
          <header class="flex items-center gap-2 border-b border-slate-100 px-6 dark:border-slate-800">
            @for (t of pestanas(); track t.id) {
              <button type="button" (click)="pestana.set(t.id)" class="-mb-px border-b-2 px-1 py-4 text-sm"
                [class]="pestana() === t.id ? 'border-slate-900 font-semibold dark:border-slate-100' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'">
                {{ t.texto }}@if (t.n) { <span class="ml-1 text-xs text-slate-400">{{ t.n }}</span> }</button>
              <span class="w-3"></span>
            }
            <button type="button" (click)="cerrar.emit()" class="ml-auto grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" aria-label="Cerrar">
              <lucide-angular name="x" [size]="18"></lucide-angular></button>
          </header>

          <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
            @if (pestana() === 'contactos') {
              @if (!ficha()) {
                <div class="space-y-2">@for (i of [1,2,3,4]; track i) { <div class="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800"></div> }</div>
              } @else {
                <ul class="space-y-2">
                  @for (c of todos(ficha()!); track clave(c)) {
                    <li class="rounded-xl ring-1 transition" [class]="filaClase(c)">
                      <div class="flex items-center gap-3 px-4 py-3">
                        <span class="grid size-9 shrink-0 place-items-center rounded-lg" [class]="iconoClase(c)">
                          <lucide-angular [name]="c.tipo === 'CORREO' ? 'mail' : (c.bloqueado ? 'phone-off' : 'phone')" [size]="16"></lucide-angular></span>
                        <div class="min-w-0 flex-1">
                          <p class="truncate text-sm font-semibold tabular-nums">{{ c.tipo === 'CORREO' ? c.valor : telefono(c.valor) }}</p>
                          <p class="truncate text-xs text-slate-500 dark:text-slate-400" [title]="c.motivoBloqueo || ''">{{ lineaContacto(c) }}</p>
                        </div>
                        <span class="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium" [class]="estadoClase(c)">{{ estadoContacto(c) }}</span>
                        <div class="flex w-[124px] shrink-0 justify-end gap-1">
                          @if (propio(c); as b) {
                            @if (puedeModificar(b)) {
                              <button type="button" (click)="abrir({ tipo: 'fecha', clave: clave(c), bloqueo: b })" title="Cambiar hasta cuándo" [class]="botonIcono">
                                <lucide-angular name="calendar-days" [size]="15"></lucide-angular></button>
                              <button type="button" (click)="abrir({ tipo: 'desbloquear', clave: clave(c), bloqueo: b })"
                                class="inline-flex h-8 items-center rounded-lg bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300">Desbloquear</button>
                            }
                          } @else if (puedeRegistrar) {
                            <button type="button" (click)="abrir({ tipo: 'bloquear', clave: clave(c), contacto: c })"
                              class="inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50 dark:text-rose-300 dark:ring-rose-900 dark:hover:bg-rose-950/40">Bloquear</button>
                          }
                        </div>
                      </div>
                      @if (abierta(clave(c))) {
                        <div class="border-t border-slate-100 px-4 py-4 dark:border-slate-700">
                          <ng-container *ngTemplateOutlet="formulario"></ng-container>
                        </div>
                      }
                    </li>
                  } @empty {
                    <li class="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500 dark:bg-slate-800">Sin teléfonos ni correos activos.</li>
                  }
                </ul>
              }
            }

            @if (pestana() === 'historial') {
              @if (!bloqueos()) {
                <div class="space-y-2">@for (i of [1,2]; track i) { <div class="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800"></div> }</div>
              } @else {
                <ul class="space-y-2">
                  @for (b of bloqueos()!; track b.id) {
                    <li class="rounded-xl ring-1 ring-slate-200 dark:ring-slate-700">
                      <button type="button" (click)="alternarHistoria(b)" class="flex w-full items-center gap-3 px-4 py-3 text-left">
                        <span [class]="chipTipo(b.tipo)"><lucide-angular [name]="iconoTipo(b.tipo)" [size]="12"></lucide-angular> {{ tipoTexto(b.tipo) }}</span>
                        <span class="min-w-0 flex-1">
                          <span class="block truncate text-sm font-medium tabular-nums">{{ b.tipo === 'CLIENTE' ? 'Todos sus contactos' : contactoTexto(b) }}</span>
                          <span class="block truncate text-xs text-slate-500">{{ b.motivo }}</span></span>
                        <span class="shrink-0 text-right text-xs text-slate-500">
                          <span class="flex items-center justify-end gap-1.5 font-medium text-slate-700 dark:text-slate-200"><span class="size-1.5 rounded-full" [class]="puntoEstado(b.estado)"></span>{{ estadoTexto(b.estado) }}</span>
                          {{ fechaCorta(b.fechaInicio) }}{{ b.fechaFin ? ' → ' + fechaCorta(b.fechaFin) : '' }}</span>
                        <lucide-angular [name]="historiaAbierta() === b.id ? 'chevron-up' : 'chevron-down'" [size]="16" class="shrink-0 text-slate-400"></lucide-angular>
                      </button>
                      @if (historiaAbierta() === b.id) {
                        <ol class="space-y-2 border-t border-slate-100 px-4 py-3 text-xs dark:border-slate-700">
                          @if (!historia()) { <li class="text-slate-400">Cargando…</li> }
                          @for (m of historia() ?? []; track $index) {
                            <li class="flex gap-2"><span class="mt-1 size-2 shrink-0 rounded-full" [class]="colorMovimiento(m.accion)"></span>
                              <span><span class="font-medium">{{ textoMovimiento(m) }}</span> · {{ fechaCorta(m.fecha) }} · {{ (m.usuario || 'sistema') | lowercase }}
                                @if (detalleMovimiento(m)) { <span class="block text-slate-500">{{ detalleMovimiento(m) }}</span> }</span></li>
                          }
                        </ol>
                      }
                    </li>
                  } @empty {
                    <li class="py-10 text-center text-sm text-slate-500">Nunca tuvo bloqueos.</li>
                  }
                </ul>
              }
            }
          </div>
        </section>
      </div>
    </div>
  </div>

  <!-- El formulario de la acción abierta: se pinta donde se pidió -->
  <ng-template #formulario>
    @if (accion(); as a) {
      @if (a.tipo === 'bloquear') {
        <div class="space-y-3">
          <p class="text-sm font-semibold">{{ a.contacto ? 'Bloquear este ' + (a.contacto.tipo === 'CORREO' ? 'correo' : 'teléfono') : 'Bloquear todo el cliente' }}</p>
          <div class="flex h-10 items-center gap-2 rounded-lg bg-white px-3 ring-1 focus-within:ring-2 focus-within:ring-emerald-600 dark:bg-slate-900"
            [class]="motivoFalta() ? 'ring-rose-400' : 'ring-slate-300 dark:ring-slate-700'">
            <input [ngModel]="motivo()" (ngModelChange)="motivo.set($event)" (blur)="motivoTocado.set(true)" [maxlength]="motivoMax"
              placeholder="Motivo *" class="w-full border-0 !bg-transparent text-sm shadow-none outline-none focus:ring-0" />
            <span class="shrink-0 text-[11px] tabular-nums text-slate-400">{{ motivo().length }}/{{ motivoMax }}</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            @for (o of opcionesFecha; track o.id) {
              <button type="button" (click)="elegirFecha(o.id)" [class]="pastilla(opcion() === o.id)">{{ o.texto }}</button>
            }
            @if (opcion() === 'otra') {
              <input type="date" [min]="manana" [ngModel]="fecha()" (ngModelChange)="fecha.set($event)"
                class="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900" />
            }
          </div>
          @if (puedeEntidad) {
            <div class="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
              <button type="button" (click)="alcance.set('SUBCARTERA')" [class]="segmento(alcance() === 'SUBCARTERA')">Esta subcartera</button>
              <button type="button" (click)="alcance.set('ENTIDAD')" [class]="segmento(alcance() === 'ENTIDAD')">Toda la entidad</button>
            </div>
          }
          @if (a.contacto?.tipo === 'TELEFONO' && esUltimoTelefono(a.contacto!)) {
            <p class="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300"><lucide-angular name="triangle-alert" [size]="13"></lucide-angular> Es su último teléfono libre</p>
          }
          @if (!a.contacto && propios().length) {
            <p class="text-xs text-slate-500">Sus {{ propios().length }} bloqueos propios se mantienen.</p>
          }
        </div>
      }
      @if (a.tipo === 'desbloquear') {
        <div class="space-y-3">
          <p class="text-sm font-semibold text-slate-900 dark:text-slate-100">{{ a.bloqueo.tipo === 'CLIENTE' ? 'Desbloquear al cliente' : 'Desbloquear' }}</p>
          @if (a.bloqueo.tipo === 'CLIENTE') {
            <p class="text-xs text-slate-600 dark:text-slate-300">
              @if (propios().length) { Siguen bloqueados: <b>{{ propiosTexto() }}</b> } @else { Todos sus contactos quedan libres. }</p>
          }
          <div class="flex flex-wrap gap-1.5">
            @for (m of motivosLevantar; track m) {
              <button type="button" (click)="motivo.set(m)" [class]="pastilla(motivo() === m)">{{ m }}</button>
            }
          </div>
          @if (motivo() === 'Otro') {
            <input [ngModel]="detalleOtro()" (ngModelChange)="detalleOtro.set($event)" [maxlength]="motivoMax" placeholder="¿Por qué?"
              class="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900" />
          }
        </div>
      }
      @if (a.tipo === 'fecha') {
        <div class="space-y-3">
          <p class="text-sm font-semibold text-slate-900 dark:text-slate-100">Hasta cuándo</p>
          <div class="flex flex-wrap gap-1.5">
            @for (o of opcionesFecha; track o.id) {
              <button type="button" (click)="elegirFecha(o.id)" [class]="pastilla(opcion() === o.id)">{{ o.texto }}</button>
            }
            @if (opcion() === 'otra') {
              <input type="date" [min]="manana" [ngModel]="fecha()" (ngModelChange)="fecha.set($event)"
                class="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900" />
            }
          </div>
        </div>
      }
      <div class="mt-[14px] flex justify-end gap-2">
        <button type="button" (click)="accion.set(null)" class="h-9 rounded-lg px-3.5 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700">Cancelar</button>
        <button type="button" (click)="confirmar()" [disabled]="!valida() || guardando()"
          class="inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-40"
          [class]="a.tipo === 'bloquear' ? 'bg-rose-700 hover:bg-rose-800' : 'bg-emerald-700 hover:bg-emerald-800'">
          @if (guardando()) { <lucide-angular name="loader-2" [size]="14" class="animate-spin"></lucide-angular> }
          {{ a.tipo === 'bloquear' ? 'Bloquear' : a.tipo === 'desbloquear' ? 'Desbloquear' : 'Guardar' }}</button>
      </div>
    }
  </ng-template>
  `,
})
export class PersonaBloqueosComponent implements OnInit, OnDestroy {
  @Input({ required: true }) documento!: string;
  @Input() nombreInicial: string | null = null;
  @Input({ required: true }) idSubcartera!: number;
  @Input() nombreSubcartera = '';
  @Input() puedeRegistrar = false;
  @Input() puedeEntidad = false;
  @Output() cerrar = new EventEmitter<void>();
  @Output() cambiado = new EventEmitter<void>();

  readonly claveCliente = CLAVE_CLIENTE;
  readonly motivoMax = MOTIVO_MAX;
  readonly motivosLevantar = ['Se resolvió', 'Error al registrar', 'Lo pidió la entidad', 'Otro'];
  readonly opcionesFecha = [
    { id: '15', texto: '15 días' }, { id: '30', texto: '30 días' }, { id: 'mes', texto: 'Fin de mes' },
    { id: 'nuevo', texto: 'Sin fecha' }, { id: 'otra', texto: 'Otra' },
  ];
  readonly manana = sumarDias(1);
  readonly botonIcono = 'grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200';

  readonly ficha = signal<Ficha | null>(null);
  readonly bloqueos = signal<Bloqueo[] | null>(null);
  readonly pestana = signal<'contactos' | 'historial'>('contactos');
  readonly accion = signal<Accion | null>(null);
  readonly motivo = signal('');
  readonly motivoTocado = signal(false);
  readonly detalleOtro = signal('');
  readonly opcion = signal('nuevo');
  readonly fecha = signal('');
  readonly alcance = signal<'SUBCARTERA' | 'ENTIDAD'>('SUBCARTERA');
  readonly guardando = signal(false);
  readonly historiaAbierta = signal<number | null>(null);
  readonly historia = signal<Movimiento[] | null>(null);

  readonly nombre = computed(() => this.ficha()?.nombre ?? this.nombreInicial);
  readonly porId = computed(() => new Map((this.bloqueos() ?? []).map(b => [b.id, b])));
  readonly bloqueoCliente = computed(() => (this.bloqueos() ?? []).find(b => b.tipo === 'CLIENTE' && b.estado === 'VIGENTE') ?? null);
  /** Contactos con bloqueo propio: siguen bloqueados aunque se levante el del cliente. */
  readonly propios = computed(() => (this.ficha() ? this.todos(this.ficha()!) : []).filter(c => c.bloqueado && !c.porCliente));
  readonly propiosTexto = computed(() => this.propios().map(c => c.tipo === 'CORREO' ? c.valor : telefono(c.valor)).join(', '));
  readonly pestanas = computed(() => [
    { id: 'contactos' as const, texto: 'Contactos', n: 0 },
    { id: 'historial' as const, texto: 'Historial', n: this.bloqueos()?.length ?? 0 },
  ]);
  readonly motivoFalta = computed(() => this.motivoTocado() && this.motivo().trim().length < 5);
  readonly valida = computed(() => {
    const a = this.accion();
    if (!a) return false;
    const fechaOk = this.opcion() === 'nuevo' || (!!this.fecha() && this.fecha() > hoyIso());
    if (a.tipo === 'bloquear') return this.motivo().trim().length >= 5 && fechaOk;
    if (a.tipo === 'desbloquear') return !!this.motivo() && (this.motivo() !== 'Otro' || this.detalleOtro().trim().length >= 5);
    return fechaOk;
  });

  readonly iniciales = iniciales;
  readonly telefono = telefono;
  readonly tipoTexto = tipoTexto;
  readonly contactoTexto = contactoTexto;
  readonly estadoTexto = estadoTexto;
  readonly estadoDetalle = estadoDetalle;
  readonly fechaCorta = fechaCorta;
  readonly chipTipo = chipTipo;
  readonly iconoTipo = iconoTipo;
  readonly puntoEstado = puntoEstado;

  constructor(private readonly api: BlacklistCashiService, private readonly toast: ToastService) {
    bloquearScrollFondo();
  }

  ngOnInit(): void {
    this.cargar();
  }

  ngOnDestroy(): void {
    liberarScrollFondo();
  }

  /** Ficha y bloqueos en paralelo. */
  private cargar(): void {
    forkJoin({
      ficha: this.api.ficha(this.idSubcartera, this.documento),
      bloqueos: this.api.dePersona(this.idSubcartera, this.documento),
    }).subscribe({
      next: r => { this.ficha.set(r.ficha); this.bloqueos.set(r.bloqueos.items); },
      error: err => { this.toast.error(errorTexto(err, 'No se pudo abrir al cliente.')); this.cerrar.emit(); },
    });
  }

  // ---------- Contactos ----------

  todos(f: Ficha): ContactoCliente[] {
    return [...f.telefonos, ...f.correos];
  }

  libres(f: Ficha): number {
    return this.todos(f).filter(c => !c.bloqueado).length;
  }

  clave(c: ContactoCliente): string {
    return c.tipo + ':' + c.valor;
  }

  /** Su bloqueo propio vigente (no el del cliente), para desbloquearlo o cambiarle la fecha. */
  propio(c: ContactoCliente): Bloqueo | null {
    if (!c.bloqueado || c.porCliente || !c.idBloqueo) return null;
    return this.porId().get(c.idBloqueo) ?? null;
  }

  estadoContacto(c: ContactoCliente): string {
    return c.porCliente ? 'Por el cliente' : c.bloqueado ? 'Bloqueado' : 'Libre';
  }

  lineaContacto(c: ContactoCliente): string {
    if (c.bloqueado && !c.porCliente) {
      const b = this.propio(c);
      return (c.motivoBloqueo ?? 'Bloqueado') + (b ? ' · ' + estadoDetalle(b).toLowerCase() : '');
    }
    const tipo = c.tipo === 'CORREO' ? 'Correo' : subtipo(c.subtipo);
    return tipo + (c.estadoContactabilidad ? ' · ' + contactabilidad(c.estadoContactabilidad) : '');
  }

  filaClase(c: ContactoCliente): string {
    if (this.abierta(this.clave(c))) {
      return this.accion()?.tipo === 'bloquear' ? 'bg-white ring-2 ring-rose-400 dark:bg-slate-800' : 'bg-white ring-2 ring-emerald-500 dark:bg-slate-800';
    }
    if (c.bloqueado && !c.porCliente) return 'bg-rose-50/50 ring-rose-200 dark:bg-rose-950/20 dark:ring-rose-900';
    return 'bg-white ring-slate-200 dark:bg-slate-800/60 dark:ring-slate-700';
  }

  iconoClase(c: ContactoCliente): string {
    if (c.bloqueado && !c.porCliente) return 'bg-rose-100 text-rose-600 dark:bg-rose-900/50 dark:text-rose-300';
    if (c.porCliente) return 'bg-slate-100 text-slate-400 dark:bg-slate-700';
    return 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300';
  }

  estadoClase(c: ContactoCliente): string {
    if (c.porCliente) return 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300';
    if (c.bloqueado) return 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200';
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300';
  }

  esUltimoTelefono(c: ContactoCliente): boolean {
    const libres = (this.ficha()?.telefonos ?? []).filter(t => !t.bloqueado);
    return libres.length === 1 && libres[0].valor === c.valor;
  }

  puedeModificar(b: Bloqueo): boolean {
    return this.puedeRegistrar && (b.alcance === 'SUBCARTERA' || this.puedeEntidad);
  }

  // ---------- Acción abierta ----------

  abierta(clave: string): boolean {
    return this.accion()?.clave === clave;
  }

  abrir(a: Accion): void {
    this.motivo.set('');
    this.motivoTocado.set(false);
    this.detalleOtro.set('');
    this.alcance.set('SUBCARTERA');
    if (a.tipo === 'fecha') {
      this.opcion.set(a.bloqueo.fechaFin ? 'otra' : 'nuevo');
      this.fecha.set(a.bloqueo.fechaFin ?? '');
    } else {
      this.opcion.set('nuevo');
      this.fecha.set('');
    }
    this.pestana.set('contactos');
    this.accion.set(a);
  }

  elegirFecha(id: string): void {
    this.opcion.set(id);
    this.fecha.set(id === '15' ? sumarDias(15) : id === '30' ? sumarDias(30) : id === 'mes' ? finDeMes() : '');
  }

  confirmar(): void {
    const a = this.accion();
    this.motivoTocado.set(true);
    if (!a || !this.valida()) return;
    const hasta = this.opcion() === 'nuevo' ? null : this.fecha();
    const peticion = a.tipo === 'bloquear'
      ? this.api.registrar({
          idSubcartera: this.idSubcartera, documento: this.documento, cliente: !a.contacto,
          telefonos: a.contacto?.tipo === 'TELEFONO' ? [a.contacto.valor] : [],
          correos: a.contacto?.tipo === 'CORREO' ? [a.contacto.valor] : [],
          alcance: this.puedeEntidad ? this.alcance() : 'SUBCARTERA', motivo: this.motivo().trim(), fechaFin: hasta,
        })
      : a.tipo === 'desbloquear'
        ? this.api.levantar(a.bloqueo.id, this.motivo() === 'Otro' ? `Otro: ${this.detalleOtro().trim()}` : this.motivo())
        : this.api.cambiarFechaFin(a.bloqueo.id, hasta);
    // Se ve al instante; se guarda detrás. Si falla, vuelve a como estaba.
    const antes = { ficha: this.ficha(), bloqueos: this.bloqueos() };
    this.aplicarAlInstante(a, hasta);
    this.accion.set(null);
    this.toast.success(a.tipo === 'bloquear' ? 'Bloqueado.' : a.tipo === 'desbloquear' ? 'Desbloqueado.' : 'Fecha cambiada.');
    (peticion as ReturnType<BlacklistCashiService['levantar']>).subscribe({
      next: (r: unknown) => {
        const omitidos = (r as { omitidos?: string[] } | null)?.omitidos ?? [];
        omitidos.forEach(o => this.toast.warning(o));
        this.cargar();          // trae ids y fechas reales, sin esqueletos
        this.cambiado.emit();
      },
      error: err => {
        this.ficha.set(antes.ficha);
        this.bloqueos.set(antes.bloqueos);
        this.toast.error(errorTexto(err, 'No se guardó; se deshizo el cambio.'));
      },
    });
  }

  /** Refleja la acción en pantalla sin esperar al servidor. */
  private aplicarAlInstante(a: Accion, hasta: string | null): void {
    const f = this.ficha();
    const lista = this.bloqueos() ?? [];
    if (a.tipo === 'fecha') {
      this.bloqueos.set(lista.map(b => b.id === a.bloqueo.id ? { ...b, fechaFin: hasta } : b));
      return;
    }
    if (!f) return;
    const cliente = this.bloqueoCliente();
    const mapa = (c: ContactoCliente): ContactoCliente => {
      if (a.tipo === 'desbloquear') {
        if (a.bloqueo.tipo === 'CLIENTE') {
          return c.porCliente ? { ...c, bloqueado: false, porCliente: false, idBloqueo: null, motivoBloqueo: null } : c;
        }
        if (c.idBloqueo !== a.bloqueo.id) return c;
        return cliente
          ? { ...c, porCliente: true, idBloqueo: cliente.id, motivoBloqueo: cliente.motivo }
          : { ...c, bloqueado: false, idBloqueo: null, motivoBloqueo: null };
      }
      // bloquear
      if (!a.contacto) return c.bloqueado ? c : { ...c, bloqueado: true, porCliente: true };
      if (this.clave(c) !== this.clave(a.contacto)) return c;
      return { ...c, bloqueado: true, porCliente: false, idBloqueo: null, motivoBloqueo: this.motivo().trim() };
    };
    this.ficha.set({ ...f, telefonos: f.telefonos.map(mapa), correos: f.correos.map(mapa),
      idBloqueoCliente: a.tipo === 'desbloquear' && a.bloqueo.tipo === 'CLIENTE' ? null : f.idBloqueoCliente });
    if (a.tipo === 'desbloquear') {
      this.bloqueos.set(lista.map(b => b.id === a.bloqueo.id ? { ...b, estado: 'LEVANTADO' } : b));
    }
  }

  // ---------- Historial ----------

  alternarHistoria(b: Bloqueo): void {
    if (this.historiaAbierta() === b.id) { this.historiaAbierta.set(null); return; }
    this.historiaAbierta.set(b.id);
    this.historia.set(null);
    this.api.detalle(b.id, this.idSubcartera).subscribe({
      next: d => this.historia.set(d.movimientos.length ? d.movimientos : [{
        accion: 'REGISTRO', fechaFinAnterior: null, fechaFinNueva: b.fechaFin, motivo: null,
        usuario: b.usuarioRegistra, fecha: b.fechaInicio ?? '',
      }]),
      error: () => this.historia.set([]),
    });
  }

  textoMovimiento(m: Movimiento): string {
    switch (m.accion) {
      case 'REGISTRO': return 'Bloqueado';
      case 'CAMBIO_FECHA': return 'Fecha cambiada';
      case 'LEVANTAMIENTO': return 'Desbloqueado';
      case 'CIERRE_AUTOMATICO': return 'Cerrado';
      default: return m.accion;
    }
  }

  detalleMovimiento(m: Movimiento): string {
    const hasta = (f: string | null) => (f ? fechaCorta(f) : 'sin fecha');
    switch (m.accion) {
      case 'REGISTRO': return `Hasta ${hasta(m.fechaFinNueva)}`;
      case 'CAMBIO_FECHA': return `${hasta(m.fechaFinAnterior)} → ${hasta(m.fechaFinNueva)}`;
      case 'CIERRE_AUTOMATICO': return 'Salió de la subcartera';
      default: return m.motivo ?? '';
    }
  }

  colorMovimiento(a: string): string {
    return a === 'REGISTRO' ? 'bg-rose-500' : a === 'CAMBIO_FECHA' ? 'bg-amber-500' : 'bg-emerald-500';
  }

  segmento(activo: boolean): string {
    return 'rounded-md px-3 py-1.5 ' + (activo ? 'bg-white font-semibold shadow-sm dark:bg-slate-700' : 'text-slate-500');
  }

  pastilla(activa: boolean): string {
    return 'h-8 rounded-full border px-3 text-xs ' + (activa
      ? 'border-emerald-600 bg-emerald-50 font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
      : 'border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:hover:bg-slate-700');
  }
}
