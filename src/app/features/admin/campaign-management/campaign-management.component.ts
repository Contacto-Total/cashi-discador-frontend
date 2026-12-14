import { Component, OnInit, OnDestroy, ViewEncapsulation, inject } from '@angular/core';
import { MenuPermissionService } from '../../../core/services/menu-permission.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { CampaignAdminService, Campaign, ImportStats } from '../../../core/services/campaign-admin.service';
import { TenantService } from '../../../maintenance/services/tenant.service';
import { PortfolioService } from '../../../maintenance/services/portfolio.service';
import { ControlIntensidadService } from '../../control-intensidad/control-intensidad.service';
import { CampaignContingenciaService } from '../campaign-contingencia/campaign-contingencia.service';
import { Tenant } from '../../../maintenance/models/tenant.model';
import { Portfolio, SubPortfolio } from '../../../maintenance/models/portfolio.model';
import { AppDatePipe, AppDateTimePipe, AppTimePipe } from '@/shared/pipes/format.pipes';
import { WebsocketService } from '../../../core/services/websocket.service';
import { Subscription, catchError, forkJoin, of } from 'rxjs';

const DUPLICATE_CAMPAIGN_STORAGE_KEY = 'campaign-duplicate-draft';

@Component({
  selector: 'app-campaign-management',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, LucideAngularModule, AppDatePipe, AppDateTimePipe, AppTimePipe],
  templateUrl: './campaign-management.component.html',
  styleUrls: ['./campaign-management.component.css'],
  encapsulation: ViewEncapsulation.None
})
export class CampaignManagementComponent implements OnInit, OnDestroy {
  campaigns: Campaign[] = [];
  loading: boolean = false;
  error: string | null = null;
  successMessage: string | null = null;
  /** Play sobre una campaña que ya completó sus vueltas: tiene su propio aviso, aparte de `error`. */
  avisoVueltas: string | null = null;

  showCreateModal: boolean = false;
  showImportModal: boolean = false;
  selectedCampaign: Campaign | null = null;
  importStats: ImportStats | null = null;

  newCampaign: Campaign = {
    name: '',
    description: '',
    status: 'DRAFT',
    dialMode: 'PROGRESSIVE',
    maxAttempts: 3,
    retryInterval: 0,
    intensidad: 50,
    tenantId: undefined,
    portfolioId: undefined,
    subPortfolioId: undefined
  };

  // Pagination
  pageSize: number = 10;
  currentPage: number = 1;

  // Datos para selectores en cascada
  tenants: Tenant[] = [];
  portfolios: Portfolio[] = [];
  subPortfolios: SubPortfolio[] = [];
  selectedTenantId: number = 0;
  selectedPortfolioId: number = 0;
  selectedSubPortfolioId: number = 0;
  private subPortfolioNames = new Map<number, string>();
  // Todos los inquilinos, incluso inactivos: hay subcarteras con el mismo nombre (p. ej. Castigo)
  // y en la tabla solo se distinguen por el inquilino.
  private tenantNames = new Map<number, string>();
  private campaignsWsSubscription?: Subscription;

  // REQ-022: subcarteras con intensidad automática; sus campañas muestran "Auto" en vez del número.
  private readonly controlIntensidad = inject(ControlIntensidadService);
  subcarterasAutomaticas: number[] = [];

  esAutomatica(subPortfolioId: number | null | undefined): boolean {
    return !!subPortfolioId && this.subcarterasAutomaticas.includes(subPortfolioId);
  }

  // REQ-038: el botón de contingencia solo sale si un ADMIN se la habilitó a este usuario.
  private readonly contingencia = inject(CampaignContingenciaService);
  private readonly menus = inject(MenuPermissionService);

  /** REQ-058: lo que el rol puede hacer en Gestión de Campañas (Configuración Menú › Acciones). */
  puede(accion: 'CREAR' | 'EDITAR' | 'ELIMINAR' | 'ACTIVAR'): boolean {
    return this.menus.puede('CAMP_GESTION', accion);
  }
  contingenciaHabilitada = false;

  constructor(
    private campaignService: CampaignAdminService,
    private tenantService: TenantService,
    private portfolioService: PortfolioService,
    private websocketService: WebsocketService,
    private router: Router
  ) {}

  ngOnInit(): void {
    // si no se puede consultar, la intensidad se muestra como siempre
    this.controlIntensidad.subcarterasAutomaticas().subscribe({
      next: ids => this.subcarterasAutomaticas = ids,
      error: () => this.subcarterasAutomaticas = []
    });
    this.contingencia.mio().subscribe({
      next: r => this.contingenciaHabilitada = r.habilitado,
      error: () => this.contingenciaHabilitada = false
    });
    this.loadCampaigns();
    this.loadTenants();
    this.escucharCambiosDeCampanas();
  }

  /**
   * El backend avisa por /topic/campaigns cuando una campaña cambia de estado; entre otros,
   * cuando el discador la cierra al terminar sus vueltas (acción COMPLETED). Se actualiza solo
   * esa fila: antes seguía en "Activa · Discando" hasta recargar la página.
   */
  private escucharCambiosDeCampanas(): void {
    this.campaignsWsSubscription = this.websocketService.subscribe('/topic/campaigns').subscribe({
      next: (evt) => {
        const data = evt?.data;
        if (evt?.campaignId == null || !data?.status) return;
        const campana = this.campaigns.find(c => Number(c.id) === Number(evt.campaignId));
        if (!campana) return;
        campana.status = data.status;
        if (data.estaDiscando !== undefined) {
          campana.estaDiscando = data.estaDiscando;
        }
      },
      error: (err) => console.error('Error en WebSocket de campañas:', err)
    });
  }

  loadTenants(): void {
    this.tenantService.getAllTenants().subscribe({
      next: (tenants) => {
        this.tenants = tenants.filter(t => t.isActive);
        this.tenantNames = new Map(tenants.map(t => [t.id, t.tenantName]));
      },
      error: (err) => console.error('Error loading tenants:', err)
    });
  }

  tenantNombre(campaign: Campaign): string {
    if (campaign.tenantId == null) return '-';
    return this.tenantNames.get(campaign.tenantId) || ('#' + campaign.tenantId);
  }

  onTenantChange(): void {
    this.selectedPortfolioId = 0;
    this.selectedSubPortfolioId = 0;
    this.portfolios = [];
    this.subPortfolios = [];

    if (this.selectedTenantId > 0) {
      this.portfolioService.getPortfoliosByTenant(this.selectedTenantId).subscribe({
        next: (portfolios) => {
          this.portfolios = portfolios.filter(p => p.isActive);
        },
        error: (err) => console.error('Error loading portfolios:', err)
      });
    }
  }

  onPortfolioChange(): void {
    this.selectedSubPortfolioId = 0;
    this.subPortfolios = [];

    if (this.selectedPortfolioId > 0) {
      this.portfolioService.getSubPortfoliosByPortfolio(this.selectedPortfolioId).subscribe({
        next: (subPortfolios) => {
          this.subPortfolios = subPortfolios.filter(sp => sp.isActive);
        },
        error: (err) => console.error('Error loading sub-portfolios:', err)
      });
    }
  }

  ngOnDestroy(): void {
    this.campaignsWsSubscription?.unsubscribe();
  }

  /**
   * Carga todas las campañas
   */
  loadCampaigns(goToLastPage: boolean = false): void {
    this.loading = true;
    this.error = null;

    this.campaignService.getAllCampaigns().subscribe({
      next: (campaigns) => {
        this.campaigns = campaigns;
        this.resolveCampaignScopeNames(this.campaigns);
        if (goToLastPage) {
          this.currentPage = this.totalPages || 1;
        } else if (this.currentPage > this.totalPages) {
          this.currentPage = this.totalPages || 1;
        }
        this.loading = false;
      },
      error: (err) => {
        console.error('Error loading campaigns:', err);
        this.error = 'Error al cargar las campañas';
        this.loading = false;
      }
    });
  }

  showDuplicatePreview(campaign: Campaign): void {
    if (!campaign.id) return;
    forkJoin({
      campaign: this.campaignService.getCampaignById(campaign.id),
      filters: this.campaignService.getCampaignFilters(campaign.id),
      orderFields: this.campaignService.getCampaignOrderFields(campaign.id),
      promiseFilter: this.campaignService.getCampaignPromiseFilter(campaign.id)
    }).subscribe({
      next: ({ campaign: source, filters, orderFields, promiseFilter }) => {
        const duplicate = {
          ...source,
          id: undefined,
          name: `${source.name} Copia`,
          status: 'DRAFT' as const,
          estaDiscando: false,
          createdAt: undefined,
          updatedAt: undefined,
          primeraActivacion: undefined,
          ultimaActivacion: undefined,
          ultimaDesactivacion: undefined,
          filters,
          orderFields,
          promiseFilter,
          creadaConExcel: campaign.origen === 'EXCEL'
        };
        sessionStorage.setItem(DUPLICATE_CAMPAIGN_STORAGE_KEY, JSON.stringify(duplicate));
        this.router.navigate(['/admin/campaigns/new']);
      },
      error: err => {
        console.error('Error cargando campaña para duplicar:', err);
        this.error = 'No se pudo cargar la configuración de la campaña';
      }
    });
  }

  /**
   * Carga estadísticas de importación para una campaña específica
   */
  loadImportStats(campaignId: number): void {
    this.campaignService.getImportStats(campaignId).subscribe({
      next: (stats) => {
        this.importStats = stats;
      },
      error: (err) => {
        console.error('Error loading import stats:', err);
      }
    });
  }

  /**
   * Abre el modal para crear campaña
   */
  openCreateModal(): void {
    this.newCampaign = {
      name: '',
      description: '',
      status: 'DRAFT',
      dialMode: 'PROGRESSIVE',
      maxAttempts: 3,
      retryInterval: 0,
      intensidad: 50
    };
    this.showCreateModal = true;
  }

  /**
   * Cierra el modal de crear
   */
  closeCreateModal(): void {
    this.showCreateModal = false;
  }

  /**
   * Crea una nueva campaña
   */
  createCampaign(): void {
    if (!this.newCampaign.name) {
      this.error = 'El nombre de la campaña es requerido';
      return;
    }

    if (!this.selectedSubPortfolioId || this.selectedSubPortfolioId === 0) {
      this.error = 'Debe seleccionar una subcartera';
      return;
    }

    // Asignar los IDs seleccionados
    this.newCampaign.tenantId = this.selectedTenantId;
    this.newCampaign.portfolioId = this.selectedPortfolioId;
    this.newCampaign.subPortfolioId = this.selectedSubPortfolioId;

    this.loading = true;
    this.error = null;

    this.campaignService.createCampaign(this.newCampaign).subscribe({
      next: (response) => {
        this.successMessage = 'Campaña creada exitosamente';
        this.showCreateModal = false;
        this.loadCampaigns(true);
        this.loading = false;

        setTimeout(() => {
          this.successMessage = null;
        }, 3000);
      },
      error: (err) => {
        console.error('Error creating campaign:', err);
        this.error = 'Error al crear la campaña';
        this.loading = false;
      }
    });
  }

  /**
   * Toggle unificado: activa+disca o pausa según estado actual
   */
  toggleCampaign(campaign: Campaign): void {
    if (!campaign.id) return;

    this.error = null;
    this.avisoVueltas = null;

    this.campaignService.toggleCampaign(campaign.id).subscribe({
      next: (updated) => {
        campaign.status = updated.status;
        campaign.estaDiscando = updated.estaDiscando;
        const action = updated.estaDiscando ? 'iniciada' : 'pausada';
        this.successMessage = `Campaña "${campaign.name}" ${action}`;
        this.refreshCampaignsSilently();

        setTimeout(() => {
          this.successMessage = null;
        }, 3000);
      },
      error: (err) => {
        console.error('Error toggling campaign:', err);
        const mensaje: string = err.error?.message || err.error?.error || 'Error al cambiar estado de la campaña';
        // Texto que arma CampaignService.asegurarContactosParaDiscar cuando no quedan intentos.
        if (mensaje.startsWith('La campaña ya completó')) {
          this.avisoVueltas = mensaje;
        } else {
          this.error = mensaje;
        }
      }
    });
  }

  /**
   * Abre modal de importación
   */
  openImportModal(campaign: Campaign): void {
    this.selectedCampaign = campaign;
    this.showImportModal = true;

    // Cargar stats de esta campaña específica
    if (campaign.id) {
      this.loadImportStats(campaign.id);
    }
  }

  /**
   * Cierra modal de importación
   */
  closeImportModal(): void {
    this.showImportModal = false;
    this.selectedCampaign = null;
  }

  /**
   * Importa contactos a la campaña (ya sin límite, importa todos)
   */
  importarContactos(): void {
    if (!this.selectedCampaign?.id) return;

    this.loading = true;
    this.error = null;

    this.campaignService.importarContactos(this.selectedCampaign.id).subscribe({
      next: (response) => {
        this.successMessage = `${response.contactosImportados} contactos importados`;
        this.showImportModal = false;
        this.loadCampaigns();
        this.loading = false;

        setTimeout(() => {
          this.successMessage = null;
        }, 3000);
      },
      error: (err) => {
        console.error('Error importing contacts:', err);
        this.error = 'Error al importar contactos';
        this.loading = false;
      }
    });
  }

  /**
   * Elimina una campaña
   */
  deleteCampaign(campaign: Campaign): void {
    if (!campaign.id) return;

    if (!confirm(`¿Estás seguro de eliminar la campaña "${campaign.name}"?`)) {
      return;
    }

    this.error = null;

    this.campaignService.deleteCampaign(campaign.id).subscribe({
      next: () => {
        this.campaigns = this.campaigns.filter(c => c.id !== campaign.id);
        this.successMessage = `Campaña "${campaign.name}" eliminada`;

        setTimeout(() => {
          this.successMessage = null;
        }, 3000);
      },
      error: (err) => {
        console.error('Error deleting campaign:', err);
        this.error = err.error?.error || 'Error al eliminar la campaña';
      }
    });
  }

  /**
   * Obtiene el color del estado
   */
  getStatusColor(status: string): string {
    return this.campaignService.getStatusColor(status);
  }

  /**
   * Obtiene el texto del estado
   */
  getStatusText(status: string): string {
    return this.campaignService.getStatusText(status);
  }

  /**
   * Verifica si se puede hacer toggle (siempre visible, campañas DELETED no llegan al frontend)
   */
  canToggle(campaign: Campaign): boolean {
    return true;
  }

  /**
   * Retorna la clase CSS del botón toggle según estado
   */
  getToggleButtonClass(campaign: Campaign): string {
    if (campaign.estaDiscando) return 'btn-action-small btn-pause';
    return 'btn-action-small btn-activate';
  }

  /**
   * Retorna el tooltip del botón toggle según estado
   */
  getToggleButtonTitle(campaign: Campaign): string {
    if (campaign.estaDiscando) return 'Pausar campaña';
    if (campaign.status === 'DRAFT') return 'Iniciar campaña';
    if (campaign.status === 'PAUSED') return 'Reanudar campaña';
    if (campaign.status === 'COMPLETED') return 'Reactivar campaña';
    return 'Iniciar discado';
  }

  /**
   * Retorna el ícono del botón toggle según estado
   */
  getToggleButtonIcon(campaign: Campaign): string {
    if (campaign.estaDiscando) return 'pause';
    return 'play';
  }

  /**
   * Navega al detalle de una campaña
   */
  /**
   * Recarga campañas en background sin mostrar spinner ni re-renderizar la lista
   */
  private refreshCampaignsSilently(): void {
    this.campaignService.getAllCampaigns().subscribe({
      next: (campaigns) => {
        this.campaigns = campaigns;
        this.resolveCampaignScopeNames(this.campaigns);
      },
      error: (err) => {
        console.error('Error refreshing campaigns:', err);
      }
    });
  }

  private resolveCampaignScopeNames(campaigns: Campaign[]): void {
    const portfolioIds = [...new Set(campaigns
      .filter(campaign => campaign.subPortfolioId != null && campaign.portfolioId != null && !this.subPortfolioNames.has(campaign.subPortfolioId))
      .map(campaign => campaign.portfolioId!))];

    if (portfolioIds.length === 0) {
      this.applyCampaignScopeNames(campaigns);
      return;
    }

    forkJoin(portfolioIds.map(id => this.campaignService.getSubPortfoliosForCampaigns(id).pipe(catchError(() => of([])))))
      .subscribe(groups => {
      groups.flat().forEach(subPortfolio => {
        this.subPortfolioNames.set(subPortfolio.id, subPortfolio.nombre);
      });
      this.applyCampaignScopeNames(campaigns);
      });
  }

  private applyCampaignScopeNames(campaigns: Campaign[]): void {
    campaigns.forEach(campaign => {
      campaign.subPortfolioName = campaign.subPortfolioId == null ? undefined : this.subPortfolioNames.get(campaign.subPortfolioId);
    });
    this.campaigns = [...this.campaigns];
  }

  viewCampaignDetail(campaign: Campaign): void {
    if (campaign.id) {
      this.router.navigate(['/admin/campaigns', campaign.id]);
    }
  }

  /**
   * Navega a la pantalla de monitoreo por campaña
   */
  trackByCampaignId(index: number, campaign: Campaign): number {
    return campaign.id || index;
  }

  navigateToMonitoring(): void {
    this.router.navigate(['/admin/campaign-monitoring']);
  }

  // Pagination
  get totalPages(): number {
    return Math.ceil(this.campaigns.length / this.pageSize);
  }

  get paginatedCampaigns(): Campaign[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return [...this.campaigns]
      .sort((a, b) => Number(b.status === 'ACTIVE' && b.estaDiscando) - Number(a.status === 'ACTIVE' && a.estaDiscando))
      .slice(start, start + this.pageSize);
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
    }
  }
}
