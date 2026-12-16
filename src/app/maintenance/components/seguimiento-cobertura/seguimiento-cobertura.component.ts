import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, interval } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { MenuPermissionService } from '../../../core/services/menu-permission.service';
import { SeguimientoService } from '../../../core/services/seguimiento.service';
import {
  CoberturaAsesor,
  CorteDelAsesor,
  CoberturaSeguimiento,
  DesgloseSublista,
  DiagnosticoReparto,
  ETIQUETAS_SUBLISTA,
  RecalculoReparto,
  SeguimientoPeriodo
} from '../../../core/models/seguimiento.model';
import { PortfolioService } from '../../services/portfolio.service';
import { BotonDirective } from '../../../shared/ui/boton.directive';
import { CajaTarjetasDirective } from '../../../shared/ui/caja-tarjetas.directive';
import { CifraDirective } from '../../../shared/ui/cifra.directive';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { TarjetaDirective } from '../../../shared/ui/tarjeta.directive';
import { TarjetaLuzDirective } from '../../../shared/ui/tarjeta-luz.directive';
import { TituloTarjetaComponent } from '../../../shared/ui/titulo-tarjeta.component';
// El vocabulario de tabla del rediseño: cabeceras, celdas y vacío con los `!` que
// hacen falta para ganarle al tema antiguo, que pinta las tablas con !important.
import { TABLA, TABLA_CAJA, TD, TD_1, TD_NUM, TH, TH_NUM, THEAD, TR, VACIO } from '../../../features/asistencia/ui/clases';

/** El orden de la cascada y el color de cada sublista. */
const SUBLISTAS: { clave: string; color: string }[] = [
  // Las tres ranuras categóricas del sistema (--c-1, --c-2, --c-3). NO se usan los
  // colores de estado (--ok, --am, --ro): esos significan bien/aviso/mal, y aquí el
  // color es identidad, no estado. El par azul+violeta del prototipo no pasó la
  // comprobación de daltonismo (ΔE 2,3 en protanopia); estas tres sí, en claro y en
  // oscuro.
  { clave: 'VIGENTE', color: 'var(--c-1)' },
  { clave: 'ROTA', color: 'var(--c-2)' },
  { clave: 'CONTACTO_DIRECTO', color: 'var(--c-3)' }
];

/**
 * COBERTURA: pantalla propia, no una tarjeta más al pie de la configuración.
 *
 * Es lo que el supervisor mira mientras su equipo trabaja —cuántos clientes se
 * repartieron, cómo va cada sublista y cómo va cada asesor— y eso no es
 * configuración: se abre desde el período del mes o desde su botón, se refresca
 * sola cada {@link SEGUNDOS} segundos y las cifras llegan rodando hasta el valor
 * nuevo, para que el avance se vea sin tener que recargar.
 *
 * Del refresco, dos cosas que no son adorno:
 *
 *  - NO HAY ESQUELETO NI GIRO AL REFRESCAR. La foto anterior se queda en pantalla
 *    hasta que llega la nueva; parpadear un «Cargando…» cada diez segundos hace la
 *    pantalla inservible para lo que es, que es tenerla abierta mirando.
 *  - LO QUE CAMBIÓ SE ENCIENDE un instante. Con veinte números en pantalla, que uno
 *    pase de 13 a 14 no se nota; el destello y la cifra rodando lo delatan.
 *
 * El recálculo del reparto (cese e ingreso) se vino con ella: se decide mirando
 * estos números, no al configurar el mes.
 */
@Component({
  selector: 'app-seguimiento-cobertura',
  standalone: true,
  imports: [
    CommonModule, LucideAngularModule, PageHeaderComponent, TarjetaDirective,
    TarjetaLuzDirective, TituloTarjetaComponent, BotonDirective, CifraDirective,
    CajaTarjetasDirective
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './seguimiento-cobertura.component.html',
  styleUrls: ['./seguimiento-cobertura.component.css'],
  host: {
    class: 'cashi-pantalla cashi-luz-estado font-cashi @container/cob flex min-h-0 flex-1 flex-col gap-3 '
         + 'text-[.875rem] leading-[1.5] text-foreground antialiased',
    '[style.--tono]': 'tono()'
  }
})
export class SeguimientoCoberturaComponent implements OnInit, OnDestroy {

  /** Cada cuánto se vuelve a pedir la foto. */
  static readonly SEGUNDOS = 10;

  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(SeguimientoService);
  private readonly carteras = inject(PortfolioService);
  private readonly menusAcc = inject(MenuPermissionService);

  readonly segundos = SeguimientoCoberturaComponent.SEGUNDOS;
  readonly sublistas = SUBLISTAS;

  // Las clases de la tabla, para la plantilla.
  readonly TABLA_CAJA = TABLA_CAJA;
  readonly TABLA = TABLA;
  readonly THEAD = THEAD;
  readonly TR = TR;
  readonly TH = TH;
  readonly TH_NUM = TH_NUM;
  readonly TD = TD;
  readonly TD_NUM = TD_NUM;
  readonly TD_1 = TD_1;
  readonly VACIO = VACIO;

  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);

  readonly periodo = signal<SeguimientoPeriodo | null>(null);
  readonly subcartera = signal('');
  readonly cobertura = signal<CoberturaSeguimiento | null>(null);
  readonly diagnostico = signal<DiagnosticoReparto | null>(null);
  readonly vistaPrevia = signal<RecalculoReparto | null>(null);
  readonly recalculando = signal(false);

  /**
   * EL DIA DEL ASESOR ABIERTO: que hizo en cada corte (REQ-023).
   *
   * Se pide al abrirlo y no con la cobertura, que se refresca cada 10 segundos:
   * con doce asesores serian doce consultas mas en cada vuelta para un detalle
   * que casi nunca se mira.
   */
  readonly asesorAbierto = signal<number | null>(null);
  readonly diaDelAsesor = signal<CorteDelAsesor[]>([]);
  readonly cargandoDia = signal(false);

  /** Hora del último refresco, para que la pantalla diga de cuándo es lo que muestra. */
  readonly refrescadoEn = signal<Date | null>(null);
  /**
   * Sube con cada refresco y alterna entre 0 y 1: la línea del ciclo tiene dos
   * animaciones iguales con nombres distintos, y cambiarle el nombre es lo que la
   * reinicia (el mismo truco que la luz del Panel del asesor).
   */
  readonly ciclo = signal(0);
  /** Claves de lo que cambió en el último refresco: se encienden un instante. */
  readonly cambiados = signal<ReadonlySet<string>>(new Set());

  private idPeriodo = 0;
  private reloj?: Subscription;
  private apagar?: ReturnType<typeof setTimeout>;

  /** REQ-058: estas acciones se dan por rol en Configuración Menú › Acciones. */
  puede(accion: 'ACTIVAR'): boolean {
    return this.menusAcc.puede('MANT_HORARIOS_RECORDATORIOS', accion);
  }

  // ==================== CICLO DE VIDA ====================

  ngOnInit(): void {
    this.idPeriodo = Number(this.ruta.snapshot.paramMap.get('idPeriodo')) || 0;
    if (!this.idPeriodo) {
      this.cargando.set(false);
      this.error.set('No se indicó de qué período es la cobertura.');
      return;
    }

    this.api.obtenerPeriodo(this.idPeriodo).subscribe({
      next: p => {
        this.periodo.set(p);
        if (p.idSubcartera) this.nombreDeLaSubcartera(p.idSubcartera);
      },
      // El nombre del mes y de la subcartera son del título: sin ellos la pantalla
      // sigue sirviendo, así que esto no es un error que valga la pena mostrar.
      error: () => {}
    });

    this.pedirCobertura(true);
    this.cargarDiagnostico();
    this.reloj = interval(this.segundos * 1000).subscribe(() => this.pedirCobertura(false));
  }

  ngOnDestroy(): void {
    this.reloj?.unsubscribe();
    clearTimeout(this.apagar);
  }

  // ==================== LA FOTO ====================

  /**
   * @param primera en la primera carga un fallo deja la pantalla en error. En los
   *        refrescos se calla: perder un refresco suelto no es motivo para tirar la
   *        foto buena que el supervisor está mirando.
   */
  private pedirCobertura(primera: boolean): void {
    this.api.cobertura(this.idPeriodo).subscribe({
      next: c => {
        if (!primera) this.marcarLoQueCambio(this.cobertura(), c);
        this.cobertura.set(c);
        this.cargando.set(false);
        this.error.set(null);
        this.refrescadoEn.set(new Date());
        this.ciclo.update(n => (n + 1) % 2);
      },
      error: err => {
        if (!primera) return;
        this.cargando.set(false);
        this.error.set(err?.error?.mensaje || err?.error?.message
          || 'No se pudo cargar la cobertura de este período.');
      }
    });
  }

  refrescar(): void {
    this.pedirCobertura(false);
    this.cargarDiagnostico();
  }

  /**
   * Qué número es distinto del de hace diez segundos.
   *
   * Se compara contra la foto anterior y no contra lo que se pintó, porque lo que se
   * pintó puede estar a medio camino: la cifra rueda.
   */
  private marcarLoQueCambio(antes: CoberturaSeguimiento | null, ahora: CoberturaSeguimiento): void {
    if (!antes) return;
    const cambios = new Set<string>();

    if (antes.padronActivo !== ahora.padronActivo) cambios.add('lista');
    if (antes.padronExcluido !== ahora.padronExcluido) cambios.add('baja');
    if ((antes.lista?.totalItems ?? 0) !== (ahora.lista?.totalItems ?? 0)) cambios.add('repartidos');
    if ((antes.lista?.totalAsesores ?? 0) !== (ahora.lista?.totalAsesores ?? 0)) cambios.add('asesores');
    if ((antes.reasignados ?? 0) !== (ahora.reasignados ?? 0)) cambios.add('reasignados');

    for (const d of ahora.desglose || []) {
      const previo = (antes.desglose || []).find(x => x.sublista === d.sublista);
      if (!previo || previo.completadas !== d.completadas || previo.total !== d.total) {
        cambios.add('sub:' + d.sublista);
      }
    }
    for (const a of ahora.asesores || []) {
      const previo = (antes.asesores || []).find(x => x.idAsesor === a.idAsesor);
      if (!previo || previo.completadas !== a.completadas || previo.asignados !== a.asignados) {
        cambios.add('asesor:' + a.idAsesor);
      }
    }

    if (cambios.size === 0) return;
    this.cambiados.set(cambios);
    clearTimeout(this.apagar);
    this.apagar = setTimeout(() => this.cambiados.set(new Set()), 1600);
  }

  cambio(clave: string): boolean {
    return this.cambiados().has(clave);
  }

  private nombreDeLaSubcartera(id: number): void {
    this.carteras.getSubPortfolioById(id).subscribe({
      next: s => this.subcartera.set(s?.subPortfolioName || ''),
      error: () => {}
    });
  }

  // ==================== LO QUE PINTA LA PANTALLA ====================

  readonly titulo = computed(() => {
    const f = this.cobertura()?.fecha;
    return f ? 'Cobertura del ' + this.fecha(f) : 'Cobertura';
  });

  readonly subtitulo = computed(() => {
    const p = this.periodo();
    const partes = [this.subcartera(), p ? this.nombreMes(p.mes) + ' ' + (p.anio ?? '') : '']
      .map(x => (x || '').trim()).filter(Boolean);
    return partes.join(' · ');
  });

  /** Llamadas que el motor tiene abiertas ahora mismo en toda la subcartera. */
  readonly enLlamada = computed(() =>
    (this.cobertura()?.asesores || []).reduce((n, a) => n + (a.enLlamada || 0), 0));

  /** El equipo está trabajando el seguimiento: hay llamadas en curso. */
  readonly enVivo = computed(() => this.enLlamada() > 0);

  /**
   * El color del foco cenital de las tarjetas. Verde mientras se está marcando;
   * apagado cuando no hay nadie llamando, que es la misma señal que da el Panel del
   * asesor con el estado.
   */
  readonly tono = computed(() => this.enVivo() ? 'var(--ok-pt)' : null);

  /** El saldo del día: lo que entró menos lo que salió. */
  readonly saldoDelDia = computed<number>(() => {
    const c = this.cobertura();
    return (c?.altasHoy ?? 0) - (c?.bajasHoy ?? 0);
  });

  /**
   * POR QUÉ SALIERON, en vez de llamarlo "dados de baja".
   *
   * "De baja" mete en el mismo saco al que pagó y al que cambió de estado, y
   * suena a castigo cuando lo normal es justo lo contrario: salió porque pagó.
   * El motivo ya viene en la cobertura, así que se dice lo que de verdad pasó.
   */
  readonly porQueSalieron = computed<string>(() => {
    const c = this.cobertura();
    if (!c) return '';
    const pagaron = (c.exclusiones || [])
      .filter(e => e.motivo === 'PAGO_CUMPLIDO' || e.motivo === 'CUOTAS_MES_PAGADAS')
      .reduce((n, e) => n + e.total, 0);
    const otros = Math.max(0, (c.padronExcluido ?? 0) - pagaron);
    const partes: string[] = [];
    if (pagaron > 0) partes.push(`${pagaron} pagaron`);
    if (otros > 0) partes.push(`${otros} por otro motivo`);
    return partes.join(' · ');
  });

  /** El desglose en el orden de la cascada, no en el que llegue. */
  readonly desglose = computed<DesgloseSublista[]>(() => {
    const d = this.cobertura()?.desglose || [];
    return SUBLISTAS
      .map(s => d.find(x => x.sublista === s.clave))
      .filter((x): x is DesgloseSublista => !!x);
  });

  readonly asesores = computed<CoberturaAsesor[]>(() => this.cobertura()?.asesores || []);

  readonly hayQueRecalcular = computed(() => !!this.diagnostico()?.requiereRecalculo);

  color(sublista: string): string {
    return SUBLISTAS.find(s => s.clave === sublista)?.color || 'var(--c-1)';
  }

  etiquetaSublista(sublista: string): string {
    return ETIQUETAS_SUBLISTA[sublista] || sublista;
  }

  /**
   * AVANCE DEL CORTE: lo trabajado sobre lo asignado, y trabajado es
   * COMPLETADA + EN_ESPERA (ajustes del 07/12).
   *
   * Lo calcula el backend; estos métodos solo caen al cálculo local cuando el
   * backend todavía no manda el campo, para que la pantalla se pueda desplegar
   * antes del jar.
   *
   * Es del CORTE y no del día: EN_ESPERA vuelve a PENDIENTE en el corte
   * siguiente, así que la cifra baja a las 14:00. La pantalla lo dice.
   */
  avance(a: { asignados: number; completadas: number; enEspera: number; avance?: number }): number {
    if (a.avance != null) return a.avance;
    if (!a.asignados) return 0;
    return Math.round(((a.completadas + a.enEspera) / a.asignados) * 100);
  }

  /** Lo mismo para una fila del desglose por sublista. */
  avanceSublista(d: { total: number; completadas: number; enEspera: number; avance?: number }): number {
    if (d.avance != null) return d.avance;
    if (!d.total) return 0;
    return Math.round(((d.completadas + d.enEspera) / d.total) * 100);
  }

  /** Abre o cierra el día de un asesor. Al abrirlo se pide su detalle. */
  alternarAsesor(idAsesor: number): void {
    if (this.asesorAbierto() === idAsesor) {
      this.asesorAbierto.set(null);
      this.diaDelAsesor.set([]);
      return;
    }
    this.asesorAbierto.set(idAsesor);
    this.diaDelAsesor.set([]);
    this.cargandoDia.set(true);
    this.api.diaDelAsesor(idAsesor).subscribe(dia => {
      // Si mientras tanto abrió a otro, lo que llega ya no es lo que mira.
      if (this.asesorAbierto() !== idAsesor) return;
      this.diaDelAsesor.set(dia);
      this.cargandoDia.set(false);
    });
  }

  /** El tiempo en pausa de un asesor, para la celda de la tabla. */
  enPausa(a: CoberturaAsesor): string {
    return this.duracion(a.segundosEnPausa || 0) + ' parado';
  }

  /** 540 -> "9 min". Por debajo del minuto se dicen los segundos. */
  duracion(segundos: number): string {
    if (!segundos) return '0 min';
    if (segundos < 60) return segundos + ' s';
    const min = Math.round(segundos / 60);
    if (min < 60) return min + ' min';
    const horas = Math.floor(min / 60);
    const resto = min % 60;
    return resto ? horas + ' h ' + resto + ' min' : horas + ' h';
  }

  /** 2026-12-11T09:32:10 -> 09:32. (hora() ya existe y toma un Date.) */
  horaDelEvento(valor: string): string {
    const t = valor ? valor.indexOf('T') : -1;
    return t >= 0 ? valor.substring(t + 1, t + 6) : valor;
  }

  etiquetaEvento(evento: string): string {
    switch (evento) {
      case 'INICIO': return 'inició';
      case 'PAUSA': return 'pausó';
      case 'REANUDA': return 'reanudó';
      case 'SALIDA': return 'salió';
      default: return evento;
    }
  }

  /** Lo trabajado de una fila, para el "X de Y" al lado de la barra. */
  trabajados(d: { completadas: number; enEspera: number; trabajados?: number }): number {
    return d.trabajados != null ? d.trabajados : d.completadas + d.enEspera;
  }

  /**
   * CONTACTABILIDAD: de lo trabajado, con cuánto se logró hablar.
   *
   * Sobre lo trabajado y no sobre lo asignado: si fuera sobre asignados, el
   * asesor que todavía no empezó saldría con 0% y parecería malo cuando el
   * problema es otro.
   */
  contactabilidad(d: { completadas: number; enEspera: number; contactados?: number; trabajados?: number; contactabilidad?: number }): number {
    if (d.contactabilidad != null) return d.contactabilidad;
    const base = this.trabajados(d);
    if (!base) return 0;
    return Math.round(((d.contactados || 0) / base) * 100);
  }

  /**
   * La contactabilidad no es un avance: no hay un 100% deseable. Se pinta con el
   * color de la sublista, no con la escala de severidad de la barra de avance,
   * para que nadie lea un 35% de contactabilidad como "va mal".
   */
  colorContacto(sublista: string): string {
    return this.color(sublista);
  }

  /**
   * La barra lleva la severidad: ámbar mientras va floja, verde cuando el día está
   * resuelto. La pista es el mismo color rebajado, para que el estado se lea en todo
   * el ancho de la barra y no solo en el trozo pintado.
   */
  colorAvance(pct: number): string {
    return pct >= 50 ? 'var(--ok-pt)' : 'var(--am-pt)';
  }

  nombreMes(mes?: number): string {
    const meses = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                   'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return mes && mes >= 1 && mes <= 12 ? meses[mes] : '';
  }

  /** 2026-12-07 -> 07/12/2026, sin pasar por la zona horaria del navegador. */
  fecha(valor: string): string {
    const partes = String(valor).substring(0, 10).split('-');
    return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : String(valor);
  }

  hora(valor: Date | null): string {
    if (!valor) return '';
    return valor.toTimeString().substring(0, 8);
  }

  volver(): void {
    this.router.navigate(['/admin/maintenance/seguimiento-periodos']);
  }

  descartarAviso(): void {
    this.aviso.set(null);
    this.error.set(null);
  }

  // ==================== CESE E INGRESO ====================

  /**
   * El diagnóstico solo señala. Un fallo aquí no es un error de la pantalla: la
   * cobertura se sigue viendo y el aviso simplemente no aparece.
   */
  private cargarDiagnostico(): void {
    this.api.diagnosticoReparto(this.idPeriodo).subscribe({
      next: d => this.diagnostico.set(d),
      error: () => this.diagnostico.set(null)
    });
  }

  /**
   * EL AVISO DE RECÁLCULO, EN UNA LÍNEA (3.1 del plan del 04/12).
   *
   * Dice lo que hay que resolver y nada más: un dueño que ya no está deja a sus
   * clientes sin llamar, y un asesor nuevo entra con cero.
   */
  readonly avisoDeReparto = computed(() => {
    const d = this.diagnostico();
    const cesados = d?.cesados?.length ?? 0;
    const nuevos = d?.porDebajo?.length ?? 0;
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
    return partes.join('. ') + (partes.length ? '.' : '');
  });

  verVistaPrevia(): void {
    this.recalculando.set(true);
    this.api.vistaPreviaRecalculo(this.idPeriodo).subscribe({
      next: r => {
        this.recalculando.set(false);
        this.vistaPrevia.set(r);
        if (r.movimientos.length === 0) {
          this.aviso.set('No hay nada que mover: ningún cliente se puede reasignar sin romper '
                       + 'una promesa o una gestión ya conectada.');
        }
      },
      error: err => {
        this.recalculando.set(false);
        this.error.set(err?.error?.mensaje || 'No se pudo calcular la vista previa');
      }
    });
  }

  /**
   * Aplica el recálculo. Se confirma porque mueve clientes de un asesor a otro en
   * medio del mes y eso le cambia la lista a gente que está trabajando.
   */
  recalcular(): void {
    const previa = this.vistaPrevia();
    const n = previa?.movimientos.length ?? 0;
    if (n === 0) return;
    if (!confirm(
      `¿Mover ${n} cliente(s) de asesor?\n\n`
      + 'Los asesores que los reciben los ven en su lista desde la próxima vuelta del '
      + 'minidiscador, y les sale el aviso en su tarjeta. No se toca ningún cliente con '
      + 'promesa en juego ni con gestión conectada este mes.'
    )) return;

    this.recalculando.set(true);
    this.api.recalcularReparto(this.idPeriodo).subscribe({
      next: r => {
        this.recalculando.set(false);
        this.vistaPrevia.set(null);
        this.aviso.set(`${r.movimientos.length} cliente(s) reasignados.`);
        this.cargarDiagnostico();
        this.pedirCobertura(false);
      },
      error: err => {
        this.recalculando.set(false);
        this.error.set(err?.error?.mensaje || 'No se pudo recalcular el reparto');
      }
    });
  }

  /**
   * El nombre del asesor por su id, para no mostrar «id 41» en pantalla. Sale de la
   * cobertura, que ya trae el nombre de cada asesor con ítems hoy; si no está —un
   * cesado sin ítems— se cae al diagnóstico, y al id como último recurso.
   */
  nombreAsesor(idAsesor: number | null | undefined): string {
    if (idAsesor == null) return 'sin dueño';
    const enCobertura = this.asesores().find(a => a.idAsesor === idAsesor);
    if (enCobertura?.asesor) return enCobertura.asesor;
    const d = this.diagnostico();
    const enDiagnostico = [...(d?.cesados || []), ...(d?.porEncima || []), ...(d?.porDebajo || [])]
      .find(c => c.idAsesor === idAsesor);
    return enDiagnostico?.nombre || ('id ' + idAsesor);
  }
}
