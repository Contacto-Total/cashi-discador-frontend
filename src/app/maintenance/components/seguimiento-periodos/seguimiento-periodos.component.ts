import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { SeguimientoService } from '../../../core/services/seguimiento.service';
import {
  CAMPOS_SEGMENTO,
  CoberturaSeguimiento,
  DiagnosticoReparto,
  ESTADOS_SEGMENTO,
  ETIQUETAS_SUBLISTA,
  EstadoMotor,
  MOTIVOS_EXCLUSION,
  MOTIVOS_REASIGNACION,
  PadronCliente,
  RecalculoReparto,
  SeguimientoPeriodo
} from '../../../core/models/seguimiento.model';
import { AuthService } from '../../../core/services/auth.service';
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
 * Seguimiento: la única pantalla de configuración del módulo.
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
 * La baja manual del padrón vive dentro de Cobertura, no en una pestaña aparte:
 * se saca a un cliente mirando el avance del día, que es cuando se nota que
 * alguien no debería estar en la lista.
 *
 * Reemplaza a horarios-recordatorios, que además editaba las reglas de promesas
 * en configuracion_recordatorio_subcartera; esas reglas ahora viven en el
 * período y esa tabla quedó huérfana.
 */
@Component({
  selector: 'app-seguimiento-periodos',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './seguimiento-periodos.component.html',
  styleUrls: ['./seguimiento-periodos.component.css']
})
export class SeguimientoPeriodosComponent implements OnInit {

  readonly camposSegmento = CAMPOS_SEGMENTO;
  readonly estadosSegmento = ESTADOS_SEGMENTO;
  readonly motivosExclusion = MOTIVOS_EXCLUSION;
  readonly etiquetasSublista = ETIQUETAS_SUBLISTA;
  readonly motivosReasignacion = MOTIVOS_REASIGNACION;

  tab: 'periodos' | 'horarios' = 'periodos';

  tenants: Tenant[] = [];
  filteredPortfolios: Portfolio[] = [];
  filteredSubPortfolios: SubPortfolio[] = [];
  selectedTenant: number | null = null;
  selectedPortfolio: number | null = null;
  selectedSubcartera: number | null = null;

  periodos: SeguimientoPeriodo[] = [];
  grupos: GrupoAsesor[] = [];
  cobertura: CoberturaSeguimiento | null = null;
  periodoCobertura: number | null = null;

  // ==================== CESE E INGRESO (REQ-023) ====================

  /** Lo que el sistema señaló: no movió nada. Mover es el botón. */
  diagnostico: DiagnosticoReparto | null = null;
  vistaPrevia: RecalculoReparto | null = null;
  recalculando = false;
  /** Interruptor del motor en vuelo: encenderlo dos veces no es inocuo. */
  cambiandoMotor = false;

  // ==================== MINIDISCADOR ====================

  motor: EstadoMotor | null = null;
  /** El interruptor del motor es solo de ADMIN: el backend también lo exige. */
  readonly esAdmin: boolean;

  loading = false;
  saving = false;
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

  // ==================== BAJA MANUAL DEL PADRON ====================

  padron: PadronCliente[] = [];
  buscaPadron = '';
  cargandoPadron = false;
  mostrarPadron = false;
  /** documento -> marcado. Se limpia en cada búsqueda y después de cada baja. */
  elegidos: Record<string, boolean> = {};

  constructor(
    private seguimientoService: SeguimientoService,
    private campaignAdminService: CampaignAdminService,
    private recordatoriosService: RecordatoriosService,
    private tenantService: TenantService,
    private portfolioService: PortfolioService,
    private authService: AuthService
  ) {
    this.esAdmin = this.authService.hasAnyRole('ADMIN');
  }

  ngOnInit(): void {
    this.tenantService.getAllTenants().subscribe({
      next: tenants => this.tenants = tenants,
      error: () => this.error = 'No se pudieron cargar los inquilinos'
    });
    // El motor no depende de la subcartera: es uno para todo el backend. Se
    // consulta al abrir la pantalla para que el supervisor sepa si está marcando
    // antes de interpretar cualquier número.
    this.seguimientoService.estadoMotor().subscribe(m => this.motor = m);
  }

  // ==================== CASCADA ====================

  onTenantChange(): void {
    this.selectedPortfolio = null;
    this.selectedSubcartera = null;
    this.filteredPortfolios = [];
    this.filteredSubPortfolios = [];
    this.periodos = [];
    this.horarios = [];
    this.cobertura = null;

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
    this.cobertura = null;

    if (!this.selectedPortfolio) return;
    this.portfolioService.getActiveSubPortfoliosByPortfolio(this.selectedPortfolio).subscribe({
      next: subs => this.filteredSubPortfolios = subs,
      error: () => this.error = 'No se pudieron cargar las subcarteras'
    });
  }

  onSubcarteraChange(): void {
    this.cobertura = null;
    this.periodoCobertura = null;
    this.diagnostico = null;
    this.vistaPrevia = null;
    this.error = null;
    this.cerrarPadron();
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
    this.valoresSeleccionados = { CD: true, PR: true };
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
    if (!this.form.incluyeVencidas && !this.form.incluyeVigentes && !this.form.incluyeContactoDirecto) {
      this.error = 'El período tiene que incluir al menos una sublista: así no entraría nadie a la lista';
      return;
    }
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

    const payload: SeguimientoPeriodo = { ...this.form, segmentoValores: valores.join(',') };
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
        this.aviso = this.editMode ? 'Período actualizado' : 'Período creado en BORRADOR. Actívalo para generar el padrón.';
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
    this.seguimientoService.activarPeriodo(p.id).subscribe({
      next: () => {
        this.saving = false;
        // HALLAZGO de QA: decía "padrón generado y lista repartida" siempre, incluso
        // cuando la lista salía con cero clientes (pasa si el padrón no tiene a nadie
        // con promesa en ventana). El aviso definitivo lo pone la cobertura, que es
        // la que sabe cuántos items hay de verdad.
        this.aviso = 'Período activado. Cargando la cobertura de hoy…';
        this.cargarPeriodos();
        this.verCobertura(p, true);
      },
      error: err => {
        this.saving = false;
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
        // HALLAZGO 4.9: antes el aviso final lo pisaba el de verCobertura, que dice
        // "Período activado…". Regenerar NO activa nada: rehace la lista del día de
        // un período que ya estaba activo, y decir "activado" hacía pensar al
        // supervisor que había vuelto a arrancar el mes.
        this.aviso = 'Lista de hoy regenerada.';
        this.verCobertura(p, true, 'Lista de hoy regenerada.');
      },
      error: err => {
        this.saving = false;
        this.error = err?.error?.mensaje || 'No se pudo regenerar la lista';
      }
    });
  }

  // ==================== COBERTURA ====================

  /**
   * @param encabezado lo que de verdad pasó, cuando no fue "activar". Regenerar la
   *        lista de un período que YA estaba activo no lo activa otra vez, y decir
   *        "Período activado" hacía pensar que el mes había vuelto a arrancar
   *        (hallazgo 4.9).
   */
  verCobertura(p: SeguimientoPeriodo, avisarDelReparto = false, encabezado?: string): void {
    if (!p.id) return;
    if (this.periodoCobertura !== p.id) {
      // Otro período: el padrón que estaba a la vista es de otro mes.
      this.cerrarPadron();
    }
    this.periodoCobertura = p.id;
    this.vistaPrevia = null;
    this.seguimientoService.cobertura(p.id).subscribe({
      next: c => {
        this.cobertura = c;
        if (avisarDelReparto) {
          const resumen = this.resumenDelReparto(c);
          this.aviso = encabezado
            ? encabezado + ' ' + resumen.replace(/^Período activado[,:]?\s*/, '')
            : resumen;
        }
      },
      error: () => this.error = 'No se pudo cargar la cobertura'
    });
    this.cargarDiagnostico(p.id);
  }

  /** Lo que de verdad pasó al activar o regenerar, con los números a la vista. */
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

  // ==================== CESE E INGRESO (REQ-023) ====================

  /**
   * El diagnóstico solo señala. Un fallo aquí no es un error de la pantalla:
   * la cobertura se sigue viendo y el aviso simplemente no aparece.
   */
  private cargarDiagnostico(idPeriodo: number): void {
    this.diagnostico = null;
    this.seguimientoService.diagnosticoReparto(idPeriodo).subscribe({
      next: d => this.diagnostico = d,
      error: () => this.diagnostico = null
    });
  }

  verVistaPrevia(): void {
    if (!this.periodoCobertura) return;
    this.recalculando = true;
    this.seguimientoService.vistaPreviaRecalculo(this.periodoCobertura).subscribe({
      next: r => {
        this.recalculando = false;
        this.vistaPrevia = r;
        if (r.movimientos.length === 0) {
          this.aviso = 'No hay nada que mover: ningún cliente se puede reasignar sin romper una '
                     + 'promesa o una gestión ya conectada.';
        }
      },
      error: err => {
        this.recalculando = false;
        this.error = err?.error?.mensaje || 'No se pudo calcular la vista previa';
      }
    });
  }

  /**
   * Aplica el recálculo. Se confirma porque mueve clientes de un asesor a otro
   * en medio del mes y eso le cambia la lista a gente que está trabajando.
   */
  recalcular(): void {
    if (!this.periodoCobertura || !this.vistaPrevia) return;
    const n = this.vistaPrevia.movimientos.length;
    if (n === 0) return;
    if (!confirm(
      `¿Mover ${n} cliente(s) de asesor?\n\n`
      + 'Los asesores que los reciben los ven en su lista desde la próxima vuelta del '
      + 'minidiscador, y les sale el aviso en su tarjeta. No se toca ningún cliente con '
      + 'promesa en juego ni con gestión conectada este mes.'
    )) return;

    this.recalculando = true;
    this.seguimientoService.recalcularReparto(this.periodoCobertura).subscribe({
      next: r => {
        this.recalculando = false;
        this.vistaPrevia = null;
        this.aviso = `${r.movimientos.length} cliente(s) reasignados.`;
        const id = this.periodoCobertura!;
        this.cargarDiagnostico(id);
        this.verCoberturaDeNuevo();
      },
      error: err => {
        this.recalculando = false;
        this.error = err?.error?.mensaje || 'No se pudo recalcular el reparto';
      }
    });
  }

  // ==================== MINIDISCADOR ====================

  /**
   * Prende y apaga el minidiscador en caliente.
   *
   * Arranca apagado por configuración, para que subir el jar a un discador en
   * producción no empiece a marcar solo. Apagarlo no cuelga lo que ya está en
   * vuelo: deja de marcar más.
   */
  alternarMotor(): void {
    if (!this.motor || !this.esAdmin) return;
    const prender = !this.motor.habilitado;
    if (prender && !confirm(
      '¿Encender el minidiscador?\n\n'
      + 'Desde ese momento empieza a marcar números reales a los clientes de los asesores '
      + 'que estén en estado Seguimiento.'
    )) return;

    this.error = null;
    this.cambiandoMotor = true;
    this.seguimientoService.habilitarMotor(prender).subscribe({
      next: m => {
        this.cambiandoMotor = false;
        this.motor = m;
        this.aviso = prender
          ? 'Minidiscador encendido.'
          : 'Minidiscador apagado: no marca más. Lo que está en vuelo termina.';
      },
      error: err => {
        this.cambiandoMotor = false;
        this.error = err?.error?.mensaje || err?.error?.message
                  || 'No se pudo cambiar el estado del motor';
      }
    });
  }

  // ==================== BAJA MANUAL DEL PADRON ====================

  alternarPadron(): void {
    this.mostrarPadron = !this.mostrarPadron;
    if (this.mostrarPadron) {
      this.cargarPadron();
    }
  }

  private cerrarPadron(): void {
    this.mostrarPadron = false;
    this.padron = [];
    this.buscaPadron = '';
    this.elegidos = {};
  }

  /**
   * Sin texto trae los primeros activos; con texto busca por documento o nombre
   * e incluye a los que ya salieron, con su motivo.
   */
  cargarPadron(): void {
    if (!this.periodoCobertura) return;
    this.cargandoPadron = true;
    this.elegidos = {};
    this.seguimientoService.padron(this.periodoCobertura, this.buscaPadron).subscribe({
      next: filas => {
        this.padron = filas;
        this.cargandoPadron = false;
      },
      error: () => {
        this.error = 'No se pudo cargar el padrón';
        this.cargandoPadron = false;
      }
    });
  }

  get documentosElegidos(): string[] {
    return Object.keys(this.elegidos).filter(d => this.elegidos[d]);
  }

  /**
   * La baja no se puede deshacer desde la pantalla: altasDiarias no reabre a
   * quien ya salió del padrón. Por eso se pregunta antes.
   */
  darDeBaja(): void {
    const documentos = this.documentosElegidos;
    if (!this.periodoCobertura || documentos.length === 0) return;
    if (!confirm(
      `¿Sacar ${documentos.length} cliente(s) del padrón? Se descarta lo que tengan ` +
      `pendiente en la lista de hoy y no vuelven a entrar este mes.`)) {
      return;
    }

    this.saving = true;
    this.seguimientoService.bajaManual(this.periodoCobertura, documentos).subscribe({
      next: r => {
        this.saving = false;
        const n = r?.excluidos ?? 0;
        this.aviso = n > 0
          ? `${n} cliente(s) dados de baja del padrón.`
          : (r?.mensaje || 'Ninguno de esos clientes estaba activo en el padrón.');
        this.cargarPadron();
        this.verCoberturaDeNuevo();
      },
      error: err => {
        this.saving = false;
        this.error = err?.error?.mensaje || 'No se pudo dar de baja';
      }
    });
  }

  /** Refresca los indicadores después de una baja, sin cerrar el padrón. */
  private verCoberturaDeNuevo(): void {
    if (!this.periodoCobertura) return;
    this.seguimientoService.cobertura(this.periodoCobertura).subscribe({
      next: c => this.cobertura = c,
      error: () => {}
    });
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
    this.recordatoriosService.cambiarEstadoHorario(h.id, !h.activo).subscribe({
      next: () => this.cargarHorarios(),
      error: () => this.error = 'No se pudo cambiar el estado del horario'
    });
  }

  crearHorariosDefecto(): void {
    if (!this.selectedSubcartera) return;
    if (!confirm('Esto crea los horarios por defecto (8-9am, 2-3pm, 5-6pm) y borra los que ya existan. ¿Continuar?')) {
      return;
    }
    this.saving = true;
    this.recordatoriosService.crearHorariosDefecto(this.selectedSubcartera).subscribe({
      next: () => {
        this.saving = false;
        this.aviso = 'Horarios por defecto creados.';
        this.cargarHorarios();
      },
      error: () => {
        this.saving = false;
        this.error = 'No se pudieron crear los horarios por defecto';
      }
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

  etiquetaMotivo(motivo: string): string {
    return this.motivosExclusion[motivo] || motivo;
  }

  etiquetaSublista(sublista: string): string {
    return this.etiquetasSublista[sublista] || sublista;
  }

  etiquetaReasignacion(motivo: string): string {
    return this.motivosReasignacion[motivo] || motivo;
  }

  /** Total de clientes que cambiaron de manos hoy. */
  /**
   * Con el período ACTIVO solo se puede tocar el bloque de MARCADO (hallazgo 4.1).
   * La pantalla deshabilita todo lo demás y lo dice.
   */
  soloMarcado = false;

  /**
   * El nombre del asesor por su id, para no mostrar "id 41" en pantalla
   * (hallazgo 6.7).
   *
   * Sale de la cobertura, que ya trae el nombre de cada asesor con items hoy. Si
   * no está —un cesado sin items— se cae al id, que es mejor que nada.
   */
  nombreAsesor(idAsesor: number | null | undefined): string {
    if (idAsesor == null) return 'sin dueño';
    const enCobertura = (this.cobertura?.asesores || [])
      .find(a => a.idAsesor === idAsesor);
    if (enCobertura?.asesor) return enCobertura.asesor;
    const enDiagnostico = [
      ...(this.diagnostico?.cesados || []),
      ...(this.diagnostico?.porEncima || []),
      ...(this.diagnostico?.porDebajo || [])
    ].find(c => c.idAsesor === idAsesor);
    return enDiagnostico?.nombre || ('id ' + idAsesor);
  }

  /** Varios nombres separados por coma. */
  nombresDeAsesores(ids: number[] | null | undefined): string {
    if (!ids || ids.length === 0) return '';
    return ids.map(id => this.nombreAsesor(id)).join(', ');
  }

  /**
   * La tarjeta "Reasignados" del prototipo: cambios de dueño DE VERDAD
   * (hallazgo 5.7).
   *
   * Lo calcula el backend, que es el que distingue los motivos. Sumar todos los
   * motivos contaba también GENERACION -la primera asignación del mes- y CASCADA
   * -el cliente que pasó de una sublista a otra-, así que el día 1 la tarjeta
   * decía "742 reasignados" cuando en realidad no se le había quitado un cliente
   * a nadie.
   */
  /**
   * GUARDAR Y ACTIVAR, el botón del Word (hallazgo A5).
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

  get totalReasignados(): number {
    return this.cobertura?.reasignados ?? 0;
  }

  /**
   * Hay algo que el supervisor tenga que resolver: un dueño cesado deja a sus
   * clientes sin llamar, y un asesor nuevo entra con cero.
   */
  get hayQueRecalcular(): boolean {
    return !!this.diagnostico?.requiereRecalculo;
  }

  descripcionSegmento(p: SeguimientoPeriodo): string {
    const campo = this.camposSegmento.find(c => c.valor === p.segmentoCampo);
    return `${campo ? campo.etiqueta : p.segmentoCampo} = ${p.segmentoValores || '(todos)'}`;
  }

  descripcionPromesas(p: SeguimientoPeriodo): string {
    const partes: string[] = [];
    if (p.incluyeVigentes) {
      const d = p.diasVigentesAdelante || 0;
      partes.push(d === 0 ? 'vigentes que vencen hoy' : `vigentes (hoy + ${d} días)`);
    }
    if (p.incluyeVencidas) {
      partes.push('rotas del mes (sin ayer)');
    }
    if (p.incluyeContactoDirecto) {
      partes.push('contacto directo');
    }
    return partes.length ? partes.join(' + ') : 'ninguna';
  }

  nombreGrupo(idGrupo?: number | null): string {
    if (!idGrupo) return 'Todos los asesores de la subcartera';
    const g = this.grupos.find(x => x.id === idGrupo);
    return g ? g.nombre : `Grupo ${idGrupo}`;
  }

  /** Todos los horarios apagados: la subcartera queda sin ventana de atención. */
  get sinHorarioActivo(): boolean {
    return this.horarios.length > 0 && !this.horarios.some(h => h.activo);
  }

  /** El trabajado del día: completadas sobre asignadas. */
  avance(a: { asignados: number; completadas: number }): number {
    if (!a.asignados) return 0;
    return Math.round((a.completadas / a.asignados) * 100);
  }

  /** Lo mismo para una fila del desglose por sublista. */
  avanceSublista(d: { total: number; completadas: number }): number {
    if (!d.total) return 0;
    return Math.round((d.completadas / d.total) * 100);
  }

  /** Resumen de la marcación, para la fila de la tabla de períodos. */
  descripcionMarcado(p: SeguimientoPeriodo): string {
    return `${p.intensidadVigentes ?? '-'} / ${p.intensidadRotas ?? '-'} / `
         + `${p.intensidadContactoDirecto ?? '-'} · ${p.vueltasPorCorte ?? '-'} vuelta(s) · `
         + `${p.minutosEntreIntentos ?? '-'} min`;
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
      segmentoCampo: 'mejor_estado_mes',
      segmentoValores: 'CD,PR',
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
