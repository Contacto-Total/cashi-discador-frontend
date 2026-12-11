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
import { FilaMiLista, MiEstadoSeguimiento, TarjetaSublista } from '../../core/models/seguimiento.model';
import { ToastService } from '../../shared/services/toast.service';
import { BotonDirective } from '../../shared/ui/boton.directive';
import { CajaTarjetasDirective } from '../../shared/ui/caja-tarjetas.directive';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { TarjetaDirective } from '../../shared/ui/tarjeta.directive';
import { TarjetaLuzDirective } from '../../shared/ui/tarjeta-luz.directive';
import { TituloTarjetaComponent } from '../../shared/ui/titulo-tarjeta.component';
import { TABLA, TABLA_CAJA, TD, TD_1, TD_NUM, TH, TH_NUM, THEAD, TR } from '../asistencia/ui/clases';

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

/** El color de cada sublista: las tres ranuras categóricas del sistema. */
const COLOR_SUBLISTA: Record<string, string> = {
  VIGENTE: 'var(--c-1)',
  ROTA: 'var(--c-2)',
  CONTACTO_DIRECTO: 'var(--c-3)'
};

@Component({
  selector: 'app-seguimiento-page',
  standalone: true,
  imports: [
    CommonModule, LucideAngularModule, PageHeaderComponent, TarjetaDirective,
    TarjetaLuzDirective, TituloTarjetaComponent, BotonDirective, CajaTarjetasDirective
  ],
  host: {
    class: 'cashi-pantalla cashi-luz-estado font-cashi @container/seg flex min-h-0 flex-1 flex-col '
         + 'text-[.875rem] leading-[1.5] text-foreground antialiased',
    '[style.--tono]': 'tono'
  },
  template: `
    <!-- Los colores, la tipografía y las tarjetas son los del Panel del asesor
         (los tokens de cashi-ui.css), que es de donde viene el asesor al entrar
         aquí: las dos pantallas son la misma casa. El foco cenital de las tarjetas
         se enciende en verde mientras le están marcando y en ámbar si está en
         pausa, igual que la luz del estado en el Panel. -->
    <div appCajaTarjetas class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">

      <!-- ========== CARGANDO: el estado neutro ========== -->
      <section *ngIf="pageState === 'cargando'" appTarjeta
               class="flex flex-none flex-col items-center justify-center py-12 text-center">
        <lucide-angular name="loader-2" [size]="30"
                        class="animate-spin text-(--ok-pt) motion-reduce:animate-none"></lucide-angular>
        <p class="m-0 mt-3 text-muted-foreground">Cargando tu seguimiento…</p>
      </section>

      <!-- ========== NO SE PUDO ABRIR ========== -->
      <section *ngIf="pageState === 'error'" appTarjeta
               class="flex flex-none flex-col items-center justify-center py-12 text-center">
        <div class="flex size-14 items-center justify-center rounded-full bg-(--am-bg)">
          <lucide-angular name="triangle-alert" [size]="26" class="text-(--am)"></lucide-angular>
        </div>
        <p role="heading" aria-level="2" class="m-0 mt-4 text-[1.125rem] font-bold">
          No se pudo abrir el seguimiento
        </p>
        <p class="m-0 mt-2 max-w-[40rem] text-muted-foreground">
          {{ motivoError || 'No se pudo cargar tu lista de seguimiento.' }}
        </p>
        <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button type="button" appBoton="secundario" appBotonAlto="grande" (click)="volverAlDashboard()">
            <lucide-angular name="arrow-left" [size]="16"></lucide-angular>Volver al tablero
          </button>
          <button type="button" appBoton appBotonAlto="grande" (click)="reintentar()">
            <lucide-angular name="refresh-cw" [size]="16"></lucide-angular>Reintentar
          </button>
        </div>
      </section>

      <!-- ================= LA PANTALLA ================= -->
      <ng-container *ngIf="pageState === 'listo' && miEstado as e">

        <!-- ---------- LO QUE ESTÁ PASANDO ----------
             Abre con el título de la pantalla, como en el Panel del asesor: el
             corte y la vuelta a la derecha, y debajo, a la izquierda, el botón o
             lo que el motor está haciendo; a la derecha, lo que tiene abierto. -->
        <section appTarjetaLuz [principal]="true" class="flex-none">
          <app-page-header class="flex-none" titulo="Tu seguimiento" [subtitulo]="quienSoy"
                           [sinRaya]="true" fila="flex-wrap items-center gap-y-2">
            <div class="flex flex-none flex-wrap items-center gap-2">
              <!-- El corte solo se pinta si DE VERDAD hay uno: sin corte la cabecera
                   decía "--:-- · vuelta de", que no significa nada. -->
              <span *ngIf="e.corteInicio && e.corteFin"
                    class="inline-flex flex-none items-center gap-1.5 rounded-full border border-border py-[.25rem] pr-[.75rem] pl-[.625rem] text-[.75rem] font-semibold whitespace-nowrap text-muted-foreground">
                <lucide-angular name="clock" [size]="14"></lucide-angular>
                {{ hora(e.corteInicio) }} – {{ hora(e.corteFin) }}
              </span>
              <span *ngIf="!e.corteInicio"
                    class="inline-flex flex-none items-center gap-1.5 rounded-full border border-(--am-ln) bg-(--am-bg) py-[.25rem] pr-[.75rem] pl-[.625rem] text-[.75rem] font-semibold whitespace-nowrap text-(--am)">
                <lucide-angular name="clock" [size]="14"></lucide-angular>
                Fuera del horario de seguimiento
              </span>
              <!-- LA VUELTA EN TOTAL: la más alta de este corte, con el tope del
                   período, y los intentos de todo el día al lado. Es el total del
                   que cada sublista lleva su parte. -->
              <span *ngIf="e.tieneLista && e.vueltasTotal > 0"
                    class="inline-flex flex-none items-center gap-1.5 rounded-full border border-border py-[.25rem] pr-[.75rem] pl-[.625rem] text-[.75rem] font-semibold whitespace-nowrap text-muted-foreground">
                <lucide-angular name="repeat" [size]="14"></lucide-angular>
                Vuelta {{ e.vuelta }} de {{ e.vueltasTotal }}
                <span class="font-normal">· {{ intentosDeHoy }} {{ intentosDeHoy === 1 ? 'intento' : 'intentos' }} hoy</span>
              </span>
            </div>
          </app-page-header>

          <!-- ---------- SIN LISTA ---------- -->
          <div *ngIf="!e.tieneLista" class="flex flex-col items-center py-8 text-center">
            <lucide-angular name="inbox" [size]="38" class="text-muted-foreground/50"></lucide-angular>
            <p class="m-0 mt-3 font-semibold">No tienes clientes asignados hoy</p>
            <p class="m-0 mt-1 max-w-[36rem] text-muted-foreground">
              El reparto de hoy no te asignó ninguno. No es un error: puedes volver al tablero.
            </p>
            <button type="button" appBoton="secundario" appBotonAlto="grande" class="mt-5"
                    (click)="volverAlDashboard()">
              <lucide-angular name="arrow-left" [size]="16"></lucide-angular>Volver al tablero
            </button>
          </div>

          <div *ngIf="e.tieneLista"
               class="mt-1 grid gap-5 border-t border-border pt-5 @min-[52rem]/seg:grid-cols-[18.5rem_minmax(0,1fr)] @min-[52rem]/seg:gap-8">

            <!-- Izquierda: iniciar, o lo que el motor está haciendo -->
            <div class="flex flex-col items-center justify-center gap-3 text-center
                        @min-[52rem]/seg:border-r @min-[52rem]/seg:border-border @min-[52rem]/seg:pr-8">

              <!-- ANTES DE INICIAR: entrar no marca nada (punto 1) -->
              <ng-container *ngIf="!e.iniciado">
                <lucide-angular name="play" [size]="42" class="text-(--brand)"></lucide-angular>
                <p class="m-0 text-[1.0625rem] leading-[1.3] font-semibold">Tu lista está lista</p>
                <p class="m-0 text-muted-foreground">
                  Todavía no se está llamando a nadie. Pulsa Iniciar y el sistema empieza a marcar
                  por ti.
                </p>
                <button type="button" appBoton appBotonAlto="grande" class="mt-1"
                        [disabled]="iniciando" (click)="iniciar()">
                  <lucide-angular name="play" [size]="16"></lucide-angular>
                  {{ iniciando ? 'Iniciando…' : 'Iniciar seguimiento' }}
                </button>
              </ng-container>

              <!-- INICIADO -->
              <ng-container *ngIf="e.iniciado">
                <lucide-angular [name]="e.pausado ? 'pause' : 'phone-call'" [size]="42"
                                [ngClass]="e.pausado ? 'text-(--am)' : 'text-(--ok)'"
                                [class.animate-pulse]="!e.pausado && enCursoCount > 0"
                                class="motion-reduce:animate-none"></lucide-angular>
                <p class="m-0 text-[1.0625rem] leading-[1.3] font-semibold">
                  <ng-container *ngIf="e.pausado">Seguimiento pausado</ng-container>
                  <ng-container *ngIf="!e.pausado">
                    {{ enCursoCount > 0
                        ? 'Marcando ' + enCursoCount + ' cliente' + (enCursoCount === 1 ? '' : 's')
                        : 'Buscando a quién marcar' }}
                  </ng-container>
                </p>
                <p class="m-0 text-muted-foreground">
                  <ng-container *ngIf="e.pausado">
                    No se te está marcando a nadie. Sigues en seguimiento, así que tampoco te entran
                    llamadas del discador.
                  </ng-container>
                  <ng-container *ngIf="!e.pausado">
                    Espera. Te paso solo las llamadas en las que contesta una persona.
                  </ng-container>
                </p>
                <button type="button" [appBoton]="e.pausado ? 'primario' : 'secundario'"
                        appBotonAlto="grande" class="mt-1"
                        [disabled]="pausando" (click)="alternarPausa()">
                  <lucide-angular [name]="e.pausado ? 'play' : 'pause'" [size]="16"></lucide-angular>
                  {{ e.pausado ? 'Reanudar' : 'Pausar seguimiento' }}
                </button>
              </ng-container>
            </div>

            <!-- Derecha: en curso y último resultado -->
            <div class="min-w-0">
              <p class="m-0 mb-2.5 text-[.75rem] font-semibold tracking-[.04em] uppercase text-muted-foreground">
                En curso
              </p>
              <div class="flex flex-col gap-2">
                <div *ngFor="let c of e.enCurso"
                     class="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/60 px-3.5 py-2.5">
                  <span class="min-w-0 flex-1 truncate font-medium">{{ c.nombreCliente || 'Cliente' }}</span>
                  <span class="flex-none tabular-nums text-muted-foreground">{{ c.telefono }}</span>
                  <span class="inline-flex flex-none items-center gap-1.5 rounded-full border py-[.125rem] pr-[.625rem] pl-[.5rem] text-[.75rem] font-semibold whitespace-nowrap"
                        [ngClass]="claseEnCurso(c.estado)">
                    <span class="size-[.4375rem] flex-none rounded-full bg-current"
                          [class.animate-pulse]="c.estado === 'TIMBRANDO' || c.estado === 'ESPERANDO_ASESOR'"></span>
                    {{ etiquetaEnCurso(c.estado) }}
                  </span>
                </div>

                <!-- Siguiente de la vuelta -->
                <div class="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-(--campo-ln) px-3.5 py-2.5 text-muted-foreground">
                  <span class="min-w-0 flex-1">Siguiente de la vuelta</span>
                  <span class="flex-none text-[.75rem]">
                    {{ (e.siguientesEnEspera || 0) > 0
                        ? 'entra al liberarse un cupo'
                        : 'no queda nadie por marcar en esta vuelta' }}
                  </span>
                </div>
              </div>

              <!-- Último resultado -->
              <ng-container *ngIf="e.ultimoResultado as ur">
                <p class="m-0 mt-5 mb-2.5 text-[.75rem] font-semibold tracking-[.04em] uppercase text-muted-foreground">
                  Último resultado
                </p>
                <div class="flex flex-wrap items-center gap-3 rounded-lg border border-(--ok-ln) bg-(--ok-bg) px-3.5 py-2.5">
                  <span class="min-w-0 flex-1 truncate font-medium">{{ ur.nombreCliente || 'Cliente' }}</span>
                  <span class="flex-none text-muted-foreground">
                    {{ etiquetaSublista(ur.sublista) }}
                    <ng-container *ngIf="ur.montoPromesa"> · S/ {{ ur.montoPromesa | number:'1.2-2' }}</ng-container>
                  </span>
                  <!-- "Tipificado" y no el código de la tipificación (3.2 del plan):
                       el código no le dice nada al asesor y ocupaba el sitio del
                       único dato que importa, que ya quedó cerrado. -->
                  <span class="inline-flex flex-none items-center gap-1.5 rounded-full border border-(--ok-ln) bg-(--ok-bg) py-[.125rem] pr-[.625rem] pl-[.5rem] text-[.75rem] font-semibold text-(--ok)">
                    <lucide-angular name="circle-check" [size]="13"></lucide-angular>Tipificado
                  </span>
                </div>
              </ng-container>
            </div>
          </div>
        </section>

        <ng-container *ngIf="e.tieneLista">

          <!-- ---------- LAS TRES SUBLISTAS, CON SU VUELTA ----------
               Cada una dice en qué vuelta va DENTRO DE ESTE CORTE. La vuelta de una
               fila solo cuenta en su propio corte —el backend la reinicia al cambiar
               de corte—, así que se cruza por el id del corte abierto; con un backend
               que todavía no lo manda, no se dice nada en vez de decir la vuelta de
               esta mañana. -->
          <div class="grid flex-none grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-3">
            <section *ngFor="let s of e.sublistas" appTarjetaLuz class="min-w-0"
                     [style.--relleno]="color(s.sublista)"
                     [ngClass]="s.estado === 'MARCANDO' ? 'ring-1 ring-(--ok-pt)' : ''">
              <div class="flex items-start justify-between gap-2">
                <app-titulo-tarjeta class="min-w-0" [titulo]="etiquetaSublista(s.sublista)"></app-titulo-tarjeta>
                <span class="inline-flex flex-none items-center gap-1.5 rounded-full border py-[.125rem] pr-[.625rem] pl-[.5rem] text-[.6875rem] font-bold tracking-[.04em] uppercase whitespace-nowrap"
                      [ngClass]="claseEstadoSublista(s.estado)">
                  <span *ngIf="s.estado === 'MARCANDO'"
                        class="size-[.4375rem] flex-none animate-pulse rounded-full bg-current motion-reduce:animate-none"></span>
                  {{ etiquetaEstadoSublista(s.estado) }}
                </span>
              </div>

              <!-- Con la sublista vacía no se promete nada: decir "Marcará 2 a la vez
                   · 0 de 0 trabajados" sobre una lista en la que no le tocó ningún
                   cliente parece que ya la trabajó. -->
              <p class="m-0 mt-2 text-muted-foreground">
                <ng-container *ngIf="s.estado !== 'SIN_CLIENTES'">
                  {{ s.estado === 'MARCANDO' ? 'Marca' : 'Marcará' }} {{ s.intensidad }} a la vez
                </ng-container>
                <ng-container *ngIf="s.estado === 'SIN_CLIENTES'">Hoy no te tocó ninguno</ng-container>
              </p>

              <div class="mt-3 h-2 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--relleno)_16%,transparent)]">
                <div class="h-full rounded-full bg-(--relleno) transition-[width] duration-700 ease-out"
                     [style.width.%]="porcentaje(s.trabajados, s.total)"></div>
              </div>

              <p class="m-0 mt-2.5 text-muted-foreground">
                <strong class="font-semibold text-foreground">{{ s.trabajados }}</strong>
                de {{ s.total }} trabajados
              </p>

              <!-- LA VUELTA DE ESTE SEGMENTO -->
              <p *ngIf="s.estado !== 'SIN_CLIENTES'"
                 class="m-0 mt-2.5 flex flex-wrap items-center gap-x-1.5 border-t border-border pt-2.5 text-[.8125rem] text-muted-foreground">
                <lucide-angular name="repeat" [size]="13" class="flex-none"></lucide-angular>
                <ng-container *ngIf="vueltaDe(s.sublista) >= 0">
                  <span class="font-semibold text-foreground">
                    Vuelta {{ vueltaDe(s.sublista) }} de {{ e.vueltasTotal }}
                  </span>
                  <span>· {{ intentosDe(s.sublista) }} {{ intentosDe(s.sublista) === 1 ? 'intento' : 'intentos' }}</span>
                </ng-container>
                <ng-container *ngIf="vueltaDe(s.sublista) < 0">
                  <span>{{ intentosDe(s.sublista) }} {{ intentosDe(s.sublista) === 1 ? 'intento' : 'intentos' }} hoy</span>
                </ng-container>
              </p>
            </section>
          </div>

          <!-- ---------- MI LISTA DE HOY ---------- -->
          <section appTarjeta class="flex-none px-5">
            <app-titulo-tarjeta [titulo]="'Mi lista de hoy · ' + e.filas.length + ' clientes'"></app-titulo-tarjeta>
            <div [class]="TABLA_CAJA + ' mt-3'">
              <table [class]="TABLA">
                <thead [class]="THEAD">
                  <tr [class]="TR">
                    <th [class]="TH">Cliente</th>
                    <th [class]="TH">Sublista</th>
                    <th [class]="TH">Promesa</th>
                    <th [class]="TH_NUM">Intentos</th>
                    <th [class]="TH">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let f of e.filas" [class]="TR">
                    <td [class]="TD_1">{{ f.nombreCliente || '—' }}</td>
                    <td [class]="TD + ' text-muted-foreground!'">{{ etiquetaSublistaCorta(f.sublista) }}</td>
                    <!-- QUE CUOTA ES, debajo de su fecha y su monto. En una ROTA
                         el asesor necesita saber cual se cayo; en una VIGENTE, cual
                         es la que toca pagar. Un cliente con varias cuotas tenia
                         aqui una fecha suelta que no decia de que cuota era. -->
                    <td [class]="TD + ' text-muted-foreground!'">
                      <ng-container *ngIf="f.montoPromesa">
                        {{ f.fechaPromesa | date:'dd/MM' }} · S/ {{ f.montoPromesa | number:'1.2-2' }}
                        <span *ngIf="f.numeroCuota" class="block text-[.75rem]">
                          Cuota {{ f.numeroCuota }}
                        </span>
                      </ng-container>
                      <span *ngIf="!f.montoPromesa">—</span>
                    </td>
                    <!-- Los intentos del día, y debajo la vuelta si es de este corte:
                         tres intentos repartidos en dos cortes no son tres vueltas. -->
                    <td [class]="TD_NUM + ' tabular-nums'">
                      <span [class.text-muted-foreground]="f.intentos === 0">{{ f.intentos }}</span>
                      <span *ngIf="vueltaDeLaFila(f) > 0"
                            class="block text-[.75rem] font-normal text-muted-foreground">
                        vuelta {{ vueltaDeLaFila(f) }}
                      </span>
                    </td>
                    <!-- EN_LLAMADA es un estado de la tabla, no lo que el cliente está
                         viviendo: con el teléfono sonando la lista decía "En llamada",
                         que es lo que el asesor lee como "ya está hablando". Se cruza
                         con EN CURSO para decir lo que de verdad pasa: Timbrando,
                         Revisando buzón o Hablando. -->
                    <td [class]="TD">
                      <span class="inline-flex items-center gap-1.5 rounded-full border py-[.125rem] pr-[.625rem] pl-[.5rem] text-[.75rem] font-semibold whitespace-nowrap"
                            [ngClass]="claseFila(f)">
                        {{ etiquetaFila(f) }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- ---------- SALIR ---------- -->
          <div class="flex flex-none flex-col items-center gap-1.5 pb-1">
            <button type="button" appBoton="secundario" (click)="salirDelSeguimiento()" [disabled]="saliendo">
              {{ saliendo ? 'Saliendo…' : 'Salir del seguimiento' }}
            </button>
            <p class="m-0 text-[.75rem] text-muted-foreground">
              Dejas de recibir llamadas de seguimiento. Para una pausa corta usa «Pausar».
            </p>
          </div>

        </ng-container>
      </ng-container>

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

  // Las clases de la tabla del rediseño.
  readonly TABLA_CAJA = TABLA_CAJA;
  readonly TABLA = TABLA;
  readonly THEAD = THEAD;
  readonly TR = TR;
  readonly TH = TH;
  readonly TH_NUM = TH_NUM;
  readonly TD = TD;
  readonly TD_NUM = TD_NUM;
  readonly TD_1 = TD_1;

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

  get quienSoy(): string {
    return this.nombreAsesor
      + (this.subPortfolioId ? ' · Subcartera ' + this.subPortfolioId : '');
  }

  /**
   * El color del foco cenital de las tarjetas: verde mientras le están marcando,
   * ámbar en pausa y apagado antes de empezar. Es la misma señal que da el Panel
   * del asesor con el color del estado.
   */
  get tono(): string | null {
    const e = this.miEstado;
    if (!e?.iniciado) return null;
    return e.pausado ? 'var(--am-pt)' : 'var(--ok-pt)';
  }

  color(sublista: string): string {
    return COLOR_SUBLISTA[sublista] || 'var(--c-1)';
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

  // ---------- LAS VUELTAS ----------

  /**
   * EN QUÉ VUELTA VA ESTA SUBLISTA, DENTRO DEL CORTE ABIERTO.
   *
   * La vuelta de una fila solo cuenta en su propio corte: el backend la reinicia a 1
   * en cuanto marca al cliente en otro corte, así que una fila que llegó a la vuelta
   * 2 por la mañana sigue diciendo 2 toda la tarde hasta que la vuelvan a marcar.
   * Por eso se descartan las filas de otro corte, que es lo mismo que hace el motor
   * para decidir a quién le quedan vueltas.
   *
   * @returns -1 si no se puede saber —sin corte abierto, o con un backend que
   *          todavía no manda su id—. La pantalla entonces no dice la vuelta: más
   *          vale no decirla que decir la de esta mañana.
   */
  vueltaDe(sublista: string): number {
    const e = this.miEstado;
    if (!e?.idCorte) return -1;
    let mayor = 0;
    for (const f of e.filas || []) {
      if (f.sublista !== sublista) continue;
      if (f.idCorteHorario !== e.idCorte) continue;
      mayor = Math.max(mayor, f.vuelta || 0);
    }
    return Math.min(mayor, e.vueltasTotal || mayor);
  }

  /** Lo mismo para una fila: 0 si su vuelta es de otro corte. */
  vueltaDeLaFila(fila: FilaMiLista): number {
    const e = this.miEstado;
    if (!e?.idCorte || fila.idCorteHorario !== e.idCorte) return 0;
    return fila.vuelta || 0;
  }

  /** Llamadas hechas hoy a los clientes de una sublista, en todos los cortes. */
  intentosDe(sublista: string): number {
    return (this.miEstado?.filas || [])
      .filter(f => f.sublista === sublista)
      .reduce((n, f) => n + (f.intentos || 0), 0);
  }

  /** Las de todo el día, de las tres sublistas: el total. */
  get intentosDeHoy(): number {
    return (this.miEstado?.filas || []).reduce((n, f) => n + (f.intentos || 0), 0);
  }

  // ---------- ETIQUETAS Y COLORES ----------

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

  /** Los colores de estado del sistema, que son los mismos en claro y en oscuro. */
  claseEnCurso(estado: string): string {
    switch (estado) {
      case 'REVISANDO_BUZON': return 'border-(--am-ln) bg-(--am-bg) text-(--am)';
      case 'CONECTADO': return 'border-(--ok-ln) bg-(--ok-bg) text-(--ok)';
      default: return 'border-(--info-ln) bg-(--info-bg) text-(--info)';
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

  claseEstadoSublista(estado: TarjetaSublista['estado']): string {
    switch (estado) {
      case 'MARCANDO': return 'border-(--ok-ln) bg-(--ok-bg) text-(--ok)';
      case 'TERMINADA': return 'border-border bg-transparent text-muted-foreground';
      default: return 'border-border bg-muted text-muted-foreground';
    }
  }

  /**
   * En qué anda ahora mismo la llamada de esta fila, si es una de las abiertas.
   *
   * La tabla solo sabe que el ítem está EN_LLAMADA, que cubre desde el primer tono
   * hasta la conversación. EN CURSO sí lo sabe, y es la misma foto: se cruzan por
   * idItem.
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

  claseFila(fila: FilaMiLista): string {
    if (fila.estado === 'COMPLETADA') return 'border-(--ok-ln) bg-(--ok-bg) text-(--ok)';
    if (fila.estado === 'EN_ESPERA') return 'border-(--am-ln) bg-(--am-bg) text-(--am)';
    if (fila.estado === 'EN_LLAMADA') return this.claseEnCurso(this.enCursoDe(fila) || 'TIMBRANDO');
    if (fila.estado === 'PENDIENTE') return 'border-border bg-muted text-muted-foreground';
    return 'border-border bg-transparent text-muted-foreground';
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
