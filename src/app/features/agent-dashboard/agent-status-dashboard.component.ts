import { ChangeDetectorRef, Component, HostListener, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subscription, interval } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { AgentStatusService } from '../../core/services/agent-status.service';
import { AuthService } from '../../core/services/auth.service';
import { CampaignService } from '../../core/services/campaign.service';
import { SipService } from '../../core/services/sip.service';
import { RecordatoriosService } from '../../core/services/recordatorios.service';
import { SeguimientoService } from '../../core/services/seguimiento.service';
import { AvisoReasignacion } from '../../core/models/seguimiento.model';
import {
  AgentStatus,
  AgentState,
  AGENT_STATE_LABELS,
  MANUAL_STATES
} from '../../core/models/agent-status.model';
import { environment } from '../../../environments/environment';
import { ThemeService } from '../../shared/services/theme.service';
import { UmbralesEstadoService } from '../../maintenance/services/umbrales-estado.service';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { TarjetaLuzDirective } from '../../shared/ui/tarjeta-luz.directive';
import { LuzEstadoService } from '../../shared/ui/luz-estado.service';
import { TituloTarjetaComponent } from '../../shared/ui/titulo-tarjeta.component';
import { AnilloTiempoComponent } from '../../shared/ui/anillo-tiempo.component';
import { EscalaTiempoComponent } from '../../shared/ui/escala-tiempo.component';
import { BotonEstadoComponent } from '../../shared/ui/boton-estado.component';
import { BotonDirective } from '../../shared/ui/boton.directive';
import { ModoReloj } from '../../shared/ui/reloj-estado';
import { ESTADOS_OPERATIVOS, ESTADOS_PANEL, EstadoPanel, NIVELES, Nivel, UmbralTiempo as Umbral, nivelDeTiempo } from './estados-panel';

@Component({
  selector: 'app-agent-status-dashboard',
  standalone: true,
  imports: [
    CommonModule, LucideAngularModule, PageHeaderComponent, TarjetaLuzDirective, TituloTarjetaComponent,
    AnilloTiempoComponent, EscalaTiempoComponent, BotonEstadoComponent, BotonDirective
  ],
  templateUrl: './agent-status-dashboard.component.html',
  host: { class: 'cashi-pantalla flex flex-1 flex-col' }
})
export class AgentStatusDashboardComponent implements OnInit, OnDestroy {
  currentStatus: AgentStatus | null = null;
  agentName: string = '';
  anexo: string = '';
  loading: boolean = false;
  error: string | null = null;

  // Campaign status indicator
  isDiscando: boolean = false;
  campaignName: string | null = null;

  // Seguimiento/Recordatorios
  /**
   * El asesor puede recibir una llamada ahora: el softphone NO se bloquea.
   *
   * Son DOS modos distintos y separados, y cada uno tiene su estado:
   *
   *  - DISPONIBLE es el estado del DISCADOR. Ahí las llamadas se las manda el
   *    predictivo.
   *  - SEGUIMIENTO es el estado del módulo de SEGUIMIENTO. Ahí se las entra el
   *    minidiscador, y mientras esté en él el predictivo no lo toca.
   *
   * Lo que tienen en común es lo único que le importa al softphone: en los dos le
   * van a entrar llamadas que él no marcó, así que en los dos tiene que aceptarlas.
   *
   * REQ-023, hallazgo B7: antes se bloqueaba en todo lo que no fuera DISPONIBLE.
   * Como después de tipificar el asesor vuelve al tablero EN SEGUIMIENTO, el bloqueo
   * quedaba puesto y el segundo cliente que contestaba recibía un 486: se le colgaba
   * el teléfono en la cara. QA lo veía siempre en la segunda llamada.
   *
   * Los demás estados siguen bloqueando, y está bien: en TIPIFICANDO está cerrando
   * una gestión, en un break no está, y en esos el motor tampoco le reserva nada.
   */
  private puedeRecibirLlamadas(estado: string | null | undefined): boolean {
    return estado === AgentState.DISPONIBLE || estado === AgentState.SEGUIMIENTO;
  }

  recordatoriosPendientes: number = 0;
  recordatoriosHabilitado: boolean = false;
  /**
   * La ventana horaria de la subcartera está abierta AHORA.
   *
   * Aparte de recordatoriosHabilitado, que además exige tener clientes: son dos
   * motivos distintos para que el botón esté apagado y el asesor necesita
   * distinguirlos ("todavía no es la hora" contra "hoy no me tocó nadie").
   */
  dentroDeHorario: boolean = false;
  /**
   * Si el asesor tiene ficha vigente en Personal de su subcartera (23/12).
   *
   * El reparto sale de Personal, no del permiso: tener el rol de la subcartera no
   * alcanza para que te toque un cliente. Sin esto, quien tenia el permiso pero no
   * la ficha veia la tarjeta y su lista vacia todo el mes, y para taparlo el
   * sistema se negaba a activar el periodo entero.
   *
   * Arranca en false a proposito: hasta que el backend confirme, la tarjeta no se
   * muestra. Es el lado seguro.
   */
  enPersonal: boolean = false;
  /** De los pendientes, los que esperan el próximo corte (REQ-023, hallazgo A8). */
  seguimientoEnEspera: number = 0;
  /** "HH:MM" del próximo corte, para decirle al asesor cuándo vuelve a marcarse. */
  seguimientoProximoCorte: string | null = null;

  /**
   * Clientes que le cambiaron de dueño y todavía no vio (REQ-023).
   *
   * Hace falta porque con la propiedad pegada al cliente la lista de un asesor
   * puede cambiar a mitad de mes sin que él haya hecho nada: alguien cesó, entró
   * un compañero nuevo o el contador le quitó un cliente a otro. Sin el aviso,
   * aparecen clientes de la nada.
   */
  avisoSeguimiento: AvisoReasignacion | null = null;

  private statusSubscription?: Subscription;
  private currentStatusSubscription?: Subscription;
  private wsStatusSubscription?: Subscription;
  private campaignStatusSubscription?: Subscription;
  private recordatoriosSubscription?: Subscription;
  // Reloj del estado. `segundos` es el tiempo real; `vista*` es lo que dibujan el arco del anillo
  // y la marca de la escala, que al cambiar de estado se apagan antes de saltar al inicio.
  segundos = 0;
  vistaSegundos = 0;
  vistaTrazo = 'var(--muted-foreground)';
  modoReloj: ModoReloj = 'quieta';
  private baseSegundos = 0;
  private baseEn = Date.now();
  private estadoPintado: AgentState | null = null;
  private tic?: ReturnType<typeof setInterval>;
  private relevo?: ReturnType<typeof setTimeout>;
  private umbrales = new Map<string, Umbral>();

  private userId: number | null = null;
  private subPortfolioId: number | null = null;
  private previousState: AgentState | null = null;
  private boundBeforeUnload = () => {
    // Notificar al backend que la página se está cerrando (beacon disconnect)
    // El backend espera 5s y verifica si el usuario reconectó (refresh = reconecta, cierre = no)
    // La recarga tras un mantenimiento no avisa: el asesor conserva su estado (p. ej. Comida).
    if (sessionStorage.getItem('cashi_recarga_mantenimiento')) {
      return;
    }
    if (this.userId) {
      const token = sessionStorage.getItem('callcenter_token');
      if (token) {
        fetch(`${environment.apiUrl}/agent-status/${this.userId}/beacon-disconnect`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ userId: this.userId }),
          keepalive: true  // Asegura que el request se complete incluso después de cerrar la página
        }).catch(() => {}); // Ignorar errores silenciosamente
      }
    }
  };

  // Estados disponibles
  AgentState = AgentState;
  stateLabels = AGENT_STATE_LABELS;
  manualStates = MANUAL_STATES;
  readonly operativos = MANUAL_STATES.filter(e => ESTADOS_OPERATIVOS.has(e));
  readonly pausas = MANUAL_STATES.filter(e => !ESTADOS_OPERATIVOS.has(e));

  constructor(
    private agentStatusService: AgentStatusService,
    private authService: AuthService,
    private campaignService: CampaignService,
    private recordatoriosService: RecordatoriosService,
    private seguimientoService: SeguimientoService,
    private router: Router,
    private sipService: SipService,
    private umbralesService: UmbralesEstadoService,
    private tema: ThemeService,
    private cdr: ChangeDetectorRef,
    readonly luz: LuzEstadoService
  ) {}

  ngOnInit(): void {
    const user = this.authService.getCurrentUser();
    if (!user) {
      this.router.navigate(['/login']);
      return;
    }

    this.userId = user.id;
    this.subPortfolioId = user.subPortfolioId || null;
    this.agentName = user.firstName + ' ' + user.lastName || user.username;
    this.anexo = user.sipExtension || '';

    // Tramos del semáforo por estado. Si no llegan, el panel funciona igual: sin escala.
    this.umbralesService.getActivos().subscribe({
      next: lista => {
        lista.forEach(u => this.umbrales.set(u.estado, {
          verde: u.umbralVerdeSegundos, ambar: u.umbralAmarilloSegundos, tope: u.tiempoMaximoSegundos
        }));
        this.pintarReloj();
      },
      error: () => {}
    });
    this.tic = setInterval(() => this.pintarReloj(), 1000);

    // No aceptar SIP hasta conocer el estado durable del agente.
    this.sipService.blockIncomingCallsMode(true);

    this.loadAgentStatus(user.id);

    // WebSocket: cambios de estado en tiempo real (instantáneo)
    this.wsStatusSubscription = this.agentStatusService
      .subscribeToStatusUpdates(user.id)
      .subscribe();

    // Polling cada 30 segundos (fallback + sync umbrales/colores)
    this.statusSubscription = this.agentStatusService
      .startStatusPolling(user.id)
      .subscribe();

    // Polling para estado de campaña cada 15 segundos
    if (this.subPortfolioId) {
      this.checkCampaignStatus();
      this.campaignStatusSubscription = interval(15000).subscribe(() => {
        this.checkCampaignStatus();
      });
    }

    // Verificar recordatorios pendientes
    this.checkRecordatoriosDisponibles();
    this.recordatoriosSubscription = interval(60000).subscribe(() => {
      this.checkRecordatoriosDisponibles();
    });

    // Cierre de ventana: beacon para que el backend marque DESCONECTADO si no reconecta.
    window.addEventListener('beforeunload', this.boundBeforeUnload);

    // Salir de esta pantalla NO cambia el estado: BREAK, Comida, Reunion, etc. se mantienen.
    // La unica excepcion es DISPONIBLE -> EN_LINEA, y la resuelve AgentPresenceService.
  }

  ngOnDestroy(): void {
    this.luz.tono.set(null);
    this.luz.entrada.set(0);
    window.removeEventListener('beforeunload', this.boundBeforeUnload);
    clearInterval(this.tic);
    clearTimeout(this.relevo);
    if (this.statusSubscription) {
      this.statusSubscription.unsubscribe();
    }
    if (this.currentStatusSubscription) {
      this.currentStatusSubscription.unsubscribe();
    }
    if (this.wsStatusSubscription) {
      this.wsStatusSubscription.unsubscribe();
    }
    if (this.recordatoriosSubscription) {
      this.recordatoriosSubscription.unsubscribe();
    }
    if (this.campaignStatusSubscription) {
      this.campaignStatusSubscription.unsubscribe();
    }
  }

  private hasRecoverablePredictiveContext(userId: number): boolean {
    try {
      const rawContext = sessionStorage.getItem('predictive_call_data');
      const context = rawContext ? JSON.parse(rawContext) : null;
      return !!context?.callUuid && context.agentId === userId;
    } catch {
      return false;
    }
  }

  loadAgentStatus(userId: number): void {
    this.loading = true;
    this.error = null;

    this.agentStatusService.getAgentStatus(userId).subscribe({
      next: (response) => {
        this.currentStatus = {
          idUsuario: response.idUsuario,
          estadoActual: response.estadoActual as AgentState,
          estadoAnterior: response.estadoAnterior as AgentState | undefined,
          timestampCambio: response.timestampCambio,
          tiempoEnEstadoMinutos: response.tiempoEnEstadoMinutos,
          notas: response.notas,
          sessionId: response.sessionId,
          segundosEnEstado: response.segundosEnEstado,
          tiempoMaximoSegundos: response.tiempoMaximoSegundos
        };
        this.loading = false;
        this.fijarReloj(this.currentStatus);

        const releaseKey = `tipification-release-pending-${userId}`;
        if (response.estadoActual !== AgentState.TIPIFICANDO) {
          sessionStorage.removeItem(releaseKey);
        } else if (sessionStorage.getItem(releaseKey) && !this.hasRecoverablePredictiveContext(userId)) {
          this.agentStatusService.finalizarTipificacion(userId).subscribe({
            next: () => sessionStorage.removeItem(releaseKey),
            error: (err: any) => console.error('[AgentDashboard] Error liberando tipificación pendiente:', err)
          });
        }

        // Si está DESCONECTADO, lo activamos EN LÍNEA, no en DISPONIBLE: queda conectado
        // pero fuera de la cola, y entra a la cola cuando él elige Disponible.
        // Si al ver ese DESCONECTADO se cerró la sesión (sesión recuperada al reabrir,
        // o el asesor ya había estado conectado en esta pestaña), no hay que reactivarlo.
        if (response.estadoActual === 'DESCONECTADO' && this.authService.isAuthenticated()) {
          console.log('[AgentDashboard] Agente DESCONECTADO - activando como EN_LINEA');
          this.agentStatusService.changeStatus(this.userId!, {
            estado: AgentState.EN_LINEA,
            notas: 'Entró a la pantalla de agente'
          }).subscribe();
        }

        this.sipService.blockIncomingCallsMode(!this.puedeRecibirLlamadas(response.estadoActual));
      },
      error: (err) => {
        console.error('Error loading agent status:', err);
        this.error = 'Error al cargar el estado del agente';
        this.loading = false;

        // Si no existe estado (agente nuevo o desconectado), crear EN LÍNEA
        if (err.status === 404 && this.userId) {
          console.log('[AgentDashboard] Sin estado previo - creando como EN_LINEA');
          this.agentStatusService.changeStatus(this.userId, {
            estado: AgentState.EN_LINEA,
            notas: 'Entró a la pantalla de agente (nuevo)'
          }).subscribe();
        }
      }
    });

    // Suscribirse a cambios del estado
    this.currentStatusSubscription = this.agentStatusService.currentStatus$.subscribe(status => {
      if (status) {
        this.sipService.blockIncomingCallsMode(!this.puedeRecibirLlamadas(status.estadoActual));

        this.previousState = status.estadoActual;
        this.currentStatus = status;
        this.fijarReloj(status);
      }
    });
  }



  /**
   * Verifica el estado de discado de campañas para la subcartera del agente
   */
  private checkCampaignStatus(): void {
    if (!this.subPortfolioId) return;

    this.campaignService.getDiscandoStatus(this.subPortfolioId).subscribe({
      next: (response) => {
        this.isDiscando = response.discando;
        this.campaignName = response.nombreCampana || null;
      },
      error: (err) => {
        console.error('[AgentDashboard] Error checking campaign status:', err);
        // En caso de error, no cambiar el estado actual
      }
    });
  }

  /**
   * Cuántos clientes le tocan hoy al asesor.
   *
   * Sale de la lista del día ya repartida (seguimiento_lista_item), no de
   * recalcular las cuotas con la configuración de la subcartera como antes. El
   * número que ve el asesor es exactamente el que le asignó el round robin:
   * antes el badge contaba una cosa y la pantalla le entregaba otra.
   *
   * Si la subcartera no tiene período activo, miLista() devuelve null y el
   * botón no se muestra. Eso no es un error: es que el supervisor no lo encendió.
   */
  private checkRecordatoriosDisponibles(): void {
    if (!this.userId || !this.subPortfolioId) {
      this.recordatoriosPendientes = 0;
      this.recordatoriosHabilitado = false;
      this.dentroDeHorario = false;
      this.enPersonal = false;
      return;
    }

    const idSubcartera = this.subPortfolioId;

    // El aviso va aparte de la lista: es del padrón, no del día. Un cliente
    // reasignado hoy entra a su lista en la próxima generación, así que el aviso
    // puede llegar antes que el cliente.
    this.seguimientoService.miAviso(this.userId).subscribe(aviso => {
      this.avisoSeguimiento = aviso && aviso.recibidos > 0 ? aviso : null;
      this.cdr.markForCheck();
    });

    // VA APARTE DE LA LISTA, no dentro: hace falta tambien cuando NO hay lista.
    // Ese es justo el caso que importa -el asesor sin ficha nunca tiene lista- y
    // si se pidiera dentro del if de la lista no se preguntaria nunca.
    this.seguimientoService.miFicha(this.userId, idSubcartera).subscribe(enPersonal => {
      this.enPersonal = enPersonal;
      this.cdr.markForCheck();
    });

    // Sin items: el badge solo necesita los contadores y esto consulta cada 60s.
    this.seguimientoService.miLista(this.userId, idSubcartera, false).subscribe(lista => {
      // SIN LISTA LA TARJETA NO DESAPARECE: dice que hoy no le tocó nadie.
      //
      // Esconderla deja al asesor sin saber si el módulo existe, si se cayó o si
      // simplemente no le asignaron clientes, y sin forma de preguntar.
      //
      // Lo que SÍ la esconde son dos cosas, las dos en conSeguimiento: estar fuera
      // de la ventana horaria (regla del Word, punto 3.4) y no tener ficha vigente
      // en Personal de la subcartera, porque entonces el reparto no le va a dar
      // nada nunca y la tarjeta sería una promesa falsa.
      if (!lista) {
        this.recordatoriosPendientes = 0;
        this.recordatoriosHabilitado = false;
        this.seguimientoEnEspera = 0;
        this.seguimientoProximoCorte = null;
        this.recordatoriosService.verificarHorario(idSubcartera).subscribe({
          next: horario => {
            this.dentroDeHorario = horario.permitido;
            this.cdr.markForCheck();
          },
          error: () => {
            this.dentroDeHorario = false;
            this.cdr.markForCheck();
          }
        });
        return;
      }

      this.recordatoriosPendientes = lista.pendientes;
      // Cuántos de esos están solo esperando el próximo corte, y a qué hora vuelve
      // (hallazgo A8). Sin esto, entre dos cortes la tarjeta marcaba 0, se apagaba y
      // el asesor no tenía forma de saber si había terminado o si faltaba.
      this.seguimientoEnEspera = lista.enEspera ?? 0;
      this.seguimientoProximoCorte = lista.proximoCorte ?? null;

      // EL HORARIO ES LO QUE DECIDE SI LA TARJETA SE VE (punto 3.4). La ventana la
      // define la subcartera y el período no la reemplaza.
      //
      // DENTRO DE HORARIO y HABILITADO son dos cosas distintas: dentro de hora la
      // tarjeta aparece aunque el asesor no tenga clientes, y entonces lo dice; el
      // botón además exige tener a quién llamar.
      this.recordatoriosService.verificarHorario(idSubcartera).subscribe({
        next: horario => {
          this.dentroDeHorario = horario.permitido;
          this.recordatoriosHabilitado = horario.permitido && lista.pendientes > 0;
        },
        error: () => {
          // Si no se puede verificar, no se abre: el horario lo controla solo esta
          // tarjeta, así que un fallo de red la dejaba habilitada y el asesor entraba
          // fuera de hora. El backend lo rechazaría igual al pulsar Iniciar, pero el
          // asesor no tiene por qué descubrirlo ahí.
          this.dentroDeHorario = false;
          this.recordatoriosHabilitado = false;
        }
      });
    });
  }

  enterSeguimiento(): void {
    // Entrar a trabajar cuenta como haberlo leído: el aviso no tiene que seguir
    // saliendo cuando ya está delante de los clientes.
    this.descartarAvisoSeguimiento();
    this.router.navigate(['/seguimiento']);
  }

  /** El asesor ya lo leyó. Se apaga en pantalla sin esperar al backend. */
  descartarAvisoSeguimiento(): void {
    if (!this.avisoSeguimiento || !this.userId) return;
    this.avisoSeguimiento = null;
    this.seguimientoService.marcarAvisoVisto(this.userId).subscribe();
  }

  changeStatus(newState: AgentState): void {
    if (!this.currentStatus || this.loading) return;

    this.loading = true;
    this.error = null;

    this.agentStatusService.changeStatus(this.currentStatus.idUsuario, {
      estado: newState,
      notas: `Cambio manual a ${this.stateLabels[newState]}`
    }).subscribe({
      next: () => {
        this.loading = false;
      },
      error: (err) => {
        console.error('Error changing status:', err);
        this.error = 'Error al cambiar el estado';
        this.loading = false;
      }
    });
  }

  enterManualMode(): void {
    if (!this.currentStatus || this.loading) return;

    this.loading = true;
    this.error = null;

    this.agentStatusService.enterManualMode(this.currentStatus.idUsuario).subscribe({
      next: () => {
        this.loading = false;
        // NAVEGAR A GESTION MANUAL
        this.router.navigate(['/manual-management']);
      },
      error: (err) => {
        console.error('Error entering manual mode:', err);
        this.error = 'Error al entrar en modo manual';
        this.loading = false;
      }
    });
  }

  isCurrentState(state: AgentState): boolean {
    return this.currentStatus?.estadoActual === state;
  }

  canChangeToState(state: AgentState): boolean {
    // No puede cambiar si está en llamada o tipificando
    if (this.currentStatus?.estadoActual === AgentState.EN_LLAMADA ||
        this.currentStatus?.estadoActual === AgentState.TIPIFICANDO) {
      return false;
    }
    // Solo puede cambiar a estados manuales
    return this.manualStates.includes(state);
  }

  // ----------------------------------------------------------------- Presentación

  /** Cómo se muestra el estado actual. */
  get estado(): EstadoPanel | null {
    return this.currentStatus ? ESTADOS_PANEL[this.currentStatus.estadoActual] ?? null : null;
  }

  ficha(e: AgentState): EstadoPanel {
    return ESTADOS_PANEL[e];
  }

  /** Color del estado para bordes, foco y baldosas. */
  tono(e: EstadoPanel | null): string {
    return !e ? 'var(--muted-foreground)' : this.tema.isDarkMode() && e.oscuro ? e.oscuro : e.tono;
  }

  /** El mismo color en su versión legible, para el titular y los iconos. */
  tinta(e: EstadoPanel | null): string {
    return !e ? 'var(--muted-foreground)' : this.tema.isDarkMode() ? e.oscuro ?? e.tono : e.tinta ?? e.tono;
  }

  /**
   * DENTRO DE UN HORARIO ACTIVO: ahí se ve la tarjeta de seguimiento, y «Llamada
   * manual» pasa a una tarjeta aparte (punto 3.4 del plan del 04/12).
   *
   * Antes dependía de tener pendientes, así que con 0 clientes la tarjeta
   * DESAPARECÍA y el asesor no sabía si el módulo existía, si se había caído o si
   * simplemente no le habían asignado nadie. Con 0 clientes la tarjeta sigue
   * apareciendo y lo dice; lo que se apaga es el botón.
   *
   * SON DOS MOTIVOS PARA QUE NO ESTÉ, no uno (23/12):
   *
   *  1. Fuera de la ventana horaria, que es la regla del Word: fuera de hora no
   *     puede entrar, así que la tarjeta no está.
   *  2. Sin ficha vigente en Personal de su subcartera. El reparto sale de
   *     Personal, no del permiso, así que esa persona NUNCA va a recibir un
   *     cliente: mostrarle la tarjeta es prometerle algo que no va a pasar.
   *
   * El 2 es nuevo y reemplaza a un parche: antes el sistema se negaba a ACTIVAR el
   * período si alguien con el rol no tenía ficha, justamente para que no viera la
   * tarjeta vacía. Bloquear el período entero por cinco permisos viejos dejaba sin
   * trabajar a todos los demás; esconder la tarjeta arregla el problema donde está.
   */
  get conSeguimiento(): boolean {
    return this.dentroDeHorario && this.enPersonal;
  }

  /** Lo controla el sistema: no se cambia a mano. */
  get enEstadoDeSistema(): boolean {
    const e = this.currentStatus?.estadoActual;
    return e === AgentState.EN_LLAMADA || e === AgentState.TIPIFICANDO;
  }

  get umbral(): Umbral | null {
    const e = this.currentStatus?.estadoActual;
    const u = e ? this.umbrales.get(e) : undefined;
    return u && u.tope > 0 ? u : null;
  }

  /** Tope del anillo: el del umbral, o el que manda el backend con el estado. */
  get tope(): number | null {
    return this.umbral?.tope ?? this.currentStatus?.tiempoMaximoSegundos ?? null;
  }

  get nivel(): Nivel | null {
    const u = this.umbral;
    return u ? nivelDeTiempo(this.segundos, u) : null;
  }

  get semaforo() {
    return this.nivel ? NIVELES[this.nivel] : null;
  }

  get estadoPrevio(): string {
    const e = this.currentStatus?.estadoAnterior;
    return e ? ESTADOS_PANEL[e]?.nombre ?? this.stateLabels[e] : '—';
  }

  // ----------------------------------------------------------------- Reloj

  /** Toma el tiempo que manda el backend como base y sigue contando en local. */
  private fijarReloj(status: AgentStatus): void {
    const desdeCambio = (Date.now() - Date.parse(status.timestampCambio)) / 1000;
    this.baseSegundos = status.segundosEnEstado ?? (Number.isFinite(desdeCambio) ? Math.max(0, desdeCambio) : 0);
    this.baseEn = Date.now();
    this.pintarReloj();
  }

  /**
   * Al volver a la pestaña, el arco y la marca se colocan de golpe. Con la pestaña oculta el navegador
   * deja de dibujar, pero el reloj sigue contando segundo a segundo: sin esto, al volver recorrerían
   * de una vez todo el tramo que pasó sin verse. El redibujo se fuerza aquí para que el salto quede
   * hecho antes del siguiente segundo.
   */
  @HostListener('document:visibilitychange')
  alVolverALaPestana(): void {
    if (document.hidden || !this.currentStatus) {
      return;
    }
    this.pintarReloj(true);
    this.cdr.detectChanges();
    void document.body.offsetWidth;
  }

  /**
   * El arco y la marca solo se deslizan de un segundo al siguiente. Si el tiempo salta (se volvió a
   * la pantalla o a la pestaña, llegó una corrección) se colocan de golpe; al cambiar de estado se
   * apagan en su sitio y aparecen en el nuevo, en vez de retroceder por la barra.
   */
  private pintarReloj(deGolpe = false): void {
    const estado = this.currentStatus?.estadoActual ?? null;
    const antes = this.segundos;
    this.segundos = Math.max(0, Math.floor(this.baseSegundos + (Date.now() - this.baseEn) / 1000));
    const trazo = this.semaforo?.trazo ?? 'var(--muted-foreground)';
    this.luz.tono.set(this.tono(this.estado));

    if (estado !== this.estadoPintado && this.estadoPintado !== null) {
      this.estadoPintado = estado;
      this.luz.entrada.update(n => n + 1);
      this.modoReloj = 'fuera';
      clearTimeout(this.relevo);
      this.relevo = setTimeout(() => {
        this.relevo = undefined;
        this.vistaSegundos = this.segundos;
        this.vistaTrazo = this.semaforo?.trazo ?? 'var(--muted-foreground)';
        this.modoReloj = 'oculta';
        requestAnimationFrame(() => requestAnimationFrame(() => { this.modoReloj = 'suave'; }));
      }, 150);
      return;
    }
    this.estadoPintado = estado;
    if (this.relevo || this.modoReloj === 'oculta') {
      return;
    }
    this.modoReloj = !deGolpe && !document.hidden && this.segundos - antes === 1 ? 'suave' : 'quieta';
    this.vistaSegundos = this.segundos;
    this.vistaTrazo = trazo;
  }
}
