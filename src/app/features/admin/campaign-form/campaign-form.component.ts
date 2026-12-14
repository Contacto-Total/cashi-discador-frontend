import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { forkJoin, Observable, of, Subscription } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { CampaignAdminService, Campaign, CampaignPromiseFilter, FilterableField, CampaignFilterRange, CampaignOrderField, TipoContacto, TIPOS_CONTACTO, TIPOS_FILTRO_ESTADO, ImportPreview, GrupoAsesor, AsesorMiembro, RevisionExcelClientes } from '../../../core/services/campaign-admin.service';
import { TenantService } from '../../../maintenance/services/tenant.service';
import { PortfolioService } from '../../../maintenance/services/portfolio.service';
import { ControlIntensidadService } from '../../control-intensidad/control-intensidad.service';
import { Tenant } from '../../../maintenance/models/tenant.model';
import { Portfolio, SubPortfolio } from '../../../maintenance/models/portfolio.model';
import { environment } from '../../../../environments/environment';
import { ExcelClientes, leerExcelClientes } from './excel-clientes';
import { Workbook, Worksheet } from 'exceljs';
import { saveAs } from 'file-saver';
import flatpickr from 'flatpickr';
import { Spanish } from 'flatpickr/dist/l10n/es';
import 'flatpickr/dist/flatpickr.min.css';
import { FormControl } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatNativeDateModule } from '@angular/material/core';
import { MAT_DATE_FORMATS } from '@angular/material/core';
import { AppNumberPipe } from '@/shared/pipes/format.pipes';
import { NombrePropioPipe } from '@/shared/ui/nombre-propio.pipe';
import { DragDropModule, CdkDragDrop, moveItemInArray, transferArrayItem } from '@angular/cdk/drag-drop';

type OrderableCampaignField = Omit<CampaignOrderField, 'orderDirection'> & {
  orderDirection: 'NA' | 'ASC' | 'DESC';
};

export const MY_DATE_FORMATS = {
  parse: {
    dateInput: 'DD/MM/YYYY',  // cómo se interpreta al escribir
  },
  display: {
    dateInput: 'DD/MM/YYYY',  // cómo se muestra en el input
    monthYearLabel: 'MMM YYYY',
    dateA11yLabel: 'DD/MM/YYYY',
    monthYearA11yLabel: 'MMMM YYYY',
  },
};

const DUPLICATE_CAMPAIGN_STORAGE_KEY = 'campaign-duplicate-draft';

@Component({
  selector: 'app-campaign-form',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, NombrePropioPipe,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatNativeDateModule,
    AppNumberPipe,
    DragDropModule
  ],
  templateUrl: './campaign-form.component.html',
  styleUrls: ['./campaign-form.component.css'],
  providers: [
    { provide: MAT_DATE_FORMATS, useValue: MY_DATE_FORMATS }  // <-- aquí se aplica
  ]
})



export class CampaignFormComponent implements OnInit {
  startDate: Date | null = null;
  endDate: Date | null = null;

  // FLAG PARA LA CAMPAÑA EN MODO DRAFT (guardada pero sin importar contactos ni exportar Excel)
  draftCampaignId: number | null = null;

  campaign: Campaign = {
    name: '',
    description: '',
    status: 'DRAFT',
    dialMode: 'PROGRESSIVE',
    maxAttempts: 3,
    retryInterval: 0,
    intensidad: 50,
    tenantId: undefined,
    portfolioId: undefined,
    subPortfolioId: undefined,
    tipoFiltroEstado: 'ULTIMO_ESTADO',
    ordenarPorCampo: undefined,
    ordenarDireccion: 'DESC'
  };

  isEditMode: boolean = false;
  showReadOnlyConfiguration = false;
  loading: boolean = false;
  error: string | null = null;
  campaignId: number | null = null;
  invalidSections = { basic: false, assignment: false };
  resolvedSections = { basic: false, assignment: false };

  // Datos para selectores en cascada
  tenants: Tenant[] = [];
  portfolios: Portfolio[] = [];
  subPortfolios: SubPortfolio[] = [];
  selectedTenantId: number = 0;
  selectedPortfolioId: number = 0;
  selectedSubPortfolioId: number = 0;

  // Strings para los campos de fecha (datetime-local requiere formato específico)
  startDateString: string = '';
  endDateString: string = '';

  // Filtros de rango
  filterableFields: FilterableField[] = [];
  campaignFilters: CampaignFilterRange[] = [];
  private campaignFiltersLoaded = false;
  readonly campaignOrderFields = signal<CampaignOrderField[]>([]);
  private readonly orderableFilterFields = signal<Omit<OrderableCampaignField, 'orderDirection' | 'orderPriority'>[]>([]);
  readonly inactiveOrderFields = computed(() => {
    const configured = this.campaignOrderFields();
    return this.orderableFilterFields().filter(field =>
      !configured.some(order => order.fieldCode === field.fieldCode));
  });
  selectedFieldId: number = 0;
  newFilterMinValue: number | null = null;
  newFilterMaxValue: number | null = null;

  // Filtros TEXTO
  newFilterSelectedValues: string[] = [];
  distinctValuesForField: string[] = [];
  loadingDistinctValues: boolean = false;
  /** Valores guardados del filtro en edición: se marcan cuando llegan los valores del campo. */
  private valoresPorMarcar: string | null = null;

  // Filtros PERIODO (campos YYYYMM, ej: 202504) → selección por AÑO
  availableYears: string[] = [];
  newFilterSelectedYears: string[] = [];

  // Filtros FECHA
  newFilterMinDate: string = '';
  newFilterMaxDate: string = '';
  availableDueDates: string[] = [];
  newFilterSelectedDueDates: string[] = [];

  // Tipos de contacto y filtro de estado
  tiposContacto = TIPOS_CONTACTO;
  tiposFiltroEstado = TIPOS_FILTRO_ESTADO;
  selectedTipoContacto: TipoContacto | null = null;

  // Filtro tipo de teléfono
  tiposTelefono = [
    { codigo: 'CELULAR', nombre: 'Num. Celulares', descripcion: '9 dígitos, empieza con 9' },
    { codigo: 'FIJO', nombre: 'Tlf. Fijos', descripcion: '7 dígitos' }
  ];
  selectedTiposTelefono: string[] = [];
  maxTelefonosPorCliente: number = 1;
  filtroProductos: '' | 'UNO' | 'VARIOS' = '';
  readonly opcionesProductos = [
    { valor: '' as const, texto: 'Todos' },
    { valor: 'UNO' as const, texto: 'Con un producto' },
    { valor: 'VARIOS' as const, texto: 'Con varios productos' }
  ];

  // Seguimiento de promesas.
  seguimientoPromesaVigente = false;
  proximaCuotaDesde = new Date().toISOString().slice(0, 10);
  proximaCuotaHasta = '';
  promesaMontoMinimo: number | null = null;
  promesaMontoMaximo: number | null = null;
  seguimientoPromesaVencida = false;
  inicioMesActual = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`;
  promesaVencidaDesde = this.inicioMesActual;
  fechaHoy = new Date().toISOString().slice(0, 10);
  promesaVencidaHasta = this.fechaHoy;
  promesaVencidaMontoMinimo: number | null = null;
  promesaVencidaMontoMaximo: number | null = null;
  nivelMontoPromesa: 'CUOTA' | 'PROMESA' = 'CUOTA';

  // Rango de antigüedad (filtro categórico) - rangos fijos basados en dias_mora
  rangosAntiguedad: string[] = ['3 años a menos', '3 a 5 años', '5 años a más'];
  selectedRangosAntiguedad: string[] = [];
  /** El filtro solo aplica si la subcartera tiene enlazados los días de mora: la rutina de campañas los lee de esa columna. */
  tieneDiasMora = false;
  /** La subcartera trae una fila por deuda (tiene enlazado «Identificador de deuda»): ofrece «Productos por cliente» */
  tieneVariasDeudas = false;

  // Grupo dirigido de la campaña. null = todos los asesores de la subcartera.
  grupos: GrupoAsesor[] = [];
  selectedGrupoId: number | null = null;
  loadingGrupos = false;

  // Gestión de grupos (modal)
  showGruposModal = false;
  asesoresSubcartera: AsesorMiembro[] = [];
  loadingAsesoresGrupo = false;
  grupoFormId: number | null = null;   // null = creando, != null = editando
  grupoFormNombre = '';
  grupoFormAsesores: number[] = [];    // ids seleccionados (fuente de verdad que se persiste)
  savingGrupo = false;
  grupoError: string | null = null;
  // Listas para drag & drop (misma data; grupoFormAsesores se deriva de dndSeleccionados)
  dndDisponibles: AsesorMiembro[] = [];
  dndSeleccionados: AsesorMiembro[] = [];

  // REQ-038: Excel de clientes. Con un Excel la campaña sale solo con esos clientes y sin filtros por rango.
  excelClientes: ExcelClientes | null = null;
  excelRevision: RevisionExcelClientes | null = null;
  excelLeyendo = false;
  excelError: string | null = null;
  verNoEncontrados = false;
  /** Se duplicó una campaña hecha con Excel: hay que subir uno o decidir seguir sin él. */
  excelPendiente = false;
  private revisionEnCurso?: Subscription;
  private rangosSinExcel: { filtros: CampaignFilterRange[]; orden: CampaignOrderField[] } | null = null;

  // Modal de preview/confirmación
  showPreviewModal: boolean = false;
  previewLoading: boolean = false;
  previewData: ImportPreview | null = null;
  previewError: string | null = null;

  // REQ-022: subcarteras con intensidad automática; ahí el sistema calcula la intensidad y el campo no se edita.
  private readonly controlIntensidad = inject(ControlIntensidadService);
  subcarterasAutomaticas: number[] = [];

  get intensidadAutomatica(): boolean {
    return this.selectedSubPortfolioId > 0 && this.subcarterasAutomaticas.includes(this.selectedSubPortfolioId);
  }

  constructor(
    private campaignService: CampaignAdminService,
    private tenantService: TenantService,
    private portfolioService: PortfolioService,
    private router: Router,
    private route: ActivatedRoute,
    private http: HttpClient
  ) {}

  ngOnInit(): void {
  this.loadTenants();
    // si no se puede consultar, el campo de intensidad queda como siempre
    this.controlIntensidad.subcarterasAutomaticas().subscribe({
      next: ids => this.subcarterasAutomaticas = ids,
      error: () => this.subcarterasAutomaticas = []
    });

    // Default en alta: fecha/hora actual en los inputs datetime-local (los que onSubmit consume)
    const ahora = this.toDateTimeLocal(new Date().toISOString());
    this.startDateString = ahora;
    this.endDateString = ahora;

   this.route.params.subscribe(params => {
     if (params['id']) {
       this.isEditMode = true;
       this.campaignId = +params['id'];
       this.loadCampaign(this.campaignId);
     } else {
       this.loadDuplicateDraft();
     }
   });
  }

  private loadDuplicateDraft(): void {
    const rawDraft = sessionStorage.getItem(DUPLICATE_CAMPAIGN_STORAGE_KEY);
    if (!rawDraft) return;
    sessionStorage.removeItem(DUPLICATE_CAMPAIGN_STORAGE_KEY);

    try {
      const draft = JSON.parse(rawDraft);
      this.excelPendiente = !!draft.creadaConExcel;
      delete draft.creadaConExcel;
      this.campaign = { ...draft, id: undefined, status: 'DRAFT', estaDiscando: false };
      this.campaignFilters = draft.filters || [];
      this.campaignOrderFields.set(draft.orderFields || []);
      this.syncOrderableFilterFields();
      this.maxTelefonosPorCliente = this.campaign.maxTelefonosPorCliente ?? 1;
      this.filtroProductos = this.campaign.filtroProductos ?? '';
      this.startDateString = this.campaign.startDate ? this.toDateTimeLocal(this.campaign.startDate) : this.startDateString;
      this.endDateString = this.campaign.endDate ? this.toDateTimeLocal(this.campaign.endDate) : this.endDateString;
      this.selectedRangosAntiguedad = this.campaign.filtroRangoAntiguedad?.split(',').map(value => value.trim()) || [];
      this.selectedTiposTelefono = this.campaign.filtroTipoTelefono?.split(',').map(value => value.trim()) || [];

      const promise = draft.promiseFilter as CampaignPromiseFilter | null;
      if (promise) {
        this.nivelMontoPromesa = promise.nivelMonto;
        if (promise.tipo === 'VIGENTE') {
          this.seguimientoPromesaVigente = true;
          this.proximaCuotaDesde = promise.fechaDesde || this.fechaHoy;
          this.proximaCuotaHasta = promise.fechaHasta || '';
          this.promesaMontoMinimo = promise.montoDesde ?? null;
          this.promesaMontoMaximo = promise.montoHasta ?? null;
        } else {
          this.seguimientoPromesaVencida = true;
          this.promesaVencidaDesde = promise.fechaDesde || this.inicioMesActual;
          this.promesaVencidaHasta = promise.fechaHasta || this.fechaHoy;
          this.promesaVencidaMontoMinimo = promise.montoDesde ?? null;
          this.promesaVencidaMontoMaximo = promise.montoHasta ?? null;
        }
      }

      if (this.campaign.tenantId && this.campaign.portfolioId && this.campaign.subPortfolioId) {
        forkJoin({
          portfolios: this.portfolioService.getPortfoliosByTenant(this.campaign.tenantId),
          subPortfolios: this.portfolioService.getSubPortfoliosByPortfolio(this.campaign.portfolioId)
        }).subscribe(({ portfolios, subPortfolios }) => {
          this.portfolios = portfolios;
          this.subPortfolios = subPortfolios;
          this.selectedTenantId = this.campaign.tenantId || 0;
          this.selectedPortfolioId = this.campaign.portfolioId || 0;
          this.selectedSubPortfolioId = this.campaign.subPortfolioId || 0;
          this.loadFilterableFields(this.selectedSubPortfolioId);
          this.loadGrupos(this.selectedSubPortfolioId, this.campaign.idGrupoAsesores ?? undefined);
        });
      }
    } catch (error) {
      console.error('No se pudo restaurar el borrador duplicado:', error);
    }
  }

  loadTenants(): void {
    this.tenantService.getAllTenants().subscribe({
      next: (tenants) => {
        this.tenants = tenants;
      },
      error: (err) => console.error('Error loading tenants:', err)
    });
  }

  async onExcelSeleccionado(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    this.excelLeyendo = true;
    this.excelError = null;
    try {
      const excel = await leerExcelClientes(archivo);
      this.excelClientes = excel;
      this.excelPendiente = false;
      if (!this.rangosSinExcel) {
        this.rangosSinExcel = { filtros: this.campaignFilters, orden: this.campaignOrderFields() };
      }
      this.ponerRangos([], []);
      this.revisarExcel();
    } catch (err) {
      this.excelError = err instanceof Error ? err.message : 'No se pudo leer el archivo';
      this.excelLeyendo = false;
    }
  }

  /** Vuelve a la campaña de siempre, con los filtros por rango que había antes de subir el Excel. */
  quitarExcel(): void {
    this.olvidarRevisionExcel();
    this.excelClientes = null;
    this.excelPendiente = false;
    if (this.rangosSinExcel) {
      this.ponerRangos(this.rangosSinExcel.filtros, this.rangosSinExcel.orden);
      this.rangosSinExcel = null;
    }
  }

  get filasOcultasExcel(): number {
    if (!this.excelClientes || !this.excelRevision) return 0;
    return this.excelRevision.columna === 'CJ' ? this.excelClientes.ocultasCj : this.excelClientes.ocultasDni;
  }

  private ponerRangos(filtros: CampaignFilterRange[], orden: CampaignOrderField[]): void {
    this.campaignFilters = filtros;
    this.campaignOrderFields.set(orden);
    this.syncOrderableFilterFields();
  }

  private olvidarRevisionExcel(): void {
    this.revisionEnCurso?.unsubscribe();
    this.excelRevision = null;
    this.excelError = null;
    this.excelLeyendo = false;
    this.verNoEncontrados = false;
  }

  /** Cruza el Excel con la subcartera elegida; se repite si cambian la subcartera. */
  private revisarExcel(): void {
    this.olvidarRevisionExcel();
    if (!this.excelClientes || !(this.selectedSubPortfolioId > 0)) return;
    this.excelLeyendo = true;
    this.revisionEnCurso = this.campaignService.revisarClientesExcel(
      this.selectedTenantId, this.selectedPortfolioId, this.selectedSubPortfolioId, this.excelClientes
    ).subscribe({
      next: revision => {
        this.excelRevision = revision;
        this.excelLeyendo = false;
        if (revision.encontrados === 0) {
          this.excelError = `Ningún ${revision.columna} del Excel está en la subcartera elegida.`;
        }
      },
      error: err => {
        console.error('Error revisando el Excel de clientes:', err);
        this.excelError = err?.error?.message || 'No se pudo revisar el Excel. Vuelve a subirlo.';
        this.excelLeyendo = false;
      }
    });
  }

  onTenantChange(): void {
    this.olvidarRevisionExcel();
    this.selectedPortfolioId = 0;
    this.selectedSubPortfolioId = 0;
    this.portfolios = [];
    this.subPortfolios = [];

    if (this.selectedTenantId > 0) {
      this.portfolioService.getPortfoliosByTenant(this.selectedTenantId).subscribe({
        next: (portfolios) => {
          this.portfolios = portfolios;
        },
        error: (err) => console.error('Error loading portfolios:', err)
      });
    }
  }

  onPortfolioChange(): void {
    this.olvidarRevisionExcel();
    this.selectedSubPortfolioId = 0;
    this.subPortfolios = [];
    this.filterableFields = [];

    if (this.selectedPortfolioId > 0) {
      this.portfolioService.getSubPortfoliosByPortfolio(this.selectedPortfolioId).subscribe({
        next: (subPortfolios) => {
          this.subPortfolios = subPortfolios;
        },
        error: (err) => console.error('Error loading sub-portfolios:', err)
      });
    }
  }

  onSubPortfolioChange(): void {
    this.filterableFields = [];
    this.selectedRangosAntiguedad = [];
    this.tieneDiasMora = false;
    this.tieneVariasDeudas = false;
    this.filtroProductos = '';
    this.grupos = [];
    this.selectedGrupoId = null;
    this.revisarExcel();
    if (this.selectedSubPortfolioId > 0) {
      this.loadFilterableFields(this.selectedSubPortfolioId);
      this.loadGrupos(this.selectedSubPortfolioId);
    }
  }

  /** Grupo actualmente seleccionado (para mostrar sus miembros). */
  get selectedGrupo(): GrupoAsesor | undefined {
    return this.selectedGrupoId != null
      ? this.grupos.find(g => g.id === this.selectedGrupoId)
      : undefined;
  }

  // ===== Gestión de grupos (crear/editar/eliminar) =====

  /** Solo los grupos especiales (el default no se gestiona). */
  get gruposEspeciales(): GrupoAsesor[] {
    return this.grupos.filter(g => !g.esDefault);
  }

  abrirGestionGrupos(): void {
    if (!this.selectedSubPortfolioId || this.selectedSubPortfolioId <= 0) {
      return;
    }
    this.resetGrupoForm();
    this.loadingAsesoresGrupo = true;
    this.campaignService.getAsesoresSubcartera(this.selectedSubPortfolioId).subscribe({
      next: (asesores) => { this.asesoresSubcartera = asesores; this.prepararDnd(); this.loadingAsesoresGrupo = false; },
      error: () => { this.asesoresSubcartera = []; this.prepararDnd(); this.loadingAsesoresGrupo = false; }
    });
    this.showGruposModal = true;
  }

  /** Reparte los asesores de la subcartera en "disponibles" vs "en el grupo" según grupoFormAsesores. */
  prepararDnd(): void {
    const sel = new Set(this.grupoFormAsesores);
    this.dndSeleccionados = this.asesoresSubcartera.filter(a => sel.has(a.idUsuario));
    this.dndDisponibles = this.asesoresSubcartera.filter(a => !sel.has(a.idUsuario));
  }

  /** Drop entre listas (o reordenar dentro de una). Sincroniza grupoFormAsesores. */
  onDropAsesor(event: CdkDragDrop<AsesorMiembro[]>): void {
    if (event.previousContainer === event.container) {
      moveItemInArray(event.container.data, event.previousIndex, event.currentIndex);
    } else {
      transferArrayItem(event.previousContainer.data, event.container.data, event.previousIndex, event.currentIndex);
    }
    this.grupoFormAsesores = this.dndSeleccionados.map(a => a.idUsuario);
  }

  cerrarGestionGrupos(): void {
    this.showGruposModal = false;
    // refrescar el dropdown conservando la selección actual
    if (this.selectedSubPortfolioId > 0) {
      this.loadGrupos(this.selectedSubPortfolioId, this.selectedGrupoId ?? undefined);
    }
  }

  resetGrupoForm(): void {
    this.grupoFormId = null;
    this.grupoFormNombre = '';
    this.grupoFormAsesores = [];
    this.grupoError = null;
    this.prepararDnd();
  }

  editarGrupo(g: GrupoAsesor): void {
    this.grupoFormId = g.id;
    this.grupoFormNombre = g.nombre;
    this.grupoFormAsesores = (g.miembros || []).map(m => m.idUsuario);
    this.grupoError = null;
    this.prepararDnd();
  }

  toggleGrupoAsesor(idUsuario: number): void {
    const i = this.grupoFormAsesores.indexOf(idUsuario);
    if (i >= 0) { this.grupoFormAsesores.splice(i, 1); }
    else { this.grupoFormAsesores.push(idUsuario); }
  }

  isGrupoAsesorSel(idUsuario: number): boolean {
    return this.grupoFormAsesores.includes(idUsuario);
  }

  private recargarGrupos(): void {
    if (this.selectedSubPortfolioId > 0) {
      this.campaignService.getGruposBySubcartera(this.selectedSubPortfolioId)
        .subscribe(gs => this.grupos = gs);
    }
  }

  guardarGrupo(): void {
    const nombre = (this.grupoFormNombre || '').trim();
    if (!nombre) { this.grupoError = 'El nombre del grupo es obligatorio'; return; }
    if (this.grupoFormAsesores.length === 0) { this.grupoError = 'Seleccione al menos un asesor'; return; }

    this.savingGrupo = true;
    this.grupoError = null;
    const onOk = () => { this.savingGrupo = false; this.resetGrupoForm(); this.recargarGrupos(); };
    const onErr = (err: any) => {
      this.savingGrupo = false;
      this.grupoError = err?.error?.message || 'No se pudo guardar el grupo';
    };

    if (this.grupoFormId) {
      this.campaignService.actualizarGrupo(this.grupoFormId, { nombre, idsUsuarios: this.grupoFormAsesores })
        .subscribe({ next: onOk, error: onErr });
    } else {
      this.campaignService.crearGrupo({ nombre, idSubcartera: this.selectedSubPortfolioId, idsUsuarios: this.grupoFormAsesores })
        .subscribe({ next: onOk, error: onErr });
    }
  }

  eliminarGrupoUI(g: GrupoAsesor): void {
    if (!window.confirm(`¿Eliminar el grupo "${g.nombre}"?`)) { return; }
    this.campaignService.eliminarGrupo(g.id).subscribe({
      next: () => {
        if (this.grupoFormId === g.id) { this.resetGrupoForm(); }
        if (this.selectedGrupoId === g.id) {
          const def = this.grupos.find(x => x.esDefault);
          this.selectedGrupoId = def ? def.id : null;
        }
        this.recargarGrupos();
      },
      error: (err) => { this.grupoError = err?.error?.message || 'No se pudo eliminar el grupo'; }
    });
  }

  /**
   * Carga los grupos de la subcartera (default + especiales) y preselecciona:
   * - en edición: el grupo de la campaña (preferId);
   * - en creación (preferId no provisto): el grupo por defecto.
   */
  loadGrupos(subcarteraId: number, preferId?: number | null): void {
    this.loadingGrupos = true;
    this.campaignService.getGruposBySubcartera(subcarteraId).subscribe({
      next: (grupos) => {
        this.grupos = grupos;
        const def = grupos.find(g => g.esDefault);
        this.selectedGrupoId = (preferId != null)
          ? preferId
          : (def ? def.id : null);
        this.loadingGrupos = false;
      },
      error: (err) => {
        console.error('Error cargando grupos de subcartera:', err);
        this.grupos = [];
        this.loadingGrupos = false;
      }
    });
  }

  toggleRangoAntiguedad(valor: string): void {
    const index = this.selectedRangosAntiguedad.indexOf(valor);
    if (index >= 0) {
      this.selectedRangosAntiguedad.splice(index, 1);
    } else {
      this.selectedRangosAntiguedad.push(valor);
    }
  }

  isRangoSelected(valor: string): boolean {
    return this.selectedRangosAntiguedad.includes(valor);
  }

  toggleTipoTelefono(codigo: string): void {
    const index = this.selectedTiposTelefono.indexOf(codigo);
    if (index >= 0) {
      this.selectedTiposTelefono.splice(index, 1);
    } else {
      this.selectedTiposTelefono.push(codigo);
    }
  }

  isTipoTelefonoSelected(codigo: string): boolean {
    return this.selectedTiposTelefono.includes(codigo);
  }

  setPromiseFilter(tipo: 'VIGENTE' | 'VENCIDA_MES', activo: boolean): void {
    if (tipo === 'VIGENTE') {
      this.seguimientoPromesaVigente = activo;
      if (activo) this.seguimientoPromesaVencida = false;
    } else {
      this.seguimientoPromesaVencida = activo;
      if (activo) this.seguimientoPromesaVigente = false;
    }
  }

  private buildPromiseFilter(): CampaignPromiseFilter | null {
    if (this.seguimientoPromesaVigente) {
      return {
        tipo: 'VIGENTE',
        nivelMonto: this.nivelMontoPromesa,
        fechaDesde: this.proximaCuotaDesde || undefined,
        fechaHasta: this.proximaCuotaHasta || undefined,
        montoDesde: this.promesaMontoMinimo ?? undefined,
        montoHasta: this.promesaMontoMaximo ?? undefined
      };
    }
    if (this.seguimientoPromesaVencida) {
      return {
        tipo: 'VENCIDA_MES',
        nivelMonto: this.nivelMontoPromesa,
        fechaDesde: this.promesaVencidaDesde,
        fechaHasta: this.promesaVencidaHasta,
        montoDesde: this.promesaVencidaMontoMinimo ?? undefined,
        montoHasta: this.promesaVencidaMontoMaximo ?? undefined
      };
    }
    return null;
  }

  private loadPromiseFilter(campaignId: number): void {
    this.campaignService.getCampaignPromiseFilter(campaignId).subscribe({
      next: (filter) => {
        if (!filter) return;
        this.nivelMontoPromesa = filter.nivelMonto;
        if (filter.tipo === 'VIGENTE') {
          this.seguimientoPromesaVigente = true;
          this.proximaCuotaDesde = filter.fechaDesde || this.fechaHoy;
          this.proximaCuotaHasta = filter.fechaHasta || '';
          this.promesaMontoMinimo = filter.montoDesde ?? null;
          this.promesaMontoMaximo = filter.montoHasta ?? null;
        } else {
          this.seguimientoPromesaVencida = true;
          this.promesaVencidaDesde = filter.fechaDesde || this.inicioMesActual;
          this.promesaVencidaHasta = filter.fechaHasta || this.fechaHoy;
          this.promesaVencidaMontoMinimo = filter.montoDesde ?? null;
          this.promesaVencidaMontoMaximo = filter.montoHasta ?? null;
        }
      },
      error: (err) => console.error('Error cargando filtro de promesa:', err)
    });
  }

  loadFilterableFields(subcarteraId: number): void {
    this.campaignService.getFilterableFieldsBySubcartera(subcarteraId).subscribe({
      next: (fields) => {
        this.filterableFields = fields;
        this.tieneDiasMora = fields.some(f => f.fieldCode?.toLowerCase() === 'dias_mora');
        if (!this.tieneDiasMora) {
          this.selectedRangosAntiguedad = [];
        }
        this.tieneVariasDeudas = fields.some(f => f.fieldCode?.toLowerCase() === 'identificador_de_deuda');
        if (!this.tieneVariasDeudas) {
          this.filtroProductos = '';
        }
        console.log('Campos filtrables cargados:', fields);
      },
      error: (err) => console.error('Error loading filterable fields:', err)
    });
  }

  getSelectedFieldDataType(): string {
    if (this.selectedFieldId === 0) return '';
    const field = this.filterableFields.find(f => f.id === this.selectedFieldId);
    // Campos PERIODO (YYYYMM) se marcan con formato='PERIODO' en definiciones_campos.
    // Se filtran por AÑO aunque el dato sea NUMERICO.
    if ((field?.format || '').toUpperCase() === 'PERIODO') return 'PERIODO';
    const dt = field?.dataType || 'NUMERICO';
    // BOOLEAN/BIT se maneja igual que TEXTO (selección de valores distintos)
    return dt === 'BOOLEAN' ? 'TEXTO' : dt;
  }

  isDueDateField(): boolean {
    const field = this.filterableFields.find(f => f.id === this.selectedFieldId);
    return field?.fieldCode.toLowerCase() === 'fecha_vencimiento';
  }

  onFieldChange(): void {
    const dataType = this.getSelectedFieldDataType();
    // Reset all type-specific inputs
    this.valoresPorMarcar = null;
    this.newFilterMinValue = null;
    this.newFilterMaxValue = null;
    this.newFilterSelectedValues = [];
    this.distinctValuesForField = [];
    this.newFilterMinDate = '';
    this.newFilterMaxDate = '';
    this.availableDueDates = [];
    this.newFilterSelectedDueDates = [];
    this.availableYears = [];
    this.newFilterSelectedYears = [];

    if (dataType === 'TEXTO' && this.selectedTenantId && this.selectedPortfolioId && this.selectedSubPortfolioId) {
      const field = this.filterableFields.find(f => f.id === this.selectedFieldId);
      if (field) {
        this.loadingDistinctValues = true;
        this.campaignService.getDistinctValues(
          this.selectedTenantId, this.selectedPortfolioId, this.selectedSubPortfolioId, field.fieldCode
        ).subscribe({
          next: (values) => {
            this.distinctValuesForField = values;
            // Los valores se guardan unidos por coma y un valor puede traer comas propias
            // («1.[0 - 2,999.99]»): se marca cada valor del campo que aparece completo en lo guardado.
            if (this.valoresPorMarcar !== null && values.length) {
              const guardados = `,${this.valoresPorMarcar},`;
              this.newFilterSelectedValues = values.filter(v => guardados.includes(`,${v},`));
            }
            this.valoresPorMarcar = null;
            this.loadingDistinctValues = false;
          },
          error: (err) => {
            console.error('Error loading distinct values:', err);
            this.loadingDistinctValues = false;
          }
        });
      }
    }

    if (this.isDueDateField() && this.selectedTenantId && this.selectedPortfolioId && this.selectedSubPortfolioId) {
      const field = this.filterableFields.find(f => f.id === this.selectedFieldId);
      if (field) {
        this.loadingDistinctValues = true;
        this.campaignService.getDistinctValues(
          this.selectedTenantId, this.selectedPortfolioId, this.selectedSubPortfolioId, field.fieldCode
        ).subscribe({
          next: (values) => {
            this.availableDueDates = values;
            this.loadingDistinctValues = false;
          },
          error: (err) => {
            console.error('Error loading due dates:', err);
            this.loadingDistinctValues = false;
          }
        });
      }
    }

    // PERIODO: traemos los valores crudos (YYYYMM) y derivamos los AÑOS únicos en el cliente
    if (dataType === 'PERIODO' && this.selectedTenantId && this.selectedPortfolioId && this.selectedSubPortfolioId) {
      const field = this.filterableFields.find(f => f.id === this.selectedFieldId);
      if (field) {
        this.loadingDistinctValues = true;
        this.campaignService.getDistinctValues(
          this.selectedTenantId, this.selectedPortfolioId, this.selectedSubPortfolioId, field.fieldCode
        ).subscribe({
          next: (values) => {
            const years = new Set<string>();
            values.forEach(v => {
              const n = Number(v);                 // "202504" o "202504.00" → 202504
              if (!isNaN(n) && n >= 100000) {       // un periodo YYYYMM tiene 6 dígitos
                years.add(String(Math.floor(n / 100)));
              }
            });
            this.availableYears = Array.from(years).sort().reverse(); // años descendentes
            this.loadingDistinctValues = false;
          },
          error: (err) => {
            console.error('Error loading periodo values:', err);
            this.loadingDistinctValues = false;
          }
        });
      }
    }
  }

  toggleYear(year: string): void {
    const idx = this.newFilterSelectedYears.indexOf(year);
    if (idx >= 0) {
      this.newFilterSelectedYears.splice(idx, 1);
    } else {
      this.newFilterSelectedYears.push(year);
    }
  }

  isYearSelected(year: string): boolean {
    return this.newFilterSelectedYears.includes(year);
  }

  toggleDistinctValue(value: string): void {
    const idx = this.newFilterSelectedValues.indexOf(value);
    if (idx >= 0) {
      this.newFilterSelectedValues.splice(idx, 1);
    } else {
      this.newFilterSelectedValues.push(value);
    }
  }

  isDistinctValueSelected(value: string): boolean {
    return this.newFilterSelectedValues.includes(value);
  }

  toggleDueDate(value: string): void {
    const idx = this.newFilterSelectedDueDates.indexOf(value);
    if (idx >= 0) this.newFilterSelectedDueDates.splice(idx, 1);
    else this.newFilterSelectedDueDates.push(value);
  }

  isDueDateSelected(value: string): boolean {
    return this.newFilterSelectedDueDates.includes(value);
  }

  loadCampaignFilters(campaignId: number): void {
    this.campaignService.getCampaignFilters(campaignId).subscribe({
      next: (filters) => {
        this.campaignFilters = filters;
        this.campaignFiltersLoaded = true;
        this.pruneInactiveOrderFields();
        this.syncOrderableFilterFields();
        console.log('Filtros de campaña cargados:', filters);
      },
      error: (err) => console.error('Error loading campaign filters:', err)
    });
  }

  addFilter(): void {
    const tieneCampo = this.selectedFieldId !== 0;
    const tieneTipoContacto = this.selectedTipoContacto !== null;
    const dataType = this.getSelectedFieldDataType();

    if (!tieneTipoContacto && !tieneCampo) {
      this.error = 'Seleccione un tipo de contacto o un campo para filtrar';
      return;
    }

    // Validar según tipo de dato
    if (tieneCampo) {
      if (dataType === 'NUMERICO' && this.newFilterMinValue === null && this.newFilterMaxValue === null) {
        this.error = 'Ingrese al menos un valor (mínimo o máximo)';
        return;
      }
      if (dataType === 'TEXTO' && this.newFilterSelectedValues.length === 0) {
        this.error = 'Seleccione al menos un valor';
        return;
      }
      if (this.isDueDateField() && this.newFilterSelectedDueDates.length === 0) {
        this.error = 'Seleccione al menos una fecha de vencimiento';
        return;
      }
      if (dataType === 'FECHA' && !this.isDueDateField() && !this.newFilterMinDate && !this.newFilterMaxDate) {
        this.error = 'Ingrese al menos una fecha (desde o hasta)';
        return;
      }
      if (dataType === 'PERIODO' && this.newFilterSelectedYears.length === 0) {
        this.error = 'Seleccione al menos un año';
        return;
      }
    }

    // PERIODO: cada año seleccionado se convierte en un rango NUMERICO [YYYY01, YYYY12].
    // El backend ya soporta NUMERICO (BETWEEN) y une varios rangos del mismo campo con OR,
    // así que años no contiguos (ej. 2023 y 2025) también funcionan. Sin cambios en backend.
    if (tieneCampo && dataType === 'PERIODO') {
      const selectedField = this.filterableFields.find(f => f.id === this.selectedFieldId);
      if (selectedField) {
        for (const y of this.newFilterSelectedYears) {
          const yr = Number(y);
          this.campaignFilters.push({
            fieldDefinitionId: selectedField.id,
            fieldCode: selectedField.fieldCode,
            fieldName: `${selectedField.fieldName} (${y})`,
            dataType: 'NUMERICO',
            minValue: yr * 100 + 1,    // YYYY01
            maxValue: yr * 100 + 12,   // YYYY12
            tipoContacto: this.selectedTipoContacto ?? undefined
          });
        }
      }
      this.selectedFieldId = 0;
      this.newFilterSelectedYears = [];
      this.availableYears = [];
      this.selectedTipoContacto = null;
      this.error = null;
      this.syncOrderableFilterFields();
      return;
    }

    // El importador une los filtros del mismo campo con OR. Guardar cada fecha
    // como rango de un día permite seleccionar varios vencimientos exactos.
    if (tieneCampo && this.isDueDateField()) {
      const selectedField = this.filterableFields.find(f => f.id === this.selectedFieldId);
      if (selectedField) {
        for (const date of this.newFilterSelectedDueDates) {
          this.campaignFilters.push({
            fieldDefinitionId: selectedField.id,
            fieldCode: selectedField.fieldCode,
            fieldName: `${selectedField.fieldName} (${date})`,
            dataType: 'FECHA',
            minDate: date,
            maxDate: date,
            tipoContacto: this.selectedTipoContacto ?? undefined
          });
        }
      }
      this.selectedFieldId = 0;
      this.availableDueDates = [];
      this.newFilterSelectedDueDates = [];
      this.selectedTipoContacto = null;
      this.error = null;
      this.syncOrderableFilterFields();
      return;
    }

    // Si solo tiene tipo de contacto (sin campo), crear filtro solo con tipoContacto
    if (tieneTipoContacto && !tieneCampo) {
      const newFilter: CampaignFilterRange = {
        fieldDefinitionId: 0,
        fieldCode: '',
        fieldName: 'Solo por Estado',
        tipoContacto: this.selectedTipoContacto ?? undefined
      };
      this.campaignFilters.push(newFilter);
    } else {
      const selectedField = this.filterableFields.find(f => f.id === this.selectedFieldId);
      if (!selectedField) return;

      const newFilter: CampaignFilterRange = {
        fieldDefinitionId: selectedField.id,
        fieldCode: selectedField.fieldCode,
        fieldName: selectedField.fieldName,
        dataType: selectedField.dataType,
        tipoContacto: this.selectedTipoContacto ?? undefined
      };

      if (dataType === 'NUMERICO') {
        newFilter.minValue = this.newFilterMinValue ?? undefined;
        newFilter.maxValue = this.newFilterMaxValue ?? undefined;
      } else if (dataType === 'TEXTO') {
        newFilter.selectedValues = this.newFilterSelectedValues.join(',');
      } else if (dataType === 'FECHA') {
        newFilter.minDate = this.newFilterMinDate || undefined;
        newFilter.maxDate = this.newFilterMaxDate || undefined;
      }

      this.campaignFilters.push(newFilter);
    }

    // Limpiar inputs
    this.selectedFieldId = 0;
    this.newFilterMinValue = null;
    this.newFilterMaxValue = null;
    this.newFilterSelectedValues = [];
    this.distinctValuesForField = [];
    this.newFilterMinDate = '';
    this.newFilterMaxDate = '';
    this.availableDueDates = [];
    this.newFilterSelectedDueDates = [];
    this.availableYears = [];
    this.newFilterSelectedYears = [];
    this.selectedTipoContacto = null;
    this.error = null;
    this.syncOrderableFilterFields();
  }

  getTipoFiltroEstadoDescripcion(): string {
    const tipo = this.tiposFiltroEstado.find(t => t.codigo === this.campaign.tipoFiltroEstado);
    return tipo?.descripcion || '';
  }

  getTipoContactoNombre(codigo: TipoContacto | undefined): string {
    if (!codigo) return 'Todos';
    const tipo = this.tiposContacto.find(t => t.codigo === codigo);
    return tipo?.nombre || codigo;
  }

  getTipoContactoColor(codigo: TipoContacto | undefined): string {
    if (!codigo) return '#6B7280';
    const tipo = this.tiposContacto.find(t => t.codigo === codigo);
    return tipo?.color || '#6B7280';
  }

  getFiltersByTipoContacto(tipoContacto: TipoContacto | null): CampaignFilterRange[] {
    if (tipoContacto === null) {
      return this.campaignFilters.filter(f => !f.tipoContacto);
    }
    return this.campaignFilters.filter(f => f.tipoContacto === tipoContacto);
  }

  hasFiltersForTipo(tipoContacto: TipoContacto | null): boolean {
    return this.getFiltersByTipoContacto(tipoContacto).length > 0;
  }

  removeFilter(filter: CampaignFilterRange): void {
    const index = this.campaignFilters.indexOf(filter);
    if (index >= 0) this.campaignFilters.splice(index, 1);
    this.pruneInactiveOrderFields();
    this.syncOrderableFilterFields();
  }

  editFilter(filter: CampaignFilterRange): void {
    this.selectedTipoContacto = filter.tipoContacto ?? null;
    this.selectedFieldId = filter.fieldDefinitionId || 0;
    this.onFieldChange();
    this.newFilterMinValue = filter.minValue ?? null;
    this.newFilterMaxValue = filter.maxValue ?? null;
    this.newFilterSelectedValues = filter.selectedValues?.split(',').filter(Boolean) || [];
    this.valoresPorMarcar = filter.selectedValues || null;
    this.newFilterMinDate = filter.minDate || '';
    this.newFilterMaxDate = filter.maxDate || '';

    // Preserve the ordering field while the edited range is temporarily out of the list.
    const index = this.campaignFilters.indexOf(filter);
    if (index >= 0) this.campaignFilters.splice(index, 1);
    this.syncOrderableFilterFields();
    this.error = null;
    setTimeout(() => document.getElementById('tipoContacto')?.focus());
  }

  clearFilters(): void {
    this.campaignFilters = [];
    this.pruneInactiveOrderFields();
    this.syncOrderableFilterFields();
  }

  reorderFilters(event: CdkDragDrop<CampaignFilterRange[]>): void {
    moveItemInArray(this.campaignFilters, event.previousIndex, event.currentIndex);
  }

  loadCampaignOrderFields(campaignId: number): void {
    this.campaignService.getCampaignOrderFields(campaignId).subscribe({
      next: fields => {
        this.campaignOrderFields.set(fields);
        if (this.campaignFiltersLoaded) this.pruneInactiveOrderFields();
      },
      error: err => console.error('Error loading campaign order fields:', err)
    });
  }

  getOrderableFields(): OrderableCampaignField[] {
    return this.orderableFilterFields()
      .map(field => {
        const order = this.campaignOrderFields().find(item => item.fieldCode === field.fieldCode);
        return order ? order : {
          ...field,
          orderDirection: 'NA'
        };
      });
  }

  getInactiveOrderFields(): OrderableCampaignField[] {
    return this.getOrderableFields().filter(field => field.orderDirection === 'NA');
  }

  toggleOrderDirection(field: OrderableCampaignField): void {
    this.toggleOrderField(field.fieldCode);
  }

  onOrderDirectionClick(event: MouseEvent, fieldCode: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.toggleOrderField(fieldCode);
  }

  getOrderDirection(fieldCode: string): 'NA' | 'ASC' | 'DESC' {
    return this.campaignOrderFields().find(field => field.fieldCode === fieldCode)?.orderDirection ?? 'NA';
  }

  setOrderDirection(fieldCode: string, direction: string): void {
    const field = this.getOrderableFields().find(item => item.fieldCode === fieldCode);
    if (!field) return;
    const orderFields = this.campaignOrderFields();
    const existingIndex = orderFields.findIndex(item => item.fieldCode === fieldCode);

    if (direction === 'NA') {
      if (existingIndex >= 0) {
        this.campaignOrderFields.set(this.normalizeOrderPriorities(orderFields.filter((_, index) => index !== existingIndex)));
      }
      return;
    }
    if (direction !== 'ASC' && direction !== 'DESC') return;
    if (existingIndex < 0) {
      if (orderFields.length >= 5) {
        this.error = 'Solo puede configurar hasta 5 prioridades de ordenamiento';
        return;
      }
      this.campaignOrderFields.set(this.normalizeOrderPriorities([
        ...orderFields,
        { ...field, orderDirection: direction, orderPriority: orderFields.length + 1 }
      ]));
    } else {
      this.campaignOrderFields.set(this.normalizeOrderPriorities(orderFields.map((item, index) =>
        index === existingIndex ? { ...item, orderDirection: direction } : item)));
    }
    this.error = null;
  }

  toggleOrderField(fieldCode: string): void {
    const field = this.getOrderableFields().find(item => item.fieldCode === fieldCode);
    if (!field) return;
    const orderFields = this.campaignOrderFields();
    const existingIndex = orderFields.findIndex(item => item.fieldCode === fieldCode);
    if (existingIndex < 0) {
      if (orderFields.length >= 5) {
        this.error = 'Solo puede configurar hasta 5 prioridades de ordenamiento';
        return;
      }
      this.campaignOrderFields.set(this.normalizeOrderPriorities([
        ...orderFields,
        { ...field, orderDirection: 'DESC', orderPriority: orderFields.length + 1 }
      ]));
    } else if (orderFields[existingIndex].orderDirection === 'DESC') {
      this.campaignOrderFields.set(this.normalizeOrderPriorities(orderFields.map((item, index) =>
        index === existingIndex ? { ...item, orderDirection: 'ASC' } : item)));
    } else {
      this.campaignOrderFields.set(this.normalizeOrderPriorities(orderFields.filter((_, index) => index !== existingIndex)));
    }
    this.error = null;
  }

  reorderOrderFields(event: CdkDragDrop<CampaignOrderField[]>): void {
    const reordered = [...this.campaignOrderFields()];
    moveItemInArray(reordered, event.previousIndex, event.currentIndex);
    this.campaignOrderFields.set(this.normalizeOrderPriorities(reordered));
  }

  private normalizeOrderPriorities(fields: CampaignOrderField[]): CampaignOrderField[] {
    return fields.map((field, index) => ({ ...field, orderPriority: index + 1 }));
  }

  private pruneInactiveOrderFields(): void {
    const activeFilterCodes = new Set(this.campaignFilters
      .filter(filter => !!filter.fieldCode)
      .map(filter => filter.fieldCode));
    this.campaignOrderFields.update(fields =>
      this.normalizeOrderPriorities(fields.filter(field => activeFilterCodes.has(field.fieldCode))));
  }

  private syncOrderableFilterFields(): void {
    const seen = new Set<string>();
    this.orderableFilterFields.set(this.campaignFilters
      .filter(filter => !!filter.fieldCode && !seen.has(filter.fieldCode) && !!seen.add(filter.fieldCode))
      .map(filter => ({
        fieldDefinitionId: filter.fieldDefinitionId,
        fieldCode: filter.fieldCode,
        fieldName: filter.fieldName
      })));
  }

  getPhoneSelectionDescription(): string {
    return this.maxTelefonosPorCliente === 0
      ? 'Se considerarán todos los números elegibles por cliente.'
      : `Se considerará hasta ${this.maxTelefonosPorCliente} número${this.maxTelefonosPorCliente === 1 ? '' : 's'} elegible(s) por cliente.`;
  }

  getFieldNameByCode(fieldCode: string): string {
    const field = this.filterableFields.find(f => f.fieldCode === fieldCode);
    return field?.fieldName || fieldCode;
  }

  /**
   * Obtiene los campos únicos que tienen filtros de rango configurados
   * Para usarlos en el selector de ordenamiento
   */
  getCamposConFiltros(): { fieldCode: string, fieldName: string }[] {
    const camposUnicos = new Map<string, string>();
    this.campaignFilters
      .filter(f => f.fieldCode && f.fieldCode !== '')
      .forEach(f => {
        if (!camposUnicos.has(f.fieldCode)) {
          camposUnicos.set(f.fieldCode, f.fieldName || f.fieldCode);
        }
      });
    return Array.from(camposUnicos.entries()).map(([fieldCode, fieldName]) => ({
      fieldCode,
      fieldName
    }));
  }

  loadCampaign(id: number): void {
    this.loading = true;
    this.campaignService.getCampaignById(id).subscribe({
      next: (campaign) => {
        console.log('✅ Campaign loaded:', campaign);
        this.campaign = campaign;
        this.maxTelefonosPorCliente = campaign.maxTelefonosPorCliente ?? 1;
        this.filtroProductos = campaign.filtroProductos ?? '';

        // Convertir fechas para datetime-local
        if (campaign.startDate) {
          this.startDateString = this.toDateTimeLocal(campaign.startDate);
        }
        if (campaign.endDate) {
          this.endDateString = this.toDateTimeLocal(campaign.endDate);
        }

        // Cargar los selectores en cascada con los valores existentes
        if (campaign.tenantId && campaign.portfolioId && campaign.subPortfolioId) {
          console.log('📋 Loading cascading data for edit mode...', {
            tenantId: campaign.tenantId,
            portfolioId: campaign.portfolioId,
            subPortfolioId: campaign.subPortfolioId
          });

          // Cargar portfolios y subportfolios PRIMERO, luego asignar los valores seleccionados
          forkJoin({
            portfolios: this.portfolioService.getPortfoliosByTenant(campaign.tenantId),
            subPortfolios: this.portfolioService.getSubPortfoliosByPortfolio(campaign.portfolioId)
          }).subscribe({
            next: (result) => {
              this.portfolios = result.portfolios;
              this.subPortfolios = result.subPortfolios;

              console.log('✅ Data loaded, now setting selected values:', {
                portfolios: this.portfolios.length,
                subPortfolios: this.subPortfolios.length,
                selectedTenant: campaign.tenantId,
                selectedPortfolio: campaign.portfolioId,
                selectedSubPortfolio: campaign.subPortfolioId
              });

              // AHORA SÍ asignar los valores después de cargar las opciones
              this.selectedTenantId = campaign.tenantId || 0;
              this.selectedPortfolioId = campaign.portfolioId || 0;
              this.selectedSubPortfolioId = campaign.subPortfolioId || 0;

              console.log('✅ Selected values assigned:', {
                selectedTenantId: this.selectedTenantId,
                selectedPortfolioId: this.selectedPortfolioId,
                selectedSubPortfolioId: this.selectedSubPortfolioId
              });

              // Cargar campos filtrables, grupos y filtros existentes.
              // El grupo de la campaña se preselecciona dentro de loadGrupos.
              if (campaign.subPortfolioId) {
                this.loadFilterableFields(campaign.subPortfolioId);
                this.loadGrupos(campaign.subPortfolioId, campaign.idGrupoAsesores ?? undefined);
              }
                if (campaign.id) {
                  this.loadCampaignFilters(campaign.id);
                  this.loadCampaignOrderFields(campaign.id);
                  this.loadPromiseFilter(campaign.id);
                }

              // Restaurar selección de rangos de antigüedad
              if (campaign.filtroRangoAntiguedad) {
                this.selectedRangosAntiguedad = campaign.filtroRangoAntiguedad.split(',').map(s => s.trim());
              }

              // Restaurar selección de tipo de teléfono
              if (campaign.filtroTipoTelefono) {
                this.selectedTiposTelefono = campaign.filtroTipoTelefono.split(',').map(s => s.trim());
              }

              this.loading = false;
            },
            error: (err) => {
              console.error('❌ Error loading portfolios/subportfolios:', err);
              this.error = 'Error al cargar portfolios/subportfolios';
              this.loading = false;
            }
          });
        } else {
          console.warn('⚠️ Missing tenant/portfolio/subportfolio IDs');
          this.loading = false;
        }
      },
      error: (err) => {
        console.error('❌ Error loading campaign:', err);
        this.error = 'Error al cargar la campaña';
        this.loading = false;
      }
    });
  }

  onSubmit(): void {
    this.invalidSections.basic = !this.campaign.name?.trim();
    this.invalidSections.assignment = !this.selectedTenantId || !this.selectedPortfolioId || !this.selectedSubPortfolioId;

    if (this.invalidSections.basic) {
      this.error = 'Complete el nombre de la campaña';
      this.scrollToSection('basic-info-section');
      return;
    }

    if (this.invalidSections.assignment) {
      this.error = 'Debe seleccionar proveedor, cartera y subcartera';
      this.scrollToSection('assignment-section');
      return;
    }

    if (!this.campaign.name) {
      this.error = 'El nombre de la campaña es requerido';
      return;
    }

    if (!this.selectedSubPortfolioId || this.selectedSubPortfolioId === 0) {
      this.error = 'Debe seleccionar una subcartera';
      return;
    }

    if (!this.isEditMode && (this.excelPendiente || this.excelClientes) && !this.excelRevision?.encontrados) {
      this.error = this.excelPendiente ? 'Sube el Excel de clientes o elige crear la campaña sin Excel'
        : this.excelLeyendo ? 'Espera a que termine la revisión del Excel'
        : this.excelError || 'Vuelve a subir el Excel de clientes';
      this.scrollToSection('assignment-section');
      return;
    }

    // Asignar los IDs seleccionados
    this.campaign.tenantId = this.selectedTenantId;
    this.campaign.portfolioId = this.selectedPortfolioId;
    this.campaign.subPortfolioId = this.selectedSubPortfolioId;

    // Convertir fechas de string a formato ISO
    if (this.startDateString) {
      this.campaign.startDate = this.startDateString;
    }
    if (this.endDateString) {
      this.campaign.endDate = this.endDateString;
    }

    if (!this.isEditMode) {
      this.campaign.filtroRangoAntiguedad = this.tieneDiasMora && this.selectedRangosAntiguedad.length > 0
        ? this.selectedRangosAntiguedad.join(',')
        : undefined;
      this.campaign.filtroTipoTelefono = this.selectedTiposTelefono.length > 0
        ? this.selectedTiposTelefono.join(',')
        : undefined;
      this.campaign.maxTelefonosPorCliente = this.maxTelefonosPorCliente;
      this.campaign.filtroProductos = this.tieneVariasDeudas ? (this.filtroProductos || null) : null;
      this.campaign.idGrupoAsesores = this.selectedGrupoId ?? null;
      // El campo está oculto temporalmente; el backend anterior recibe siempre cero.
      this.campaign.retryInterval = 0;
    }

    this.error = null;

    if (this.isEditMode && this.campaignId) {
      // En modo edición, actualizar directamente. El grupo dirigido sí se puede cambiar;
      // si los grupos no llegaron a cargar se conserva el que ya tenía la campaña.
      if (this.grupos.length > 0) {
        this.campaign.idGrupoAsesores = this.selectedGrupoId ?? null;
      }
      this.loading = true;
      this.campaignService.updateCampaign(this.campaignId, this.campaign).subscribe({
        next: () => {
          this.loading = false;
          this.router.navigate(['/admin/campaigns']);
        },
        error: (err) => {
          console.error('Error updating campaign:', err);
          this.error = err?.error?.message || 'Error al actualizar la campaña';
          this.loading = false;
        }
      });
    } else {
      // Para nueva campaña, mostrar preview primero
      this.showPreview();
    }
  }

  onBasicChanged(): void {
    if (this.invalidSections.basic && this.campaign.name?.trim()) {
      this.invalidSections.basic = false;
      this.resolvedSections.basic = true;
      this.error = null;
    }
  }

  onAssignmentChanged(): void {
    if (this.invalidSections.assignment
      && this.selectedTenantId > 0
      && this.selectedPortfolioId > 0
      && this.selectedSubPortfolioId > 0) {
      this.invalidSections.assignment = false;
      this.resolvedSections.assignment = true;
      this.error = null;
    }
  }

  private scrollToSection(sectionId: string): void {
    setTimeout(() => document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  /**
   * Muestra el modal de preview con el resumen de la campaña
   * FUNCION PARA FLUJO ANTIGUO (sin guardar campaña en modo draft)
  
  showPreview(): void {
    this.previewLoading = true;
    this.previewError = null;
    this.showPreviewModal = true;

    const filtroRangoAnt = this.selectedRangosAntiguedad.length > 0
      ? this.selectedRangosAntiguedad.join(',') : undefined;
    const filtroTipoTel = this.selectedTiposTelefono.length > 0
      ? this.selectedTiposTelefono.join(',') : undefined;

    this.campaignService.previewImportacion(
      this.selectedTenantId,
      this.selectedPortfolioId,
      this.selectedSubPortfolioId,
      this.campaign.tipoFiltroEstado || 'ULTIMO_ESTADO',
      this.campaignFilters,
      filtroRangoAnt,
      filtroTipoTel
    ).subscribe({
      next: (preview) => {
        this.previewData = preview;
        this.previewLoading = false;
      },
      error: (err) => {
        console.error('Error en preview:', err);
        this.previewError = 'Error al obtener el preview de la campaña';
        this.previewLoading = false;
      }
    });
  }
  */

  /**
   * ------------------------------------------------------------
   * Muestra el modal de preview con el resumen de la campaña
   * ------------------------------------------------------------
  */

  showPreview(): void {
    this.previewLoading = true;
    this.previewError = null;
    this.showPreviewModal = true;

    const filtroRangoAnt = this.selectedRangosAntiguedad.length > 0
      ? this.selectedRangosAntiguedad.join(',') : undefined;
    const filtroTipoTel = this.selectedTiposTelefono.length > 0
      ? this.selectedTiposTelefono.join(',') : undefined;

    // 1) Crear la campaña primero
    this.campaignService.createCampaign(this.campaign).subscribe({
      next: (response: any) => {
        const newCampaignId = response.campaignId || response.campaign?.id || response.id;
        if (!newCampaignId) {
          this.previewError = 'No se pudo crear la campaña para el preview';
          this.previewLoading = false;
          return;
        }
        this.draftCampaignId = newCampaignId;
                
        // 2) Con Excel, la campaña queda solo con sus clientes antes de calcular el resumen
        const excel = this.excelClientes;
        const guardarExcel: Observable<unknown> = excel
          ? this.campaignService.guardarClientesExcel(newCampaignId, excel) : of(null);
        guardarExcel.subscribe({
          next: () => this.guardarFiltrosYResumir(newCampaignId, filtroRangoAnt, filtroTipoTel),
          error: (err) => {
            console.error('Error guardando el Excel de clientes:', err);
            this.previewError = err?.error?.message || 'Error al guardar los clientes del Excel';
            this.previewLoading = false;
          }
        });
      },
      error: (err) => {
        console.error('Error creando campaña draft:', err);
        this.previewError = 'Error al crear la campaña draft';
        this.previewLoading = false;
      }
    });
  }

  private guardarFiltrosYResumir(newCampaignId: number, filtroRangoAnt?: string, filtroTipoTel?: string): void {
    // 3) Guardar filtros con skipImport=true (no quiero importar todavía)
    this.campaignService.saveCampaignFilters(newCampaignId, this.campaignFilters, true).subscribe({
      next: () => {
        this.campaignService.replaceCampaignOrderFields(newCampaignId, this.campaignOrderFields()).subscribe({
          next: () => this.campaignService.replaceCampaignPromiseFilter(newCampaignId, this.buildPromiseFilter()).subscribe({
            next: () => this.previewImportacion(newCampaignId, filtroRangoAnt, filtroTipoTel),
            error: (err) => {
              console.error('Error guardando filtro de promesa:', err);
              this.previewError = 'Error al guardar el filtro de promesa';
              this.previewLoading = false;
            }
          }),
          error: (err) => {
            console.error('Error guardando prioridades de ordenamiento:', err);
            this.previewError = 'Error al guardar las prioridades de ordenamiento';
            this.previewLoading = false;
          }
        });
      },
      error: (err) => {
        console.error('Error guardando filtros:', err);
        this.previewError = 'Error al guardar los filtros';
        this.previewLoading = false;
      }
    });
  }

  private previewImportacion(campaignId: number, filtroRangoAnt?: string, filtroTipoTel?: string): void {
    this.campaignService.previewImportacionSP(
      campaignId,
      this.selectedTenantId,
      this.selectedPortfolioId,
      this.selectedSubPortfolioId,
      this.campaign.tipoFiltroEstado || 'ULTIMO_ESTADO',
      filtroRangoAnt,
      filtroTipoTel
    ).subscribe({
      next: (preview) => {
        this.previewData = preview;
        this.previewLoading = false;
      },
      error: (err) => {
        console.error('Error preview V2:', err);
        // El backend explica si el resumen superó el tope de tiempo o si ya hay otro en curso.
        this.previewError = err.error?.message || 'Error al obtener el preview';
        this.previewLoading = false;
      }
    });
  }



  /**
   * Cierra el modal de preview
   * FUNCION PARA FLUJO ANTIGUO (sin guardar campaña en modo draft)
   
  closePreviewModal(): void {
    this.showPreviewModal = false;
    this.previewData = null;
    this.previewError = null;
  }
  */

  /**
   * ------------------------------------------------------------
   * Cerrar el modal de preview con el resumen de la campaña
   * ------------------------------------------------------------
  */

  closePreviewModal(): void {
    if (this.draftCampaignId) {
      // Si el resumen sigue calculando, se corta en la base para no bloquear la subcartera.
      if (this.previewLoading) {
        this.campaignService.cancelarPreviewImportacionSP(this.draftCampaignId).subscribe({
          error: (err) => console.error('Error cancelando preview:', err)
        });
      }
      this.campaignService.deleteCampaign(this.draftCampaignId).subscribe({
        next: () => console.log('Draft campaña borrada'),
        error: (err) => console.error('Error borrando draft:', err)
      });
      this.draftCampaignId = null;
    }
    this.showPreviewModal = false;
    this.previewData = null;
    this.previewError = null;
  }


  /**
   * Cierra el modal de preview
   * FUNCION PARA FLUJO ANTIGUO (sin guardar campaña en modo draft)
  confirmCreateCampaign(): void {
    this.showPreviewModal = false;
    this.loading = true;

    this.campaignService.createCampaign(this.campaign).subscribe({
      next: (response: any) => {
        // El backend devuelve {success, mensaje, campaignId, campaign}
        const newCampaignId = response.campaignId || response.campaign?.id || response.id;
        console.log('Campaña creada, respuesta:', response, 'ID extraído:', newCampaignId);
        if (newCampaignId && typeof newCampaignId === 'number') {
          // Pasar true para exportar Excel solo en campañas NUEVAS
          this.saveFiltersAndNavigate(newCampaignId, true);
        } else {
          console.error('No se pudo obtener el ID de la campaña creada. Respuesta:', response);
          this.error = 'Error: No se pudo obtener el ID de la campaña';
          this.loading = false;
        }
      },
      error: (err) => {
        console.error('Error creating campaign:', err);
        this.error = 'Error al crear la campaña';
        this.loading = false;
      }
    });
  }
    */

  /**
   * ------------------------------------------------------------
   * Confirma la creación de la campaña desde el modal de preview
   * ------------------------------------------------------------
  */

  confirmCreateCampaign(): void {
    if (!this.draftCampaignId) {
      this.error = 'No hay campaña draft para confirmar';
      return;
    }

    this.showPreviewModal = false;
    this.loading = true;
    const campaignIdToImport = this.draftCampaignId;
    this.draftCampaignId = null;

    // Importar contactos usando el SP
    this.campaignService.importarContactosSP(campaignIdToImport).subscribe({
      next: (response) => {
        console.log('Import V2 exitoso:', response);
        // guardar filtros SIN ejecutar V1
        this.saveFiltersAndNavigate(campaignIdToImport, false);

        // exportar excel manualmente
        this.exportCampaignToExcel(campaignIdToImport);
      },
      error: (err) => {
        console.error('Error en import V2:', err);
        this.error = 'Error al importar contactos: ' + (err.error?.message || err.message);
        this.loading = false;
      }
    });
  }


  /**
   * Calcula el total de contactos del preview
   */
  getPreviewTotal(): number {
    if (!this.previewData?.porTipoContactoFiltrado) return 0;
    return Object.values(this.previewData.porTipoContactoFiltrado).reduce((sum, val) => sum + val, 0);
  }

  /**
   * Calcula el porcentaje de un tipo de contacto
   */
  getPreviewPercentage(count: number): string {
    const total = this.getPreviewTotal();
    if (total === 0) return '0.0';
    return ((count / total) * 100).toFixed(1);
  }

  private saveFiltersAndNavigate(campaignId: number, exportExcel: boolean = false): void {
    // El grupo dirigido se guarda como parte de la campaña (campaign.idGrupoAsesores),
    // no requiere una llamada aparte. Aquí solo persistimos los filtros.
    // SIEMPRE llamar a saveCampaignFilters (incluso con array vacío)
    // En modo EDICIÓN (exportExcel=false), pasamos skipImport=true para no re-importar contactos
    // En modo CREAR (exportExcel=true), pasamos skipImport=false para importar contactos
    const skipImport = !exportExcel; // Edit mode = skip import, Create mode = do import

    console.log('📤 Enviando filtros para campaña', campaignId, ':', this.campaignFilters);
    console.log('📋 Cantidad de filtros a enviar:', this.campaignFilters.length, '| skipImport:', skipImport);
    this.campaignFilters.forEach((f, i) => {
      console.log(`  Filtro[${i}]:`, f.fieldCode, f.fieldName, 'min:', f.minValue, 'max:', f.maxValue);
    });

    this.campaignService.saveCampaignFilters(campaignId, this.campaignFilters, skipImport).subscribe({
      next: (response) => {
        console.log('✅ Filtros guardados correctamente, respuesta:', response);
        this.campaignService.replaceCampaignOrderFields(campaignId, this.campaignOrderFields()).subscribe({
          next: () => {
            this.campaignService.replaceCampaignPromiseFilter(campaignId, this.buildPromiseFilter()).subscribe({
              next: () => {
                if (exportExcel) {
                  this.exportCampaignToExcel(campaignId);
                } else {
                  this.loading = false;
                  this.router.navigate(['/admin/campaigns']);
                }
              },
              error: (err) => {
                console.error('Error guardando filtro de promesa:', err);
                this.loading = false;
                this.router.navigate(['/admin/campaigns']);
              }
            });
          },
          error: (err) => {
            console.error('Error guardando prioridades de ordenamiento:', err);
            this.loading = false;
            this.router.navigate(['/admin/campaigns']);
          }
        });
      },
      error: (err) => {
        console.error('Error guardando filtros:', err);
        this.loading = false;
        // Navegar de todos modos aunque fallen los filtros
        this.router.navigate(['/admin/campaigns']);
      }
    });
  }

  /**
   * Exporta la campaña a Excel con dos hojas y estilos profesionales:
   * 1. Resumen: datos del preview con colores y formato
   * 2. Clientes: documento y celular con tabla formateada, más las columnas de deuda
   *    que el backend agrega cuando la subcartera trae una fila por deuda (en Interbank: CJ, CU y capital)
   */
  private exportCampaignToExcel(campaignId: number): void {
    // Obtener los contactos de la campaña
    this.http.get<Array<{ documento: string; celular: string; [columna: string]: string }>>(
      `${environment.apiUrl}/contacts/campaign/${campaignId}/export`
    ).subscribe({
      next: async (contacts) => {
        console.log('Exportando', contacts.length, 'contactos a Excel');
        const columnasDeuda = contacts.length
          ? Object.keys(contacts[0]).filter(k => k !== 'documento' && k !== 'celular')
          : [];
        const totalColumnas = 3 + columnasDeuda.length;
        const ultimaColumna = String.fromCharCode(64 + totalColumnas);
        const columnasTabla = Array.from({ length: totalColumnas }, (_, i) => i + 1);

        // Crear workbook con ExcelJS
        const workbook = new Workbook();
        workbook.creator = 'Sistema de Cobranza';
        workbook.created = new Date();

        // === HOJA 1: RESUMEN ===
        const wsResumen = workbook.addWorksheet('Resumen', {
          properties: { tabColor: { argb: '3B82F6' } }
        });

        // Configurar anchos de columna
        wsResumen.columns = [
          { width: 25 },
          { width: 35 },
          { width: 15 },
          { width: 15 }
        ];

        // Título principal
        wsResumen.mergeCells('A1:D1');
        const titleCell = wsResumen.getCell('A1');
        titleCell.value = 'RESUMEN DE CAMPAÑA';
        titleCell.font = { bold: true, size: 16, color: { argb: 'FFFFFF' } };
        titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '3B82F6' } };
        titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
        wsResumen.getRow(1).height = 30;

        // Datos de la campaña
        let rowNum = 3;
        this.addLabelValueRow(wsResumen, rowNum++, 'Campaña:', this.campaign.name, '10B981');
        this.addLabelValueRow(wsResumen, rowNum++, 'Descripción:', this.campaign.description || '-', '10B981');
        rowNum++;

        // Sección: Datos de Subcartera
        wsResumen.mergeCells(`A${rowNum}:D${rowNum}`);
        const subcarteraTitle = wsResumen.getCell(`A${rowNum}`);
        subcarteraTitle.value = 'DATOS DE SUBCARTERA';
        subcarteraTitle.font = { bold: true, size: 12, color: { argb: 'FFFFFF' } };
        subcarteraTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '6366F1' } };
        subcarteraTitle.alignment = { horizontal: 'center' };
        rowNum++;

        this.addLabelValueRow(wsResumen, rowNum++, 'Total en Subcartera:', this.previewData?.totalClientesSubcartera || 0);
        this.addLabelValueRow(wsResumen, rowNum++, 'Excluidos por Blacklist:', this.previewData?.excluidosPorBlacklist || 0, 'EF4444');
        this.addLabelValueRow(wsResumen, rowNum++, 'Disponibles:', this.previewData?.totalDespuesBlacklist || 0, '10B981');
        rowNum++;

        // Sección: Distribución por tipo de contacto
        wsResumen.mergeCells(`A${rowNum}:D${rowNum}`);
        const distTitle = wsResumen.getCell(`A${rowNum}`);
        distTitle.value = 'DISTRIBUCIÓN POR TIPO DE CONTACTO';
        distTitle.font = { bold: true, size: 12, color: { argb: 'FFFFFF' } };
        distTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '8B5CF6' } };
        distTitle.alignment = { horizontal: 'center' };
        rowNum++;

        // Encabezados de tabla
        const headerRow = wsResumen.getRow(rowNum);
        ['Código', 'Nombre', 'Cantidad', 'Porcentaje'].forEach((header, idx) => {
          const cell = headerRow.getCell(idx + 1);
          cell.value = header;
          cell.font = { bold: true, color: { argb: 'FFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '374151' } };
          cell.alignment = { horizontal: 'center' };
          cell.border = this.getTableBorder();
        });
        rowNum++;

        // Datos por tipo de contacto
        const total = this.getPreviewTotal();
        const tipoColors: { [key: string]: string } = {
          'CD': '10B981', 'CI': '3B82F6', 'PR': 'EF4444', 'NC': '6B7280'
        };

        this.tiposContacto.forEach(tipo => {
          const cantidad = this.previewData?.porTipoContactoFiltrado[tipo.codigo] || 0;
          const porcentaje = total > 0 ? ((cantidad / total) * 100).toFixed(1) + '%' : '0%';
          const row = wsResumen.getRow(rowNum);

          row.getCell(1).value = tipo.codigo;
          row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tipoColors[tipo.codigo] || '6B7280' } };
          row.getCell(1).font = { bold: true, color: { argb: 'FFFFFF' } };
          row.getCell(1).alignment = { horizontal: 'center' };

          row.getCell(2).value = tipo.nombre;
          row.getCell(3).value = cantidad;
          row.getCell(3).alignment = { horizontal: 'center' };
          row.getCell(4).value = porcentaje;
          row.getCell(4).alignment = { horizontal: 'center' };

          [1, 2, 3, 4].forEach(col => {
            row.getCell(col).border = this.getTableBorder();
          });
          rowNum++;
        });

        // Fila TOTAL
        const totalRow = wsResumen.getRow(rowNum);
        totalRow.getCell(1).value = 'TOTAL';
        totalRow.getCell(1).font = { bold: true };
        totalRow.getCell(2).value = '';
        totalRow.getCell(3).value = total;
        totalRow.getCell(3).font = { bold: true };
        totalRow.getCell(3).alignment = { horizontal: 'center' };
        totalRow.getCell(4).value = '100%';
        totalRow.getCell(4).font = { bold: true };
        totalRow.getCell(4).alignment = { horizontal: 'center' };
        [1, 2, 3, 4].forEach(col => {
          totalRow.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'E5E7EB' } };
          totalRow.getCell(col).border = this.getTableBorder();
        });
        rowNum += 2;

        // Sección: Configuración y filtros aplicados al generar la campaña.
        wsResumen.mergeCells(`A${rowNum}:D${rowNum}`);
        const filtrosTitle = wsResumen.getCell(`A${rowNum}`);
        filtrosTitle.value = 'CONFIGURACIÓN Y FILTROS APLICADOS';
        filtrosTitle.font = { bold: true, size: 12, color: { argb: 'FFFFFF' } };
        filtrosTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F59E0B' } };
        filtrosTitle.alignment = { horizontal: 'center' };
        rowNum++;

        const promise = this.buildPromiseFilter();
        const settings: Array<[string, string | number]> = [
          ['Filtro de estado', this.getTipoFiltroEstadoDescripcion() || 'Sin filtro'],
          ['Rangos de antigüedad', this.selectedRangosAntiguedad.join(', ') || 'Sin filtro'],
          ['Tipo de teléfono', this.selectedTiposTelefono.join(', ') || 'Todos'],
          ['Números por cliente', this.getPhoneSelectionDescription()],
          ['Modo de discado', this.campaign.dialMode],
          ['Intentos máximos', this.campaign.maxAttempts ?? '-'],
          ['Intensidad', this.campaign.intensidad ?? '-'],
          ['Seguimiento de promesa', promise
            ? `${promise.tipo} | ${promise.nivelMonto} | Fechas: ${promise.fechaDesde || 'sin mínimo'} a ${promise.fechaHasta || 'sin máximo'} | Monto: ${promise.montoDesde ?? 'sin mínimo'} a ${promise.montoHasta ?? 'sin máximo'}`
            : 'Sin filtro']
        ];

        settings.forEach(([label, value]) => {
          this.addLabelValueRow(wsResumen, rowNum, `${label}:`, value);
          wsResumen.mergeCells(`B${rowNum}:D${rowNum}`);
          rowNum++;
        });

        this.campaignFilters.forEach((filter, index) => {
          const range = filter.selectedValues
            || (filter.dataType === 'FECHA'
              ? `${filter.minDate || 'Sin mínimo'} - ${filter.maxDate || 'Sin máximo'}`
              : `${filter.minValue ?? 'Sin mínimo'} - ${filter.maxValue ?? 'Sin máximo'}`);
          this.addLabelValueRow(
            wsResumen,
            rowNum,
            `Segmentación ${index + 1}:`,
            `${this.getTipoContactoNombre(filter.tipoContacto)} | ${filter.fieldCode ? filter.fieldName : 'Solo por estado'} | ${range}`
          );
          wsResumen.mergeCells(`B${rowNum}:D${rowNum}`);
          rowNum++;
        });

        this.campaignOrderFields().forEach(order => {
          this.addLabelValueRow(wsResumen, rowNum, `Orden ${order.orderPriority}:`, `${order.fieldName} (${order.orderDirection})`);
          wsResumen.mergeCells(`B${rowNum}:D${rowNum}`);
          rowNum++;
        });

        // === HOJA 2: CLIENTES ===
        const wsClientes = workbook.addWorksheet('Clientes', {
          properties: { tabColor: { argb: '10B981' } }
        });

        // Configurar anchos
        wsClientes.columns = [
          { width: 5 },
          { width: 20 },
          { width: 20 },
          ...columnasDeuda.map(() => ({ width: 30 }))
        ];

        // Título
        wsClientes.mergeCells(`A1:${ultimaColumna}1`);
        const clientesTitle = wsClientes.getCell('A1');
        clientesTitle.value = `LISTA DE CONTACTOS - ${this.campaign.name}`;
        clientesTitle.font = { bold: true, size: 14, color: { argb: 'FFFFFF' } };
        clientesTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '10B981' } };
        clientesTitle.alignment = { horizontal: 'center', vertical: 'middle' };
        wsClientes.getRow(1).height = 28;

        // Info de cantidad
        wsClientes.mergeCells(`A2:${ultimaColumna}2`);
        const countCell = wsClientes.getCell('A2');
        countCell.value = `Total: ${contacts.length} contactos`;
        countCell.font = { italic: true, color: { argb: '6B7280' } };
        countCell.alignment = { horizontal: 'center' };

        // Encabezados
        const clienteHeader = wsClientes.getRow(4);
        ['#', 'DOCUMENTO', 'CELULAR', ...columnasDeuda].forEach((h, idx) => {
          const cell = clienteHeader.getCell(idx + 1);
          cell.value = h;
          cell.font = { bold: true, color: { argb: 'FFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '374151' } };
          cell.alignment = { horizontal: 'center' };
          cell.border = this.getTableBorder();
        });

        // Datos de clientes
        contacts.forEach((c, idx) => {
          const row = wsClientes.getRow(5 + idx);
          row.getCell(1).value = idx + 1;
          row.getCell(1).alignment = { horizontal: 'center' };
          row.getCell(2).value = c.documento || '';
          row.getCell(3).value = c.celular || '';
          columnasDeuda.forEach((columna, i) => {
            row.getCell(4 + i).value = c[columna] || '';
          });

          // Alternar colores de fila
          const bgColor = idx % 2 === 0 ? 'FFFFFF' : 'F3F4F6';
          columnasTabla.forEach(col => {
            row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
            row.getCell(col).border = this.getTableBorder();
          });
        });

        // Generar y descargar
        const fechaHoy = new Date().toISOString().split('T')[0];
        const fileName = `Campana_${this.campaign.name.replace(/[^a-zA-Z0-9]/g, '_')}_${fechaHoy}.xlsx`;

        const buffer = await workbook.xlsx.writeBuffer();
        saveAs(new Blob([buffer]), fileName);

        console.log('Excel exportado:', fileName);
        this.router.navigate(['/admin/campaigns']);
      },
      error: (err) => {
        console.error('Error obteniendo contactos para exportar:', err);
        this.router.navigate(['/admin/campaigns']);
      }
    });
  }

  /**
   * Agrega una fila con etiqueta y valor
   */
  private addLabelValueRow(ws: Worksheet, rowNum: number, label: string, value: any, colorHex?: string): void {
    const row = ws.getRow(rowNum);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    row.getCell(2).value = value;
    if (colorHex) {
      row.getCell(2).font = { bold: true, color: { argb: colorHex } };
    }
  }

  /**
   * Retorna el estilo de borde para tablas
   */
  private getTableBorder(): any {
    return {
      top: { style: 'thin', color: { argb: 'D1D5DB' } },
      left: { style: 'thin', color: { argb: 'D1D5DB' } },
      bottom: { style: 'thin', color: { argb: 'D1D5DB' } },
      right: { style: 'thin', color: { argb: 'D1D5DB' } }
    };
  }

  onCancel(): void {
    this.router.navigate(['/admin/campaigns']);
  }

  /**
   * Convierte una fecha ISO string a formato datetime-local (YYYY-MM-DDTHH:mm)
   */
  private toDateTimeLocal(dateString: string): string {
    const date = new Date(dateString);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  }
}
