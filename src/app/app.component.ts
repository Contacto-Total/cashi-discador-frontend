import { Component, ElementRef, OnInit, OnDestroy, ViewChild, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet, RouterModule, Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';
import { MatDialog } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from './core/services/auth.service';
import { ThemeService } from './shared/services/theme.service';
import { FontSizeService } from './core/services/font-size.service';
import { WebsocketService } from './core/services/websocket.service';
import { SipService, CallState } from './core/services/sip.service';
import { InactivityService } from './core/services/inactivity.service';
import { SessionConfigService } from './core/services/session-config.service';
import { AgentStatusService } from './core/services/agent-status.service';
import { AgentPresenceService } from './core/services/agent-presence.service';
import { SesionDesconexionService } from './core/services/sesion-desconexion.service';
import { WhatsappOficialPopupComponent } from './whatsapp-oficial/components/whatsapp-oficial-popup.component';
import { WhatsappOficialAvisosService } from './whatsapp-oficial/services/whatsapp-oficial-avisos.service';
import { NotificacionesSistemaService, NotificacionSistema } from './core/services/notificaciones-sistema.service';
import { MenuPermissionService, MenuItem } from './core/services/menu-permission.service';
import { SessionWarningModalComponent } from './shared/components/session-warning-modal/session-warning-modal.component';
import { AuthorizationNotificationComponent } from './shared/components/authorization-notification/authorization-notification.component';
import { SupervisionPanelComponent } from './shared/components/supervision-panel/supervision-panel.component';
import { PeripheralStatusBannerComponent } from './shared/components/peripheral-status-banner/peripheral-status-banner.component';
import { PeripheralHealthService } from './core/services/peripheral-health.service';
import { RecordatoriosModalComponent } from './shared/components/recordatorios-modal/recordatorios-modal.component';
import { RecordatoriosService } from './core/services/recordatorios.service';
import { SupervisionService } from './core/services/supervision.service';
import { ToastNotificationComponent } from './shared/components/toast-notification/toast-notification.component';
import { ToastService } from './shared/services/toast.service';
import { GestionLockService } from './core/services/gestion-lock.service';
import { environment } from '../environments/environment';
import { Subscription } from 'rxjs';
import { WhatsAppNotificationPopupComponent } from './features/whatsapp/components/notification-popup/whatsapp-notification-popup.component';
import { AvisosAsistenciaComponent } from './features/asistencia/avisos-asistencia.component';
import { MantenimientoService } from './features/mantenimiento-sistema/mantenimiento.service';
import { MantenimientoPantallaComponent } from './features/mantenimiento-sistema/mantenimiento-pantalla.component';
import { MantenimientoAvisoComponent } from './features/mantenimiento-sistema/mantenimiento-aviso.component';
import { CuentaSidebar, SidebarComponent } from './shared/ui/sidebar/sidebar.component';
import { EstadoMenu } from './shared/ui/estado-menu.component';
import { EstadoAsesorService } from './features/agent-dashboard/estado-asesor.service';
import { CajaTarjetasDirective } from './shared/ui/caja-tarjetas.directive';
import { MenuLateralService } from './shared/services/menu-lateral.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    WhatsappOficialPopupComponent,
    RouterModule,
    LucideAngularModule,
    AuthorizationNotificationComponent,
    SupervisionPanelComponent,
    PeripheralStatusBannerComponent,
    ToastNotificationComponent,
    WhatsAppNotificationPopupComponent,
    AvisosAsistenciaComponent,
    MantenimientoPantallaComponent,
    MantenimientoAvisoComponent,
    SidebarComponent,
    CajaTarjetasDirective
  ],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
  encapsulation: ViewEncapsulation.None
})
export class AppComponent implements OnInit, OnDestroy {
  title = 'Call Center';
  private warningSubscription?: Subscription;
  private timeoutSubscription?: Subscription;
  private callStatusSubscription?: Subscription; // ✅ CRITICAL FIX: Guardar subscription para evitar duplicados
  private predictiveCallSubscription?: Subscription;
  private dialogRef: any;
  private hasNavigatedToTypification = false; // Prevenir múltiples navegaciones
  private sessionClosing = false; // Prevenir múltiples cierres de sesión
  private callActivatedTimestamp: number | null = null; // Timestamp de cuando la llamada se activó
  private navigationTimeout: any = null; // Timeout para navegación retrasada

  // Sidebar state
  isSidebarCollapsed = false;
  isMobileSidebarOpen = false;
  /** El menú lo plegó un panel lateral derecho: al cerrarse el panel vuelve a abrirse. */
  private menuPlegadoPorPanel = false;

  // Navbar dropdown state
  isMonitoreoDropdownOpen = false;
  isCargaDatosDropdownOpen = false;
  isMantenimientoDropdownOpen = false;
  isCampanasDropdownOpen = false;
  isReportesDropdownOpen = false;
  isBlacklistDropdownOpen = false;
  isCartasDropdownOpen = false;

  // Notificaciones
  isNotificacionesDropdownOpen = false;
  notificaciones: NotificacionSistema[] = [];
  notificacionesCount = 0;

  // Dynamic menu from backend
  menuItems: MenuItem[] = [];

  constructor(
    public authService: AuthService,
    public themeService: ThemeService,
    private websocketService: WebsocketService,
    private sipService: SipService,
    private inactivityService: InactivityService,
    private sessionConfig: SessionConfigService,
    private agentStatusService: AgentStatusService,
    private agentPresence: AgentPresenceService,
    private sesionDesconexion: SesionDesconexionService,
    private recordatoriosService: RecordatoriosService,
    private notificacionesService: NotificacionesSistemaService,
    private menuPermissionService: MenuPermissionService,
    private supervisionService: SupervisionService,
    private peripheralHealthService: PeripheralHealthService,
    private dialog: MatDialog,
    private router: Router,
    private toast: ToastService,
    private gestionLock: GestionLockService,
    public mantenimiento: MantenimientoService,
    // Se pide aquí para que exista desde el arranque: al crearse aplica el tamaño de texto guardado.
    private fontSizeService: FontSizeService,
    public estadoAsesor: EstadoAsesorService,
    private menuLateral: MenuLateralService,
    private waOficialAvisos: WhatsappOficialAvisosService
  ) {}

  /**
   * Estado del asesor para el pie del menú. No sale en el Panel, que ya lo muestra con el anillo y la
   * escala, ni en la pantalla de gestión.
   */
  get estadoDelMenu(): EstadoMenu | null {
    return this.router.url.startsWith('/agent-dashboard') || this.isCollectionManagementPage() ? null : this.estadoAsesor.paraMenu();
  }

  /** ADMIN ve notificaciones, tema, modo mantenimiento y las opciones de la cuenta en el menú lateral. */
  get esAdmin(): boolean {
    return this.authService.getCurrentUser()?.role === 'ADMIN';
  }

  private cuentaDe: unknown = null;
  private cuentaCalculada: CuentaSidebar | null = null;

  /** Lo que el pie del menú lateral muestra de la sesión. Se recalcula solo si cambia el usuario. */
  get cuentaSidebar(): CuentaSidebar | null {
    const u = this.authService.getCurrentUser();
    if (u !== this.cuentaDe) {
      this.cuentaDe = u;
      const letras = `${u?.firstName?.trim()?.[0] ?? ''}${u?.lastName?.trim()?.[0] ?? ''}` || (u?.username ?? '').slice(0, 2);
      // El rol se muestra con el nombre con que está asignado; con varios roles va el tipo
      // que los agrupa, porque la lista no cabe en el pie del menú.
      const roles = u?.roles ?? [];
      this.cuentaCalculada = u ? {
        usuario: u.username,
        rol: roles.length === 1 ? roles[0] : (u.role === 'AGENT' ? 'ASESOR' : u.role),
        anexo: u.sipExtension || null,
        iniciales: letras.toUpperCase()
      } : null;
    }
    return this.cuentaCalculada;
  }

  // Notificaciones methods
  toggleNotificacionesDropdown(): void {
    this.isNotificacionesDropdownOpen = !this.isNotificacionesDropdownOpen;

    if (this.isNotificacionesDropdownOpen) {
      this.loadNotificaciones();
    }
  }

  loadNotificaciones(): void {
    this.notificacionesService.getAll().subscribe({
      next: (data) => this.notificaciones = data,
      error: (err) => console.error('Error cargando notificaciones:', err)
    });
  }

  refreshNotificacionesCount(): void {
    this.notificacionesService.getCount().subscribe({
      next: (response) => this.notificacionesCount = response.count,
      error: (err) => console.error('Error obteniendo count:', err)
    });
  }

  marcarNotificacionLeida(notif: NotificacionSistema): void {
    if (!notif.leida) {
      this.notificacionesService.marcarComoLeida(notif.id).subscribe({
        next: () => {
          notif.leida = true;
          this.notificacionesCount = Math.max(0, this.notificacionesCount - 1);
        }
      });
    }
  }

  marcarTodasLeidas(): void {
    this.notificacionesService.marcarTodasComoLeidas().subscribe({
      next: () => {
        this.notificaciones.forEach(n => n.leida = true);
        this.notificacionesCount = 0;
      }
    });
  }

  ngOnInit(): void {
    // Si el asesor esta en la cola y abre una pantalla que no maneja estado, pasa a
    // EN_LINEA para que el discador no le timbre estando en otra pantalla.
    this.agentPresence.iniciar();

    // Un panel lateral derecho pliega el menú mientras está abierto, para dejarle espacio a la pantalla.
    this.menuLateral.solicitudes$.subscribe(solicitud => {
      if (solicitud === 'plegar') {
        this.menuPlegadoPorPanel = !this.isSidebarCollapsed;
        this.isSidebarCollapsed = true;
      } else {
        if (this.menuPlegadoPorPanel) this.isSidebarCollapsed = false;
        this.menuPlegadoPorPanel = false;
      }
    });

    // Auto-colapsar sidebar en pantalla de tipificación
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: NavigationEnd) => {
      // Colapsar sidebar en collection-management para más espacio
      if (event.urlAfterRedirects.startsWith('/collection-management')) {
        this.isSidebarCollapsed = true;
      }
    });

    // Verificar ruta inicial
    if (this.router.url.startsWith('/collection-management')) {
      this.isSidebarCollapsed = true;
    }

    // Cargar configuraciones de sesión
    this.sessionConfig.cargarConfiguracion().subscribe();

    // Suscribirse a cambios en el menú dinámico
    this.menuPermissionService.menuItems$.subscribe(items => {
      this.menuItems = items;
    });

    // Suscribirse a cambios en el usuario autenticado
    this.authService.currentUser$.subscribe(user => {
      if (user && this.authService.isAuthenticated()) {
        // Usuario autenticado - iniciar servicios
        this.websocketService.connect();
        this.subscribeForceLogout();
        this.iniciarMonitoreoInactividad();
        this.iniciarCierrePorDesconexion();
        this.mantenimiento.iniciar();

        // Cargar menú dinámico según el rol del usuario
        this.menuPermissionService.loadVisibleMenu().subscribe({
          next: (items) => console.log('📋 Menú dinámico cargado:', items.length, 'items'),
          error: (err) => console.error('❌ Error cargando menú:', err)
        });

        this.waOficialAvisos.iniciar();

        // Conectar a FreeSWITCH automáticamente
        this.conectarFreeSWITCH(user);

        // Iniciar monitoreo de periféricos para agentes
        const agentRoles = ['AGENT', 'ASESOR'];
        if (agentRoles.includes(user.role)) {
          this.peripheralHealthService.start();
        }

        // Cargar contador de notificaciones (solo para admin)
        if (user.role === 'ADMIN') {
          this.refreshNotificacionesCount();
        }

        // Forzar modo claro para usuarios no-ADMIN
        if (user.role !== 'ADMIN') {
          this.themeService.setTheme('light');
        }
      } else {
        // Usuario no autenticado - detener servicios
        this.waOficialAvisos.detener();
        this.mantenimiento.detener();
        this.inactivityService.detener();
        this.sesionDesconexion.detener();
        this.websocketService.disconnect();
        this.sipService.unregister();
        this.peripheralHealthService.stop();
        // Limpiar menú al cerrar sesión
        this.menuPermissionService.clearMenu();
      }
    });
  }

  /**
   * Los avisos emergentes (app-toast-notification) salen en la misma esquina que la pila de avisos.
   * Para que no se encimen, se les pasa el alto de la pila en --alto-avisos: cero si está vacía o si
   * no existe (pantalla de ingreso).
   */
  @ViewChild('pilaAvisos')
  set pilaAvisos(pila: ElementRef<HTMLElement> | undefined) {
    this.vigiaAvisos?.disconnect();
    const raiz = document.documentElement;
    if (!pila) {
      raiz.style.removeProperty('--alto-avisos');
      return;
    }
    const caja = pila.nativeElement;
    const medir = () => {
      const conAvisos = Array.from(caja.children).some(h => h.getBoundingClientRect().height > 0);
      const hueco = parseFloat(getComputedStyle(caja).rowGap) || 0;
      raiz.style.setProperty('--alto-avisos', conAvisos ? `${caja.getBoundingClientRect().height + hueco}px` : '0px');
    };
    this.vigiaAvisos = new ResizeObserver(medir);
    this.vigiaAvisos.observe(caja);
    medir();
  }
  private vigiaAvisos?: ResizeObserver;

  ngOnDestroy(): void {
    this.vigiaAvisos?.disconnect();
    this.warningSubscription?.unsubscribe();
    this.timeoutSubscription?.unsubscribe();
    this.callStatusSubscription?.unsubscribe();
    this.predictiveCallSubscription?.unsubscribe();
    this.forceLogoutSubscription?.unsubscribe();
    this.cierreDesconexionSubscription?.unsubscribe();
    this.inactivityService.detener();

    // Limpiar timeout de navegación si existe
    if (this.navigationTimeout) {
      clearTimeout(this.navigationTimeout);
      this.navigationTimeout = null;
    }
  }

  private forceLogoutSubscription?: Subscription;

  /**
   * Se suscribe al evento FORCE_LOGOUT del WebSocket.
   * Cuando el mismo usuario inicia sesión en otro dispositivo/navegador,
   * el backend envía este evento para cerrar la sesión anterior.
   */
  private subscribeForceLogout(): void {
    this.forceLogoutSubscription?.unsubscribe();
    this.forceLogoutSubscription = this.websocketService.subscribe('/user/queue/messages')
      .subscribe((message: any) => {
        if (message?.type === 'FORCE_LOGOUT') {
          console.log('[AUTH] FORCE_LOGOUT recibido:', message.payload?.reason);
          this.websocketService.disconnect();
          this.sipService.unregister();
          alert(message.payload?.reason || 'Se inició sesión en otro dispositivo');
          this.authService.logout();
        }
      });
  }

  private iniciarMonitoreoInactividad(): void {
    // Resetear flag de cierre de sesión
    this.sessionClosing = false;

    // Iniciar servicio de inactividad
    this.inactivityService.iniciar();

    // Suscribirse a advertencia de inactividad
    this.warningSubscription = this.inactivityService.onWarning$.subscribe(() => {
      this.mostrarAdvertenciaInactividad();
    });

    // Suscribirse a timeout de inactividad
    this.timeoutSubscription = this.inactivityService.onTimeout$.subscribe(() => {
      this.cerrarSesionPorInactividad();
    });
  }

  private mostrarAdvertenciaInactividad(): void {
    // No mostrar modal si ya está abierto
    if (this.dialogRef) {
      return;
    }

    this.dialogRef = this.dialog.open(SessionWarningModalComponent, {
      width: 'auto',
      disableClose: true,
      hasBackdrop: true,
      panelClass: 'session-warning-panel'
    });

    this.dialogRef.afterClosed().subscribe((result: string) => {
      this.dialogRef = null;

      if (result === 'logout') {
        this.logout(true);
      }
      // NO llamar cerrarSesionPorInactividad si result === 'timeout'
      // porque onTimeout$ ya lo llamó (evita duplicado)
      // Si result === 'continue', el usuario clickeó continuar y el contador ya se reseteó
    });
  }

  private cerrarSesionPorInactividad(): void {
    // Evitar múltiples llamadas - NO resetear este flag
    if (this.sessionClosing) {
      return;
    }
    this.sessionClosing = true;

    // Cerrar modal si está abierto
    if (this.dialogRef) {
      this.dialogRef.close();
      this.dialogRef = null;
    }

    // Notificación NO bloqueante. Antes había un alert() nativo (el diálogo
    // "cobranza.contactototal.com.pe dice…") que BLOQUEABA el hilo: como en la
    // inactividad el usuario está ausente, nunca lo cerraba y por eso el logout
    // (y el disconnectAgent que marca DESCONECTADO) quedaba diferido → el estado
    // del agente se trababa en BD (EN_REUNION/TIPIFICANDO/etc.).
    this.toast.warning('Tu sesión se cerró por inactividad');

    // Cerrar sesión de inmediato (marca DESCONECTADO en backend vía disconnectAgent)
    this.logout(true);

    // Resetear flag solo después de que la navegación complete
    setTimeout(() => {
      this.sessionClosing = false;
    }, 1000);
  }

  private cierreDesconexionSubscription?: Subscription;

  /**
   * Cierra la sesión cuando el backend dejó al asesor DESCONECTADO (ver
   * SesionDesconexionService). Antes el estado decía "fuera" y el token seguía vivo.
   */
  private iniciarCierrePorDesconexion(): void {
    this.cierreDesconexionSubscription?.unsubscribe();
    this.cierreDesconexionSubscription = this.sesionDesconexion.cerrar$.subscribe(() => {
      this.cerrarSesionPorDesconexion();
    });
    this.sesionDesconexion.iniciar();
  }

  private cerrarSesionPorDesconexion(): void {
    if (this.sessionClosing) {
      return;
    }
    this.sessionClosing = true;

    if (this.dialogRef) {
      this.dialogRef.close();
      this.dialogRef = null;
    }

    this.toast.warning('Tu sesión se cerró por desconexión');

    // El backend ya lo tiene DESCONECTADO: no se vuelve a marcar, porque el DELETE
    // escribiría otra fila de DESCONECTADO en el historial y el reporte contaría
    // dos desconexiones.
    this.logout(true, false);

    setTimeout(() => {
      this.sessionClosing = false;
    }, 1000);
  }

  /**
   * Conectar automáticamente a FreeSWITCH al iniciar sesión
   * Igual que en test-softphone.component.ts
   */
  private async conectarFreeSWITCH(user: any): Promise<void> {
    if (!user.sipExtension) {
      console.warn('⚠️ Usuario sin extensión SIP');
      return;
    }

    try {
      console.log('🔌 Conectando automáticamente a FreeSWITCH...');

      await this.sipService.register(
        user.sipExtension,
        user.sipPassword || '1234',
        environment.freeswitchWsUrl,
        environment.freeswitchDomain
      );

      console.log('✅ Conectado a FreeSWITCH exitosamente');

      // HABILITAR AUTO-ANSWER para el auto-dialer
      // Esto hace que TODAS las llamadas entrantes se contesten automáticamente
      this.sipService.enableAutoAnswer();
      console.log('🤖 Auto-answer HABILITADO para auto-dialer');

      // ✅ CRITICAL FIX: Cancelar subscription anterior antes de crear una nueva
      // Esto evita múltiples subscriptions que causan comportamiento duplicado
      if (this.callStatusSubscription) {
        console.log('🧹 Limpiando subscription anterior de call status');
        this.callStatusSubscription.unsubscribe();
      }

      // Suscribirse a cambios de estado para navegar a tipificación
      this.callStatusSubscription = this.sipService.onCallStatus.subscribe((state) => {
        console.log(`📡 [App] Estado de llamada: ${state}`);

        // Llamada de prueba de /settings: no navega a tipificación ni toca el estado del
        // asesor (el fin de llamada podía devolverlo a DISPONIBLE)
        if (this.sipService.isPruebaActiva()) {
          console.log('🧪 [App] Ignorando evento de llamada de prueba');
          return;
        }

        // Ignorar ACTIVE durante rellamada (no navegar ni cambiar estado)
        if (state === CallState.ACTIVE && this.sipService.isRellamadaActive()) {
          console.log('📞 [App] Ignorando ACTIVE de rellamada');
          return;
        }

        if (state === CallState.ACTIVE && !this.hasNavigatedToTypification) {
          // An incoming call without the correlation header must wait for backend
          // confirmation. A predictive UUID is safe to rehydrate from the durable
          // agent reservation even if the ESL bridge event arrives late or is lost.
          if (this.sipService.isCurrentCallIncoming() && !this.sipService.getCurrentPredictiveCallUuid()) {
            console.log('📞 [App] Llamada entrante sin UUID predictivo; esperando bridge confirmado del backend...');
            return;
          }

          // ✅ CRITICAL FIX: Cancelar timeout anterior si existe
          // Evita múltiples timeouts cuando ACTIVE se emite múltiples veces (por ACK, etc)
          if (this.navigationTimeout) {
            console.log('⚠️ [App] Cancelando timeout de navegación anterior');
            clearTimeout(this.navigationTimeout);
          }

          // Marcar timestamp cuando la llamada se activa
          this.callActivatedTimestamp = Date.now();

          console.log('📞 [App] Llamada ACTIVA, esperando 1s para confirmar conexión estable...');

          // DELAY DE 1 SEGUNDO: Esperar a que el audio WebRTC se establezca completamente
          // Y verificar que la llamada sigue activa (no se cortó inmediatamente)
          this.navigationTimeout = setTimeout(() => {
            // Verificar que la llamada sigue activa y lleva al menos 1 segundo
            const callDuration = this.callActivatedTimestamp
              ? Date.now() - this.callActivatedTimestamp
              : 0;

            // Obtener el estado actual de la llamada del servicio
            const currentState = this.sipService.getCallState();

            if (callDuration >= 1000 && currentState === CallState.ACTIVE && !this.hasNavigatedToTypification) {
              // ✅ CHECK 1: Si estamos en modo supervisión, NO navegar a collection-management
              // La supervisión usa SIP calls pero no deben redirigir al supervisor
              if (this.supervisionService.isSupervisionActive()) {
                console.log('🔇 [App] Supervisión activa - NO navegando a tipificación');
                return;
              }

              // ✅ CHECK 2: Solo agentes deben ser redirigidos a collection-management
              // Admin y supervisores no deben ser redirigidos automáticamente
              // Aceptamos tanto 'AGENT' como 'ASESOR' como roles de agente
              const currentUser = this.authService.getCurrentUser();
              const agentRoles = ['AGENT', 'ASESOR'];
              if (currentUser && !agentRoles.includes(currentUser.role)) {
                console.log(`🔇 [App] Usuario no es AGENT/ASESOR (${currentUser.role}) - NO navegando a tipificación`);
                return;
              }

              console.log(`📞 [App] Llamada estable (${callDuration}ms), navegando a tipificación...`);
              const predictiveCallUuid = this.sipService.getCurrentPredictiveCallUuid();
              if (predictiveCallUuid && currentUser?.id) {
                // The SIP header provides durable context when the bridge confirmation arrives late.
                sessionStorage.setItem('predictive_call_data', JSON.stringify({
                  callUuid: predictiveCallUuid,
                  agentId: currentUser.id
                }));
              }
              this.hasNavigatedToTypification = true;
              // ✅ FIX: Limpiar timeout después de navegación exitosa
              // Esto evita que IDLE dispare restauración incorrecta del estado
              this.navigationTimeout = null;
              this.router.navigate(['/collection-management']);
            } else {
              console.log(`⚠️ [App] Llamada terminó antes de establecerse (${callDuration}ms, estado: ${currentState}), NO navegando`);
            }
          }, 1000);
        }

        // Ignorar eventos de fin de llamada durante rellamada (manejada por collection-management)
        if ((state === CallState.ENDED || state === CallState.IDLE) && this.sipService.isRellamadaActive()) {
          console.log('📞 [App] Ignorando evento de fin de rellamada');
          return;
        }

        // Cuando la llamada termina, cancelar navegación y resetear flags
        if (state === CallState.ENDED || state === CallState.IDLE) {
          // Cancelar navegación pendiente si la llamada termina antes del delay
          if (this.navigationTimeout && !this.hasNavigatedToTypification) {
            clearTimeout(this.navigationTimeout);
            this.navigationTimeout = null;
            console.log('🚫 [App] Navegación cancelada - llamada terminó sin establecerse');

            // ✅ FIX: Restaurar estado del agente a DISPONIBLE si la llamada falló
            // Esto evita que el agente se quede "pegado" en TIPIFICANDO
            const currentUser = this.authService.getCurrentUser();
            const agentRoles = ['AGENT', 'ASESOR'];
            if (currentUser && agentRoles.includes(currentUser.role)) {
              console.log('🔄 [App] Restaurando estado del agente a DISPONIBLE...');
              this.agentStatusService.finalizarTipificacion(currentUser.id).subscribe({
                next: () => console.log('✅ [App] Estado del agente restaurado a DISPONIBLE'),
                error: (err) => console.error('❌ [App] Error restaurando estado:', err)
              });
            }
          }

          // Reset flags
          this.hasNavigatedToTypification = false;
          this.callActivatedTimestamp = null;
        }
      });

      // Escuchar PREDICTIVE_CALL_CONNECTED del backend via WebSocket
      // El backend envía datos del cliente (phoneNumber, contactId, etc.) al asignar la llamada.
      // Se guardan en sessionStorage porque el mensaje llega ANTES de que collection-management cargue.
      this.predictiveCallSubscription = this.websocketService.subscribe('/user/queue/messages').subscribe((message: any) => {
        if (message.type === 'PREDICTIVE_CALL_CONNECTED' && message.payload) {
          console.log('📞 [App] PREDICTIVE_CALL_CONNECTED recibido:', message.payload);

          // Segundo disparador de la pantalla de tipificación, independiente del softphone.
          // El backend manda este mensaje DESPUÉS de confirmar el bridge, así que es
          // información real; el ACTIVE del softphone sale cuando el asesor descuelga
          // estando parqueado, antes de que el puente exista. Si el aviso del softphone
          // no llega o se filtra, la pantalla igual abre por acá.
          const yaEnTipificacion = this.router.url.startsWith('/collection-management');
          const currentUser = this.authService.getCurrentUser();
          const agentRoles = ['AGENT', 'ASESOR'];
          const esAsesor = !!currentUser && agentRoles.includes(currentUser.role);

          // The page validates callUuid before consuming this context, so it is safe to
          // retain an event that arrives after SIP already opened the page.
          sessionStorage.setItem('predictive_call_data', JSON.stringify(message.payload));
          if (yaEnTipificacion) {
            console.log('📞 [App] Contexto predictivo retenido para la pantalla actual');
            return;
          }

          if (esAsesor && !this.supervisionService.isSupervisionActive()) {
            // Dejar el mismo estado interno que deja el camino del softphone. Sin esto, el
            // manejador de fin de llamada ve "temporizador pendiente + nunca navegué",
            // cree que fue llamada fantasma y devuelve al asesor a DISPONIBLE estando
            // en la pantalla de tipificación (el discador le mandaría otra llamada encima).
            if (this.navigationTimeout) {
              clearTimeout(this.navigationTimeout);
              this.navigationTimeout = null;
            }
            this.hasNavigatedToTypification = true;

            console.log('📞 [App] Navegando a tipificación por aviso del backend (bridge confirmado)');
            this.router.navigate(['/collection-management']);
          }
        }

        // SEGUIMIENTO (REQ-023, hallazgo 1.6): el minidiscador conectó una llamada.
        //
        // Es un evento PROPIO y no el PREDICTIVE_CALL_CONNECTED a propósito: la
        // pantalla de gestión tiene que saber que viene del seguimiento para abrir
        // la ficha por documento + subcartera y, sobre todo, para guardarse el
        // idItem y cerrar DESPUÉS el ítem correcto al tipificar. Con intensidad 2 el
        // asesor puede tener dos clientes en vuelo: sin el idItem, al tipificar se
        // cerraba "el primero que estuviera en llamada", que es una lotería.
        if (message.type === 'SEGUIMIENTO_CALL_CONNECTED' && message.payload) {
          console.log('🔔 [App] SEGUIMIENTO_CALL_CONNECTED recibido:', message.payload);
          const p = message.payload;

          // El mismo contrato que usa la pantalla de gestión para recuperar la
          // ficha del seguimiento tras un F5: documento, subcartera y la marca de
          // tiempo que la hace caducar a las dos horas.
          sessionStorage.setItem('recordatorioEnCurso', JSON.stringify({
            idItem: p.idItem,
            idCuota: p.idCuota,
            documentoCliente: p.documento,
            idSubcartera: p.idSubcartera,
            nombreCliente: p.nombreCliente,
            telefono: p.phoneNumber,
            callUuid: p.callUuid,
            sublista: p.sublista,
            origenMotor: true,
            tsLlamada: Date.now()
          }));

          const usuario = this.authService.getCurrentUser();
          const esAsesorDeSeguimiento = !!usuario && ['AGENT', 'ASESOR'].includes(usuario.role);
          if (esAsesorDeSeguimiento && !this.supervisionService.isSupervisionActive()
              && !this.router.url.startsWith('/collection-management')) {
            if (this.navigationTimeout) {
              clearTimeout(this.navigationTimeout);
              this.navigationTimeout = null;
            }
            this.hasNavigatedToTypification = true;
            console.log('🔔 [App] Navegando a tipificación por el seguimiento');
            this.router.navigate(['/collection-management']);
          }
        }

        // Agenda de rellamada del bot (F1f). El backend ya emitía estos eventos,
        // pero nadie los escuchaba: llegaban al navegador y se descartaban.
        if (message.type?.startsWith('BOT_AGENDA_') && message.payload) {
          this.avisoDeAgenda(message.type, message.payload);
        }
      });

      console.log('📞 Escuchando llamadas entrantes...');

      // Verificar recordatorios pendientes después de conectar
      this.verificarRecordatoriosPendientes(user);
    } catch (error) {
      console.error('❌ Error al conectar a FreeSWITCH:', error);
    }
  }

  /**
   * Avisos de la agenda de rellamada del bot (F1f, §6.6.1).
   *
   * Duraciones distintas a propósito: el aviso de que se pactó una llamada puede
   * llegar horas antes y es informativo, pero el recordatorio llega 2 minutos antes
   * y avisa de que sale de campaña — si se le escapa, le entra una llamada que no
   * esperaba. Por eso ese se queda 12 s y no 4.
   *
   * La toast es una comodidad, no el canal fiable: lo que no se pierde es la
   * pantalla /bot-agenda, donde el asesor ve sus llamadas del día.
   */
  private avisoDeAgenda(tipo: string, payload: any): void {
    const cliente = payload.nombreCliente || payload.documento || 'el cliente';
    switch (tipo) {
      case 'BOT_AGENDA_NUEVA':
        this.toast.info(`${payload.titulo}: ${payload.mensaje}`, 8000);
        break;
      case 'BOT_AGENDA_RECORDATORIO':
        this.toast.warning(`${payload.titulo}: ${payload.mensaje}`, 12000);
        break;
      case 'BOT_AGENDA_FIN':
        this.toast.success(payload.mensaje, 6000);
        break;
      default:
        console.warn('[BOT-AGENDA] evento no manejado:', tipo, cliente);
    }
  }

  /**
   * Verifica si el agente tiene recordatorios pendientes.
   * Ya NO abre modal automático - el botón en agent-dashboard reemplaza esa funcionalidad.
   */
  private verificarRecordatoriosPendientes(user: any): void {
    // No-op: la funcionalidad de recordatorios se maneja ahora desde
    // el botón "Seguimiento" en el agent-dashboard y la pantalla /seguimiento.
  }

  /**
   * Inicia una llamada de recordatorio de promesa de pago
   */
  private iniciarLlamadaRecordatorio(recordatorio: any, idAgente: number): void {
    const telefono = recordatorio.telefono;

    if (!telefono) {
      console.error('❌ No hay teléfono para el recordatorio');
      return;
    }

    console.log(`📞 Llamando a ${recordatorio.nombreCliente} (${telefono}) para recordatorio de cuota ${recordatorio.numeroCuota}`);

    // Guardar datos del recordatorio para usarlos después de la tipificación
    sessionStorage.setItem('recordatorioEnCurso', JSON.stringify({
      idCuota: recordatorio.idCuota,
      idAgente: idAgente,
      idCliente: recordatorio.idCliente,
      nombreCliente: recordatorio.nombreCliente,
      telefono: telefono,
      monto: recordatorio.monto,
      numeroCuota: recordatorio.numeroCuota,
      totalCuotas: recordatorio.totalCuotas
    }));

    // Iniciar la llamada directamente - el estado EN_LLAMADA se establecerá
    // automáticamente cuando FreeSWITCH detecte CHANNEL_ANSWER
    console.log('📞 Iniciando llamada de recordatorio...');
    this.sipService.call(telefono);
  }


  /**
   * @param marcarDesconectado false cuando el backend ya lo dejó DESCONECTADO
   *        (cierre por desconexión): no se repite el DELETE de estado.
   */
  logout(forced = false, marcarDesconectado = true): void {
    // Bloqueo de salida: si hay una gestión con llamada sin guardar, el logout
    // manual queda bloqueado (la única vía de salida es Guardar Gestión).
    // El logout forzado (inactividad / sesión expirada) siempre procede.
    if (!forced && this.gestionLock.isLocked) {
      this.toast.warning('Debes guardar la gestión antes de cerrar sesión');
      return;
    }

    console.log('[LOGOUT] Iniciando proceso de cierre de sesión...');

    // Obtener el usuario actual antes de limpiar todo
    const currentUser = this.authService.getCurrentUser();

    // Función para completar el logout (limpiar tokens y navegar a login)
    const finalizarLogout = () => {
      // Detener servicios de forma segura (con try-catch para evitar bloqueos)
      try {
        this.inactivityService.detener();
        console.log('[LOGOUT] Servicio de inactividad detenido');
      } catch (e) {
        console.error('[LOGOUT] Error deteniendo inactividad:', e);
      }

      try {
        this.websocketService.disconnect();
        console.log('[LOGOUT] WebSocket desconectado');
      } catch (e) {
        console.error('[LOGOUT] Error desconectando WebSocket:', e);
      }

      try {
        this.sipService.unregister();
        console.log('[LOGOUT] SIP desregistrado');
      } catch (e) {
        console.error('[LOGOUT] Error desregistrando SIP:', e);
      }

      // Limpiar sessionStorage (recordatorios en curso, etc.)
      try {
        sessionStorage.removeItem('recordatorioEnCurso');
        console.log('[LOGOUT] SessionStorage limpiado');
      } catch (e) {
        // Ignorar
      }

      // Siempre ejecutar el logout del auth service (limpia tokens y navega a login)
      console.log('[LOGOUT] Ejecutando authService.logout()...');
      this.authService.logout();

      // Forzar navegación a login como respaldo (por si el router.navigate del authService falla)
      setTimeout(() => {
        if (this.router.url !== '/login') {
          console.log('[LOGOUT] Forzando navegación a /login...');
          this.router.navigate(['/login'], { replaceUrl: true });
        }
      }, 100);
    };

    // Notificar al backend que el agente se desconecta ANTES de borrar el token
    if (currentUser?.id) {
      // Detener el dialer de recordatorios si estaba activo
      try {
        this.recordatoriosService.detenerDialer(currentUser.id).subscribe({
          next: () => console.log('[LOGOUT] Dialer de recordatorios detenido'),
          error: () => {} // Ignorar errores si no había dialer activo
        });
      } catch (e) {
        // Ignorar
      }

      // Sin esperar respuesta: el token se borra en el acto y nada más alcanza a
      // usarlo (p. ej. la pantalla de agente reactivando EN_LINEA al ver DESCONECTADO).
      if (!marcarDesconectado) {
        finalizarLogout();
        return;
      }

      try {
        this.agentStatusService.disconnectAgent(currentUser.id).subscribe({
          next: () => {
            console.log('[LOGOUT] Estado de agente eliminado en backend');
            finalizarLogout();
          },
          error: (e) => {
            console.error('[LOGOUT] Error eliminando estado de agente:', e);
            finalizarLogout();
          }
        });
      } catch (e) {
        console.error('[LOGOUT] Error llamando disconnectAgent:', e);
        finalizarLogout();
      }
    } else {
      finalizarLogout();
    }
  }

  isLoginPage(): boolean {
    return this.router.url === '/login';
  }

  isCollectionManagementPage(): boolean {
    return this.router.url.startsWith('/collection-management');
  }

  // Sidebar methods
  toggleMobileSidebar(): void {
    this.isMobileSidebarOpen = !this.isMobileSidebarOpen;
  }

  closeMobileSidebar(): void {
    this.isMobileSidebarOpen = false;
  }

  // Navbar methods
  toggleMonitoreoDropdown(): void {
    // Auto-expand sidebar if collapsed
    if (this.isSidebarCollapsed) {
      this.isSidebarCollapsed = false;
    }

    this.isMonitoreoDropdownOpen = !this.isMonitoreoDropdownOpen;
    this.isCargaDatosDropdownOpen = false;
    this.isMantenimientoDropdownOpen = false;
    this.isCampanasDropdownOpen = false;
    this.isReportesDropdownOpen = false;
    this.isBlacklistDropdownOpen = false;
    this.isCartasDropdownOpen = false;
  }

  toggleCargaDatosDropdown(): void {
    // Auto-expand sidebar if collapsed
    if (this.isSidebarCollapsed) {
      this.isSidebarCollapsed = false;
    }

    this.isCargaDatosDropdownOpen = !this.isCargaDatosDropdownOpen;
    this.isMonitoreoDropdownOpen = false;
    this.isMantenimientoDropdownOpen = false;
    this.isCampanasDropdownOpen = false;
    this.isReportesDropdownOpen = false;
    this.isBlacklistDropdownOpen = false;
    this.isCartasDropdownOpen = false;
  }

  toggleMantenimientoDropdown(): void {
    // Auto-expand sidebar if collapsed
    if (this.isSidebarCollapsed) {
      this.isSidebarCollapsed = false;
    }

    this.isMantenimientoDropdownOpen = !this.isMantenimientoDropdownOpen;
    this.isMonitoreoDropdownOpen = false;
    this.isCargaDatosDropdownOpen = false;
    this.isCampanasDropdownOpen = false;
    this.isReportesDropdownOpen = false;
    this.isBlacklistDropdownOpen = false;
    this.isCartasDropdownOpen = false;
  }

  toggleCampanasDropdown(): void {
    // Auto-expand sidebar if collapsed
    if (this.isSidebarCollapsed) {
      this.isSidebarCollapsed = false;
    }

    this.isCampanasDropdownOpen = !this.isCampanasDropdownOpen;
    this.isMonitoreoDropdownOpen = false;
    this.isCargaDatosDropdownOpen = false;
    this.isMantenimientoDropdownOpen = false;
    this.isReportesDropdownOpen = false;
    this.isBlacklistDropdownOpen = false;
    this.isCartasDropdownOpen = false;
  }

  toggleReportesDropdown(): void {
    // Auto-expand sidebar if collapsed
    if (this.isSidebarCollapsed) {
      this.isSidebarCollapsed = false;
    }

    this.isReportesDropdownOpen = !this.isReportesDropdownOpen;
    this.isMonitoreoDropdownOpen = false;
    this.isCargaDatosDropdownOpen = false;
    this.isMantenimientoDropdownOpen = false;
    this.isCampanasDropdownOpen = false;
    this.isBlacklistDropdownOpen = false;
    this.isCartasDropdownOpen = false;
  }

  toggleBlacklistDropdown(): void {
    // Auto-expand sidebar if collapsed
    if (this.isSidebarCollapsed) {
      this.isSidebarCollapsed = false;
    }

    this.isBlacklistDropdownOpen = !this.isBlacklistDropdownOpen;
    this.isMonitoreoDropdownOpen = false;
    this.isCargaDatosDropdownOpen = false;
    this.isMantenimientoDropdownOpen = false;
    this.isCampanasDropdownOpen = false;
    this.isReportesDropdownOpen = false;
    this.isCartasDropdownOpen = false;
  }

  toggleCartasDropdown(): void {
    // Auto-expand sidebar if collapsed
    if (this.isSidebarCollapsed) {
      this.isSidebarCollapsed = false;
    }

    this.isCartasDropdownOpen = !this.isCartasDropdownOpen;
    this.isMonitoreoDropdownOpen = false;
    this.isCargaDatosDropdownOpen = false;
    this.isMantenimientoDropdownOpen = false;
    this.isCampanasDropdownOpen = false;
    this.isReportesDropdownOpen = false;
    this.isBlacklistDropdownOpen = false;
  }

  closeDropdowns(): void {
    this.isMonitoreoDropdownOpen = false;
    this.isCargaDatosDropdownOpen = false;
    this.isMantenimientoDropdownOpen = false;
    this.isCampanasDropdownOpen = false;
    this.isReportesDropdownOpen = false;
    this.isBlacklistDropdownOpen = false;
    this.isCartasDropdownOpen = false;
  }

  isMonitoreoActive(): boolean {
    return this.router.url.includes('/admin/monitoring') ||
           this.router.url.includes('/admin/campaign-monitoring');
  }

  isCargaDatosActive(): boolean {
    return this.router.url.includes('/admin/data-load');
  }

  isMantenimientoActive(): boolean {
    return this.router.url.includes('/admin/maintenance');
  }

  isCampanasActive(): boolean {
    return this.router.url.includes('/admin/campaigns');
  }

  isReportesActive(): boolean {
    return this.router.url.includes('/reports');
  }

  isBlacklistActive(): boolean {
    return this.router.url.includes('/blacklist');
  }

  isCartasActive(): boolean {
    return this.router.url.includes('/agreements') ||
           this.router.url.includes('/cartas/no-adeudo') ||
           this.router.url.includes('/admin/cartas-cesion');
  }

  toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  isDarkMode(): boolean {
    return this.themeService.isDarkMode();
  }

  isAdminOrSupervisor(): boolean {
    const currentUser = this.authService.getCurrentUser();
    return currentUser?.role === 'ADMIN' || currentUser?.role === 'SUPERVISOR';
  }

  isAgent(): boolean {
    const currentUser = this.authService.getCurrentUser();
    const agentRoles = ['AGENT', 'ASESOR'];
    return currentUser?.role ? agentRoles.includes(currentUser.role) : false;
  }
}
