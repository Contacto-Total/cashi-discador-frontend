import { Component, OnInit, inject } from '@angular/core';
import { MenuPermissionService } from '../../../core/services/menu-permission.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { SeguimientoService } from '../../../core/services/seguimiento.service';
import {
  FiltroSubcarteraComponent,
  SeleccionSubcartera
} from '../../../features/reports/entregables-report/filtro-subcartera.component';
import {
  CoberturaSeguimiento,
  ESTADOS_SEGMENTO,
  NivelDosDisponible,
  SeguimientoPeriodo
} from '../../../core/models/seguimiento.model';
import { CampaignAdminService, GrupoAsesor } from '../../../core/services/campaign-admin.service';
import {
  ConfiguracionHorarioRecordatorio,
  RecordatoriosService
} from '../../../core/services/recordatorios.service';
import { TenantService } from '../../services/tenant.service';
import { PortfolioService } from '../../services/portfolio.service';
import { Tenant } from '../../models/tenant.model';
import { Portfolio, SubPortfolio } from '../../models/portfolio.model';

/**
 * Seguimiento: configuración del módulo. Los períodos y los horarios.
 *
 * COBERTURA Y EL RECÁLCULO DEL REPARTO SE FUERON A SU PROPIA PANTALLA
 * (seguimiento-cobertura). No son configuración: son lo que el supervisor mira
 * mientras su equipo trabaja, y eso se deja abierto refrescándose solo. Aquí
 * quedan los dos caminos hacia ella: el nombre de un período ACTIVO y su botón
 * «Cobertura».
 *
 * El diseño sigue el prototipo aprobado Main.dc.html (punto 3 del plan del
 * 04/12), con los colores y la tipografía del sistema. Lo que se quitó, y por qué:
 *
 *  - LA TARJETA MINIDISCADOR, con su interruptor: ya no hay nada que prender. El
 *    marcado lo gobiernan el período ACTIVO, el corte horario y el botón del
 *    asesor, que son cosas que el supervisor ya maneja.
 *  - EL PÁRRAFO DE CABECERA que decía "al activarlo cada cliente queda con un
 *    dueño": era falso. El dueño se asigna cuando el cliente entra a una sublista.
 *  - "HORARIOS POR DEFECTO": creaba tres tramos y borraba los que hubiera.
 *  - LA BAJA MANUAL DEL PADRÓN.
 *  - CUATRO COLUMNAS de la lista de períodos y cuatro de Cobertura, más la tabla
 *    de nueve columnas del desglose por sublista.
 *  - LOS NOMBRES TÉCNICOS (estado_cliente_calculado, pago_cumplido, PAGADA,
 *    padrón, pool) y las ayudas largas.
 *
 * Dos pestañas, porque son dos ámbitos de guardado distintos:
 *
 *  - PERÍODOS: un mes por subcartera. El supervisor lo crea en BORRADOR, elige
 *    el segmento y qué promesas entran, y al ACTIVARLO se genera el padrón y
 *    empiezan a salir las listas diarias repartidas por round robin. La config
 *    solo se toca en BORRADOR: ya activo, cambiar el segmento dejaría un padrón
 *    que no se corresponde con su regla.
 *
 *  - HORARIOS: las ventanas en las que el asesor puede trabajar el seguimiento.
 *    Se guardan por SUBCARTERA, no por período, para no obligar al supervisor a
 *    volver a escribir Mañana/Tarde 1/Tarde 2 cada mes. Sin ningún horario
 *    activo el asesor no ve la tarjeta: la ventana se abre poniendo horarios.
 *
 * Reemplaza a horarios-recordatorios, que además editaba las reglas de promesas
 * en configuracion_recordatorio_subcartera; esas reglas ahora viven en el
 * período y esa tabla quedó huérfana.
 */
@Component({
  selector: 'app-seguimiento-periodos',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, FiltroSubcarteraComponent],
  templateUrl: './seguimiento-periodos.component.html',
  styleUrls: ['./seguimiento-periodos.component.css'],
  // cashi-pantalla trae los colores de estado (--ok, --am, --ro, --info, --campo),
  // que solo existen dentro de ella, y font-cashi la tipografía del rediseño. Sin
  // estas dos clases el CSS del componente se queda sin la mitad de sus tokens.
  host: { class: 'cashi-pantalla font-cashi' }
})
export class SeguimientoPeriodosComponent implements OnInit {

  private readonly menusAcc = inject(MenuPermissionService);

  /** REQ-058: estas acciones se dan por rol en Configuración Menú › Acciones. */
  puede(accion: 'CREAR' | 'EDITAR' | 'ACTIVAR' | 'BAJA' | 'HORARIOS'): boolean {
    return this.menusAcc.puede('MANT_HORARIOS_RECORDATORIOS', accion);
  }

  readonly estadosSegmento = ESTADOS_SEGMENTO;

  // ==================== LA LÍNEA DEL AÑO (11/12) ====================
  //
  // La tabla de tres columnas se cambió por una línea de meses. El modelo mental
  // de "período" es el calendario, y en una línea se ve de un golpe qué meses se
  // trabajaron, cuál está en marcha y —lo importante— cuál falta por crear.

  /** La cobertura del período en marcha: alimenta los números del mes abierto. */
  coberturaActiva: CoberturaSeguimiento | null = null;

  get periodoActivo(): SeguimientoPeriodo | null {
    return this.periodos.find(p => p.estado === 'ACTIVO') ?? null;
  }

  /** El año que se dibuja: el del período activo, o el de hoy si no hay. */
  get anioLinea(): number {
    return this.periodoActivo?.anio ?? new Date().getFullYear();
  }

  /** Los 12 meses del año con su período, si existe. */
  get mesesDelAnio(): { mes: number; etiqueta: string; periodo: SeguimientoPeriodo | null }[] {
    const anio = this.anioLinea;
    const cortas = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
                    'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
    return cortas.map((etiqueta, i) => ({
      mes: i + 1,
      etiqueta,
      periodo: this.periodos.find(p => p.anio === anio && p.mes === i + 1) ?? null
    }));
  }

  /** Qué día del mes es hoy, y de cuántos. Solo tiene sentido en el mes en curso. */
  get diaDelMes(): number { return new Date().getDate(); }

  get diasDelMes(): number {
    const p = this.periodoActivo;
    if (!p?.anio || !p?.mes) return 30;
    return new Date(p.anio, p.mes, 0).getDate();
  }

  get esElMesEnCurso(): boolean {
    const p = this.periodoActivo;
    const hoy = new Date();
    return !!p && p.anio === hoy.getFullYear() && p.mes === hoy.getMonth() + 1;
  }

  /**
   * EL MES SIGUIENTE SIN CREAR.
   *
   * Es una trampa conocida: el período se cierra el día 1 y nadie abre el
   * siguiente, así que los asesores arrancan el mes sin lista y nadie se entera
   * hasta que lo dicen. En una línea de meses el hueco se ve solo, así que vale
   * la pena avisarlo antes de que pase.
   */
  get proximoMesSinCrear(): { anio: number; mes: number } | null {
    const p = this.periodoActivo;
    if (!p?.anio || !p?.mes) return null;
    const anio = p.mes === 12 ? p.anio + 1 : p.anio;
    const mes = p.mes === 12 ? 1 : p.mes + 1;
    const existe = this.periodos.some(x => x.anio === anio && x.mes === mes);
    return existe ? null : { anio, mes };
  }

  /** El total del desglose de una sublista del día en curso. */
  totalSublista(clave: string): number {
    return this.coberturaActiva?.desglose?.find(d => d.sublista === clave)?.total ?? 0;
  }

  /** El saldo del día: lo que entró menos lo que salió. */
  get saldoDelDia(): number {
    const c = this.coberturaActiva;
    return (c?.altasHoy ?? 0) - (c?.bajasHoy ?? 0);
  }

  /**
   * POR QUÉ SALIERON, en vez de llamarlo "dados de baja".
   *
   * "De baja" mete en el mismo saco al que pagó y al que cambió de estado, y
   * suena a castigo cuando lo normal es justo lo contrario: salió porque pagó.
   * El motivo ya viene en la cobertura, así que en vez de inventar un nombre se
   * dice lo que de verdad pasó.
   */
  get salieronPorPago(): number {
    return (this.coberturaActiva?.exclusiones || [])
      .filter(e => e.motivo === 'PAGO_CUMPLIDO' || e.motivo === 'CUOTAS_MES_PAGADAS')
      .reduce((n, e) => n + e.total, 0);
  }

  get salieronPorOtro(): number {
    const total = this.coberturaActiva?.padronExcluido ?? 0;
    return Math.max(0, total - this.salieronPorPago);
  }

  /** La línea de debajo: "71 pagaron · 28 por otro motivo". */
  get porQueSalieron(): string {
    const partes: string[] = [];
    if (this.salieronPorPago > 0) partes.push(`${this.salieronPorPago} pagaron`);
    if (this.salieronPorOtro > 0) partes.push(`${this.salieronPorOtro} por otro motivo`);
    return partes.join(' · ');
  }

  /** Abre el formulario ya puesto en ese mes, desde el aviso de la línea. */
  nuevoParaMes(anio: number, mes: number): void {
    this.nuevo();
    if (!this.showModal) return;   // nuevo() no abre si falta la subcartera
    this.form.anio = anio;
    this.form.mes = mes;
    this.cargarNivel2();           // las tipificaciones son del mes elegido
  }

  /**
   * Se pide solo para el período en marcha: en BORRADOR no hay día que mirar y
   * en CERRADO ya no se mueve nada.
   *
   * Si falla no se muestra error: los números del mes son un extra de esta
   * pantalla, no su función. La pantalla sigue sirviendo para configurar.
   */
  private cargarCoberturaDelActivo(): void {
    const activo = this.periodoActivo;
    this.coberturaActiva = null;
    if (!activo?.id) return;
    this.seguimientoService.cobertura(activo.id).subscribe({
      next: c => { this.coberturaActiva = c; },
      error: () => { this.coberturaActiva = null; }
    });
  }

  // ==================== PRIORIDAD POR NIVEL 2 (control de cambios 1) ====================

  /** Lo que ofrece el selector: los niveles 2 reales del mes, con su conteo. */
  nivel2Disponibles: NivelDosDisponible[] = [];
  /** Los elegidos, EN ORDEN. La posición es la prioridad. */
  nivel2Elegidos: string[] = [];
  nivel2Cargando = false;

  /** Los que todavía no se eligieron, para el desplegable. */
  get nivel2Libres(): NivelDosDisponible[] {
    return this.nivel2Disponibles.filter(n => !this.nivel2Elegidos.includes(n.nivel2));
  }

  clientesDe(nivel2: string): number {
    return this.nivel2Disponibles.find(n => n.nivel2 === nivel2)?.clientes ?? 0;
  }

  agregarNivel2(valor: string): void {
    if (!valor || this.nivel2Elegidos.includes(valor)) return;
    this.nivel2Elegidos = [...this.nivel2Elegidos, valor];
  }

  quitarNivel2(i: number): void {
    this.nivel2Elegidos = this.nivel2Elegidos.filter((_, j) => j !== i);
  }

  subirNivel2(i: number): void {
    if (i <= 0) return;
    const copia = [...this.nivel2Elegidos];
    [copia[i - 1], copia[i]] = [copia[i], copia[i - 1]];
    this.nivel2Elegidos = copia;
  }

  bajarNivel2(i: number): void {
    if (i >= this.nivel2Elegidos.length - 1) return;
    const copia = [...this.nivel2Elegidos];
    [copia[i], copia[i + 1]] = [copia[i + 1], copia[i]];
    this.nivel2Elegidos = copia;
  }

  /**
   * Carga las opciones del mes que el formulario tiene puesto.
   *
   * Si el backend no responde, el servicio devuelve lista vacía: el campo queda
   * sin opciones y el período se guarda sin prioridad, que es el comportamiento
   * de siempre. No bloquea el formulario.
   */
  cargarNivel2(): void {
    const sub = this.form.idSubcartera;
    const anio = this.form.anio;
    const mes = this.form.mes;
    if (!sub || !anio || !mes) return;

    this.nivel2Cargando = true;
    this.seguimientoService.nivelesDos(sub, anio, mes).subscribe({
      next: (lista) => {
        this.nivel2Disponibles = lista || [];
        this.nivel2Cargando = false;
      },
      error: () => {
        this.nivel2Disponibles = [];
        this.nivel2Cargando = false;
      }
    });
  }

  tab: 'periodos' | 'horarios' = 'periodos';

  tenants: Tenant[] = [];
  filteredPortfolios: Portfolio[] = [];
  filteredSubPortfolios: SubPortfolio[] = [];
  selectedTenant: number | null = null;
  selectedPortfolio: number | null = null;
  selectedSubcartera: number | null = null;

  periodos: SeguimientoPeriodo[] = [];
  grupos: GrupoAsesor[] = [];

  loading = false;
  saving = false;

  /** Id del periodo que se esta activando, para avisarlo en pantalla. */
  activando: number | null = null;
  error: string | null = null;
  aviso: string | null = null;

  showModal = false;
  editMode = false;
  form: SeguimientoPeriodo = this.vacio();
  /** Los valores del segmento se editan como checks y se guardan como CSV. */
  valoresSeleccionados: Record<string, boolean> = {};

  // ==================== HORARIOS ====================

  horarios: ConfiguracionHorarioRecordatorio[] = [];
  showModalHorario = false;
  editModeHorario = false;
  horarioForm: ConfiguracionHorarioRecordatorio = this.horarioVacio();

  constructor(
    private router: Router,
    private seguimientoService: SeguimientoService,
    private campaignAdminService: CampaignAdminService,
    private recordatoriosService: RecordatoriosService,
    private tenantService: TenantService,
    private portfolioService: PortfolioService
  ) {}

  ngOnInit(): void {
    this.tenantService.getAllTenants().subscribe({
      next: tenants => this.tenants = tenants,
      error: () => this.error = 'No se pudieron cargar los inquilinos'
    });
  }

  // ==================== CASCADA ====================

  onTenantChange(): void {
    this.selectedPortfolio = null;
    this.selectedSubcartera = null;
    this.filteredPortfolios = [];
    this.filteredSubPortfolios = [];
    this.periodos = [];
    this.horarios = [];

    if (!this.selectedTenant) return;
    this.portfolioService.getPortfoliosByTenant(this.selectedTenant).subscribe({
      next: portfolios => this.filteredPortfolios = portfolios,
      error: () => this.error = 'No se pudieron cargar las carteras'
    });
  }

  onPortfolioChange(): void {
    this.selectedSubcartera = null;
    this.filteredSubPortfolios = [];
    this.periodos = [];
    this.horarios = [];

    if (!this.selectedPortfolio) return;
    this.portfolioService.getActiveSubPortfoliosByPortfolio(this.selectedPortfolio).subscribe({
      next: subs => this.filteredSubPortfolios = subs,
      error: () => this.error = 'No se pudieron cargar las subcarteras'
    });
  }

  /**
   * Lo que manda el filtro reutilizado de entregables.
   *
   * Él se encarga de la cascada, de recordar la última subcartera y de elegir
   * sola la única opción cuando no hay más. Aquí solo se guarda lo elegido y se
   * recarga, y se ignora el evento cuando todavía no hay subcartera: el filtro
   * emite también en los pasos intermedios de la cascada.
   */
  onSeleccionSubcartera(sel: SeleccionSubcartera): void {
    this.selectedTenant = sel.idProveedor;
    this.selectedPortfolio = sel.idCartera;
    if (this.selectedSubcartera === sel.idSubcartera) return;
    this.selectedSubcartera = sel.idSubcartera;
    this.onSubcarteraChange();
  }

  onSubcarteraChange(): void {
    this.error = null;
    if (!this.selectedSubcartera) {
      this.periodos = [];
      this.horarios = [];
      this.grupos = [];
      return;
    }
    const pedida = this.selectedSubcartera;
    this.cargarPeriodos();
    this.cargarHorarios();
    this.campaignAdminService.getGruposBySubcartera(pedida).subscribe({
      next: g => {
        if (!this.esLaSubcarteraDeAhora(pedida)) return;
        // Un grupo por defecto no filtra nada: el backend lo ignora a propósito y
        // reparte entre todos los asesores. Ofrecerlo como opción aparte repetía
        // «Todos los asesores» dos veces en el mismo select, y una de las dos
        // mentía diciendo que era un grupo.
        this.grupos = g.filter(x => !x.esDefault);
      },
      error: () => {
        if (this.esLaSubcarteraDeAhora(pedida)) this.grupos = [];
      }
    });
  }

  /**
   * La respuesta que llega es de la subcartera que está en pantalla.
   *
   * HALLAZGO de QA: cambiando rápido de subcartera llegaban respuestas fuera de
   * orden y la pantalla mostraba los períodos de una con los horarios de otra. El
   * supervisor podía cerrar o activar el período equivocado.
   */
  private esLaSubcarteraDeAhora(pedida: number | null): boolean {
    return pedida != null && pedida === this.selectedSubcartera;
  }

  private cargarPeriodos(): void {
    if (!this.selectedSubcartera) return;
    const pedida = this.selectedSubcartera;
    this.loading = true;
    this.seguimientoService.listarPeriodos(pedida).subscribe({
      next: p => {
        if (!this.esLaSubcarteraDeAhora(pedida)) return;
        this.periodos = p;
        this.loading = false;
        this.cargarCoberturaDelActivo();
      },
      error: () => {
        if (!this.esLaSubcarteraDeAhora(pedida)) return;
        this.error = 'No se pudieron cargar los períodos';
        this.loading = false;
      }
    });
  }

  // ==================== CREAR / EDITAR ====================

  nuevo(): void {
    if (!this.selectedSubcartera) return;
    const hoy = new Date();
    this.form = this.vacio();
    this.form.idSubcartera = this.selectedSubcartera;
    this.form.anio = hoy.getFullYear();
    this.form.mes = hoy.getMonth() + 1;
    // Solo CD (07/12): PR salió del segmento, las promesas entran por su fecha.
    this.valoresSeleccionados = { CD: true };
    this.nivel2Elegidos = [];
    this.cargarNivel2();
    this.editMode = false;
    this.soloMarcado = false;
    // HALLAZGO 6.7: nuevo() y editar() no limpiaban el error, así que el modal
    // abría con el mensaje rojo del intento anterior, de otro período.
    this.error = null;
    this.aviso = null;
    this.showModal = true;
  }

  /**
   * Edita el período.
   *
   * CON EL PERÍODO ACTIVO SE ABRE IGUAL, pero solo con el bloque de MARCADO
   * habilitado (REQ-023, hallazgo 4.1). El Word lo pide con todas las letras:
   * "configuración de marcado por período, que se puede cambiar sin regenerar
   * nada". El resto del formulario —segmento, sublistas, grupo, mes— sigue siendo
   * solo de BORRADOR: el padrón se armó con esa regla.
   */
  editar(p: SeguimientoPeriodo): void {
    if (p.estado === 'CERRADO') {
      this.error = 'Un período CERRADO no se reconfigura, y no se puede crear otro para el '
                 + 'mismo mes: para rehacerlo hay que eliminarlo por base de datos.';
      return;
    }
    this.soloMarcado = p.estado === 'ACTIVO';
    this.form = { ...p };
    this.valoresSeleccionados = {};
    (p.segmentoValores || '').split(',')
      .map(v => v.trim().toUpperCase())
      .filter(v => v)
      .forEach(v => this.valoresSeleccionados[v] = true);
    // El nivel 2 NO se pasa a mayúsculas: ruta_nivel_2 es texto de la tipificación
    // y hay que compararlo tal cual viene, o el IN del backend no encuentra nada.
    this.nivel2Elegidos = (p.segmentoNivel2Prioridad || '').split(',')
      .map(v => v.trim())
      .filter(v => v);
    this.cargarNivel2();
    this.editMode = true;
    this.showModal = true;
  }

  cerrarModal(): void {
    this.showModal = false;
    this.form = this.vacio();
  }

  /**
   * @param despues lo que sigue cuando el guardado sale bien. Lo usa
   *        "Guardar y activar" (hallazgo A5): activar necesita el período ya
   *        creado, con su id.
   */
  guardar(despues?: (periodo: SeguimientoPeriodo) => void): void {
    this.error = null;
    const valores = this.estadosSegmento
      .map(e => e.valor)
      .filter(v => this.valoresSeleccionados[v]);

    if (valores.length === 0) {
      this.error = 'Elige al menos un estado del segmento';
      return;
    }
    // CONTACTO DIRECTO VA SIEMPRE (3.1): no tiene casilla y aquí se asegura, para
    // que un período viejo con la columna en 0 no se guarde con la tercera
    // sublista apagada al tocarle solo el marcado.
    this.form.incluyeContactoDirecto = true;
    // "Días para liberar huérfanos" queda fijo en 3 (3.1): salió del formulario
    // porque nadie lo cambió nunca y ocupaba el sitio de algo que sí se toca.
    this.form.diasLiberarHuerfanos = 3;
    // Intensidad 0 deja esa sublista sin marcar nunca, y el supervisor lo
    // descubriría mirando por qué nadie llama a sus vigentes. Para apagarla
    // está el check de la sublista.
    const intensidades: [string, number | undefined][] = [
      ['vigentes', this.form.intensidadVigentes],
      ['rotas', this.form.intensidadRotas],
      ['contacto directo', this.form.intensidadContactoDirecto]
    ];
    for (const [nombre, valor] of intensidades) {
      // Los rangos del Word: 1 a 5 en las dos de promesas, 1 a 10 en contacto
      // directo. El backend los valida igual; esto es para avisar antes.
      const tope = nombre === 'contacto directo' ? 10 : 5;
      if (!valor || valor < 1 || valor > tope) {
        this.error = `La intensidad de ${nombre} va de 1 a ${tope}.`;
        return;
      }
    }
    if (!this.form.vueltasPorCorte
        || this.form.vueltasPorCorte < 1 || this.form.vueltasPorCorte > 5) {
      this.error = 'Las vueltas por corte horario van de 1 a 5.';
      return;
    }
    // 0 MINUTOS ES UN VALOR VÁLIDO (REQ-023, hallazgo 4.2). El Word pone el rango
    // en "0 a 120 · al mismo cliente": 0 significa "sin espera entre dos intentos",
    // que es justo lo que se usa para probar las vueltas en poco tiempo. Antes la
    // pantalla lo rechazaba y no había forma de configurarlo.
    if (this.form.minutosEntreIntentos == null
        || this.form.minutosEntreIntentos < 0 || this.form.minutosEntreIntentos > 120) {
      this.error = 'Los minutos mínimos entre dos intentos van de 0 a 120. '
                 + '0 significa que no hay espera.';
      return;
    }
    if (!this.form.diasContactoSinPromesa
        || this.form.diasContactoSinPromesa < 1 || this.form.diasContactoSinPromesa > 10) {
      this.error = 'Los días de contacto sin promesa para reasignar van de 1 a 10.';
      return;
    }

    const payload: SeguimientoPeriodo = {
      ...this.form,
      segmentoValores: valores.join(','),
      // El ORDEN de la lista es la prioridad, así que se guarda tal cual está en
      // pantalla. Vacía = null y no '': el backend trata null como "sin filtro" y
      // así un período que nunca se configuró queda igual que antes.
      segmentoNivel2Prioridad: this.nivel2Elegidos.length ? this.nivel2Elegidos.join(',') : null
    };
    this.saving = true;

    const req = this.editMode && this.form.id
      ? this.seguimientoService.actualizarPeriodo(this.form.id, payload)
      : this.seguimientoService.crearPeriodo(payload);

    req.subscribe({
      next: (periodo: SeguimientoPeriodo) => {
        this.saving = false;
        this.showModal = false;
        this.cargarPeriodos();
        if (despues) {
          despues(periodo);
          return;
        }
        this.aviso = this.soloMarcado
          ? 'Marcado guardado. El minidiscador usa los valores nuevos en su próxima vuelta, sin regenerar la lista.'
          : (this.editMode ? 'Período actualizado' : 'Período guardado.');
      },
      error: err => {
        this.saving = false;
        this.error = err?.error?.mensaje || 'No se pudo guardar el período';
      }
    });
  }

  // ==================== ACTIVAR / CERRAR ====================

  activar(p: SeguimientoPeriodo): void {
    if (!p.id) return;
    // Activar genera el padrón y reparte la lista del día: no es un botón de prueba.
    if (!confirm(
      `¿Activar el período ${p.mes}/${p.anio}?\n\n`
      + 'Se genera el padrón del segmento y se reparte la lista de hoy entre los '
      + 'asesores. Desde ese momento empiezan a ver clientes.'
    )) return;
    this.activarSinConfirmar(p);
  }

  /**
   * La activación en sí, sin el confirm.
   *
   * Aparte porque "Guardar y activar" ya preguntó al guardar: volver a preguntar
   * dos veces por el mismo gesto es ruido (hallazgo A5).
   *
   * Si falla, el período se queda en BORRADOR con el motivo a la vista. Eso es lo
   * que pide el plan 4.3: lo configurado no se pierde y se puede reintentar sin
   * volver a llenar el formulario.
   */
  private activarSinConfirmar(p: SeguimientoPeriodo): void {
    if (!p.id) return;
    this.error = null;
    this.saving = true;
    // ACTIVAR TARDA MINUTOS y hasta ahora la pantalla no lo decia: el 14/12 se
    // quedo en gris los 3m35s que tardo el padron (2805 clientes) mas el reparto
    // (2395 items), el supervisor creyo que se habia colgado, recargo y volvio a
    // apretar Activar. [disabled]="saving" no lo evita, porque al recargar la
    // pantalla arranca de cero. El segundo pedido choco contra el primero y murio
    // con "Lock wait timeout exceeded". Por eso hace falta decirlo a la vista.
    this.activando = p.id;
    this.seguimientoService.activarPeriodo(p.id).subscribe({
      next: () => {
        this.saving = false;
        this.activando = null;
        // HALLAZGO de QA: decía "padrón generado y lista repartida" siempre, incluso
        // cuando la lista salía con cero clientes (pasa si el padrón no tiene a nadie
        // con promesa en ventana). El aviso definitivo lo pone la cobertura, que es
        // la que sabe cuántos items hay de verdad.
        this.aviso = 'Período activado. Calculando el reparto de hoy…';
        this.cargarPeriodos();
        this.avisarDelReparto(p.id!);
      },
      error: err => {
        this.saving = false;
        this.activando = null;
        this.error = (err?.error?.message || err?.error?.mensaje
          || 'No se pudo activar el período')
          + ' El período queda en BORRADOR: corrige y vuelve a activarlo.';
      }
    });
  }

  cerrar(p: SeguimientoPeriodo): void {
    if (!p.id) return;
    // Cerrar no se deshace: el backend no reactiva un CERRADO y no cabe otro período
    // para la misma subcartera y mes, así que ese mes se queda sin seguimiento.
    if (!confirm(
      `¿Cerrar el período ${p.mes}/${p.anio}?\n\n`
      + 'ESTO NO SE PUEDE DESHACER: un período cerrado no se vuelve a activar y no se '
      + 'puede crear otro para el mismo mes y subcartera. Los asesores dejan de ver '
      + 'los clientes de este período.'
    )) return;
    this.error = null;
    this.saving = true;
    this.seguimientoService.cerrarPeriodo(p.id).subscribe({
      next: () => {
        this.saving = false;
        this.aviso = 'Período cerrado.';
        this.cargarPeriodos();
      },
      error: err => {
        this.saving = false;
        this.error = err?.error?.mensaje || 'No se pudo cerrar el período';
      }
    });
  }

  regenerarLista(p: SeguimientoPeriodo): void {
    if (!p.id) return;
    if (!confirm(
      '¿Regenerar la lista de hoy?\n\n'
      + 'Se vuelve a calcular el reparto de hoy entre los asesores.'
    )) return;
    this.error = null;
    this.saving = true;
    this.seguimientoService.regenerarListaDeHoy(p.id).subscribe({
      next: () => {
        this.saving = false;
        // HALLAZGO 4.9: antes el aviso final lo pisaba el del reparto, que dice
        // "Período activado…". Regenerar NO activa nada: rehace la lista del día de
        // un período que ya estaba activo, y decir "activado" hacía pensar al
        // supervisor que había vuelto a arrancar el mes.
        this.aviso = 'Lista de hoy regenerada.';
        this.avisarDelReparto(p.id!, 'Lista de hoy regenerada.');
      },
      error: err => {
        this.saving = false;
        this.error = err?.error?.mensaje || 'No se pudo regenerar la lista';
      }
    });
  }

  // ==================== COBERTURA ====================

  /**
   * COBERTURA ABRE SU PANTALLA, no una tarjeta al pie de esta.
   *
   * Lo que el supervisor mira de un mes en marcha —cuántos clientes se repartieron,
   * cómo va cada sublista, cómo va cada asesor y si hay que recalcular el reparto—
   * no es configuración y no se mira una vez: se deja abierto mientras el equipo
   * trabaja. Ahí se refresca solo y las cifras van avanzando a la vista.
   *
   * Se llega abriendo el período del mes o con su botón; las dos cosas pasan por
   * aquí.
   */
  verCobertura(p: SeguimientoPeriodo): void {
    if (!p.id) return;
    this.router.navigate(['/admin/maintenance/seguimiento-periodos/cobertura', p.id]);
  }

  /**
   * LO QUE DE VERDAD PASÓ AL ACTIVAR O AL REGENERAR, con los números a la vista.
   *
   * Se pide la cobertura solo para contar: "activado" a secas no dice si la lista
   * salió con clientes, y una lista vacía con el período encendido es justo el caso
   * en el que el supervisor tiene que volver a revisar las sublistas. La pantalla
   * de Cobertura no se abre sola: a dónde ir lo decide él.
   *
   * @param encabezado lo que de verdad pasó, cuando no fue "activar". Regenerar la
   *        lista de un período que YA estaba activo no lo activa otra vez, y decir
   *        "Período activado" hacía pensar que el mes había vuelto a arrancar
   *        (hallazgo 4.9).
   */
  private avisarDelReparto(idPeriodo: number, encabezado?: string): void {
    this.seguimientoService.cobertura(idPeriodo).subscribe({
      next: c => {
        const resumen = this.resumenDelReparto(c);
        this.aviso = encabezado
          ? encabezado + ' ' + resumen.replace(/^Período activado[,:]?\s*/, '')
          : resumen;
        this.avisarDeLosSinFicha(idPeriodo);
      },
      // Que no se pueda contar no es un fallo de la activación, que ya salió bien:
      // se deja el aviso que puso quien llamó y Cobertura dirá el resto.
      error: () => {}
    });
  }

  /**
   * LOS QUE TIENEN EL PERMISO PERO NO LA FICHA (23/12).
   *
   * Hasta hoy esto IMPEDÍA activar el período: el backend lanzaba
   * "No se puede activar: N asesor(es) con rol en la subcartera no tienen ficha
   * vigente en Personal". El daño que evitaba era real —esa persona veía la
   * tarjeta de Seguimiento y su lista vacía todo el mes— pero el remedio era
   * desproporcionado: cinco permisos viejos dejaban sin trabajar a todos los demás
   * asesores durante el mes entero.
   *
   * Ahora el período se activa y el dato se dice aquí. El daño se corrigió donde
   * estaba: a quien no tiene ficha ya no se le muestra la tarjeta (ver
   * conSeguimiento en agent-status-dashboard).
   *
   * Si el diagnóstico falla no se dice nada: la activación ya salió bien y esto es
   * un aviso, no parte del resultado.
   */
  private avisarDeLosSinFicha(idPeriodo: number): void {
    this.seguimientoService.diagnosticoReparto(idPeriodo).subscribe({
      next: d => {
        const sin = d?.sinFichaEnPersonal ?? [];
        if (!sin.length) return;
        this.aviso = (this.aviso ? this.aviso + ' ' : '')
          + `Ojo: ${sin.length} asesor(es) tienen el rol de esta subcartera pero no ficha `
          + 'vigente en Personal, así que no recibirán ningún cliente ni verán la tarjeta de '
          + `Seguimiento (id de usuario: ${sin.join(', ')}). Que RR.HH. los registre en `
          + 'Personal, o quítales el rol de la subcartera.';
      },
      error: () => {}
    });
  }

  /** El resumen en una línea, con el caso vacío dicho como lo que es. */
  private resumenDelReparto(c: CoberturaSeguimiento | null): string {
    const items = c?.lista?.totalItems ?? 0;
    const asesores = c?.lista?.totalAsesores ?? 0;
    if (items === 0) {
      return 'Período activado, pero la lista de hoy salió VACÍA: hay padrón, y ninguno de '
           + 'esos clientes tiene hoy promesa en ventana ni entra como contacto directo. '
           + 'Revisa las sublistas del período y los teléfonos activos.';
    }
    if (asesores === 0) {
      return `Período activado con ${items} cliente(s) en la lista de hoy, pero sin asesores: `
           + 'nadie tiene ficha vigente en Personal para esta subcartera.';
    }
    return `Período activado: ${items} cliente(s) repartidos entre ${asesores} asesor(es).`;
  }

  // ==================== HORARIOS ====================

  /**
   * Trae también los inactivos: el supervisor tiene que poder ver y reactivar
   * un tramo apagado, no solo los que están en uso.
   */
  private cargarHorarios(): void {
    if (!this.selectedSubcartera) return;
    this.recordatoriosService.obtenerHorarios(this.selectedSubcartera, true).subscribe({
      next: h => this.horarios = h,
      error: () => this.error = 'No se pudieron cargar los horarios'
    });
  }

  nuevoHorario(): void {
    if (!this.selectedSubcartera) return;
    this.horarioForm = { ...this.horarioVacio(), idSubcartera: this.selectedSubcartera };
    this.editModeHorario = false;
    this.showModalHorario = true;
  }

  editarHorario(h: ConfiguracionHorarioRecordatorio): void {
    this.horarioForm = {
      ...h,
      horaInicio: this.horaParaInput(h.horaInicio),
      horaFin: this.horaParaInput(h.horaFin)
    };
    this.editModeHorario = true;
    this.showModalHorario = true;
  }

  cerrarModalHorario(): void {
    this.showModalHorario = false;
    this.horarioForm = this.horarioVacio();
  }

  guardarHorario(): void {
    this.error = null;
    if (this.horarioForm.horaFin <= this.horarioForm.horaInicio) {
      this.error = 'La hora de fin tiene que ser posterior a la de inicio';
      return;
    }
    this.saving = true;
    this.recordatoriosService.guardarHorario({
      ...this.horarioForm,
      horaInicio: this.horaParaBackend(this.horarioForm.horaInicio),
      horaFin: this.horaParaBackend(this.horarioForm.horaFin)
    }).subscribe({
      next: () => {
        this.saving = false;
        this.cerrarModalHorario();
        this.aviso = 'Horario guardado.';
        this.cargarHorarios();
      },
      error: err => {
        this.saving = false;
        // HALLAZGO 6.5: el back manda 'message' y aqui se leia 'mensaje', asi que el
        // motivo real del rechazo -por ejemplo "el horario se pisa con otro"- se
        // perdia y el supervisor veia siempre el texto generico.
        this.error = err?.error?.message || err?.error?.mensaje
          || 'No se pudo guardar el horario';
      }
    });
  }

  eliminarHorario(h: ConfiguracionHorarioRecordatorio): void {
    if (!h.id) return;
    if (!confirm(`¿Eliminar el horario ${this.horaParaInput(h.horaInicio)} - ${this.horaParaInput(h.horaFin)}?`)) {
      return;
    }
    this.recordatoriosService.eliminarHorario(h.id).subscribe({
      next: () => {
        this.aviso = 'Horario eliminado.';
        this.cargarHorarios();
      },
      error: () => this.error = 'No se pudo eliminar el horario'
    });
  }

  alternarHorario(h: ConfiguracionHorarioRecordatorio): void {
    if (!h.id) return;
    this.error = null;
    this.recordatoriosService.cambiarEstadoHorario(h.id, !h.activo).subscribe({
      next: () => this.cargarHorarios(),
      // EL MOTIVO SE MUESTRA. Encender un corte que empieza dentro de 10 minutos
      // se rechaza, y con el texto genérico el supervisor volvía a darle al botón
      // sin entender qué pasaba.
      error: err => this.error = err?.error?.message || err?.error?.mensaje
        || 'No se pudo cambiar el estado del horario'
    });
  }

  /** '08:00:00' -> '08:00' (lo que espera un <input type="time">). */
  horaParaInput(hora?: string): string {
    if (!hora) return '08:00';
    const p = hora.split(':');
    return `${p[0]}:${p[1]}`;
  }

  /** '08:00' -> '08:00:00' (lo que espera el LocalTime del backend). */
  private horaParaBackend(hora: string): string {
    if (!hora) return '08:00:00';
    return hora.split(':').length === 2 ? `${hora}:00` : hora;
  }

  private horarioVacio(): ConfiguracionHorarioRecordatorio {
    return {
      idSubcartera: 0,
      horaInicio: '08:00',
      horaFin: '09:00',
      descripcion: '',
      activo: true
    };
  }

  // ==================== HELPERS DE VISTA ====================

  nombreMes(mes?: number): string {
    const meses = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                   'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return mes && mes >= 1 && mes <= 12 ? meses[mes] : '-';
  }

  claseEstado(estado?: string): string {
    switch (estado) {
      case 'ACTIVO': return 'chip chip-activo';
      case 'BORRADOR': return 'chip chip-borrador';
      case 'CERRADO': return 'chip chip-cerrado';
      default: return 'chip';
    }
  }

  /** El nombre de la subcartera elegida, para el título de las pantallas. */
  get nombreSubcartera(): string {
    const s = this.filteredSubPortfolios.find(x => x.id === this.selectedSubcartera);
    return s ? s.subPortfolioName : '';
  }

  /**
   * Con el período ACTIVO solo se puede tocar el bloque de MARCADO (hallazgo 4.1).
   * La pantalla deshabilita todo lo demás y lo dice.
   */
  soloMarcado = false;

  /**
   * GUARDAR Y ACTIVAR, el único botón del formulario (3.1).
   *
   * Crea el período y lo activa en un solo gesto. Si la activación falla —el mejor
   * estado del mes sin recalcular, un asesor sin ficha en Personal— el período
   * queda en BORRADOR con el motivo a la vista, que es lo que pide el plan 4.3: no
   * se pierde lo configurado y se puede reintentar.
   */
  guardarYActivar(): void {
    this.guardar(periodo => {
      if (!periodo?.id) return;
      this.activarSinConfirmar(periodo);
    });
  }

  /** Todos los horarios apagados: la subcartera queda sin ventana de atención. */
  get sinHorarioActivo(): boolean {
    return this.horarios.length > 0 && !this.horarios.some(h => h.activo);
  }

  descartarAviso(): void {
    this.aviso = null;
    this.error = null;
  }

  private vacio(): SeguimientoPeriodo {
    return {
      idSubcartera: 0,
      segmentoFuente: 'ESTADO_CLIENTE_CALCULADO',
      // HALLAZGO A4: estos dos pisaban los valores del Word. El formulario se abría
      // con el mejor estado HISTÓRICO y 0 días hacia adelante, así que por más que el
      // back tuviera los defaults correctos, lo que se guardaba era lo de la
      // pantalla. El Word pide el mejor estado DEL MES con CD y PR, y 2 días.
      // El campo ya no se elige en la pantalla (07/12): es siempre el mejor estado
      // del mes. Y los valores quedaron en CD solo: PR como estado salio del
      // segmento porque el padron ahora se arma tambien de las promesas, asi que el
      // que tiene algo que cobrar entra por su promesa y no por su estado.
      segmentoCampo: 'mejor_estado_mes',
      segmentoValores: 'CD',
      incluyeVencidas: true,
      incluyeVigentes: true,
      incluyeContactoDirecto: true,
      diasVigentesAdelante: 2,
      idGrupoAsesores: null,
      // Los mismos valores por defecto que la base: así el formulario no los
      // cambia por el hecho de abrirse.
      intensidadVigentes: 2,
      intensidadRotas: 3,
      intensidadContactoDirecto: 5,
      vueltasPorCorte: 2,
      // Los valores del Word (pantalla 1): 20 minutos, 2 días hacia adelante y el
      // segmento por el mejor estado DEL MES con CD y PR.
      minutosEntreIntentos: 20,
      diasContactoSinPromesa: 3,
      diasLiberarHuerfanos: 3,
      bajaPorPagoCumplido: true,
      bajaPorCuotasMes: true
    };
  }
}
