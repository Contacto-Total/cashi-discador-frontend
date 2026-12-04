import { Component, OnInit, inject } from '@angular/core';
import { MenuPermissionService } from '../../../core/services/menu-permission.service';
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
  RecalculoReparto,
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
 * Seguimiento: la única pantalla de configuración del módulo.
 *
 * El diseño sigue los prototipos aprobados Main.dc.html y Cobertura.dc.html
 * (punto 3 del plan del 04/12). Lo que se quitó, y por qué:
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

  private readonly menusAcc = inject(MenuPermissionService);

  /** REQ-058: estas acciones se dan por rol en Configuración Menú › Acciones. */
  puede(accion: 'CREAR' | 'EDITAR' | 'ACTIVAR' | 'BAJA' | 'HORARIOS'): boolean {
    return this.menusAcc.puede('MANT_HORARIOS_RECORDATORIOS', accion);
  }

  readonly camposSegmento = CAMPOS_SEGMENTO;
  readonly estadosSegmento = ESTADOS_SEGMENTO;
  readonly etiquetasSublista = ETIQUETAS_SUBLISTA;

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

  constructor(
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

  /** Refresca los indicadores de Cobertura después de un recálculo. */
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

  etiquetaSublista(sublista: string): string {
    return this.etiquetasSublista[sublista] || sublista;
  }

  /** El nombre de la subcartera elegida, para el título de las pantallas. */
  get nombreSubcartera(): string {
    const s = this.filteredSubPortfolios.find(x => x.id === this.selectedSubcartera);
    return s ? s.subPortfolioName : '';
  }

  /**
   * El color de cada barra del desglose por sublista, como en el prototipo: azul
   * las vigentes, violeta las rotas y verde el contacto directo.
   */
  claseBarraSublista(sublista: string): string {
    switch (sublista) {
      case 'VIGENTE': return 'sp-barra-vigente';
      case 'ROTA': return 'sp-barra-rota';
      case 'CONTACTO_DIRECTO': return 'sp-barra-directo';
      default: return '';
    }
  }

  /**
   * EL AVISO DE RECÁLCULO, EN UNA LÍNEA (3.1).
   *
   * Antes eran cuatro viñetas con nombres, contadores, "movibles" y dos párrafos
   * de ayuda, y lo único que el supervisor tiene que decidir es si recalcula. Se
   * dicen las dos cosas que lo obligan a hacerlo: dueños que ya no están y
   * asesores que entraron sin clientes.
   */
  get avisoDeReparto(): string {
    const cesados = this.diagnostico?.cesados?.length ?? 0;
    const nuevos = this.diagnostico?.porDebajo?.length ?? 0;
    const partes: string[] = [];
    if (cesados > 0) {
      partes.push(cesados === 1
        ? '1 asesor que ya no está sigue siendo dueño de clientes'
        : `${cesados} asesores que ya no están siguen siendo dueños de clientes`);
    }
    if (nuevos > 0) {
      partes.push(nuevos === 1
        ? '1 asesor tiene menos clientes de los que le tocan'
        : `${nuevos} asesores tienen menos clientes de los que les tocan`);
    }
    const quienes = partes.length ? partes.join(' y ') : 'El reparto no está al día';
    return `${quienes}. El sistema no mueve nada: recalcular es tu decisión.`;
  }

  /**
   * Con el período ACTIVO solo se puede tocar el bloque de MARCADO (hallazgo 4.1).
   * La pantalla deshabilita todo lo demás y lo dice.
   */
  soloMarcado = false;

  /**
   * El nombre del asesor por su id, para no mostrar "id 41" en pantalla.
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
