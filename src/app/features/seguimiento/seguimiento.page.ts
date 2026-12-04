import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { RecordatoriosService } from '../../core/services/recordatorios.service';
import { SeguimientoService } from '../../core/services/seguimiento.service';
import { AgentStatusService } from '../../core/services/agent-status.service';
import { AuthService } from '../../core/services/auth.service';
import { SipService } from '../../core/services/sip.service';
import { Subscription, interval } from 'rxjs';
import { AgentState } from '../../core/models/agent-status.model';
import { FilaMiLista, MiEstadoSeguimiento } from '../../core/models/seguimiento.model';
import { ToastService } from '../../shared/services/toast.service';

/**
 * ARRANCA EN 'cargando' Y NUNCA MUESTRA LA PANTALLA VIEJA (punto 2 del plan del
 * 04/12).
 *
 * Antes arrancaba en 'initial', que era el primer paso del seguimiento ANTIGUO —el
 * de uno en uno—, así que al abrir el módulo se veía un instante "Tienes N
 * cliente(s) por llamar · Tú escucharás timbrar" con un botón Volver que sacaba al
 * asesor del seguimiento. Ese flujo se borró entero.
 */
type PageState = 'cargando' | 'listo' | 'error';

@Component({
  selector: 'app-seguimiento-page',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <!-- El tablero del prototipo (Asesor.dc.html): fondo gris claro, tarjetas
         blancas con borde fino y esquinas redondeadas, títulos de sección en
         mayúsculas grises. -->
    <div class="min-h-[calc(100vh-60px)] bg-slate-100 dark:bg-slate-900 p-5 md:p-7">
      <div class="mx-auto max-w-[80rem] flex flex-col gap-[1.125rem]">

        <!-- ========== CARGANDO: el estado neutro ========== -->
        <div *ngIf="pageState === 'cargando'"
             class="rounded-[.625rem] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-10 text-center">
          <lucide-angular name="loader-circle" [size]="32"
                          class="mx-auto animate-spin text-blue-600"></lucide-angular>
          <p class="mt-3 text-sm text-slate-500 dark:text-gray-400">Cargando tu seguimiento…</p>
        </div>

        <!-- ========== NO SE PUDO ABRIR ========== -->
        <div *ngIf="pageState === 'error'"
             class="rounded-[.625rem] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-10 text-center">
          <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/30">
            <lucide-angular name="triangle-alert" [size]="28"
                            class="text-amber-600 dark:text-amber-400"></lucide-angular>
          </div>
          <h2 class="mt-4 text-lg font-bold text-slate-900 dark:text-white">
            No se pudo abrir el seguimiento
          </h2>
          <p class="mt-2 text-sm text-slate-500 dark:text-gray-400">
            {{ motivoError || 'No se pudo cargar tu lista de seguimiento.' }}
          </p>
          <div class="mt-5 flex justify-center gap-3">
            <button type="button" (click)="volverAlDashboard()"
                    class="h-11 rounded-[.4375rem] border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 px-5 text-sm font-medium text-slate-700 dark:text-gray-200">
              Volver al tablero
            </button>
            <button type="button" (click)="reintentar()"
                    class="flex h-11 items-center gap-2 rounded-[.4375rem] bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-600">
              <lucide-angular name="refresh-cw" [size]="16"></lucide-angular>
              Reintentar
            </button>
          </div>
        </div>

        <!-- ================= LA PANTALLA ================= -->
        <ng-container *ngIf="pageState === 'listo' && miEstado as e">

          <!-- ---------- ENCABEZADO ---------- -->
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div class="flex items-baseline gap-3.5">
              <h1 class="m-0 text-[1.375rem] font-bold tracking-[-.01em] text-slate-900 dark:text-white">
                Seguimiento de promesas
              </h1>
              <span class="text-sm text-slate-600 dark:text-gray-400">
                {{ nombreAsesor }}<span *ngIf="subPortfolioId"> · Subcartera {{ subPortfolioId }}</span>
              </span>
            </div>
            <!-- El corte solo se pinta si DE VERDAD hay uno: sin corte la cabecera
                 decía "--:-- · vuelta de", que no significa nada. -->
            <span class="text-[.8125rem] text-slate-600 dark:text-gray-400">
              <ng-container *ngIf="e.corteInicio && e.corteFin">
                Corte horario {{ hora(e.corteInicio) }} – {{ hora(e.corteFin) }}
                · vuelta {{ e.vuelta }} de {{ e.vueltasTotal }}
              </ng-container>
              <span *ngIf="!e.corteInicio" class="font-medium text-amber-600 dark:text-amber-400">
                Fuera del horario de seguimiento
              </span>
            </span>
          </div>

          <!-- ---------- SIN LISTA ---------- -->
          <div *ngIf="!e.tieneLista"
               class="rounded-[.625rem] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-10 text-center">
            <lucide-angular name="inbox" [size]="40"
                            class="mx-auto text-slate-300 dark:text-slate-600"></lucide-angular>
            <p class="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
              No tienes clientes asignados hoy
            </p>
            <p class="mt-1 text-[.8125rem] text-slate-500 dark:text-gray-400">
              El reparto de hoy no te asignó ninguno. No es un error: puedes volver al tablero.
            </p>
            <button type="button" (click)="volverAlDashboard()"
                    class="mt-5 h-11 rounded-[.4375rem] border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 px-5 text-sm font-medium text-slate-700 dark:text-gray-200">
              Volver al tablero
            </button>
          </div>

          <ng-container *ngIf="e.tieneLista">

            <!-- ---------- LAS TRES SUBLISTAS ---------- -->
            <div class="grid gap-4 md:grid-cols-3">
              <section *ngFor="let s of e.sublistas"
                       class="rounded-[.625rem] bg-white dark:bg-slate-800 p-4 px-[1.125rem]"
                       [ngClass]="s.estado === 'MARCANDO'
                         ? 'border-2 border-blue-600'
                         : 'border border-slate-200 dark:border-slate-700'">
                <div class="mb-2.5 flex items-center justify-between gap-2">
                  <h2 class="m-0 text-sm font-semibold text-slate-900 dark:text-white">
                    {{ etiquetaSublista(s.sublista) }}
                  </h2>
                  <span class="rounded px-[.4375rem] py-[.1875rem] text-[.6875rem] font-bold uppercase tracking-[.06em]"
                        [ngClass]="{
                          'bg-blue-600 text-white': s.estado === 'MARCANDO',
                          'border border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-700 dark:text-gray-300': s.estado === 'EN_ESPERA' || s.estado === 'SIN_CLIENTES',
                          'border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300': s.estado === 'TERMINADA'
                        }">
                    {{ etiquetaEstadoSublista(s.estado) }}
                  </span>
                </div>
                <!-- Con la sublista vacía no se promete nada: decir "Marcará 2 a la
                     vez · 0 de 0 trabajados" sobre una lista en la que no le tocó
                     ningún cliente parece que ya la trabajó. -->
                <p class="m-0 mb-3 text-[.8125rem] text-slate-600 dark:text-gray-400">
                  <ng-container *ngIf="s.estado !== 'SIN_CLIENTES'">
                    {{ s.estado === 'MARCANDO' ? 'Marca' : 'Marcará' }} {{ s.intensidad }} a la vez
                  </ng-container>
                  <ng-container *ngIf="s.estado === 'SIN_CLIENTES'">
                    Hoy no te tocó ninguno
                  </ng-container>
                </p>
                <div class="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div class="h-full rounded-full transition-all duration-500"
                       [ngClass]="s.estado === 'MARCANDO' ? 'bg-blue-600'
                                 : s.estado === 'TERMINADA' ? 'bg-emerald-500' : 'bg-slate-400'"
                       [style.width.%]="porcentaje(s.trabajados, s.total)"></div>
                </div>
                <p class="m-0 mt-2.5 text-[.8125rem] text-slate-700 dark:text-gray-300">
                  <strong class="font-semibold text-slate-900 dark:text-white">{{ s.trabajados }}</strong>
                  de {{ s.total }} trabajados
                </p>
              </section>
            </div>

            <!-- ---------- LO QUE ESTÁ PASANDO ---------- -->
            <section class="rounded-[.625rem] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <div class="grid divide-y divide-slate-200 dark:divide-slate-700 md:grid-cols-[18.75rem_1fr] md:divide-x md:divide-y-0">

                <!-- Izquierda: iniciar, o lo que el motor está haciendo -->
                <div class="flex flex-col items-center justify-center gap-3.5 p-6 text-center">

                  <!-- ANTES DE INICIAR: entrar no marca nada (punto 1) -->
                  <ng-container *ngIf="!e.iniciado">
                    <lucide-angular name="play" [size]="46" class="text-blue-700"></lucide-angular>
                    <p class="m-0 text-[1.0625rem] font-semibold text-slate-900 dark:text-white">
                      Tu lista está lista
                    </p>
                    <p class="m-0 text-[.8125rem] leading-relaxed text-slate-600 dark:text-gray-400">
                      Todavía no se está llamando a nadie. Pulsa Iniciar y el sistema empieza a
                      marcar por ti.
                    </p>
                    <button type="button" (click)="iniciar()" [disabled]="iniciando"
                            class="mt-1 flex h-[2.625rem] items-center gap-2 rounded-[.4375rem] bg-blue-700 px-[1.375rem] text-sm font-semibold text-white transition hover:bg-blue-600 disabled:opacity-50">
                      <lucide-angular name="play" [size]="16"></lucide-angular>
                      {{ iniciando ? 'Iniciando…' : 'Iniciar seguimiento' }}
                    </button>
                  </ng-container>

                  <!-- INICIADO -->
                  <ng-container *ngIf="e.iniciado">
                    <lucide-angular name="phone-call" [size]="46" class="text-blue-700"
                                    [class.animate-pulse]="!e.pausado && enCursoCount > 0"></lucide-angular>
                    <p class="m-0 text-[1.0625rem] font-semibold text-slate-900 dark:text-white">
                      <ng-container *ngIf="e.pausado">Seguimiento pausado</ng-container>
                      <ng-container *ngIf="!e.pausado">
                        {{ enCursoCount > 0
                            ? 'Marcando ' + enCursoCount + ' cliente' + (enCursoCount === 1 ? '' : 's')
                            : 'Buscando a quién marcar' }}
                      </ng-container>
                    </p>
                    <p class="m-0 text-[.8125rem] leading-relaxed text-slate-600 dark:text-gray-400">
                      <ng-container *ngIf="e.pausado">
                        No se te está marcando a nadie. Sigues en seguimiento, así que tampoco te
                        entran llamadas del discador.
                      </ng-container>
                      <ng-container *ngIf="!e.pausado">
                        Espera. Te paso solo las llamadas en las que contesta una persona.
                      </ng-container>
                    </p>
                    <button type="button" (click)="alternarPausa()" [disabled]="pausando"
                            class="mt-1 h-[2.625rem] rounded-[.4375rem] px-[1.375rem] text-sm font-medium transition disabled:opacity-50"
                            [ngClass]="e.pausado
                              ? 'bg-blue-700 text-white hover:bg-blue-600'
                              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-700 dark:text-gray-200 dark:hover:bg-slate-600'">
                      {{ e.pausado ? 'Reanudar' : 'Pausar seguimiento' }}
                    </button>
                  </ng-container>
                </div>

                <!-- Derecha: en curso y último resultado -->
                <div class="p-5">
                  <h2 class="m-0 mb-3.5 text-sm font-semibold uppercase tracking-[.04em] text-slate-600 dark:text-gray-400">
                    En curso
                  </h2>
                  <div class="flex flex-col gap-2.5">
                    <div *ngFor="let c of e.enCurso"
                         class="flex items-center gap-3.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900/40">
                      <span class="flex-1 truncate text-sm font-medium text-slate-900 dark:text-white">
                        {{ c.nombreCliente || 'Cliente' }}
                      </span>
                      <span class="flex-none text-[.8125rem] tabular-nums text-slate-500 dark:text-gray-400">
                        {{ c.telefono }}
                      </span>
                      <span class="flex-none rounded-full px-3 py-[.3125rem] text-xs font-semibold"
                            [ngClass]="{
                              'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300': c.estado === 'TIMBRANDO',
                              'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300': c.estado === 'REVISANDO_BUZON',
                              'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300': c.estado === 'ESPERANDO_ASESOR',
                              'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300': c.estado === 'CONECTADO'
                            }">
                        {{ etiquetaEnCurso(c.estado) }}
                      </span>
                    </div>

                    <!-- Siguiente de la vuelta -->
                    <div class="flex items-center gap-3.5 rounded-lg border border-dashed border-slate-300 px-4 py-3 dark:border-slate-600">
                      <span class="flex-1 text-sm text-slate-400">Siguiente de la vuelta</span>
                      <span class="text-xs text-slate-400">
                        {{ (e.siguientesEnEspera || 0) > 0
                            ? 'entra al liberarse un cupo'
                            : 'no queda nadie por marcar en esta vuelta' }}
                      </span>
                    </div>
                  </div>

                  <!-- Último resultado -->
                  <ng-container *ngIf="e.ultimoResultado as ur">
                    <h2 class="m-0 mb-3.5 mt-[1.375rem] text-sm font-semibold uppercase tracking-[.04em] text-slate-600 dark:text-gray-400">
                      Último resultado
                    </h2>
                    <div class="flex items-center gap-3.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-800 dark:bg-emerald-900/20">
                      <span class="flex-1 truncate text-sm font-medium text-slate-900 dark:text-white">
                        {{ ur.nombreCliente || 'Cliente' }}
                      </span>
                      <span class="flex-none text-[.8125rem] text-slate-600 dark:text-gray-400">
                        {{ etiquetaSublista(ur.sublista) }}
                        <ng-container *ngIf="ur.montoPromesa"> · S/ {{ ur.montoPromesa | number:'1.2-2' }}</ng-container>
                      </span>
                      <!-- "Tipificado" y no el código de la tipificación (3.2 del
                           plan): el código no le dice nada al asesor y ocupaba el
                           sitio del único dato que importa, que ya quedó cerrado. -->
                      <span class="flex-none rounded-full bg-emerald-100 px-3 py-[.3125rem] text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                        Tipificado
                      </span>
                    </div>
                  </ng-container>
                </div>
              </div>
            </section>

            <!-- ---------- MI LISTA DE HOY ---------- -->
            <section class="rounded-[.625rem] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 px-[1.375rem]">
              <h2 class="m-0 mb-3.5 text-sm font-semibold uppercase tracking-[.04em] text-slate-600 dark:text-gray-400">
                Mi lista de hoy · {{ e.filas?.length || 0 }} clientes
              </h2>
              <div class="overflow-x-auto">
                <table class="w-full border-collapse text-[.8125rem]">
                  <thead>
                    <tr class="text-left text-slate-600 dark:text-gray-400">
                      <th class="border-b border-slate-200 px-2.5 py-2 font-semibold dark:border-slate-700">Cliente</th>
                      <th class="border-b border-slate-200 px-2.5 py-2 font-semibold dark:border-slate-700">Sublista</th>
                      <th class="border-b border-slate-200 px-2.5 py-2 font-semibold dark:border-slate-700">Promesa</th>
                      <th class="border-b border-slate-200 px-2.5 py-2 font-semibold dark:border-slate-700">Intentos</th>
                      <th class="border-b border-slate-200 px-2.5 py-2 font-semibold dark:border-slate-700">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let f of e.filas">
                      <td class="border-b border-slate-100 p-2.5 text-slate-900 dark:border-slate-700/50 dark:text-white">
                        {{ f.nombreCliente || '—' }}
                      </td>
                      <td class="border-b border-slate-100 p-2.5 text-slate-600 dark:border-slate-700/50 dark:text-gray-400">
                        {{ etiquetaSublistaCorta(f.sublista) }}
                      </td>
                      <td class="border-b border-slate-100 p-2.5 text-slate-600 dark:border-slate-700/50 dark:text-gray-400">
                        <ng-container *ngIf="f.montoPromesa">
                          {{ f.fechaPromesa | date:'dd/MM' }} · S/ {{ f.montoPromesa | number:'1.2-2' }}
                        </ng-container>
                        <span *ngIf="!f.montoPromesa" class="text-slate-400">—</span>
                      </td>
                      <td class="border-b border-slate-100 p-2.5 tabular-nums dark:border-slate-700/50"
                          [ngClass]="f.intentos > 0 ? 'text-slate-600 dark:text-gray-400' : 'text-slate-400'">
                        {{ f.intentos }}
                      </td>
                      <!-- EN_LLAMADA es un estado de la tabla, no lo que el cliente
                           está viviendo: con el teléfono sonando la lista decía "En
                           llamada", que es lo que el asesor lee como "ya está
                           hablando". Se cruza con EN CURSO para decir lo que de
                           verdad pasa: Timbrando, Revisando buzón o Hablando. -->
                      <td class="border-b border-slate-100 p-2.5 dark:border-slate-700/50">
                        <span class="rounded-full px-[.6875rem] py-1 text-xs font-semibold"
                              [ngClass]="{
                                'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300': f.estado === 'COMPLETADA' || enCursoDe(f) === 'CONECTADO',
                                'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300': f.estado === 'EN_ESPERA' || enCursoDe(f) === 'REVISANDO_BUZON',
                                'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300': f.estado === 'EN_LLAMADA' && enCursoDe(f) !== 'REVISANDO_BUZON' && enCursoDe(f) !== 'CONECTADO',
                                'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-gray-300': f.estado === 'PENDIENTE',
                                'bg-slate-100 text-slate-400 dark:bg-slate-700 dark:text-gray-400': f.estado === 'SIN_TRABAJAR' || f.estado === 'DESCARTADA'
                              }">
                          {{ etiquetaFila(f) }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <!-- ---------- SALIR ---------- -->
            <div class="flex flex-col items-center gap-1.5 pt-1">
              <button type="button" (click)="salirDelSeguimiento()" [disabled]="saliendo"
                      class="h-10 rounded-[.4375rem] border border-slate-300 bg-white px-5 text-[.8125rem] font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-300 dark:hover:bg-slate-700">
                {{ saliendo ? 'Saliendo…' : 'Salir del seguimiento' }}
              </button>
              <p class="m-0 text-xs text-slate-400">
                Dejas de recibir llamadas de seguimiento. Para una pausa corta usa «Pausar».
              </p>
            </div>

          </ng-container>
        </ng-container>

      </div>
    </div>
  `
})
export class SeguimientoPage implements OnInit, OnDestroy {

  pageState: PageState = 'cargando';
  motivoError: string | null = null;

  /**
   * Toda la pantalla en una respuesta: el corte y la vuelta, las tres tarjetas, lo
   * que está en curso, el último resultado y la lista de hoy. Se refresca cada 3
   * segundos porque el timbrado tiene que verse en vivo.
   */
  miEstado: MiEstadoSeguimiento | null = null;

  iniciando = false;
  pausando = false;
  saliendo = false;
  nombreAsesor = '';
  subPortfolioId: number | null = null;

  private userId: number | null = null;
  private refresco?: Subscription;
  /** La lista terminó y ya se avisó: no repetir el aviso en cada refresco. */
  private yaAviseDelFin = false;

  constructor(
    private router: Router,
    private recordatoriosService: RecordatoriosService,
    private seguimientoService: SeguimientoService,
    private agentStatusService: AgentStatusService,
    private authService: AuthService,
    private sipService: SipService,
    private toast: ToastService
  ) {}

  ngOnInit(): void {
    const user = this.authService.getCurrentUser();
    if (!user) {
      this.router.navigate(['/login']);
      return;
    }

    this.userId = user.id;
    this.subPortfolioId = user.subPortfolioId || null;
    this.nombreAsesor = [user.firstName, user.lastName].filter(Boolean).join(' ')
      || user.username || '';

    // EL SOFTPHONE TIENE QUE ACEPTAR LA LLAMADA (hallazgo B7).
    //
    // Aquí el asesor no marca: la llamada se la entra el minidiscador, igual que una
    // predictiva. Si el softphone sigue en modo "bloquear entrantes" —como queda al
    // venir de la pantalla de gestión— responde 486 y al cliente que acababa de
    // contestar se le cuelga el teléfono.
    this.sipService.blockIncomingCallsMode(false);

    // ENTRAR NO CAMBIA EL ESTADO DEL ASESOR (punto 1 del plan del 04/12): solo se
    // carga la foto. El estado lo cambia el botón «Iniciar seguimiento».
    this.cargarMiEstado(true);
    this.refresco = interval(3000).subscribe(() => this.cargarMiEstado(false));
  }

  ngOnDestroy(): void {
    this.refresco?.unsubscribe();
    // NO se cambia el estado al salir de la pantalla, a propósito: la llamada que el
    // motor acaba de conectar lleva al asesor a la pantalla de gestión, esto se
    // destruye, y tocarle el estado aquí le dejaría entrar una predictiva encima de
    // la llamada que está atendiendo. Para soltarse está «Salir del seguimiento».
  }

  // ==================== LA FOTO ====================

  /**
   * @param primera en la primera carga un fallo deja la pantalla en error, con el
   *        motivo y un botón de Reintentar. En los refrescos se deja la última foto
   *        buena: parpadear un error por un timeout suelto, cada 3 segundos, sería
   *        peor que no decir nada.
   */
  private cargarMiEstado(primera: boolean): void {
    if (!this.userId || !this.authService.isAuthenticated()) return;
    this.seguimientoService.miEstadoDelMotor(this.userId).subscribe({
      next: estado => {
        this.miEstado = estado;
        this.pageState = 'listo';
        this.avisarSiTerminoLaLista();
      },
      error: err => {
        if (!primera) return;
        this.motivoError = err?.error?.mensaje || err?.error?.message
          || 'No se pudo cargar tu lista de seguimiento.';
        this.pageState = 'error';
      }
    });
  }

  reintentar(): void {
    this.motivoError = null;
    this.pageState = 'cargando';
    this.cargarMiEstado(true);
  }

  /**
   * TERMINÓ LA LISTA: se avisa y se queda aquí (decisión 4).
   *
   * No se le cambia el estado ni se le manda al tablero: si le quedan EN_ESPERA, en
   * el próximo corte el motor le vuelve a marcar, y en DISPONIBLE nunca lo haría.
   * Salir es su decisión y tiene su botón.
   */
  private avisarSiTerminoLaLista(): void {
    const e = this.miEstado;
    if (!e?.tieneLista || !e.iniciado) return;
    const porTrabajar = (e.filas || [])
      .filter(f => f.estado === 'PENDIENTE' || f.estado === 'EN_ESPERA').length;
    const termino = porTrabajar === 0
      && (e.enCurso?.length || 0) === 0
      && (e.filas?.length || 0) > 0;

    if (!termino) {
      this.yaAviseDelFin = false;
      return;
    }
    if (this.yaAviseDelFin) return;
    this.yaAviseDelFin = true;
    this.toast.success('Terminaste tu lista de hoy.', 6000);
  }

  // ==================== LAS ACCIONES ====================

  /**
   * INICIAR SEGUIMIENTO (punto 1 del plan del 04/12).
   *
   * El backend valida período ACTIVO, horario vigente y lista con clientes, y si
   * falta algo responde con el motivo: se muestra tal cual, porque es lo único que
   * le permite al asesor saber si tiene que esperar la hora, avisar al supervisor o
   * volver mañana.
   */
  iniciar(): void {
    if (!this.userId || this.iniciando) return;
    this.iniciando = true;
    this.seguimientoService.iniciarSeguimiento(this.userId, this.subPortfolioId).subscribe({
      next: () => {
        this.iniciando = false;
        this.yaAviseDelFin = false;
        this.toast.success('Seguimiento iniciado. Te paso las llamadas en las que contesta una persona.', 5000);
        this.cargarMiEstado(false);
      },
      error: err => {
        this.iniciando = false;
        this.toast.error(err?.error?.mensaje || err?.error?.message
          || 'No se pudo iniciar el seguimiento.', 6000);
      }
    });
  }

  /** PAUSA / REANUDAR (decisión 2). El asesor sigue en SEGUIMIENTO. */
  alternarPausa(): void {
    if (!this.userId || this.pausando) return;
    const pausar = !this.miEstado?.pausado;
    this.pausando = true;
    this.seguimientoService.pausarSeguimiento(this.userId, pausar).subscribe({
      next: () => {
        this.pausando = false;
        if (this.miEstado) this.miEstado.pausado = pausar;
        this.toast.success(pausar
          ? 'Seguimiento pausado. Sigues en seguimiento: no te entran llamadas del discador.'
          : 'Seguimiento reanudado.', 4000);
        this.cargarMiEstado(false);
      },
      error: err => {
        this.pausando = false;
        this.toast.error(err?.error?.mensaje || err?.error?.message
          || 'No se pudo cambiar la pausa.', 5000);
      }
    });
  }

  /**
   * SALIR DEL SEGUIMIENTO (hallazgo A7).
   *
   * Pasa por `detenerDialer`, que es el que cierra todo de verdad: le dice al motor
   * que cuelgue lo que tiene en vuelo y vacíe la cola del asesor, suelta TODOS sus
   * ítems tomados —no el primero— y recién entonces lo pasa a DISPONIBLE, que es lo
   * que cierra la sesión y limpia la pausa.
   */
  salirDelSeguimiento(): void {
    if (this.saliendo) return;
    this.saliendo = true;
    this.refresco?.unsubscribe();
    this.sipService.clearCurrentOutgoingNumber();
    if (!this.userId || !this.authService.isAuthenticated()) {
      this.router.navigate(['/agent-dashboard']);
      return;
    }
    this.recordatoriosService.detenerDialer(this.userId).subscribe({
      next: () => this.router.navigate(['/agent-dashboard']),
      error: () => {
        // Si el cierre ordenado falla, al menos que no se quede en SEGUIMIENTO
        // recibiendo llamadas de un módulo que ya cerró en su pantalla.
        this.agentStatusService.changeStatus(this.userId!, {
          estado: AgentState.DISPONIBLE,
          notas: 'Salió del seguimiento'
        }).subscribe({
          next: () => this.router.navigate(['/agent-dashboard']),
          error: () => this.router.navigate(['/agent-dashboard'])
        });
      }
    });
  }

  volverAlDashboard(): void {
    this.router.navigate(['/agent-dashboard']);
  }

  // ==================== LO QUE PINTA LA PANTALLA ====================

  get enCursoCount(): number {
    return this.miEstado?.enCurso?.length || 0;
  }

  /** 09:00:00 -> 09:00. El backend manda la hora completa. */
  hora(valor: string | null): string {
    if (!valor) return '--:--';
    return valor.length >= 5 ? valor.substring(0, 5) : valor;
  }

  porcentaje(parte: number, total: number): number {
    if (!total) return 0;
    return Math.min(100, Math.round((parte / total) * 100));
  }

  etiquetaSublista(sublista: string | null | undefined): string {
    switch (sublista) {
      case 'VIGENTE': return 'Promesas vigentes';
      case 'ROTA': return 'Promesas rotas';
      case 'CONTACTO_DIRECTO': return 'Contacto directo';
      default: return '—';
    }
  }

  /** La de la tabla: en una columna estrecha no cabe "Promesas vigentes". */
  etiquetaSublistaCorta(sublista: string | null | undefined): string {
    switch (sublista) {
      case 'VIGENTE': return 'Vigente';
      case 'ROTA': return 'Rota';
      case 'CONTACTO_DIRECTO': return 'Contacto directo';
      default: return '—';
    }
  }

  etiquetaEnCurso(estado: string): string {
    switch (estado) {
      case 'TIMBRANDO': return 'Timbrando';
      case 'REVISANDO_BUZON': return 'Revisando buzón';
      case 'ESPERANDO_ASESOR': return 'Esperándote';
      case 'CONECTADO': return 'Conectado';
      default: return estado;
    }
  }

  /** El chip de la tarjeta de sublista. */
  etiquetaEstadoSublista(estado: string): string {
    switch (estado) {
      case 'MARCANDO': return 'Marcando';
      case 'TERMINADA': return 'Terminada';
      case 'SIN_CLIENTES': return 'Sin clientes';
      default: return 'En espera';
    }
  }

  /**
   * En qué anda ahora mismo la llamada de esta fila, si es una de las abiertas.
   *
   * La tabla solo sabe que el ítem está EN_LLAMADA, que cubre desde el primer
   * tono hasta la conversación. EN CURSO sí lo sabe, y es la misma foto: se
   * cruzan por idItem.
   */
  enCursoDe(fila: FilaMiLista): string | null {
    const c = (this.miEstado?.enCurso || []).find(x => x.idItem === fila.idItem);
    return c ? c.estado : null;
  }

  /** Lo que se lee en la columna Estado de la lista. */
  etiquetaFila(fila: FilaMiLista): string {
    if (fila.estado !== 'EN_LLAMADA') return this.etiquetaEstadoItem(fila.estado);
    switch (this.enCursoDe(fila)) {
      case 'TIMBRANDO': return 'Timbrando';
      case 'REVISANDO_BUZON': return 'Revisando buzón';
      case 'ESPERANDO_ASESOR': return 'Esperándote';
      case 'CONECTADO': return 'Hablando';
      // Sin cruce: la llamada salió pero el motor todavía no la anotó, o ya la
      // cerró y la lista aún no se refrescó. "Llamando" es verdad en los dos.
      default: return 'Llamando';
    }
  }

  /** EN_ESPERA = se le acabaron las vueltas de este corte (hallazgo 3.3). */
  etiquetaEstadoItem(estado: string): string {
    switch (estado) {
      case 'COMPLETADA': return 'Completada';
      case 'EN_LLAMADA': return 'En llamada';
      case 'EN_ESPERA': return 'En espera';
      case 'PENDIENTE': return 'Pendiente';
      case 'SIN_TRABAJAR': return 'Sin trabajar';
      case 'DESCARTADA': return 'Dada de baja';
      default: return estado;
    }
  }
}
