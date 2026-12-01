import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { RecordatoriosService } from '../../core/services/recordatorios.service';
import { SeguimientoService } from '../../core/services/seguimiento.service';
import { AgentStatusService } from '../../core/services/agent-status.service';
import { AuthService } from '../../core/services/auth.service';
import { SipService, CallState } from '../../core/services/sip.service';
import { Subscription, interval } from 'rxjs';
import { AgentState } from '../../core/models/agent-status.model';
import { RecordatorioPromesa } from '../../core/models/recordatorio.model';
import { MiListaSeguimiento } from '../../core/models/seguimiento.model';
import { trigger, style, animate, transition, keyframes, state } from '@angular/animations';
import { AppDatePipe, AppNumberPipe, AppTimePipe } from '@/shared/pipes/format.pipes';
import { ToastService } from '../../shared/services/toast.service';

/**
 * 'motor' = el minidiscador esta encendido y marca por el asesor (REQ-023).
 * El resto son los estados del flujo manual de uno en uno, que sigue vivo
 * mientras el motor este apagado.
 */
type PageState = 'initial' | 'countdown' | 'finished' | 'motor';

/**
 * Por qué se dejó de pedir clientes. Sirve para no decirle "¡Terminaste!" a un
 * asesor que todavía tiene lista (hallazgo #18 de QA): una caída breve del backend
 * cerraba su día con una felicitación.
 */
type MotivoDeParada = 'terminado' | 'fuera-de-horario' | 'error';

@Component({
  selector: 'app-seguimiento-page',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, AppDatePipe, AppNumberPipe, AppTimePipe],
  animations: [
    trigger('countdownNumber', [
      transition(':enter', [
        style({ opacity: 0, transform: 'scale(0.3)' }),
        animate('400ms ease-out', style({ opacity: 1, transform: 'scale(1)' }))
      ]),
      transition(':leave', [
        animate('300ms ease-in', style({ opacity: 0, transform: 'scale(1.5)' }))
      ])
    ]),
    trigger('fadeSlide', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(20px)' }),
        animate('300ms ease-out', style({ opacity: 1, transform: 'translateY(0)' }))
      ])
    ]),
    trigger('pulse', [
      state('active', style({ transform: 'scale(1)' })),
      transition('* => active', [
        animate('600ms ease-in-out', keyframes([
          style({ transform: 'scale(1)', offset: 0 }),
          style({ transform: 'scale(1.1)', offset: 0.5 }),
          style({ transform: 'scale(1)', offset: 1 })
        ]))
      ])
    ])
  ],
  template: `
    <div class="seguimiento-container">
      <div class="seguimiento-card">

        <!-- ========== ESTADO INICIAL ========== -->
        <ng-container *ngIf="pageState === 'initial'">
          <!-- Header con icono -->
          <div class="flex items-center gap-3 mb-4">
            <div class="w-14 h-14 bg-gradient-to-br from-orange-500 to-orange-600 rounded-full flex items-center justify-center shadow-lg">
              <lucide-angular name="bell-ring" [size]="28" class="text-white"></lucide-angular>
            </div>
            <div>
              <h2 class="text-xl font-bold text-slate-800 dark:text-white">Seguimiento de Promesas</h2>
              <p class="text-sm text-slate-500 dark:text-gray-400">Llamar a clientes con promesas de pago pendientes</p>
            </div>
          </div>

          <!-- Contenido -->
          <div class="bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 rounded-xl p-5 mb-5">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-sm text-orange-700 dark:text-orange-300">Tienes</p>
                <p class="text-4xl font-bold text-orange-600 dark:text-orange-400">{{ pendientesCount }}</p>
                <p class="text-sm text-orange-700 dark:text-orange-300">cliente(s) por llamar</p>
              </div>
              <lucide-angular name="phone-call" [size]="56" class="text-orange-300 dark:text-orange-600"></lucide-angular>
            </div>
          </div>

          <!-- Mensaje -->
          <p class="text-sm text-slate-600 dark:text-gray-400 mb-5">
            Se llamará a cada cliente directamente. Tú escucharás timbrar y tipificarás siempre.
          </p>

          <!-- Botones -->
          <div class="flex gap-3">
            <button
              (click)="volverAlDashboard()"
              class="flex-1 px-4 py-3 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 text-sm font-semibold rounded-lg transition-all duration-200">
              Volver
            </button>
            <button
              (click)="iniciarDiscado()"
              [disabled]="isLoading || pendientesCount === 0"
              class="flex-1 px-4 py-3 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-400 hover:to-green-500 text-white text-sm font-semibold rounded-lg transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
              <lucide-angular name="play" [size]="16"></lucide-angular>
              {{ isLoading ? 'Cargando...' : 'Iniciar' }}
            </button>
          </div>
        </ng-container>

        <!-- ========== EL MINIDISCADOR MARCA POR EL (REQ-023) ==========
             Aqui el asesor no aprieta nada: queda en estado Seguimiento y el motor
             le abre las llamadas. Cuando alguien contesta, la llamada entra a su
             anexo y la ficha le aparece como en una predictiva. -->
        <ng-container *ngIf="pageState === 'motor'">
          <div class="flex items-center gap-3 mb-4">
            <div class="w-14 h-14 bg-gradient-to-br from-orange-500 to-orange-600 rounded-full flex items-center justify-center shadow-lg">
              <lucide-angular name="bell-ring" [size]="28" class="text-white"></lucide-angular>
            </div>
            <div>
              <h2 class="text-xl font-bold text-slate-800 dark:text-white">Seguimiento de Promesas</h2>
              <p class="text-sm text-slate-500 dark:text-gray-400">El sistema marca por ti</p>
            </div>
          </div>

          <div class="bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 rounded-xl p-5 mb-5">
            <div class="grid grid-cols-3 gap-3 text-center">
              <div>
                <p class="text-3xl font-bold text-orange-600 dark:text-orange-400">{{ pendientesCount }}</p>
                <p class="text-xs text-orange-700 dark:text-orange-300">Por llamar</p>
              </div>
              <div>
                <p class="text-3xl font-bold text-slate-700 dark:text-gray-200">{{ miLista?.completadas || 0 }}</p>
                <p class="text-xs text-slate-500 dark:text-gray-400">Trabajados</p>
              </div>
              <div>
                <p class="text-3xl font-bold text-slate-700 dark:text-gray-200">{{ miLista?.total || 0 }}</p>
                <p class="text-xs text-slate-500 dark:text-gray-400">Tu lista de hoy</p>
              </div>
            </div>
          </div>

          <div class="flex items-start gap-3 mb-5 p-3 rounded-lg bg-blue-50 dark:bg-blue-900/20 border-l-4 border-blue-500">
            <lucide-angular name="loader-2" [size]="18" class="mt-0.5 flex-none text-blue-600 dark:text-blue-400 animate-spin"></lucide-angular>
            <div>
              <p class="text-sm font-semibold text-blue-800 dark:text-blue-300">Estás en seguimiento</p>
              <p class="text-xs text-blue-700 dark:text-blue-400 mt-0.5">
                No cierres esta pestaña. Cuando un cliente contesta, la llamada entra a tu
                anexo y se te abre su ficha. Mientras esperas no te entran predictivas.
              </p>
            </div>
          </div>

          <p class="text-xs text-slate-500 dark:text-gray-400 mb-4">
            Se llama primero a las promesas vigentes, después a las rotas y al final a los
            contactos directos. El orden y cuántas llamadas se abren a la vez los pone el
            supervisor en la configuración del período.
          </p>

          <button
            (click)="salirDelSeguimiento()"
            class="w-full px-4 py-3 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 text-sm font-semibold rounded-lg transition-all duration-200">
            Salir del seguimiento
          </button>
          <p class="text-[.6875rem] text-slate-400 mt-2 text-center">
            Al salir dejas de recibir llamadas de seguimiento y vuelves a estar disponible.
          </p>
        </ng-container>

        <!-- ========== ESTADO COUNTDOWN CON INFO DEL CLIENTE ========== -->
        <ng-container *ngIf="pageState === 'countdown'">
          <div class="py-2">
            <!-- Header -->
            <div class="flex items-center justify-between mb-4">
              <div class="flex items-center gap-2">
                <div class="w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center">
                  <lucide-angular name="phone" [size]="16" class="text-white"></lucide-angular>
                </div>
                <span class="text-sm font-medium text-slate-600 dark:text-gray-400">
                  {{ llamadaIniciada ? 'Llamando...' : 'Llamando en ' + countdownNumber + 's...' }}
                </span>
              </div>
              <span class="text-xs text-slate-400">
                {{ estadoDialer?.recordatoriosCompletados || 0 }}/{{ estadoDialer?.totalRecordatorios || 0 }}
              </span>
            </div>

            <!-- Info del cliente -->
            <div *ngIf="recordatorioActual" class="bg-slate-50 dark:bg-slate-800 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
              <!-- Nombre y documento -->
              <div class="flex items-start justify-between mb-3">
                <div>
                  <h3 class="text-lg font-bold text-slate-800 dark:text-white">
                    {{ recordatorioActual.nombreCliente }}
                  </h3>
                  <p class="text-sm text-slate-500 dark:text-gray-400">
                    {{ recordatorioActual.documentoCliente }}
                  </p>
                </div>
                <div class="text-right">
                  <p class="text-xs text-slate-400">Teléfono</p>
                  <p class="text-sm font-mono font-semibold text-slate-700 dark:text-gray-300">
                    {{ recordatorioActual.telefono }}
                  </p>
                </div>
              </div>

              <!-- Cruce con la agenda del bot (F1f). Va arriba del todo a propósito:
                   cambia lo que el asesor debe hacer con esta ficha, así que no puede
                   quedar debajo del monto. -->
              <div *ngIf="recordatorioActual.promesaIncumplida"
                   class="mb-3 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500">
                <p class="text-sm font-semibold text-red-800 dark:text-red-300">
                  Se le prometió una llamada a las
                  {{ recordatorioActual.agendadaPara | appTime:false }} y no se pudo hacer
                </p>
                <p class="text-xs text-red-700 dark:text-red-400 mt-0.5">
                  El cliente la está esperando. Llámale tú.
                </p>
              </div>

              <div *ngIf="!recordatorioActual.promesaIncumplida && recordatorioActual.agendadaPara"
                   class="mb-3 p-3 rounded-lg bg-blue-50 dark:bg-blue-900/20 border-l-4 border-blue-500">
                <p class="text-sm font-semibold text-blue-800 dark:text-blue-300">
                  Cita pactada para las {{ recordatorioActual.agendadaPara | appTime:false }}
                </p>
                <p class="text-xs text-blue-700 dark:text-blue-400 mt-0.5">
                  El sistema te la marcará solo. No hace falta que llames ahora.
                </p>
              </div>

              <!-- Estado de la promesa -->
              <div class="bg-white dark:bg-slate-900 rounded-lg p-3 border border-slate-200 dark:border-slate-600 mb-3">
                <div class="flex items-center justify-between mb-2">
                  <span class="text-xs font-medium text-slate-500 dark:text-gray-400 uppercase tracking-wider">
                    Promesa de Pago
                  </span>
                  <span [class]="getEstadoPromesaClass()">
                    {{ getEstadoPromesaLabel() }}
                  </span>
                </div>

                <div class="grid grid-cols-3 gap-3">
                  <div>
                    <p class="text-xs text-slate-400">Cuota</p>
                    <p class="text-sm font-semibold text-slate-700 dark:text-gray-300">
                      {{ recordatorioActual.numeroCuota }}/{{ recordatorioActual.totalCuotas }}
                    </p>
                  </div>
                  <div>
                    <p class="text-xs text-slate-400">Monto</p>
                    <p class="text-sm font-bold text-green-600 dark:text-green-400">
                      S/ {{ recordatorioActual.monto | appNumber:'1.2-2' }}
                    </p>
                  </div>
                  <div>
                    <p class="text-xs text-slate-400">Fecha</p>
                    <p class="text-sm font-semibold text-slate-700 dark:text-gray-300">
                      {{ recordatorioActual.fechaPago | appDate:'dayMonth' }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Observaciones si hay -->
              <div *ngIf="recordatorioActual.observaciones" class="text-xs text-slate-500 dark:text-gray-400 bg-yellow-50 dark:bg-yellow-900/20 p-2 rounded border-l-2 border-yellow-400">
                <span class="font-medium">Nota:</span> {{ recordatorioActual.observaciones }}
              </div>
            </div>

            <!-- Botón cancelar -->
            <button
              (click)="cancelarDiscado()"
              class="w-full mt-4 px-4 py-2.5 text-sm text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 border border-red-300 dark:border-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-all">
              Cancelar
            </button>
          </div>
        </ng-container>

        <!-- ========== ESTADO FINALIZADO ========== -->
<!-- ========== ESTADO FINAL ==========
             HALLAZGO #18: antes esto era SIEMPRE "¡Terminaste!". Una caída breve del
             backend, o el cierre de la ventana de horario, cerraban el día del asesor
             con una felicitación y la lista a medias. Ahora hay tres finales distintos
             y solo uno de ellos es un logro. -->
        <ng-container *ngIf="pageState === 'finished'">
          <div class="text-center py-6" [@fadeSlide]>
            <div class="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-5 shadow-xl"
                 [ngClass]="motivoParada === 'terminado'
                   ? 'bg-gradient-to-br from-green-400 to-green-600'
                   : 'bg-gradient-to-br from-amber-400 to-amber-600'">
              <lucide-angular [name]="motivoParada === 'terminado' ? 'check' : 'alert-circle'"
                              [size]="40" class="text-white"></lucide-angular>
            </div>

            <!-- Terminó de verdad -->
            <ng-container *ngIf="motivoParada === 'terminado'">
              <h2 class="text-xl font-bold text-slate-800 dark:text-white mb-2">¡Terminaste!</h2>
              <p class="text-slate-600 dark:text-gray-400 mb-6">
                Has completado todos tus recordatorios de pago por hoy.
              </p>
              <div class="bg-green-50 dark:bg-green-500/10 border border-green-200 dark:border-green-500/20 rounded-xl p-4 mb-5">
                <div class="flex items-center justify-center gap-3">
                  <lucide-angular name="headphones" [size]="24" class="text-green-600 dark:text-green-400"></lucide-angular>
                  <p class="text-green-700 dark:text-green-300 font-medium">
                    Ya puedes ponerte en línea para gestionar
                  </p>
                </div>
              </div>
            </ng-container>

            <!-- Se cerró la ventana de horario: quedan clientes -->
            <ng-container *ngIf="motivoParada === 'fuera-de-horario'">
              <h2 class="text-xl font-bold text-slate-800 dark:text-white mb-2">Se cerró el horario</h2>
              <p class="text-slate-600 dark:text-gray-400 mb-6">
                Terminó la franja de seguimiento de tu subcartera. Los clientes que te
                quedan siguen ahí: se retoman en la próxima franja o mañana.
              </p>
            </ng-container>

            <!-- Falló algo: NO es que haya terminado -->
            <ng-container *ngIf="motivoParada === 'error'">
              <h2 class="text-xl font-bold text-slate-800 dark:text-white mb-2">Se interrumpió</h2>
              <p class="text-slate-600 dark:text-gray-400 mb-3">
                No se pudo seguir con la lista. <strong>No es que hayas terminado</strong>:
                tus clientes siguen pendientes.
              </p>
              <p class="text-sm text-amber-700 dark:text-amber-400 mb-6" *ngIf="motivoError">
                {{ motivoError }}
              </p>
              <button
                (click)="reintentarDiscado()"
                class="w-full px-4 py-3 mb-3 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 text-white font-semibold rounded-lg transition-all duration-200 flex items-center justify-center gap-2">
                <lucide-angular name="refresh-cw" [size]="18"></lucide-angular>
                Volver a intentar
              </button>
            </ng-container>

            <button
              (click)="volverAlDashboard()"
              class="w-full px-4 py-3 font-semibold rounded-lg transition-all duration-200 flex items-center justify-center gap-2"
              [ngClass]="motivoParada === 'terminado'
                ? 'bg-gradient-to-r from-green-500 to-green-600 hover:from-green-400 hover:to-green-500 text-white'
                : 'bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300'">
              <lucide-angular name="arrow-right" [size]="18"></lucide-angular>
              Ir al Dashboard
            </button>
          </div>
        </ng-container>

      </div>
    </div>
  `,
  styles: [`
    .seguimiento-container {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: calc(100vh - 60px);
      padding: 2rem;
    }

    .seguimiento-card {
      background: white;
      border-radius: 1rem;
      padding: 2rem;
      max-width: 480px;
      width: 100%;
      box-shadow: 0 4px 24px rgba(0, 0, 0, 0.12);
    }

    :host-context(.dark) .seguimiento-card {
      background: #1e293b;
      box-shadow: 0 4px 24px rgba(0, 0, 0, 0.4);
    }
  `]
})
export class SeguimientoPage implements OnInit, OnDestroy {
  pageState: PageState = 'initial';
  pendientesCount = 0;
  /** Por qué se detuvo: cambia el texto de la pantalla final. */
  motivoParada: MotivoDeParada = 'terminado';
  /** El motivo técnico, cuando lo hay y sirve de algo. */
  motivoError: string | null = null;
  isLoading = false;
  countdownNumber = 3;
  llamadaIniciada = false;
  recordatorioActual: RecordatorioPromesa | null = null;
  estadoDialer: { recordatoriosCompletados: number; totalRecordatorios: number } | null = null;

  /** Su lista de hoy, para los contadores del panel del motor. */
  miLista: MiListaSeguimiento | null = null;
  /**
   * El minidiscador esta encendido: esta pantalla NO abre el dialer manual.
   *
   * Es el interruptor que evita que las dos cosas marquen al mismo cliente:
   * con el motor prendido el asesor solo queda en estado Seguimiento y espera.
   */
  private motorActivo = false;
  private listaSub?: Subscription;

  private countdownInterval: any = null;
  /** Corta el "Llamando..." eterno cuando la llamada muere sin avisar. */
  private watchdogLlamada: any = null;
  private callStatusSub: Subscription | null = null;
  /** La llamada llego a contestarse: ya no hay que devolver al cliente. */
  private llamadaContestada = false;
  /** Timbrado maximo antes de dar la llamada por perdida. */
  private readonly esperaMaxLlamadaMs = 60000;
  private userId: number | null = null;
  private subPortfolioId: number | null = null;
  private isDestroying = false;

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

    this.escucharEstadoDeLaLlamada();

    // Verificar si venimos de collection-management con recordatorio en curso
    const recordatorioEnCurso = sessionStorage.getItem('recordatorioEnCurso');
    if (recordatorioEnCurso) {
      // Venimos de tipificación - dialer ya activo, cargar siguiente
      console.log('[Seguimiento] Recordatorio en curso detectado, cargando siguiente...');
      this.cargarSiguienteDesdeRecordatorio(JSON.parse(recordatorioEnCurso));
      return;
    }

    // Con el motor encendido no se abre el dialer manual: marcarían los dos al
    // mismo cliente. El motor solo necesita que el asesor quede en estado
    // Seguimiento, y eso lo hace esta pantalla sin pasar por el dialer viejo.
    this.seguimientoService.estadoMotor().subscribe(motor => {
      if (motor?.habilitado) {
        this.entrarEnModoMotor();
        return;
      }
      // Siempre limpiar dialer stale y crear uno nuevo.
      // iniciarDialer es el ÚNICO endpoint que cambia el estado a SEGUIMIENTO.
      this.iniciarDialerLimpio();
    });
  }

  ngOnDestroy(): void {
    this.isDestroying = true;
    this.listaSub?.unsubscribe();
    this.limpiarIntervals();
    this.callStatusSub?.unsubscribe();
    this.callStatusSub = null;

    // Solo detener dialer si NO estamos navegando a tipificación.
    // Si hay recordatorioEnCurso, el agente va a /collection-management y el dialer debe seguir vivo.
    //
    // En modo motor no hay dialer que detener, y NO se cambia el estado aquí a
    // propósito: la llamada que el motor acaba de conectar lleva al asesor a la
    // pantalla de gestión, esto se destruye, y ponerlo DISPONIBLE ahí dejaría
    // entrar una predictiva encima de la llamada que está atendiendo. Para
    // soltarse está el botón «Salir del seguimiento».
    const recordatorioEnCurso = sessionStorage.getItem('recordatorioEnCurso');
    if (!this.motorActivo && !recordatorioEnCurso
        && this.userId && this.authService.isAuthenticated()) {
      this.recordatoriosService.detenerDialer(this.userId).subscribe({
        error: () => {}
      });
    }
  }

  // ==================== MODO MOTOR (REQ-023) ====================

  /**
   * El asesor abre la sesión de seguimiento y espera.
   *
   * Lo único que hace falta para que el motor lo tome es que su estado sea
   * SEGUIMIENTO: el motor recorre justamente a los que están en ese estado. No
   * se llama a iniciarDialer, que es el flujo de uno en uno.
   */
  private entrarEnModoMotor(): void {
    this.motorActivo = true;
    this.pageState = 'motor';
    this.isLoading = false;

    if (this.userId && this.authService.isAuthenticated()) {
      this.agentStatusService.changeStatus(this.userId, {
        estado: AgentState.SEGUIMIENTO,
        notas: 'Sesión de seguimiento automático'
      }).subscribe({
        error: err => {
          // Sin estado SEGUIMIENTO el motor no lo ve y el asesor se queda
          // mirando una pantalla que no va a hacer nada. Mejor devolverlo.
          const motivo = err?.error?.mensaje || err?.error?.message;
          this.toast.error(motivo || 'No se pudo abrir la sesión de seguimiento.', 6000);
          this.router.navigate(['/agent-dashboard']);
        }
      });
    }

    this.cargarMiLista();
    this.listaSub = interval(15000).subscribe(() => this.cargarMiLista());
  }

  private cargarMiLista(): void {
    if (!this.userId || !this.subPortfolioId || !this.authService.isAuthenticated()) return;
    this.seguimientoService.miLista(this.userId, this.subPortfolioId, false).subscribe(lista => {
      this.miLista = lista;
      this.pendientesCount = lista?.pendientes ?? 0;
    });
  }

  /** Suelta la sesión: deja de recibir llamadas de seguimiento. */
  salirDelSeguimiento(): void {
    this.listaSub?.unsubscribe();
    if (!this.userId || !this.authService.isAuthenticated()) {
      this.router.navigate(['/agent-dashboard']);
      return;
    }
    this.agentStatusService.changeStatus(this.userId, {
      estado: AgentState.DISPONIBLE,
      notas: 'Salió del seguimiento'
    }).subscribe({
      next: () => this.router.navigate(['/agent-dashboard']),
      error: () => this.router.navigate(['/agent-dashboard'])
    });
  }

  // ==================== INICIALIZACIÓN ====================

  /**
   * Detiene cualquier dialer stale y crea uno nuevo.
   * iniciarDialer es el ÚNICO endpoint que cambia estado a SEGUIMIENTO en el backend.
   */
  private iniciarDialerLimpio(): void {
    if (!this.userId || !this.authService.isAuthenticated()) {
      this.isLoading = false;
      return;
    }

    this.isLoading = true;

    // Primero detener cualquier dialer stale (ignorar si no hay ninguno)
    this.recordatoriosService.detenerDialer(this.userId).subscribe({
      next: () => this.crearNuevoDialer(),
      error: () => this.crearNuevoDialer() // Si no había dialer, igual continuar
    });
  }

  /**
   * Crea un nuevo dialer. El backend cambia estado a SEGUIMIENTO y carga la cola.
   */
  private crearNuevoDialer(): void {
    if (!this.userId || !this.authService.isAuthenticated()) {
      this.isLoading = false;
      return;
    }

    const idSubcartera = this.subPortfolioId || undefined;

    // El backend valida la ventana de horario y responde 400 si está cerrada; el
    // motivo se muestra en la rama error:.
    this.recordatoriosService.iniciarDialer(this.userId, idSubcartera).subscribe({
      next: (response) => {
        this.isLoading = false;
        if (response.success) {
          console.log('[Seguimiento] Dialer iniciado, estado: SEGUIMIENTO');
          this.aplicarEstadoDialer(response.estado);
        } else {
          console.error('[Seguimiento] Error iniciando dialer:', response.mensaje);
        }
      },
      error: (err) => {
        this.isLoading = false;
        if (!this.authService.isAuthenticated() || err.status === 401 || err.status === 403) {
          return;
        }
        // El asesor ya tiene un cliente en curso (otra pestaña, o volvió sin
        // cerrar). El backend devuelve el estado en el 400: se sigue con ese
        // cliente en vez de devolverlo al tablero, que era quedarse sin trabajar
        // su lista por algo que no es un error.
        if (err.status === 400 && err.error?.estado) {
          console.warn('[Seguimiento] Sesión ya en curso, se retoma:', err.error?.mensaje);
          this.aplicarEstadoDialer(err.error.estado);
          return;
        }
        // El asesor tiene que saber POR QUE lo devolvieron al tablero: antes se
        // iba en silencio y parecía que la pantalla estaba rota. Hay dos formas
        // de mensaje: la rama propia del controller manda "mensaje", y lo que
        // sale por GlobalExceptionHandler (IllegalStateException -> 400) manda
        // "message". El toast vive en el shell, así que sobrevive al navigate.
        const motivo = err.error?.mensaje || err.error?.message;
        console.error('[Seguimiento] Error iniciando dialer:', err.status, motivo);
        this.toast.error(motivo || 'No se pudo abrir el seguimiento. Intente de nuevo.', 6000);
        this.router.navigate(['/agent-dashboard']);
      }
    });
  }

  private aplicarEstadoDialer(estado: any): void {
    this.estadoDialer = {
      recordatoriosCompletados: estado.recordatoriosCompletados,
      totalRecordatorios: estado.totalRecordatorios
    };
    this.pendientesCount = this.pendientesDe(estado);

    if (this.pendientesCount === 0) {
      this.mostrarFinalizacion();
    }
  }

  /**
   * Los que de verdad quedan por llamar.
   *
   * HALLAZGO de QA: se calculaba total menos completados, y un cliente dado de baja
   * a media mañana no es ninguno de los dos (queda DESCARTADA). El contador decia
   * "tienes 5 por llamar" cuando quedaban 3, y el asesor terminaba antes de llegar
   * al numero. El backend ya manda los pendientes contados de la tabla.
   */
  private pendientesDe(estado: any): number {
    if (estado?.recordatoriosPendientes != null) return estado.recordatoriosPendientes;
    return Math.max(0, (estado?.totalRecordatorios || 0) - (estado?.recordatoriosCompletados || 0));
  }

  /**
   * Muestra la pantalla de "¡Terminaste!":
   * - Detiene el dialer en el backend
   * - Mantiene estado SEGUIMIENTO (aún estamos en la página)
   * - El cambio a DISPONIBLE ocurre al hacer click en "Ir al Dashboard"
   */
  private mostrarFinalizacion(motivo: MotivoDeParada = 'terminado', detalle?: string): void {
    this.pageState = 'finished';
    this.motivoParada = motivo;
    this.motivoError = detalle || null;

    if (this.userId && this.authService.isAuthenticated()) {
      const idAgente = this.userId;
      // En SERIE, no en paralelo. detenerDialer deja al asesor DISPONIBLE y el
      // changeStatus lo devuelve a SEGUIMIENTO: lanzados a la vez se pisaban y,
      // según cuál llegara último, el asesor quedaba DISPONIBLE mirando
      // "¡Terminaste!" y el predictivo le mandaba una llamada.
      this.recordatoriosService.detenerDialer(idAgente).subscribe({
        next: () => this.volverASeguimiento(idAgente),
        error: () => this.volverASeguimiento(idAgente)
      });
    }
  }

  /** Sigue en la pantalla: SEGUIMIENTO, no DISPONIBLE, para que no entre una predictiva. */
  private volverASeguimiento(idAgente: number): void {
    this.agentStatusService.changeStatus(idAgente, {
      estado: AgentState.SEGUIMIENTO,
      notas: 'Seguimiento completado, esperando confirmación'
    }).subscribe({ error: () => {} });
  }

  // ==================== FLUJO DE LLAMADAS ====================

  /**
   * Cuando venimos de collection-management tras tipificar,
   * completamos el recordatorio actual y cargamos el siguiente.
   */
  private cargarSiguienteDesdeRecordatorio(recordatorioActual: any): void {
    if (!this.userId || !this.authService.isAuthenticated()) return;

    const agentId = this.userId;

    // El resultado real lo dejó collection-management al guardar la gestión.
    // Antes aquí iba 'CONTESTADO' fijo, así que la tabla decía que todas las
    // llamadas se contestaron y no había forma de medir si el seguimiento sirve.
    //
    // Si no hay resultado, el asesor NO tipificó: volvió con el menú o le dio F5.
    // Con el 'CONTESTADO' por defecto el cliente se cerraba como COMPLETADA y
    // CONTESTADO sin una sola gestión, y ya no lo llamaba nadie. El único que
    // escribe 'seguimientoResultado' es collection-management al guardar.
    const resultado = sessionStorage.getItem('seguimientoResultado');
    if (!resultado) {
      this.devolverSinCompletar();
      return;
    }

    this.recordatoriosService.completarActual(agentId, resultado).subscribe({
      next: (response) => {
        console.log('[Seguimiento] Recordatorio completado:', resultado, response);
        sessionStorage.removeItem('recordatorioEnCurso');
        sessionStorage.removeItem('seguimientoResultado');

        if (response.terminado) {
          this.mostrarFinalizacion();
          return;
        }

        // Obtener siguiente
        this.recordatoriosService.obtenerSiguiente(agentId).subscribe({
          next: (siguienteResp) => {
            if (siguienteResp.hayMas && siguienteResp.recordatorio) {
              this.recordatorioActual = siguienteResp.recordatorio;
              if (siguienteResp.estado) {
                this.estadoDialer = {
                  recordatoriosCompletados: siguienteResp.estado.recordatoriosCompletados,
                  totalRecordatorios: siguienteResp.estado.totalRecordatorios
                };
                this.pendientesCount = this.pendientesDe(siguienteResp.estado);
              }
              this.iniciarCountdown();
            } else if (siguienteResp.fueraDeHorario) {
              this.mostrarFinalizacion('fuera-de-horario');
            } else {
              this.mostrarFinalizacion();
            }
          },
          error: (err) => {
            // HALLAZGO #18: aquí se mostraba "¡Terminaste!". Un 500 o una caída de
            // red de dos segundos cerraba el día del asesor con una felicitación,
            // con la lista a medias y sin que nadie se enterara.
            this.mostrarFinalizacion('error', this.motivoDe(err));
          }
        });
      },
      error: (err) => {
        console.error('Error completando recordatorio:', err);
        sessionStorage.removeItem('recordatorioEnCurso');
        sessionStorage.removeItem('seguimientoResultado');
        this.mostrarFinalizacion('error', this.motivoDe(err));
      }
    });
  }

  /**
   * Click en "Iniciar" → obtener siguiente recordatorio y comenzar countdown.
   */
  iniciarDiscado(): void {
    this.obtenerSiguienteYMostrar();
  }

  /**
   * Reintenta despues de un fallo, sin mandar al asesor al tablero y de vuelta.
   *
   * Cierra el hallazgo #18 por el otro lado: no basta con decirle que no termino,
   * hay que dejarle seguir desde donde estaba.
   */
  reintentarDiscado(): void {
    this.motivoError = null;
    this.motivoParada = 'terminado';
    this.pageState = 'initial';
    this.obtenerSiguienteYMostrar();
  }

  private obtenerSiguienteYMostrar(): void {
    if (!this.userId) return;

    this.isLoading = true;
    this.recordatoriosService.obtenerSiguiente(this.userId).subscribe({
      next: (response) => {
        this.isLoading = false;
        if (response.hayMas && response.recordatorio) {
          this.recordatorioActual = response.recordatorio;
          if (response.estado) {
            this.estadoDialer = {
              recordatoriosCompletados: response.estado.recordatoriosCompletados,
              totalRecordatorios: response.estado.totalRecordatorios
            };
            this.pendientesCount = this.pendientesDe(response.estado);
          }
          this.iniciarCountdown();
        } else if (response.fueraDeHorario) {
          this.mostrarFinalizacion('fuera-de-horario');
        } else {
          this.mostrarFinalizacion();
        }
      },
      error: (err) => {
        this.isLoading = false;
        console.error('Error obteniendo siguiente:', err);
        this.mostrarFinalizacion('error', this.motivoDe(err));
      }
    });
  }

  /**
   * El motivo en castellano, nunca la excepción de Java.
   *
   * HALLAZGO #13: el asesor veía cosas como
   * "org.springframework.dao.InvalidDataAccessApiUsageException: ...". El backend
   * manda el texto bueno en 'mensaje' (su rama propia) o en 'message' (cuando pasa
   * por GlobalExceptionHandler), y hay que leer los dos. Un 5xx no trae ninguno
   * util, asi que ahi se dice lo unico cierto: que fallo el sistema.
   */
  private motivoDe(err: any): string {
    if (err?.status === 403) return 'Esta lista no es tuya.';
    if (err?.status === 0) return 'Se perdió la conexión con el servidor.';
    if (err?.status >= 500) return 'El sistema falló al pedir el siguiente cliente.';
    const texto = err?.error?.mensaje || err?.error?.message;
    if (typeof texto === 'string' && texto && !texto.includes('Exception')) return texto;
    return 'No se pudo pedir el siguiente cliente.';
  }

  private iniciarCountdown(): void {
    this.pageState = 'countdown';
    this.countdownNumber = 3;
    this.llamadaIniciada = false;

    this.countdownInterval = setInterval(() => {
      this.countdownNumber--;

      if (this.countdownNumber <= 0) {
        this.limpiarIntervals();
        this.iniciarLlamadaDirecta();
      }
    }, 1000);
  }

  private iniciarLlamadaDirecta(): void {
    if (!this.recordatorioActual || !this.userId) {
      this.obtenerSiguienteYMostrar();
      return;
    }

    this.llamadaIniciada = true;
    this.llamadaContestada = false;

    // 1. Guardar datos del recordatorio en sessionStorage.
    //    idItem va aquí para poder devolver el cliente a la cola si el asesor
    //    vuelve sin tipificar: al volver, la página ya no tiene recordatorioActual.
    sessionStorage.setItem('recordatorioEnCurso', JSON.stringify({
      idItem: this.recordatorioActual.idItem,
      // Marca de tiempo: la ficha solo se recupera tras un F5 si el checkpoint es
      // reciente. Sin esto, una clave que quedó sin limpiar haría que una entrada
      // manual a la ficha reviviera un cliente de seguimiento viejo.
      tsLlamada: Date.now(),
      idCuota: this.recordatorioActual.idCuota,
      idAgente: this.userId,
      idCliente: this.recordatorioActual.idCliente,
      nombreCliente: this.recordatorioActual.nombreCliente,
      documentoCliente: this.recordatorioActual.documentoCliente,
      telefono: this.recordatorioActual.telefono,
      monto: this.recordatorioActual.monto,
      numeroCuota: this.recordatorioActual.numeroCuota,
      totalCuotas: this.recordatorioActual.totalCuotas,
      idSubcartera: this.recordatorioActual.idSubcartera,
      idGestion: this.recordatorioActual.idGestion
    }));

    // 2. Notificar al SipService el número de destino
    this.sipService.setCurrentOutgoingNumber(this.recordatorioActual.telefono);

    // 3. Desbloquear llamadas para que el originate (FreeSWITCH -> agente) sea aceptado
    this.sipService.blockIncomingCallsMode(false);

    // 4. Llamar al backend para originar la llamada directa
    this.recordatoriosService.iniciarLlamadaDirecta(this.userId).subscribe({
      next: (resultado) => {
        if (resultado.success) {
          console.log('[Seguimiento] Llamada directa iniciada, UUID:', resultado.callUuid);
          // El flujo SIP normal navega a /collection-management al contestar.
          // Si no contesta nadie, el watchdog saca la pantalla de "Llamando...".
          this.armarWatchdogDeLlamada();
        } else {
          this.abortarDiscado(resultado.mensaje);
        }
      },
      error: (err) => {
        this.abortarDiscado(err.error?.mensaje || err.error?.message, err.status);
      }
    });
  }

  /**
   * La llamada directa no salio. Antes se pedia el siguiente cliente, pero
   * ninguno de los motivos es del cliente: son del agente o de la sesion (fuera
   * de horario, sin extension SIP, predictiva en vuelo, originate caido, lista
   * no activa). El siguiente fallaba igual, asi que la pantalla recorria toda la
   * lista de a 3 segundos, en silencio, y dejaba cada cliente TOMADO hasta que
   * lo soltara el reaper.
   *
   * Ahora para, suelta el cliente que tenia tomado, vuelve al estado inicial y
   * dice por que. El asesor reintenta con "Iniciar" cuando el motivo ya no este.
   */
  private abortarDiscado(motivo?: string, status?: number): void {
    console.error('[Seguimiento] Llamada directa no iniciada:', status ?? '', motivo);
    this.limpiarIntervals();
    this.limpiarLlamadaCancelada();
    this.soltarItemActual();
    this.llamadaIniciada = false;
    this.recordatorioActual = null;
    this.pageState = 'initial';
    this.toast.error(motivo || 'No se pudo iniciar la llamada. Intente de nuevo.', 6000);
  }

  /**
   * El asesor volvió a /seguimiento sin guardar la gestión. El cliente NO se cierra:
   * vuelve a la cola -al final, para no caer otra vez en él- y la pantalla queda
   * lista para arrancar de nuevo.
   */
  private devolverSinCompletar(): void {
    const enCursoStr = sessionStorage.getItem('recordatorioEnCurso');
    sessionStorage.removeItem('recordatorioEnCurso');
    sessionStorage.removeItem('seguimientoResultado');

    let idItem: number | null = null;
    try {
      idItem = enCursoStr ? (JSON.parse(enCursoStr)?.idItem ?? null) : null;
    } catch {
      idItem = null;
    }

    this.recordatorioActual = null;
    this.llamadaIniciada = false;
    this.pageState = 'initial';
    this.toast.error('No se guardó ninguna gestión: el cliente volvió a la cola.', 6000);

    // Sin idItem (sesión vieja, o la del modal de recordatorios) el reinicio del
    // dialer suelta igual el item que estuviera tomado.
    if (idItem && this.authService.isAuthenticated()) {
      this.seguimientoService.soltarItem(idItem).subscribe({
        next: () => this.iniciarDialerLimpio(),
        error: () => this.iniciarDialerLimpio()
      });
      return;
    }
    this.iniciarDialerLimpio();
  }

  /**
   * La llamada puede morir antes de que el softphone del asesor llegue a contestar:
   * el originate falla, el número no existe, la troncal rechaza. El flujo normal
   * navega a la ficha cuando el asesor contesta (CallState.ACTIVE en app.component),
   * así que sin esto un fallo instantáneo dejaba la pantalla en "Llamando..." para
   * siempre y el cliente tomado hasta que lo soltara el reaper.
   *
   * Solo aborta si la llamada NO llegó a contestarse: si contestó, la pantalla ya se
   * fue a la ficha y no hay nada que devolver.
   */
  private escucharEstadoDeLaLlamada(): void {
    this.callStatusSub = this.sipService.onCallStatus.subscribe((estado: CallState) => {
      if (!this.llamadaIniciada) return;

      if (estado === CallState.ACTIVE || estado === CallState.HELD) {
        this.llamadaContestada = true;
        return;
      }
      if (this.llamadaContestada) return;

      if (estado === CallState.ENDED || estado === CallState.IDLE) {
        this.abortarDiscado('La llamada no se conectó. El cliente volvió a la cola.');
      }
    });
  }

  /**
   * Red de seguridad del caso peor: la llamada muere tan rápido que el softphone no
   * alcanza a emitir ningún estado y el oyente de arriba nunca se entera.
   */
  private armarWatchdogDeLlamada(): void {
    if (this.watchdogLlamada) clearTimeout(this.watchdogLlamada);
    this.watchdogLlamada = setTimeout(() => {
      this.watchdogLlamada = null;
      if (!this.llamadaIniciada || this.llamadaContestada) return;
      this.abortarDiscado('La llamada no llegó a conectarse. El cliente volvió a la cola.');
    }, this.esperaMaxLlamadaMs);
  }

  // ==================== CANCELAR / VOLVER ====================

  /**
   * Click en "Cancelar" durante countdown o llamada en curso.
   * - Para el countdown
   * - Cuelga la llamada si ya se inició
   * - Limpia sessionStorage (no cuenta como completado)
   * - Vuelve al estado "initial" (se queda en la página)
   */
  cancelarDiscado(): void {
    console.log('[Seguimiento] Cancelando discado, llamadaIniciada:', this.llamadaIniciada);

    // 1. Parar countdown
    this.limpiarIntervals();

    // 2. Si la llamada ya se originó, colgar
    if (this.llamadaIniciada) {
      console.log('[Seguimiento] Colgando llamada en curso...');
      this.sipService.hangup();
      this.limpiarLlamadaCancelada();
    }

    // 3. Devolver el cliente a la cola. El item quedó tomado al pedirlo, así que
    //    si no se suelta queda bloqueado media hora (hasta que lo libere el
    //    reaper del backend) y nadie más puede llamarlo.
    this.soltarItemActual();

    // 4. Volver al estado initial (quedarse en la página)
    this.llamadaIniciada = false;
    this.recordatorioActual = null;
    this.pageState = 'initial';
  }

  /** Suelta el item tomado, si hay uno. Silencioso: cancelar no debe fallar. */
  private soltarItemActual(): void {
    const idItem = this.recordatorioActual?.idItem;
    if (!idItem || !this.authService.isAuthenticated()) return;
    this.seguimientoService.soltarItem(idItem).subscribe({
      next: () => console.log('[Seguimiento] Item', idItem, 'devuelto a la cola'),
      error: () => {}
    });
  }

  /**
   * Click en "Volver" desde initial o finished.
   * - Detiene el dialer en el backend
   * - Cambia estado a DISPONIBLE
   * - Navega al dashboard
   */
  volverAlDashboard(): void {
    this.limpiarIntervals();
    this.soltarItemActual();
    this.limpiarLlamadaCancelada();
    this.sipService.blockIncomingCallsMode(false);

    if (!this.userId || !this.authService.isAuthenticated()) {
      this.router.navigate(['/agent-dashboard']);
      return;
    }

    // Detener dialer + cambiar a DISPONIBLE, luego navegar
    this.recordatoriosService.detenerDialer(this.userId).subscribe({
      next: () => this.finalizarYNavegar(),
      error: () => this.finalizarYNavegar()
    });
  }

  private finalizarYNavegar(): void {
    if (this.userId && this.authService.isAuthenticated()) {
      this.agentStatusService.finalizarTipificacion(this.userId).subscribe({
        next: () => this.router.navigate(['/agent-dashboard']),
        error: () => this.router.navigate(['/agent-dashboard'])
      });
    } else {
      this.router.navigate(['/agent-dashboard']);
    }
  }

  // ==================== HELPERS ====================

  /**
   * Limpia datos de llamada cancelada (que no llegó a tipificación).
   */
  private limpiarLlamadaCancelada(): void {
    sessionStorage.removeItem('recordatorioEnCurso');
    this.llamadaIniciada = false;
  }

  getEstadoPromesaClass(): string {
    if (!this.recordatorioActual) return '';

    switch (this.recordatorioActual.estadoPromesa) {
      case 'VENCIDA':
        return 'px-2 py-0.5 text-xs font-bold rounded-full bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
      case 'PENDIENTE_HOY':
        return 'px-2 py-0.5 text-xs font-bold rounded-full bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400';
      case 'AL_DIA':
        return 'px-2 py-0.5 text-xs font-bold rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400';
      default:
        return 'px-2 py-0.5 text-xs font-bold rounded-full bg-slate-100 text-slate-700';
    }
  }

  getEstadoPromesaLabel(): string {
    if (!this.recordatorioActual) return '';

    switch (this.recordatorioActual.estadoPromesa) {
      case 'VENCIDA':
        const dias = this.recordatorioActual.diasVencida || 0;
        return `VENCIDA (${dias} día${dias !== 1 ? 's' : ''})`;
      case 'PENDIENTE_HOY':
        return 'VENCE HOY';
      case 'AL_DIA':
        return 'AL DÍA';
      default:
        return 'SIN FECHA';
    }
  }

  private limpiarIntervals(): void {
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    if (this.watchdogLlamada) {
      clearTimeout(this.watchdogLlamada);
      this.watchdogLlamada = null;
    }
  }
}
