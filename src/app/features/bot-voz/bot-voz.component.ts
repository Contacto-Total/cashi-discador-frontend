import { Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { MenuPermissionService } from '../../core/services/menu-permission.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { ReglasNegociacionComponent } from '../../maintenance/components/reglas-negociacion/reglas-negociacion.component';
import { BotonDirective } from '../../shared/ui/boton.directive';
import { ComboboxComponent, OpcionCombobox } from '../../shared/ui/combobox.component';
import { NombrePropioPipe } from '../../shared/ui/nombre-propio.pipe';
import { PageHeaderComponent } from '../../shared/ui/page-header.component';
import { EtiquetaSubcartera, PanelSubcarterasComponent, SubcarteraPanel } from '../../shared/ui/panel-subcarteras.component';
import { TarjetaDirective } from '../../shared/ui/tarjeta.directive';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, forkJoin, from, of } from 'rxjs';
import { catchError, concatMap, toArray } from 'rxjs/operators';
import { Workbook } from 'exceljs';
import { ToastService } from '../../shared/services/toast.service';
import {
  BotVozService, BotConfig, BotContacto, BotSesion, BotTurno,
  BotCola, BotTono, BotRegla, BotColaRegla, BotColaFiltro, ResumenLlamadas, ResumenCola, FiltroCartera,
} from './bot-voz.service';

/** Una pastilla de la pantalla de Llamadas, ya con su cuenta. */
interface Pastilla {
  clave: string;
  etiqueta: string;
  tono: string;
  ayuda: string;
  familia: 'como' | 'que';
  n: number;
  fijo: boolean;
}

/** Una columna de Contactabilidad: se cuenta, no se filtra. */
interface ColumnaContacto {
  clave: string;
  etiqueta: string;
  ayuda: string;
  n: number;
  pct: string;
  alto: number;
  barra: string;
  tonoTexto: string;
}

interface Contactabilidad {
  columnas: ColumnaContacto[];
  noContestaron: number;
  contestaron: number;
  conversaron: number;
  pctHablaron: string;
  fallaron: number;
  resumen: string;
}

/** Un grupo de pastillas de «Qué salió», con su total. */
interface CapsulaQue {
  clave: string;
  etiqueta: string;
  tono: string;
  n: number;
  pastillas: Pastilla[];
}

interface FilaCola {
  idCola: number;
  nombre: string;
  tipo: string;
  fecha: string;
  orden: string;
  numero: number | null;
  texto: string;
  total: number;
  contestaron: number;
  pctContestaron: number;
  conversaron: number;
  pctConversaron: number;
  promesas: number;
  costo: number;
  ultima: string | null;
}

interface GrupoColas {
  clave: string;
  etiqueta: string;
  colas: { id: number; nombre: string }[];
}

interface Kpi {
  clave: string;
  etiqueta: string;
  valor: string;
  detalle: string;
  ayuda: string;
  tonoTexto: string;
}

interface EtapaEmbudo {
  clave: string;
  etiqueta: string;
  ayuda: string;
  n: number;
  ancho: number;
  paso: string;
  barra: string;
}

interface TramoReparto {
  clave: string;
  etiqueta: string;
  n: number;
  ancho: number;
  pct: string;
  barra: string;
}

interface Vueltas {
  total: number;
  filas: { clave: string; etiqueta: string; n: number; pct: string; muestra: string }[];
  segmentos: { clave: string; dash: string; offset: number; trazo: string }[];
  resumen: string;
  /** Los que ya recibieron al menos una llamada, sobre el total de la cola. */
  pctLlamados: string;
}

/**
 * Clases que se repiten en las pantallas del bot, con el sistema de Gestión de Tenores.
 *
 * El CSS global del tema claro pisa inputs, encabezados y algunas utilidades (`p-3`,
 * `mt-2`...), y como no está en una capa gana a Tailwind: por eso los colores van en
 * hexadecimal y los controles con `!`. Cuando una pieza necesita otro ancho o relleno
 * se envuelve o tiene su variante, no se le suma una utilidad que choque con la suya.
 */
export const CLASES = {
  etiqueta: 'text-xs font-bold uppercase tracking-[0.05em] text-[#5f6c80] dark:text-slate-400',
  subetiqueta: 'text-[12.5px] font-semibold text-[#334155] dark:text-slate-300',
  ayuda: 'text-[12px] leading-snug text-[#5f6c80] dark:text-slate-400',
  campo: 'h-[38px] w-full rounded-lg border !border-[#8491a3] !bg-white px-[11px] text-[13px] !text-[#0f172a] placeholder:text-[#5f6c80] focus:!border-[#2563eb] focus:outline-none focus:!shadow-[0_0_0_3px_rgba(37,99,235,0.2)] disabled:cursor-not-allowed disabled:!bg-[#f4f6f9] disabled:!text-[#5f6c80] dark:!border-slate-600 dark:!bg-slate-800 dark:!text-slate-100 dark:placeholder:text-slate-400 dark:disabled:!bg-slate-900',
  campoBuscar: 'h-[38px] w-full rounded-lg border !border-[#8491a3] !bg-white pl-[35px] pr-3 text-[13.5px] !text-[#0f172a] placeholder:text-[#5f6c80] focus:!border-[#2563eb] focus:outline-none focus:!shadow-[0_0_0_3px_rgba(37,99,235,0.2)] dark:!border-slate-600 dark:!bg-slate-800 dark:!text-slate-100 dark:placeholder:text-slate-400',
  select: 'h-[38px] w-full appearance-none rounded-lg border !border-[#8491a3] !bg-white pl-[11px] pr-8 text-[13px] !text-[#0f172a] focus:!border-[#2563eb] focus:outline-none focus:!shadow-[0_0_0_3px_rgba(37,99,235,0.2)] disabled:cursor-not-allowed disabled:!bg-[#f4f6f9] disabled:!text-[#5f6c80] dark:!border-slate-600 dark:!bg-slate-800 dark:!text-slate-100 dark:disabled:!bg-slate-900 dark:disabled:!text-slate-400',
  flechaSelect: 'pointer-events-none absolute right-[11px] top-1/2 flex -translate-y-1/2 text-[#5f6c80] dark:text-slate-400',
  botonPrimario: 'inline-flex h-[38px] items-center justify-center gap-[7px] whitespace-nowrap rounded-lg bg-[#0f172a] px-4 text-[13.5px] font-semibold !text-white transition-colors hover:bg-[#1e293b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:!text-slate-900 dark:hover:bg-slate-200',
  botonPrimarioChico: 'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] bg-[#0f172a] px-3 text-[12.5px] font-semibold !text-white transition-colors hover:bg-[#1e293b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:!text-slate-900 dark:hover:bg-slate-200',
  botonSecundario: 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-[#8491a3] bg-white px-[11px] text-[12.5px] font-semibold !text-[#334155] transition-colors hover:bg-[#f4f6f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:!text-slate-200 dark:hover:bg-slate-700',
  botonSecundarioAlto: 'inline-flex h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#8491a3] bg-white px-3.5 text-[13px] font-semibold !text-[#334155] transition-colors hover:bg-[#f4f6f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:!text-slate-200 dark:hover:bg-slate-700',
  // Encima de `botonSecundarioAlto`, para el boton de la seccion en la que se esta.
  botonMarcado: '!border-[#0f172a] !bg-[#eef2f7] dark:!border-white dark:!bg-slate-700',
  botonIcono: 'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-border bg-card !text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40',
  // Como `botonIcono` pero con texto: "Primera" y "Última" en el paginador de llamadas.
  botonPagina: 'flex h-8 shrink-0 items-center justify-center rounded-[7px] border border-[#d5dbe3] bg-white px-2.5 text-[12px] font-semibold !text-[#334155] transition-colors hover:bg-[#f4f6f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:!text-slate-200 dark:hover:bg-slate-700',
  /** Iniciar una cola: blanco como los demás, con el play en verde y sin relleno. */
  botonIconoArranca: 'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-border bg-card !text-(--ok) transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40',
  botonIconoPeligro: 'flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-border bg-card !text-(--ro) transition-colors hover:border-(--ro-ln) hover:bg-(--ro-bg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40',
  botonIniciar: 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[7px] bg-[#15803d] px-3 text-[12.5px] font-semibold !text-white transition-colors hover:bg-[#166534] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2',
  botonPausar: 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-[#e9c46a] bg-[#fdf2dc] px-3 text-[12.5px] font-semibold !text-[#92400e] transition-colors hover:bg-[#fbe7bd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] dark:border-amber-800 dark:bg-amber-950/50 dark:!text-amber-300 dark:hover:bg-amber-950',
  enlace: 'inline-flex items-center gap-1 text-[12.5px] font-semibold !text-[#2563eb] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] disabled:cursor-not-allowed disabled:opacity-40 dark:!text-blue-400',
  cerrar: 'flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] !text-[#5f6c80] transition-colors hover:bg-[#f4f6f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] dark:!text-slate-400 dark:hover:bg-slate-800',
  tarjeta: 'flex flex-col gap-3.5 rounded-xl border border-[#e6e9ee] bg-white px-[18px] py-4 dark:border-slate-800 dark:bg-slate-900',
  tituloPaso: '!m-0 flex items-center gap-2 text-[15px] font-bold',
  paso: 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0f172a] text-[11.5px] font-bold !text-white dark:bg-white dark:!text-slate-900',
  pasoIndice: 'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13px] font-semibold !text-[#334155] transition-colors hover:bg-[#f4f6f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] dark:!text-slate-300 dark:hover:bg-slate-800',
  chip: 'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-[#f4f6f9] px-2.5 text-xs font-semibold text-[#334155] dark:bg-slate-800 dark:text-slate-300',
  chipAzul: 'inline-flex h-6 items-center whitespace-nowrap rounded-full bg-[#eff5ff] px-2.5 text-xs font-semibold text-[#1d4ed8] dark:bg-blue-950 dark:text-blue-300',
  chipAviso: 'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-[#fdf2dc] px-2.5 text-xs font-semibold text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300',
  aviso: 'flex items-start gap-2 rounded-lg bg-[#fdf2dc] px-3 py-2.5 text-[12.5px] leading-snug text-[#92400e] dark:bg-amber-950/40 dark:text-amber-300',
  info: 'flex items-start gap-2 rounded-lg bg-[#eff5ff] px-3 py-2.5 text-[12.5px] leading-snug text-[#1e40af] dark:bg-blue-950/40 dark:text-blue-300',
  error: 'text-[12.5px] font-semibold text-[#b91c1c] dark:text-red-400',
  th: 'whitespace-nowrap border-b border-[#e6e9ee] bg-[#f8fafc] px-3 py-2.5 text-left text-[11px] font-bold uppercase tracking-[0.05em] text-[#5f6c80] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400',
  thDerecha: 'whitespace-nowrap border-b border-[#e6e9ee] bg-[#f8fafc] px-3 py-2.5 text-right text-[11px] font-bold uppercase tracking-[0.05em] text-[#5f6c80] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400',
  td: 'border-b border-[#eef1f5] px-3 py-2.5 align-top text-[13px] dark:border-slate-800',
  dato: 'flex flex-col gap-0.5 rounded-[10px] border border-[#eef1f5] bg-[#f8fafc] px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40',
  datoTitulo: 'text-[11px] font-bold uppercase tracking-[0.05em] text-[#5f6c80] dark:text-slate-400',
  datoValor: 'text-[15px] font-bold tabular-nums',
  fondo: 'fundir fixed inset-0 z-40 bg-[#0f172a]/45 backdrop-blur-[2px]',
} as const;

@Component({
  selector: 'app-bot-voz',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, ReglasNegociacionComponent,
            BotonDirective, ComboboxComponent, NombrePropioPipe, PageHeaderComponent, PanelSubcarterasComponent, TarjetaDirective],
  host: { class: 'cashi-pantalla @container/bot flex min-h-0 flex-1 flex-col gap-3' },
  templateUrl: './bot-voz.component.html',
  styleUrls: ['./bot-voz.component.css'],
})
export class BotVozComponent implements OnInit, OnDestroy {

  private readonly menusAcc = inject(MenuPermissionService);
  private readonly toast = inject(ToastService);

  /** REQ-058: estas acciones se dan por rol en Configuración Menú › Acciones. */
  puede(accion: 'CREAR' | 'EDITAR' | 'ELIMINAR' | 'INICIAR'): boolean {
    return this.menusAcc.puede('BOT_VOZ', accion);
  }
  /**
   * Qué se está mirando. Arranca en COLAS: es lo que se hace todos los días.
   * Voces y reglas se abren desde los botones de la cabecera y vuelven aquí.
   *
   * La vista 'ritmo' desaparecio con la tabla `bot_ritmo`: era un calendario unico
   * para todas las carteras, asi que quien bajaba ahi los intentos se los bajaba a las
   * colas de los demas. Esos numeros se editan hoy dentro de cada cola.
   */
  vista: 'colas' | 'plantillas' | 'tonos' | 'reglas' | 'llamadas' = 'colas';

  /** Las clases compartidas, para la plantilla. */
  readonly ui = CLASES;

  readonly claseFiltroActivo = 'inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#bfd3f7] bg-[#eff5ff] px-2.5 text-[12px] font-semibold !text-[#1d4ed8] transition-colors hover:bg-[#dfeafd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] dark:border-blue-900 dark:bg-blue-950/50 dark:!text-blue-300 dark:hover:bg-blue-950';

  /** El selector de la cabecera, como Activos/Archivados en Tenores: lo que se mira a
   *  diario. Voces y tonos y Reglas se configuran de vez en cuando y van como botones
   *  junto a "Nueva cola". */
  readonly secciones: ReadonlyArray<{ valor: 'colas' | 'plantillas' | 'llamadas'; texto: string }> = [
    { valor: 'colas', texto: 'Colas' },
    { valor: 'plantillas', texto: 'Plantillas' },
    { valor: 'llamadas', texto: 'Monitoreo' },
  ];

  /** Los objetivos posibles de una cola, para las opciones del formulario. */
  readonly objetivosForm = [
    { valor: 'RECORDATORIO', titulo: 'Recordar una cuota que está por vencer',
      ayuda: 'No negocia ni ofrece descuentos: solo avisa de la fecha.' },
    { valor: 'CREACION', titulo: 'Negociar una cuota que ya venció',
      ayuda: 'Ofrece las rebajas configuradas hasta cerrar una promesa nueva.' },
    { valor: 'PRIMER_CONTACTO', titulo: 'Abrir la primera promesa de un cliente',
      ayuda: 'Clientes de la subcartera que nunca han pactado nada.' },
    { valor: 'LEVANTAMIENTO', titulo: 'Levantar una promesa rota',
      ayuda: 'Ofrece revivir la promesa pagando la cuota vencida; no negocia el monto.' },
  ] as const;

  // ----- Formulario de cola y de plantilla -----

  readonly INP_FORM = 'h-[2.375rem] min-w-0 rounded-md border border-input bg-background px-[.625rem] text-[.875rem] text-foreground outline-none '
    + 'focus:border-ring focus:ring-[3px] focus:ring-ring/30 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
  readonly ETQ_FORM = 'text-[.75rem] font-medium whitespace-nowrap text-foreground/80';
  /** Como en las campañas: 0 = todos los teléfonos del cliente. */
  readonly OPCIONES_TELEFONOS = [
    { valor: 1, etiqueta: '1' }, { valor: 2, etiqueta: '2' }, { valor: 3, etiqueta: '3' }, { valor: 0, etiqueta: 'Todos' },
  ];

  get textoTelefonos(): string {
    const n = this.nuevaCola.maxTelefonosPorCliente ?? 1;
    return n === 0 ? 'Todos sus números' : n === 1 ? 'Solo el mejor número' : `Los ${n} mejores números`;
  }
  readonly FILA_FILTRO = 'grid grid-cols-[11rem_minmax(0,1fr)_auto] items-center gap-4 rounded-[.625rem] border border-border bg-card py-[.625rem] pr-2 pl-[.875rem]';
  readonly OPCIONES_PRODUCTO: ReadonlyArray<{ valor: 'UNO' | 'VARIOS' | null; texto: string; clave: 'TODOS' | 'UNO' | 'VARIOS' }> = [
    { valor: null, texto: 'Todos', clave: 'TODOS' },
    { valor: 'UNO', texto: 'Con un producto', clave: 'UNO' },
    { valor: 'VARIOS', texto: 'Con varios productos', clave: 'VARIOS' },
  ];

  /** Lo primero que falta para poder guardar; vacío si está completo. */
  get faltaForm(): string {
    if (!this.nuevaCola.nombre?.trim()) return 'Falta el nombre';
    if (!this.nuevaCola.idSubcartera) return 'Falta la subcartera';
    if (!this.objetivo) return 'Falta qué hace';
    if (this.problemaFranjas()) return 'Revisa el horario';
    return '';
  }

  estadoFiltro(campo: any): string {
    if (this.esRango(campo)) {
      const r = this.rangos[campo.codigo];
      return r?.desde || r?.hasta ? 'Solo en el rango' : 'Entran todos';
    }
    const n = this.marcadosDe(campo.codigo);
    return n ? `${n} de ${campo.valores?.length ?? 0} marcados` : 'Entran todos';
  }

  private static readonly DIA_LARGO: Record<string, string> = {
    L: 'lunes', M: 'martes', X: 'miércoles', J: 'jueves', V: 'viernes', S: 'sábado', D: 'domingo',
  };

  /** «Ventana legal de lunes a viernes, 08:00 a 20:00», con los días de la configuración. */
  get textoVentanaLegal(): string {
    const d = this.diasPermitidos;
    const dias = !d.length ? ''
      : d.length === 1 ? ` el ${BotVozComponent.DIA_LARGO[d[0].letra]}`
      : ` de ${BotVozComponent.DIA_LARGO[d[0].letra]} a ${BotVozComponent.DIA_LARGO[d[d.length - 1].letra]}`;
    return `Ventana legal${dias}, ${this.topeHoraInicio} a ${this.topeHoraFin}`;
  }

  /**
   * Fija cliente, cartera y subcartera del formulario. Se usa al abrirlo, con lo que esté
   * elegido arriba, y al elegir en el panel. Las listas son las completas: una cola nueva
   * puede ser de una subcartera que todavía no tiene ninguna.
   */
  private ambitoDelForm(idInquilino: number | null | undefined, idCartera: number | null | undefined,
                        idSubcartera: number | null | undefined): void {
    this.idInquilinoSel = idInquilino ?? 0;
    this.idCarteraSel = 0;
    this.carteras = [];
    this.subcarteras = [];
    this.nuevaCola.idSubcartera = undefined as any;
    this.porProducto = false;
    this.olvidarFiltros();
    if (!idInquilino) return;
    const pedido = this.nuevaCola;
    this.svc.getCarteras(idInquilino).subscribe({
      next: (c) => {
        if (this.nuevaCola !== pedido || this.idInquilinoSel !== idInquilino) return;
        this.carteras = c || [];
        if (!idCartera || !this.carteras.some((x) => x.id === idCartera)) return;
        this.idCarteraSel = idCartera;
        this.svc.getSubcarteras(idCartera).subscribe({
          next: (s) => {
            if (this.nuevaCola !== pedido || this.idCarteraSel !== idCartera) return;
            this.subcarteras = s || [];
            if (!idSubcartera || !this.subcarteras.some((x) => x.id === idSubcartera)) return;
            this.nuevaCola.idSubcartera = idSubcartera;
            this.alElegirSubcartera();
          },
          error: () => this.flash('No se pudieron cargar las subcarteras', true),
        });
      },
      error: () => this.flash('No se pudieron cargar las carteras', true),
    });
  }

  /** Pestaña: pulsar la que ya está abierta no hace nada. `abrir` la trataba como ida y vuelta.
   *  Con una cola abierta, cualquier pestaña (Colas incluida) cierra antes su vista. */
  irAVista(v: 'colas' | 'plantillas' | 'tonos' | 'reglas' | 'llamadas'): void {
    if (this.detalleDe != null) this.cerrarDetalleCola();
    this.tonoEditando = null;
    if (this.vista !== v) this.abrir(v);
  }

  /** Escape cierra lo que esté encima: la llamada, el formulario o el detalle de la cola. */
  @HostListener('document:keydown.escape')
  alPulsarEscape(): void {
    if (this.sesionAbierta) this.cerrarDetalle();
    else if (this.modalCola) this.cerrarModalCola();
    else if (this.detalleDe != null) this.cerrarDetalleCola();
  }

  /** La cola abierta en su vista propia. Va en la URL (`?cola=ID`): atrás vuelve a la lista. */
  get colaEnDetalle(): BotCola | undefined {
    return this.detalleDe == null ? undefined : this.colas.find((c) => c.id === this.detalleDe);
  }

  cerrarDetalleCola(): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: { cola: null },
                               queryParamsHandling: 'merge' });
  }

  // ----- Horario: nada, un horario o varias franjas -----

  /** Las filas de horario del formulario. Vacío = la ventana legal entera. */
  franjasForm: { desde: string; hasta: string }[] = [];

  anadirFranja(): void {
    const ultima = this.franjasForm[this.franjasForm.length - 1];
    this.franjasForm = [...this.franjasForm, { desde: ultima?.hasta || '', hasta: '' }];
  }

  quitarFranja(i: number): void {
    this.franjasForm = this.franjasForm.filter((_, j) => j !== i);
  }

  /** Los tramos guardados de una cola; vacío si llama en un solo horario. */
  tramosDe(c: BotCola): { desde: string; hasta: string }[] {
    if (!c.franjas) return [];
    return c.franjas.split(',').map((t) => {
      const [desde, hasta] = t.trim().split('-');
      return { desde: this.hhmm(desde), hasta: this.hhmm(hasta) };
    });
  }

  /** El horario de una cola en una línea, para la tarjeta y el detalle. */
  textoHorario(c: BotCola): string {
    const tramos = this.tramosDe(c);
    if (tramos.length) return tramos.map((t) => `${t.desde}–${t.hasta}`).join(' · ');
    if (c.horaInicio || c.horaFin) {
      return `${this.hhmm(c.horaInicio || this.config?.horaInicio)}–${this.hhmm(c.horaFin || this.config?.horaFin)}`;
    }
    return 'Horario general';
  }

  /**
   * Por qué no se puede guardar el horario, o vacío si vale.
   *
   * Un extremo vacío vale lo mismo que el tope legal, igual que en el backend, que lo
   * vuelve a comprobar al guardar.
   */
  problemaFranjas(): string {
    const tramos = this.franjasForm
      .filter((f) => f.desde || f.hasta)
      .map((f) => ({ desde: f.desde || this.topeHoraInicio, hasta: f.hasta || this.topeHoraFin }))
      .sort((a, b) => a.desde.localeCompare(b.desde));
    for (let i = 0; i < tramos.length; i++) {
      if (tramos[i].desde >= tramos[i].hasta) {
        const que = tramos.length > 1 ? 'La franja' : 'El horario';
        return `${que} ${tramos[i].desde}–${tramos[i].hasta} tiene que empezar antes de acabar.`;
      }
      if (i > 0 && tramos[i].desde < tramos[i - 1].hasta) return 'Las franjas no pueden solaparse.';
    }
    return '';
  }

  /** Vuelca el formulario en la cola: 0 filas = ventana legal, 1 = horario único, 2 o más = franjas. */
  private volcarFranjas(c: BotCola): void {
    const filas = this.franjasForm.filter((f) => f.desde || f.hasta);
    if (filas.length <= 1) {
      c.horaInicio = filas[0]?.desde || null;
      c.horaFin = filas[0]?.hasta || null;
      c.franjas = null;
      return;
    }
    const tramos = filas
      .map((f) => ({ desde: f.desde || this.topeHoraInicio, hasta: f.hasta || this.topeHoraFin }))
      .sort((a, b) => a.desde.localeCompare(b.desde));
    c.franjas = tramos.map((t) => `${t.desde}-${t.hasta}`).join(',');
    c.horaInicio = tramos[0].desde;
    c.horaFin = tramos[tramos.length - 1].hasta;
  }

  // ----- Presentación -----

  /** Clases de la insignia de estado de una cola. El texto va siempre: el color solo no basta. */
  claseEstado(clase: string): string {
    const base = 'inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[11.5px] font-semibold';
    const tonos: Record<string, string> = {
      'st-discando': 'bg-[#e8f6ee] text-[#15803d] dark:bg-emerald-950/60 dark:text-emerald-300',
      'st-espera': 'bg-[#eff5ff] text-[#1d4ed8] dark:bg-blue-950/60 dark:text-blue-300',
      'st-alerta': 'bg-[#fdf2dc] text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300',
      'st-pausada': 'bg-[#eef2f7] text-[#475569] dark:bg-slate-800 dark:text-slate-300',
      'st-borrador': 'bg-[#eef2f7] text-[#5f6c80] dark:bg-slate-800 dark:text-slate-400',
    };
    return `${base} ${tonos[clase] ?? tonos['st-pausada']}`;
  }

  /** Clases de una pastilla de Llamadas según su tono y si está elegida. */
  clasePastilla(tono: string, activa: boolean): string {
    const base = 'inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]';
    if (activa) {
      return `${base} border-[#0f172a] bg-[#0f172a] !text-white dark:border-white dark:bg-white dark:!text-slate-900`;
    }
    const tonos: Record<string, string> = {
      ok: 'border-[#bfe5cc] bg-[#eaf7ef] !text-[#166534] hover:bg-[#dcf1e4] dark:border-emerald-900 dark:bg-emerald-950/40 dark:!text-emerald-300',
      aviso: 'border-[#f1dcae] bg-[#fdf6e7] !text-[#92400e] hover:bg-[#fbecc9] dark:border-amber-900 dark:bg-amber-950/40 dark:!text-amber-300',
      malo: 'border-[#f5c2c2] bg-[#fdecec] !text-[#b91c1c] hover:bg-[#fadcdc] dark:border-red-900 dark:bg-red-950/40 dark:!text-red-300',
      gris: 'border-[#d5dbe3] bg-white !text-[#334155] hover:bg-[#f4f6f9] dark:border-slate-700 dark:bg-slate-800 dark:!text-slate-200',
    };
    return `${base} ${tonos[tono] ?? tonos['gris']}`;
  }

  /** Clases de una insignia pequeña según su tono. */
  claseInsignia(tono: string): string {
    const base = 'inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2 text-[11.5px] font-semibold';
    const tonos: Record<string, string> = {
      ok: 'bg-[#e8f6ee] text-[#15803d] dark:bg-emerald-950/60 dark:text-emerald-300',
      aviso: 'bg-[#fdf2dc] text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300',
      malo: 'bg-[#fdecec] text-[#b91c1c] dark:bg-red-950/40 dark:text-red-300',
      gris: 'bg-[#eef2f7] text-[#475569] dark:bg-slate-800 dark:text-slate-300',
    };
    return `${base} ${tonos[tono] ?? tonos['gris']}`;
  }

  /**
   * Cómo terminó una llamada, sin fingir una conversación que no hubo.
   *
   * Si el cliente habló se mira en sus turnos (`hablo`), no en el estado: quien cuelga
   * tras el saludo acaba COMPLETADA igual que una conversación entera.
   */
  comoTermino(s: BotSesion): { texto: string; tono: string } {
    const e = (s.estado || '').toUpperCase();
    if (e === 'BUZON') return { texto: 'Buzón', tono: 'gris' };
    if (e === 'NO_CONTESTA') return { texto: 'No contestó', tono: 'gris' };
    if (e === 'OCUPADO') return { texto: 'Ocupado', tono: 'gris' };
    if (e === 'ERROR') return { texto: 'Falló', tono: 'malo' };
    if (s.hablo === false) return { texto: 'No habló', tono: 'aviso' };
    if (s.hablo === true) return { texto: e === 'COLGO_CLIENTE' ? 'Colgó' : 'Conversó', tono: 'ok' };
    return { texto: e ? e.replace(/_/g, ' ').toLowerCase() : '—', tono: 'gris' };
  }

  /** Qué se consiguió, solo si hubo con quién hablar. Sin conversación no hay resultado. */
  queSeConsiguio(s: BotSesion): string {
    if (s.hablo === false) return '—';
    const r = (s.resultadoNegocio || '').toUpperCase();
    if (!r) return '—';
    const g = BotVozComponent.GRUPOS.find((x) => x.familia === 'que' && x.resultados?.includes(r));
    return g ? g.etiqueta : r.replace(/_/g, ' ').toLowerCase();
  }

  // ----- Colas y tonos -----
  colas: BotCola[] = [];
  tonos: BotTono[] = [];
  // Cascada inquilino -> cartera -> subcartera, la misma que usa el formulario de
  // campañas. Mi primera version pedia /subcarteras a secas contra la base equivocada
  // y ese endpoint ni existe: cuelga de /comisiones y exige idCartera.
  /** Lo que este usuario puede hacer. Se pide una vez al entrar. */
  esAdmin = false;
  puedeTecnico = false;
  misSubcarteras: number[] = [];

  inquilinos: any[] = [];
  carteras: any[] = [];
  subcarteras: any[] = [];
  /** La subcartera elegida trae una fila por deuda: solo ahí se puede filtrar por
   *  cuántos productos tiene el cliente. Lo dice el backend desde Config. Cabeceras. */
  porProducto = false;
  idInquilinoSel = 0;
  idCarteraSel = 0;
  armandoCola?: number;
  guardandoCola = false;
  demoCargando?: number;
  /** El audio que esta sonando. Sin esto, cada clic apilaba otra reproduccion encima
   *  y sonaban tres voces a la vez; y volver a pulsar no paraba nada. */
  private demoAudio?: HTMLAudioElement;
  demoSonando?: number;
  /** Lo que diria cada tono, indexado por id. Se guarda para que quede en pantalla
   *  despues de sonar: la diferencia entre un tono y otro esta en las palabras. */
  demoTexto: Record<number, string> = {};
  /** Si la ultima muestra salio de la cache del micro (no se cobro) o se sintetizo. */
  demoCacheada: Record<number, boolean> = {};

  // `afinarTonos` y los tres selectores de tono por objetivo se fueron: el bloque
  // pedia `hayVariosObjetivos()` para pintarse, asi que con un objetivo por cola era
  // pantalla inalcanzable — ni rota ni visible, y sin forma de quitar lo que hubiera
  // guardado.

  /**
   * El objetivo de la cola. Uno solo, y sin valor por defecto.
   *
   * Antes eran tres casillas que se juntaban con comas, dos de ellas marcadas de
   * salida. Elegir a que viene una cola es una decision de negocio y ninguna de las
   * tres es "la normal": preseleccionar dos hacia que una cola creada de corrido
   * saliera recordando y negociando sin que nadie lo hubiera pedido.
   */
  objetivo: string = '';

  nuevaCola: BotCola = this.colaVacia();
  /** El formulario de alta vive en un modal, como el de campañas. */
  modalCola = false;
  /** Id de la cola que se está editando. undefined = se está creando una nueva. */
  editandoCola?: number;
  /** El fallo al guardar, DENTRO del formulario. El aviso de arriba queda detrás del
   *  modal y no se ve: el error tiene que estar donde está el usuario. */
  errorModal = '';

  // ----- Condiciones de negociación de la cola (bloque 5 del formulario) -----
  //
  // Van en el alta de la cola y no en la pantalla de reglas porque son de ESTA cola:
  // las de la pantalla de reglas son de la subcartera entera. Hasta ahora solo se
  // tocaban por SQL y son lo que cambia cada semana, así que un cambio de curva
  // obligaba a pedirle a alguien que entrara a la base.

  /** Sobre qué saldo se calcula el descuento. Es un desplegable y no un campo libre:
   *  el nombre de la columna se lo inventa nadie, y una errata deja a Clara sin base
   *  sobre la que descontar. */
  readonly CAMPOS_BASE = [
    { valor: 'sld_capital_asig', nombre: 'Capital' },
    { valor: 'sld_total_asig', nombre: 'Deuda total' },
  ];

  reglaCola: BotColaRegla = this.reglaColaVacia();

  /** La cola no tiene condiciones propias y usa las de su subcartera: el GET devolvió
   *  204. Solo sirve para avisarlo; no bloquea nada. */
  reglaHeredada = false;

  /** El fallo de la curva, pegado a SU campo. Un error de formato en un texto que se
   *  teclea a mano tiene que señalar dónde está, no salir en el pie del modal. */
  errorCurva = '';

  /** El mismo criterio que aplica el backend antes de devolver 400. */
  static readonly ERROR_CURVA =
    'Escribe porcentajes entre 0 y 100 separados por comas, por ejemplo 70,80,90';

  /**
   * Estilos que se pueden elegir. Es un selector y no un campo libre a proposito: este
   * texto se inyecta en el system prompt del modelo, y con un textarea abierto
   * cualquiera puede escribir algo que contradiga las reglas duras — "acepta lo que
   * te pida el cliente" iria directo delante del modelo.
   *
   * Los textos estan redactados para matizar COMO habla, nunca QUE puede ofrecer.
   * Cuando haga falta uno nuevo se añade aqui, revisado.
   */
  /**
   * Voces disponibles. El id de ElevenLabs vive AQUI y no en un campo de texto.
   *
   * Antes el formulario pedia "saqk76H0L3GCnuHtLDw6" a mano: un supervisor no tiene
   * de donde sacar eso, y un caracter mal copiado deja al bot mudo en la siguiente
   * llamada sin decir por que. Elige por nombre; el id lo pone el codigo.
   */
  readonly VOCES = [
    { id: 'saqk76H0L3GCnuHtLDw6', nombre: 'Voz femenina (la actual)', genero: 'F' },
  ];

  readonly ESTILOS = [
    { nombre: 'Sin ajuste (el de siempre)', texto: '' },
    { nombre: 'Cordial y cercano',
      texto: 'Usa un trato calido y cercano, sin perder el usted. Reconoce lo que te '
           + 'cuenta el cliente antes de continuar.' },
    { nombre: 'Firme y directo',
      texto: 'Se breve y directo. Ve al punto sin rodeos ni cortesias repetidas, '
           + 'manteniendo el respeto.' },
    { nombre: 'Formal y sobrio',
      texto: 'Manten un registro formal y sobrio, con frases cortas y sin coloquialismos.' },
    { nombre: 'Paciente y explicativo',
      texto: 'Explica con calma y comprueba que el cliente te ha entendido antes de '
           + 'seguir adelante.' },
  ];

  // ----- Reglas de negociacion -----
  reglas: BotRegla[] = [];
  /** Lo que rige hoy para la subcartera mirada, ya con la herencia aplicada. */
  reglasEfectivas?: any;
  subcarteraMirada?: number;

  /** Cola cuyo detalle esta abierto (el boton del ojo). */
  detalleDe?: number;
  private subCola?: Subscription;

  config?: BotConfig;
  /** Las filas de la cola cuyo detalle esta abierto. Ya no es "la cola de hoy" de
   *  todas juntas: se piden por `idCola` y solo al abrir el ojo. */
  cola: BotContacto[] = [];
  descartes: any[] = [];
  sesiones: BotSesion[] = [];

  /**
   * Como esta cada cola, contado en la BASE e indexado por id.
   *
   * Antes cada tarjeta contaba sus pendientes filtrando en el navegador la cola del
   * dia entera. Sin dias eso seria bajarse todas las filas de todas las colas cada
   * cinco segundos para pintar un numero al lado de "Armada".
   */
  contadores: Record<number, { pendientes: number; enLlamada: number;
                               completadas: number; descartadas: number; total: number }> = {};

  loadingCola = false;
  errorCola = false;
  errorSesiones = false;
  armando = false;

  /** Copia de la config tal como esta en el servidor. Sirve para saber si el
   *  formulario tiene cambios sin guardar: en QAS se perdio un cambio del tope
   *  de simultaneas porque nadie noto que habia que darle a "Guardar". */
  private configGuardada = '';

  /** Refresco de las vistas de monitoreo. Las filas cambian de estado mientras
   *  el bot disca y sin esto la pantalla se queda en la foto de cuando entraste. */
  private readonly REFRESCO_MS = 5000;
  private refresco?: ReturnType<typeof setInterval>;
  private subSesiones?: Subscription;

  constructor(private svc: BotVozService, private router: Router, private route: ActivatedRoute) {}

  ngOnInit(): void {
    // La cola abierta vive en la URL (?cola=ID): el botón atrás vuelve a la lista y el
    // enlace se puede pasar a otra persona.
    this.subCola = this.route.queryParamMap.subscribe((q) => {
      const id = Number(q.get('cola')) || undefined;
      if (id === this.detalleDe) return;
      this.detalleDe = id;
      this.busquedaDetalle = '';
      this.paginaDetalle = 1;
      if (id) this.vista = 'colas';
      this.cargarCola();   // sin id vacía las filas; con id trae también los descartes
    });
    this.cargarPermisos();
    this.cargarColas();
    this.cargarTonos();
    this.cargarConfig();
    // Los contadores alimentan el indicador de la cabecera y el "por marcar" de cada
    // tarjeta. Antes eso salia de traerse la cola del dia entera y contarla aqui.
    this.cargarContadores();
    this.refresco = setInterval(() => this.refrescar(), this.REFRESCO_MS);
  }

  ngOnDestroy(): void {
    clearInterval(this.refresco);
    this.subCola?.unsubscribe();
    this.subSesiones?.unsubscribe();
    this.subOv?.unsubscribe();
    this.cerrarAudio();
    this.pararAudioLl(true);
    this.subTurnos?.unsubscribe();
    this.pararDemo();       // si no, la muestra sigue sonando al cambiar de pantalla
  }

  /**
   * Recargar las COLAS cada cinco segundos es obligatorio, no una comodidad.
   *
   * El estado de una cola lo cambia el servidor solo: el discador la pasa a FINALIZADA
   * en cuanto no le queda ninguna fila viva. Sin esta recarga la tarjeta se quedaria
   * diciendo "Discando" para siempre, sobre una cola que ya no marca a nadie. De paso
   * mata la trampa del `motivoPausa` rancio despues de Iniciar o Detener, que se
   * quedaba acusando a un fallo de hace tres dias.
   *
   * La config no se recarga: pisaria lo que el usuario esta editando.
   */
  private refrescar(): void {
    this.cargarColas();
    this.cargarContadores();
    if (this.vista === 'llamadas') this.cargarSesiones(true);
  }

  /**
   * Estado real del bot. `config.activo` es solo el kill-switch: sigue en true
   * cuando la cola ya se termino, porque nada lo apaga solo. Sin mirar la cola,
   * la cabecera decia "discando" indefinidamente.
   */
  /** Colas a la vista que están marcando ahora; sale de las colas, no de `bot_config.activo`. */
  get colasDiscando(): number {
    return this.colasVisibles.filter((c) => c.estaDiscando).length;
  }


  /** Solo las llamadas completadas tienen reproductor y descarga en la ficha. */
  completada(s: BotSesion): boolean {
    return (s.estado || '').toUpperCase() === 'COMPLETADA';
  }

  /** El punto verde de la cabecera. */
  get hayDiscando(): boolean {
    return this.colas.some((c) => c.estaDiscando);
  }


  // colaMarcable, motivoNoIniciar y colaYaIniciada se fueron con el boton maestro:
  // solo servian para decidir si se podia encender el kill-switch global.














  /** "08:00:00" y "08:00" tienen que comparar igual: el backend devuelve con
   *  segundos y el <input type="time"> escribe sin ellos. */
  private hhmm(v?: string): string {
    return (v ?? '').slice(0, 5);
  }










  // ----- Paginacion de las tablas -----
  // La cola, las colas y los descartes se paginan en el navegador: son decenas de filas.
  // Las llamadas no: son el historico entero y las pagina el servidor.
  readonly TAM_PAGINA = 5;
  paginaCola = 1;
  paginaColas = 1;
  paginaSesiones = 1;
  paginaDescartes = 1;
  readonly TAMANIOS_LLAMADAS = [10, 25, 50, 100];
  tamLlamadas = 25;
  cargandoLlamadas = false;
  primeraCargaLlamadas = true;
  errorResumen = false;
  exportando = false;
  audioDe: number | null = null;
  audioUrl: string | null = null;
  cargandoAudio: number | null = null;
  private solicitudEnCurso = false;
  private seqLlamadas = 0;
  private firmaFilas = '';
  private firmaResumen = '';
  /** Cuantas llamadas hay con los filtros puestos, contadas en la base. */
  totalSesiones = 0;

  /** El refresco cada 5 s puede achicar la lista (filas que salen de la cola).
   *  Sin esto te quedarias en una pagina que ya no existe, viendo vacio. */
  private pagina<T>(filas: T[], actual: number, fijar: (n: number) => void, tam = this.TAM_PAGINA): T[] {
    const total = Math.max(1, Math.ceil(filas.length / tam));
    if (actual > total) { actual = total; fijar(total); }
    const desde = (actual - 1) * tam;
    return filas.slice(desde, desde + tam);
  }

  /** Cómo se ven las colas: en lista (todo el dato) o en rejilla (el avance de un vistazo). */
  modoColas: 'lista' | 'rejilla' = 'lista';

  /** En rejilla caben más por página. */
  get tamColas(): number {
    return this.modoColas === 'rejilla' ? 9 : 6;
  }

  cambiarModoColas(m: 'lista' | 'rejilla'): void {
    this.modoColas = m;
    this.paginaColas = 1;
  }

  /** Lo escrito en el buscador de llamadas. */
  busquedaLlamadas = '';
  private tempBusqueda?: ReturnType<typeof setTimeout>;

  // ----- Las pastillas de la pantalla de llamadas -----
  //
  // Dos preguntas, no una lista de contadores:
  //   - CÓMO TERMINÓ. Si habló el cliente se mira en sus turnos, no en el estado: quien
  //     cuelga tras el saludo acaba COMPLETADA, y sin intención la sesión se guarda como
  //     SIN_COMPROMISO, así que por estado contaba como conversación.
  //   - QUÉ SE CONSIGUIÓ, solo entre las que conversaron: "sin compromiso" solo dice algo
  //     si hubo alguien con quien comprometerse.
  //
  // Clicar una pastilla filtra la tabla en el servidor con el mismo criterio con que se
  // cuenta; volver a clicarla lo quita.
  private static readonly GRUPOS: { clave: string; etiqueta: string; tono: string;
                                    familia: 'como' | 'que'; ayuda: string;
                                    estados?: string[]; resultados?: string[];
                                    hablo?: boolean }[] = [
    { clave: 'conversa',   familia: 'como', etiqueta: 'Conversó',            tono: 'ok',
      hablo: true, ayuda: 'El cliente dijo algo en la llamada.' },
    { clave: 'sinhablar',  familia: 'como', etiqueta: 'Descolgó y no habló', tono: 'aviso',
      estados: ['COMPLETADA', 'COLGO_CLIENTE'], hablo: false,
      ayuda: 'Descolgó pero no dijo nada: colgó tras el saludo o la línea estaba muda.' },
    { clave: 'buzon',      familia: 'como', etiqueta: 'Buzón',       tono: 'gris',
      estados: ['BUZON'], ayuda: 'Contestó una contestadora.' },
    { clave: 'nocontesto', familia: 'como', etiqueta: 'No contestó', tono: 'gris',
      estados: ['NO_CONTESTA', 'OCUPADO'], ayuda: 'No descolgó o estaba ocupado.' },
    { clave: 'error',      familia: 'como', etiqueta: 'Falló',       tono: 'malo',
      estados: ['ERROR'], ayuda: 'La llamada se cortó por un error del sistema.' },
    { clave: 'promesa',    familia: 'que', etiqueta: 'Con promesa',       tono: 'ok',    hablo: true,
      resultados: ['ACUERDA_PAGO', 'CONFIRMA_PAGO'], ayuda: 'Cerró una promesa de pago.' },
    { clave: 'sincerrar',  familia: 'que', etiqueta: 'Aceptó sin cerrar', tono: 'aviso', hablo: true,
      resultados: ['ACEPTA_SIN_CERRAR'], ayuda: 'Dijo que sí, pero colgó antes de confirmar el cronograma.' },
    { clave: 'yapago',     familia: 'que', etiqueta: 'Ya pagó',           tono: 'ok',    hablo: true,
      resultados: ['YA_PAGO'], ayuda: 'Dice que ya pagó.' },
    { clave: 'sinnada',    familia: 'que', etiqueta: 'Sin compromiso',    tono: 'gris',  hablo: true,
      resultados: ['SIN_COMPROMISO'], ayuda: 'Habló, pero no se comprometió a nada.' },
    { clave: 'nopuede',    familia: 'que', etiqueta: 'No puede pagar',    tono: 'gris',  hablo: true,
      resultados: ['NO_PUEDE'], ayuda: 'Dice que no puede pagar.' },
    { clave: 'reprograma', familia: 'que', etiqueta: 'Reprogramar',       tono: 'aviso', hablo: true,
      resultados: ['PIDE_REPROGRAMAR', 'PIDE_CANCELAR'], ayuda: 'Pide mover o cancelar lo pactado.' },
    { clave: 'asesor',     familia: 'que', etiqueta: 'Pide asesor',       tono: 'aviso', hablo: true,
      resultados: ['PIDE_ASESOR'], ayuda: 'Quiere hablar con una persona.' },
    { clave: 'reclamo',    familia: 'que', etiqueta: 'Reclamo',           tono: 'aviso', hablo: true,
      resultados: ['RECLAMO'], ayuda: 'Reclama la deuda.' },
    { clave: 'colgo',      familia: 'que', etiqueta: 'Colgó a mitad',     tono: 'gris',  hablo: true,
      resultados: ['COLGO_CLIENTE'], ayuda: 'Colgó en mitad de la conversación.' },
    { clave: 'notitular',  familia: 'que', etiqueta: 'No es el titular',  tono: 'gris',  hablo: true,
      resultados: ['NO_ES_TITULAR'], ayuda: 'Contestó otra persona.' },
    { clave: 'equivocado', familia: 'que', etiqueta: 'Número equivocado', tono: 'gris',  hablo: true,
      resultados: ['NUMERO_EQUIVOCADO'], ayuda: 'El número no es del titular.' },
    { clave: 'fallecido',  familia: 'que', etiqueta: 'Fallecido',         tono: 'malo',  hablo: true,
      resultados: ['FALLECIDO'], ayuda: 'Informan que el titular falleció.' },
  ];

  /** La pastilla clicada, o null cuando se ven todas las llamadas. */
  pillLlamadas: string | null = null;

  /**
   * La cola cuyas llamadas se están viendo. null = todas.
   *
   * Con una sola cola daba igual; con castigo y propia discando a la vez, la tabla las
   * mezclaba y no se podía leer ninguna: son dos guiones distintos, dos importes
   * distintos y dos canales de pago distintos. El filtro va al servidor, como el de las
   * pastillas, para que el contador y las filas hablen de lo mismo.
   */
  colaLlamadas: number | null = null;

  /**
   * El selector de dia se retiro, y con el `fechaLlamadas` y su setter.
   *
   * Existia porque las pastillas contaban HOY y la tabla enseñaba las 100 ultimas de
   * siempre, y la pantalla se contradecia sola. La solucion de entonces fue atar las
   * dos a un dia; la de ahora es quitar el dia de en medio: una cola vive hasta que se
   * acaba, asi que sus llamadas son suyas venga el dia que venga. Contadores y tabla
   * miran lo mismo —todo lo de la cola elegida— y siguen sin contradecirse.
   */
  /** El día que se mira; vacío = todos. Abre en hoy. */
  fechaLlamadas: string = this.aIsoDe(0);

  cambiarColaLlamadas(id: number | null): void {
    if (id === this.colaLlamadas) return;
    this.cerrarDetalle();
    this.colaLlamadas = id;
    this.pillLlamadas = null;
    this.paginaSesiones = 1;
    this.primeraCargaLlamadas = true;
    this.resumenLlamadas = null;
    this.firmaResumen = '';
    this.firmaFilas = '';
    this.sesiones = [];
    this.totalSesiones = 0;
    this.cargarSesiones();
  }

  // ----- Monitoreo: una cola a la vez -----

  readonly diasLlamadas: ReadonlyArray<{ valor: string; texto: string }> = [
    { valor: '', texto: 'Todos' },
    { valor: this.aIsoDe(-1), texto: 'Ayer' },
    { valor: this.aIsoDe(0), texto: 'Hoy' },
  ];
  readonly subLlamadasOpciones: ReadonlyArray<{ valor: 'llamadas' | 'indicadores'; texto: string }> = [
    { valor: 'llamadas', texto: 'Llamadas' },
    { valor: 'indicadores', texto: 'Indicadores' },
  ];
  subLlamadas: 'llamadas' | 'indicadores' = 'llamadas';
  chipsLl: Pastilla[] = [];

  /** Indicadores ocupa todo el ancho: la llamada abierta se cierra. */
  cambiarSubLlamadas(v: 'llamadas' | 'indicadores'): void {
    if (v === 'indicadores') this.cerrarDetalle();
    this.subLlamadas = v;
  }

  elegirChipLl(clave: string | null): void {
    if (clave === this.pillLlamadas) return;
    this.alternarPill(clave ?? this.pillLlamadas ?? '');
  }

  /** «hoy», «ayer», «el 17/12» o «en total», para el aviso sin cola elegida. */
  get cuandoLlamadas(): string {
    const f = this.fechaLlamadas;
    if (!f) return 'en total';
    if (f === this.hoyIso) return 'hoy';
    if (f === this.ayerIso) return 'ayer';
    return `el ${f.slice(8)}/${f.slice(5, 7)}`;
  }

  private aIsoDe(dias: number): string {
    const d = new Date();
    d.setDate(d.getDate() + dias);
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  }

  /** Celdas de la tabla de llamadas: anulan el estilo global de tablas del tema antiguo. */
  readonly TABLA_LL = 'w-full border-collapse bg-transparent! text-foreground!';
  readonly TH_LL = 'border-0! border-b! border-solid! border-border! bg-transparent! px-2! py-[.625rem]! text-left text-[.75rem]! leading-[1.5]! font-medium! tracking-normal! whitespace-nowrap normal-case! text-muted-foreground! '
    + 'first:pl-[calc(.625rem+1px)]! last:pr-0!';
  readonly TD_LL = 'border-0! border-b! border-solid! border-(--line2)! bg-transparent! px-2! py-[.5625rem]! text-left align-middle text-[.875rem]! leading-[1.5]! whitespace-nowrap text-foreground! '
    + 'first:pl-[calc(.625rem+1px)]! last:pr-0! [tr:last-child>&]:border-b-0!';
  readonly CAMPO_FECHA = 'font-cashi m-0! h-10! w-[9.5rem] rounded-[.625rem]! border! border-(--campo-ln)! bg-(--campo)! px-3! py-0! text-[.875rem]! text-foreground! outline-none focus:border-ring!';
  readonly CHIP_LL = 'inline-flex h-[1.875rem] cursor-pointer items-center gap-1.5 rounded-full border border-border bg-transparent px-3 text-[.75rem] font-semibold text-(--ink2) hover:border-(--campo-ln) hover:text-foreground';
  readonly CHIP_LL_ON = 'border-[#06825E]! bg-[color-mix(in_srgb,#06825E_8%,var(--card))]! text-foreground!';

  /** La pastilla de cómo acabó, con su punto. */
  pillLl(tono: string): string {
    const tonos: Record<string, string> = {
      ok: this.PILL_OK,
      aviso: 'bg-(--am-bg) text-(--am) shadow-[inset_0_0_0_1px_var(--am-ln)]',
      malo: 'bg-(--ro-bg) text-(--ro) shadow-[inset_0_0_0_1px_var(--ro-ln)]',
    };
    return `${this.PILL} ${tonos[tono] ?? this.PILL_NEUTRA}`;
  }

  /** Lo que dice la ficha cuando no hubo conversación. */
  sinConversacion(s: BotSesion): string {
    const e = (s.estado || '').toUpperCase();
    if (e === 'BUZON') return 'Contestó el buzón: no hubo conversación.';
    if (e === 'NO_CONTESTA' || e === 'OCUPADO') return 'No contestó nadie.';
    if (e === 'ERROR') return 'La llamada falló antes de la conversación.';
    if (s.hablo === false) return 'Contestó y colgó sin decir nada.';
    return 'Esta llamada no tiene transcripción.';
  }

  /** El nombre con que se presenta el bot en la cola de la llamada. */
  nombreBotDe(s: BotSesion): string {
    const cola = [...this.colas, ...this.plantillas].find((c) => c.id === s.idCola);
    return this.tonos.find((t) => t.id === cola?.idTono)?.nombreBot || 'Bot';
  }

  mmss(seg: number): string {
    const t = Math.max(0, Math.floor(seg || 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  cambiarFechaLlamadas(fecha: string): void {
    this.fechaLlamadas = fecha || '';
    // El desplegable de colas se rehace con el dia: las que no llamaron ese dia dejan
    // de ofrecerse. Y si la que estaba elegida no esta entre ellas, se suelta el filtro
    // en vez de dejar seleccionada una cola que ya no sale en la lista.
    this.refrescarColasFiltro(true);
    this.paginaSesiones = 1;
    this.cargarSesiones();
  }

  /**
   * Las colas que se pueden elegir en el filtro, id -> nombre.
   *
   * NO sale de `colas` —las que existen hoy— sino de las que aparecen en las sesiones
   * ya cargadas, mas las vivas. Al borrar una cola sus llamadas siguen en el
   * historico, y atando el selector a las colas vivas desaparecia justo cuando mas
   * falta hacia: quedaba una sola cola y ya no habia forma de mirar lo de la borrada.
   *
   * Es acumulativo a proposito: cuando se filtra por una cola la respuesta solo trae
   * sesiones de esa cola, y recalcularlo desde cero dejaria el selector con una unica
   * opcion —la elegida— y sin manera de volver.
   */
  private colasVistas = new Map<number, string>();

  /** Lo anterior ya resuelto para el <select>. Es un CAMPO, no un getter: un array
   *  nuevo en cada deteccion de cambios recrea las <option> mientras se despliegan. */
  colasFiltro: { id: number; nombre: string }[] = [];

  trackCola(_: number, c: { id: number }): number { return c.id; }

  /**
   * Rehace el selector de colas de la pantalla de Llamadas.
   *
   * Las colas salen de una CONSULTA PROPIA al histórico, no de las sesiones cargadas.
   * Deducirlas de la tabla estaba mal y se vio en cuanto hubo datos: la tabla trae las
   * 100 últimas y el desplegable solo se enteraba de las colas presentes en esas 100.
   * En QAS eso dejó fuera la cola 4 entera —1.775 llamadas— porque su última sesión es
   * más vieja que las 100 últimas, y el selector enseñaba únicamente la cola 5.
   */
  private refrescarColasFiltro(soltar = false): void {
    // Con un dia elegido se parte de cero: lo visto en otros dias no vale, o el
    // desplegable acumularia colas que ese dia no llamaron.
    // Igual con cliente, cartera o subcartera: las colas de otra cartera no se ofrecen.
    if (soltar && (this.fechaLlamadas || this.hayFiltroCartera)) this.colasVistas.clear();
    this.svc.getColasDelHistorico(this.fechaLlamadas || null, this.filtroCarteraActual).subscribe({
      next: (filas) => {
        for (const f of filas) {
          if (f.idCola == null) continue;
          // El nombre puede venir null si la cola se borró ANTES de que las sesiones
          // empezaran a guardarlo. Se la llama por su id: sin nombre la opción sería
          // una línea en blanco y no se podría elegir a ciegas.
          this.colasVistas.set(f.idCola, f.nombreCola || `Cola ${f.idCola}`);
        }
        this.componerColasFiltro();
        // La cola elegida puede no haber llamado el dia nuevo: se suelta el filtro en
        // vez de dejar un desplegable enseñando algo que ya no esta entre sus opciones.
        if (soltar && (this.fechaLlamadas || this.hayFiltroCartera) && this.colaLlamadas != null
            && !this.colasFiltro.some((c) => c.id === this.colaLlamadas)) {
          this.colaLlamadas = null;
          this.paginaSesiones = 1;
          this.cargarSesiones();
        }
      },
      // Sin el histórico se pinta al menos lo que hay vivo: un selector vacío deja al
      // supervisor sin poder filtrar nada.
      error: () => this.componerColasFiltro(),
    });
  }

  /** El nombre de una cola VIVA manda sobre el guardado: si la renombraron, el
   *  selector tiene que decir el de ahora, no el del día de la llamada. */
  private componerColasFiltro(): void {
    const m = new Map(this.colasVistas);
    for (const c of this.colas) if (c.id != null && this.enCartera(c)) m.set(c.id, c.nombre);
    const nuevas = [...m].map(([id, nombre]) => ({ id, nombre }))
        .sort((a, b) => a.id - b.id);
    if (JSON.stringify(nuevas) === JSON.stringify(this.colasFiltro)) return;
    this.colasFiltro = nuevas;
    const grupos = new Map<string, { id: number; nombre: string; orden: string; numero: number }[]>();
    for (const c of nuevas) {
      const p = this.parsearCola(c.nombre);
      const lista = grupos.get(p.tipo) ?? [];
      lista.push({ ...c, orden: p.orden, numero: p.numero ?? 0 });
      grupos.set(p.tipo, lista);
    }
    this.gruposColas = [...grupos]
      .sort((a, b) => this.pesoTipo(a[0]) - this.pesoTipo(b[0]) || a[0].localeCompare(b[0]))
      .map(([clave, lista]) => ({
        clave,
        etiqueta: this.etiquetaTipo(clave),
        colas: lista.sort((a, b) => b.orden.localeCompare(a.orden) || b.numero - a.numero || b.id - a.id)
                    .map((c) => ({ id: c.id, nombre: c.nombre })),
      }));
  }

  private parsearCola(nombre: string): { tipo: string; fecha: string; orden: string; numero: number | null } {
    const m = /^BOT_([A-Z]+)_(\d{2})_(\d{2})_(\d{4})_(\d+)$/i.exec((nombre || '').trim());
    if (m) return { tipo: m[1].toUpperCase(), fecha: `${m[2]}/${m[3]}/${m[4]}`, orden: `${m[4]}-${m[3]}-${m[2]}`, numero: Number(m[5]) };
    return { tipo: this.esColaDePrueba(nombre || '') ? 'PRUEBAS' : 'OTRAS', fecha: '', orden: '', numero: null };
  }

  private pesoTipo(tipo: string): number {
    const orden = ['CBRZ', 'SEG', 'LEV'];
    const i = orden.indexOf(tipo);
    if (i >= 0) return i;
    return tipo === 'PRUEBAS' ? 98 : tipo === 'OTRAS' ? 99 : 10;
  }

  etiquetaTipo(tipo: string): string {
    const nombres: Record<string, string> = {
      CBRZ: 'CBRZ · Cobranza', SEG: 'SEG · Seguimiento', LEV: 'LEV · Levantamiento',
      PRUEBAS: 'Pruebas (QAS)', OTRAS: 'Otras',
    };
    return nombres[tipo] ?? tipo;
  }

  claseTipoCola(tipo: string): string {
    const base = 'inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2 text-[11.5px] font-bold';
    const tonos: Record<string, string> = {
      CBRZ: 'bg-[#eff5ff] text-[#1d4ed8] dark:bg-blue-950/60 dark:text-blue-300',
      SEG: 'bg-[#fdf2dc] text-[#b45309] dark:bg-amber-950/50 dark:text-amber-300',
      LEV: 'bg-[#e8f6ee] text-[#15803d] dark:bg-emerald-950/60 dark:text-emerald-300',
    };
    return `${base} ${tonos[tipo] ?? 'bg-[#eef2f7] text-[#475569] dark:bg-slate-800 dark:text-slate-300'}`;
  }

  ovFilas: FilaCola[] = [];
  ovFiltradas: FilaCola[] = [];
  ovPaginaFilas: FilaCola[] = [];
  ovTipos: { clave: string; etiqueta: string; n: number }[] = [];
  ovTipo = '';
  ovBusqueda = '';
  ovOrden: { campo: string; dir: 1 | -1 } = { campo: 'recientes', dir: -1 };
  ovPagina = 1;
  readonly ovTam = 25;
  ovCargando = false;
  ovPrimera = true;
  ovError = false;
  private ovEnCurso = false;
  private seqOv = 0;
  private firmaOv = '';
  private subOv?: Subscription;

  get ovPaginas(): number { return Math.max(1, Math.ceil(this.ovFiltradas.length / this.ovTam)); }
  get ovDesde(): number { return this.ovFiltradas.length ? (this.ovPagina - 1) * this.ovTam + 1 : 0; }
  get ovHasta(): number { return Math.min(this.ovFiltradas.length, this.ovPagina * this.ovTam); }

  private cargarResumenColas(silencioso: boolean): void {
    if (silencioso && (this.ovEnCurso || document.hidden)) return;
    const seq = ++this.seqOv;
    this.subOv?.unsubscribe();
    if (!silencioso) this.ovCargando = true;
    this.ovEnCurso = true;
    this.subOv = this.svc.getResumenPorCola(this.fechaLlamadas || null, this.filtroCarteraActual).subscribe({
      next: (filas) => {
        if (seq !== this.seqOv) return;
        this.ovEnCurso = false;
        this.ovCargando = false;
        this.ovPrimera = false;
        this.ovError = false;
        const firma = JSON.stringify(filas);
        if (firma === this.firmaOv) return;
        this.firmaOv = firma;
        this.ovFilas = filas.map((f) => this.aFilaCola(f));
        this.recalcularOv();
      },
      error: () => {
        if (seq !== this.seqOv) return;
        this.ovEnCurso = false;
        this.ovCargando = false;
        this.ovPrimera = false;
        this.ovError = true;
        if (!silencioso) this.flash('No se pudieron cargar las colas', true);
      },
    });
  }

  private aFilaCola(f: ResumenCola): FilaCola {
    const nombre = f.nombreCola || `Cola ${f.idCola}`;
    const p = this.parsearCola(nombre);
    const contestaron = (f.sinHablar ?? 0) + (f.conversaron ?? 0);
    return {
      idCola: f.idCola, nombre, tipo: p.tipo, fecha: p.fecha, orden: p.orden, numero: p.numero,
      texto: `${p.tipo} ${p.fecha} ${p.numero ?? ''} ${nombre}`.toLowerCase(),
      total: f.total ?? 0,
      contestaron,
      pctContestaron: f.total ? (contestaron / f.total) * 100 : 0,
      conversaron: f.conversaron ?? 0,
      pctConversaron: contestaron ? ((f.conversaron ?? 0) / contestaron) * 100 : 0,
      promesas: f.promesas ?? 0,
      costo: Number(f.costoUsd ?? 0),
      ultima: f.ultimaLlamada,
    };
  }

  recalcularOv(): void {
    const cuenta = new Map<string, number>();
    for (const f of this.ovFilas) cuenta.set(f.tipo, (cuenta.get(f.tipo) ?? 0) + 1);
    const tipos = [...cuenta.keys()].sort((a, b) => this.pesoTipo(a) - this.pesoTipo(b) || a.localeCompare(b));
    this.ovTipos = [{ clave: '', etiqueta: 'Todas', n: this.ovFilas.length },
                    ...tipos.map((k) => ({ clave: k, etiqueta: k === 'PRUEBAS' ? 'Pruebas' : k === 'OTRAS' ? 'Otras' : k, n: cuenta.get(k) ?? 0 }))];
    if (this.ovTipo && !cuenta.has(this.ovTipo)) this.ovTipo = '';
    const fichas = this.ovBusqueda.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const { campo, dir } = this.ovOrden;
    const valor = (f: FilaCola): number | string => {
      switch (campo) {
        case 'llamadas': return f.total;
        case 'contestaron': return f.pctContestaron;
        case 'conversaron': return f.pctConversaron;
        case 'promesas': return f.promesas;
        case 'costo': return f.costo;
        case 'ultima': return f.ultima ?? '';
        default: return f.orden ? `${f.orden}-${String(f.numero ?? 0).padStart(6, '0')}` : `0000-${String(f.idCola).padStart(8, '0')}`;
      }
    };
    this.ovFiltradas = this.ovFilas
      .filter((f) => (!this.ovTipo || f.tipo === this.ovTipo) && fichas.every((x) => f.texto.includes(x)))
      .sort((a, b) => {
        const va = valor(a);
        const vb = valor(b);
        const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
        return c * dir || b.idCola - a.idCola;
      });
    if (this.ovPagina > this.ovPaginas) this.ovPagina = this.ovPaginas;
    this.ovPaginaFilas = this.ovFiltradas.slice((this.ovPagina - 1) * this.ovTam, this.ovPagina * this.ovTam);
    this.opcionesColaLl = this.ovFiltradas.map((f) => ({
      valor: String(f.idCola), etiqueta: f.nombre, ayuda: `${this.miles(f.total)} ${f.total === 1 ? 'llamada' : 'llamadas'}`,
    }));
  }

  /** Las colas que llamaron el día elegido, para el selector de Monitoreo. */
  opcionesColaLl: OpcionCombobox[] = [];

  elegirTipoOv(clave: string): void {
    this.ovTipo = clave;
    this.ovPagina = 1;
    this.recalcularOv();
  }

  alFiltrarOv(): void {
    this.ovPagina = 1;
    this.recalcularOv();
  }

  ordenarOv(campo: string): void {
    this.ovOrden = this.ovOrden.campo === campo
      ? { campo, dir: this.ovOrden.dir === 1 ? -1 : 1 }
      : { campo, dir: -1 };
    this.ovPagina = 1;
    this.recalcularOv();
  }

  irAPaginaOv(n: number): void {
    this.ovPagina = Math.min(Math.max(1, n), this.ovPaginas);
    this.recalcularOv();
  }

  gruposColas: GrupoColas[] = [];

  private esColaDePrueba(nombre: string): boolean {
    return /prueba|qas|inc-\d+/i.test(nombre);
  }

  /** Como se llama la cola de una sesion, ya este borrada o ya no tenga. */
  nombreDeCola(s: BotSesion): string {
    if (s.idCola == null) return '—';
    return s.nombreCola || this.colasVistas.get(s.idCola) || `Cola ${s.idCola}`;
  }

  private encaja(s: BotSesion, clave: string): boolean {
    const g = BotVozComponent.GRUPOS.find((x) => x.clave === clave);
    if (!g) return true;
    if (g.hablo !== undefined && s.hablo != null && s.hablo !== g.hablo) return false;
    if (g.estados) return g.estados.includes((s.estado || '').toUpperCase());
    if (g.resultados) return g.resultados.includes((s.resultadoNegocio || '').toUpperCase());
    return true;
  }

  /** Los totales del día que devuelve el backend. Null mientras no hayan llegado. */
  private _resumenLlamadas: ResumenLlamadas | null = null;

  get resumenLlamadas(): ResumenLlamadas | null { return this._resumenLlamadas; }
  set resumenLlamadas(r: ResumenLlamadas | null) {
    this._resumenLlamadas = r;
    this.pastillasLlamadas = this.calcularPastillas(r);
    this.pastillasComo = this.pastillasLlamadas.filter((p) => p.familia === 'como');
    this.pastillasQue = this.pastillasLlamadas.filter((p) => p.familia === 'que');
    this.capsulasQue = this.agruparCapsulas(this.pastillasQue);
    this.chipsLl = [...this.pastillasQue, ...this.pastillasComo.filter((p) => p.clave !== 'conversa')].filter((p) => p.n > 0);
    this.contacto = this.calcularContacto(r);
    this.kpis = this.calcularKpis(r);
    this.embudo = this.calcularEmbudo(r);
    this.reparto = this.calcularReparto(r);
  }

  kpis: Kpi[] = [];
  embudo: EtapaEmbudo[] = [];
  reparto: TramoReparto[] = [];

  usd(n: number | null | undefined): string {
    const v = Number(n ?? 0);
    const d = v >= 1 ? 2 : 4;
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  duracion(seg: number | null | undefined): string {
    const t = Math.round(Number(seg ?? 0));
    if (t < 60) return `${t} s`;
    return `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`;
  }

  private promesasDe(r: ResumenLlamadas | null): number {
    const res = r?.porResultadoConversacion ?? r?.porResultado ?? {};
    return (res['ACUERDA_PAGO'] ?? 0) + (res['CONFIRMA_PAGO'] ?? 0);
  }

  private calcularKpis(r: ResumenLlamadas | null): Kpi[] {
    if (!r) return [];
    const total = r.total ?? 0;
    const conversaron = r.conversaron ?? 0;
    const contestaron = (r.sinHablar ?? 0) + conversaron;
    const promesas = this.promesasDe(r);
    return [
      { clave: 'marcadas', etiqueta: 'Marcadas', valor: this.miles(total),
        detalle: `${this.miles(contestaron)} contestaron`, tonoTexto: '',
        ayuda: 'Llamadas hechas con los filtros puestos' },
      { clave: 'hablaron', etiqueta: 'Hablaron de verdad', valor: this.porcentaje(conversaron, contestaron),
        detalle: `${this.miles(conversaron)} de ${this.miles(contestaron)} que contestaron`,
        tonoTexto: 'text-[#15803d] dark:text-emerald-400', ayuda: 'De los que descolgaron, cuántos dijeron algo' },
      { clave: 'promesas', etiqueta: 'Con promesa', valor: this.miles(promesas),
        detalle: `${this.porcentaje(promesas, conversaron)} de las conversaciones`,
        tonoTexto: 'text-[#15803d] dark:text-emerald-400', ayuda: 'Cerraron o confirmaron una promesa de pago' },
      { clave: 'duracion', etiqueta: 'Duración media', valor: this.duracion(r.duracionMediaSeg),
        detalle: 'por llamada marcada', tonoTexto: '', ayuda: 'Incluye las que no contestaron' },
    ];
  }

  private calcularEmbudo(r: ResumenLlamadas | null): EtapaEmbudo[] {
    if (!r) return [];
    const total = r.total ?? 0;
    const conversaron = r.conversaron ?? 0;
    const contestaron = (r.sinHablar ?? 0) + conversaron;
    const etapas = [
      { clave: 'marcadas', etiqueta: 'Marcadas', n: total, barra: 'bg-[#94a3b8] dark:bg-slate-500',
        ayuda: 'Todas las llamadas con los filtros puestos' },
      { clave: 'contestaron', etiqueta: 'Contestaron', n: contestaron, barra: 'bg-[#d97706] dark:bg-amber-400',
        ayuda: 'Descolgaron una persona: no cuenta el buzón ni los que no contestaron' },
      { clave: 'conversaron', etiqueta: 'Conversaron', n: conversaron, barra: 'bg-[#2563eb] dark:bg-blue-400',
        ayuda: 'El cliente dijo algo en la llamada' },
      { clave: 'promesa', etiqueta: 'Con promesa', n: this.promesasDe(r), barra: 'bg-[#15803d] dark:bg-emerald-400',
        ayuda: 'Cerraron o confirmaron una promesa de pago' },
    ];
    return etapas.map((e, i, a) => ({
      clave: e.clave, etiqueta: e.etiqueta, ayuda: e.ayuda, n: e.n, barra: e.barra,
      ancho: total ? (e.n ? Math.max(1.5, (e.n / total) * 100) : 0) : 0,
      paso: i === 0 ? '100 %' : `${this.porcentaje(e.n, a[i - 1].n)} de la anterior`,
    }));
  }

  private calcularReparto(r: ResumenLlamadas | null): TramoReparto[] {
    if (!r) return [];
    const total = r.total ?? 0;
    const e = r.porEstado ?? {};
    const base = [
      { clave: 'nodescolgaron', etiqueta: 'No descolgaron', n: (e['NO_CONTESTA'] ?? 0) + (e['OCUPADO'] ?? 0),
        barra: 'bg-[#d5dde3] dark:bg-[#3a4650]' },
      { clave: 'buzon', etiqueta: 'Buzón', n: e['BUZON'] ?? 0, barra: 'bg-[#8a99a6] dark:bg-[#6b7a86]' },
      { clave: 'sinhablar', etiqueta: 'Descolgaron y no hablaron', n: r.sinHablar ?? 0,
        barra: 'bg-[#d97706] dark:bg-[#f0a63a]' },
      { clave: 'conversaron', etiqueta: 'Conversaron', n: r.conversaron ?? 0, barra: 'bg-[#06825E] dark:bg-[#34c08a]' },
    ];
    const resto = Math.max(0, total - base.reduce((a, b) => a + b.n, 0));
    if (resto > 0) base.push({ clave: 'otros', etiqueta: 'Fallaron u otros', n: resto, barra: 'bg-(--ro)' });
    return base.map((b) => ({ clave: b.clave, etiqueta: b.etiqueta, n: b.n, barra: b.barra,
                              ancho: total ? (b.n / total) * 100 : 0, pct: this.porcentaje(b.n, total) }));
  }

  /**
   * Las pastillas con su cuenta, ya sin las que salen a cero.
   *
   * Es un CAMPO y no un getter, y esa es la diferencia entre que se pueda clicar o no.
   * Como getter devolvía un array nuevo en cada detección de cambios, así que el
   * *ngFor destruía y recreaba los botones continuamente —también al pasar el ratón
   * por encima, que ya dispara un ciclo—. Si el elemento se recrea entre el mousedown
   * y el mouseup, el navegador no llega a emitir el click: las pastillas se pintaban,
   * se veían como botones y no hacían absolutamente nada.
   *
   * Los números salen del RESUMEN del día, no de las llamadas cargadas: contando sobre
   * las 100 de la tabla, el número encogía solo según entraban llamadas nuevas.
   */
  pastillasLlamadas: Pastilla[] = [];
  /** Las dos filas de la pantalla, separadas aquí y no en la plantilla por lo mismo. */
  pastillasComo: Pastilla[] = [];
  pastillasQue: Pastilla[] = [];

  private calcularPastillas(r: ResumenLlamadas | null): Pastilla[] {
    if (!r) return [];
    const resultados = r.porResultadoConversacion ?? r.porResultado ?? {};
    return BotVozComponent.GRUPOS
      .map((g) => {
        let n: number;
        if (g.clave === 'conversa') n = r.conversaron ?? 0;
        else if (g.clave === 'sinhablar') n = r.sinHablar ?? 0;
        else if (g.estados) n = g.estados.reduce((a, k) => a + (r.porEstado?.[k] ?? 0), 0);
        else n = (g.resultados ?? []).reduce((a, k) => a + (resultados[k] ?? 0), 0);
        // Las de cómo terminó se pintan siempre, también a cero: son las que dicen si se
        // llamó. Las de qué se consiguió se ocultan a cero, donde solo serían ruido.
        return { clave: g.clave, etiqueta: g.etiqueta, tono: g.tono, ayuda: g.ayuda,
                 familia: g.familia, n, fijo: g.familia === 'como' };
      })
      .filter((p) => p.fijo || p.n > 0);
  }

  /** Sin esto el *ngFor tampoco reutiliza las filas aunque el array no cambie. */
  trackPastilla(_: number, p: { clave: string }): string { return p.clave; }

  /** Miles con coma, como en el resto del CRM (es-PE): 1,455. */
  miles(n: number | null | undefined): string {
    return Math.round(n ?? 0).toLocaleString('es-PE');
  }

  /** Porcentaje con un decimal y coma: 58,2 %. */
  private porcentaje(n: number, total: number): string {
    return total ? `${((n / total) * 100).toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %` : '—';
  }

  /**
   * Contactabilidad en cuatro columnas que no se pisan.
   *
   * El buzón NO cuenta como contestada: el AMD lo cuelga sin dejar mensaje —también a
   * quien descuelga y calla los primeros 6 s— y la cola lo vuelve a marcar en la vuelta
   * siguiente (`IntencionBot.BUZON` es reintentable). Antes se sumaba en «descolgaron».
   */
  contacto: Contactabilidad = this.calcularContacto(null);

  private calcularContacto(r: ResumenLlamadas | null): Contactabilidad {
    const e = r?.porEstado ?? {};
    const total = r?.total ?? 0;
    const noDescolgaron = (e['NO_CONTESTA'] ?? 0) + (e['OCUPADO'] ?? 0);
    const buzon = e['BUZON'] ?? 0;
    const sinHablar = r?.sinHablar ?? 0;
    const conversaron = r?.conversaron ?? 0;
    const base = [
      { clave: 'nodescolgaron', etiqueta: 'No descolgaron', ayuda: 'No contestó o daba ocupado', n: noDescolgaron,
        barra: 'bg-[#cbd5e1] dark:bg-slate-600', tonoTexto: '' },
      { clave: 'buzon', etiqueta: 'Buzón', ayuda: 'Contestadora, o calló los primeros 6 s', n: buzon,
        barra: 'bg-[#64748b] dark:bg-slate-400', tonoTexto: '' },
      { clave: 'sinhablar', etiqueta: 'Descolgaron y no hablaron', ayuda: 'Línea muda, silencio o colgó sin hablar', n: sinHablar,
        barra: 'bg-[#d97706] dark:bg-amber-400', tonoTexto: 'text-[#92400e] dark:text-amber-300' },
      { clave: 'conversaron', etiqueta: 'Conversaron', ayuda: 'El cliente dijo algo', n: conversaron,
        barra: 'bg-[#15803d] dark:bg-emerald-400', tonoTexto: 'text-[#15803d] dark:text-emerald-400' },
    ];
    const mayor = Math.max(1, ...base.map((b) => b.n));
    const contestaron = sinHablar + conversaron;
    return {
      columnas: base.map((b) => ({ ...b, pct: this.porcentaje(b.n, total),
                                   alto: b.n ? Math.max(3, Math.round((150 * b.n) / mayor)) : 0 })),
      noContestaron: noDescolgaron + buzon,
      contestaron,
      conversaron,
      pctHablaron: this.porcentaje(conversaron, contestaron),
      fallaron: e['ERROR'] ?? 0,
      resumen: `De ${this.miles(total)} marcadas: ${this.miles(noDescolgaron)} no descolgaron, ${this.miles(buzon)} buzón, `
             + `${this.miles(sinHablar)} descolgaron y no hablaron y ${this.miles(conversaron)} conversaron.`,
    };
  }

  /**
   * Las pastillas de «Qué salió», en cuatro grupos según cómo las trata el backend.
   * «Para retomar» son las que `IntencionBot` marca con requiereSeguimiento.
   */
  private static readonly CAPSULAS: { clave: string; etiqueta: string; tono: string; claves: string[] }[] = [
    { clave: 'promesa', etiqueta: 'Promesa', tono: 'text-[#15803d] dark:text-emerald-400', claves: ['promesa', 'yapago'] },
    { clave: 'retomar', etiqueta: 'Para retomar', tono: 'text-[#b45309] dark:text-amber-300',
      claves: ['sincerrar', 'reclamo', 'reprograma', 'asesor', 'fallecido'] },
    { clave: 'sinavance', etiqueta: 'Sin avance', tono: 'text-[#334155] dark:text-slate-300', claves: ['sinnada', 'nopuede', 'colgo'] },
    { clave: 'titular', etiqueta: 'No era el titular', tono: 'text-[#334155] dark:text-slate-300', claves: ['notitular', 'equivocado'] },
  ];

  /** Campo y no getter, por lo mismo que las pastillas: si se recrean, no se pueden clicar. */
  capsulasQue: CapsulaQue[] = [];

  private agruparCapsulas(pastillas: Pastilla[]): CapsulaQue[] {
    return BotVozComponent.CAPSULAS
      .map((g) => {
        const de = pastillas.filter((p) => g.claves.includes(p.clave)).sort((a, b) => b.n - a.n);
        return { clave: g.clave, etiqueta: g.etiqueta, tono: g.tono, n: de.reduce((a, p) => a + p.n, 0), pastillas: de };
      })
      .filter((g) => g.pastillas.length > 0);
  }

  /** «1.455 llamadas · cola Castigo · 07/09». */
  get subtituloLlamadas(): string {
    const n = this.resumenLlamadas ? this.resumenLlamadas.total : this.totalSesiones;
    const cola = this.colasFiltro.find((c) => c.id === this.colaLlamadas);
    const dia = this.fechaLlamadas ? this.fechaLlamadas.split('-').reverse().slice(0, 2).join('/') : 'todos los días';
    return [`${this.miles(n)} llamadas`, cola ? `cola ${cola.nombre}` : 'todas las colas', dia].join(' · ');
  }

  /**
   * Cuántas llamadas lleva cada cliente de la cola elegida.
   *
   * No hay contador en el backend: se cuenta sobre las filas de la cola por `intentos`.
   * Como eso baja la cola entera, no se repite en cada refresco de la pantalla: solo al
   * cambiar de cola o pasado un minuto.
   */
  vueltas: Vueltas | null = null;
  errorVueltas = false;
  private vueltasDe: number | null = null;
  private vueltasAt = 0;

  private cargarVueltas(): void {
    const id = this.colaLlamadas;
    if (id == null) { this.vueltas = null; this.vueltasDe = null; this.errorVueltas = false; return; }
    if (this.vueltasDe === id && Date.now() - this.vueltasAt < 60_000) return;
    if (this.vueltasDe !== id) { this.vueltas = null; this.errorVueltas = false; }
    this.vueltasDe = id;
    this.vueltasAt = Date.now();
    this.svc.getCola(id).subscribe({
      next: (filas) => {
        if (this.colaLlamadas !== id) return;
        const nuevas = this.calcularVueltas(filas);
        if (JSON.stringify(nuevas) !== JSON.stringify(this.vueltas)) this.vueltas = nuevas;
        this.errorVueltas = false;
      },
      error: () => {
        if (this.colaLlamadas !== id) return;
        this.errorVueltas = true;
        this.vueltasAt = 0;
      },
    });
  }

  private calcularVueltas(filas: BotContacto[]): Vueltas {
    const vivas = filas.filter((f) => f.estado !== 'DESCARTADA');
    const cuenta = (pasa: (i: number) => boolean) => vivas.filter((f) => pasa(f.intentos ?? 0)).length;
    const total = vivas.length;
    const orden = [
      { clave: 'v0', etiqueta: 'Sin marcar', n: cuenta((i) => i === 0),
        muestra: 'bg-[#d5dde3] dark:bg-[#3a4650]', trazo: 'stroke-[#d5dde3] dark:stroke-[#3a4650]' },
      { clave: 'v1', etiqueta: '1 vuelta', n: cuenta((i) => i === 1),
        muestra: 'bg-[#7cc7a2] dark:bg-[#2b6b51]', trazo: 'stroke-[#7cc7a2] dark:stroke-[#2b6b51]' },
      { clave: 'v2', etiqueta: '2 vueltas', n: cuenta((i) => i === 2),
        muestra: 'bg-[#2f9a6c] dark:bg-[#3f9e74]', trazo: 'stroke-[#2f9a6c] dark:stroke-[#3f9e74]' },
      { clave: 'v3', etiqueta: '3 vueltas', n: cuenta((i) => i === 3),
        muestra: 'bg-[#137a50] dark:bg-[#63c497]', trazo: 'stroke-[#137a50] dark:stroke-[#63c497]' },
      { clave: 'v4', etiqueta: '4 o más', n: cuenta((i) => i >= 4),
        muestra: 'bg-[#0b4f35] dark:bg-[#a3e3c3]', trazo: 'stroke-[#0b4f35] dark:stroke-[#a3e3c3]' },
    ];
    const conDatos = orden.filter((d) => d.n > 0);
    // 2 px de separación entre tramos, en unidades del trazo (pathLength = total).
    const hueco = conDatos.length > 1 ? total * 0.006 : 0;
    let acumulado = 0;
    const segmentos = conDatos.map((d) => {
      const largo = Math.max(0, d.n - hueco);
      const s = { clave: d.clave, dash: `${largo} ${Math.max(0, total - largo)}`, offset: -acumulado, trazo: d.trazo };
      acumulado += d.n;
      return s;
    });
    return {
      total,
      filas: orden.map((d) => ({ clave: d.clave, etiqueta: d.etiqueta, n: d.n,
                                 pct: this.porcentaje(d.n, total), muestra: d.muestra })),
      segmentos,
      resumen: `De ${this.miles(total)} clientes: `
             + (conDatos.map((d) => `${this.miles(d.n)} ${d.etiqueta.toLowerCase()}`).join(', ') || 'ninguno todavía'),
      pctLlamados: this.porcentaje(total - orden[0].n, total),
    };
  }

  /** El nombre legible de una pastilla, para decir por que esta filtrada la tabla. */
  etiquetaDelPill(clave: string): string {
    return BotVozComponent.GRUPOS.find((g) => g.clave === clave)?.etiqueta ?? clave;
  }

  alternarPill(clave: string): void {
    this.pillLlamadas = this.pillLlamadas === clave ? null : clave;
    this.paginaSesiones = 1;
    // Se vuelve a pedir la lista al backend en vez de filtrar lo que ya hay: aqui solo
    // estan las 100 ultimas, y una pastilla que cuenta 7 enseñaba 2 porque las otras
    // cinco se habian salido de la ventana.
    this.cargarSesiones();
  }

  /** Ya es la pagina, filtrada y recortada por el servidor. Filtrarla otra vez aqui
   *  dejaria dos sitios donde decidir lo mismo. */
  get sesionesPagina(): BotSesion[] { return this.sesiones; }

  get paginasSesiones(): number {
    return Math.max(1, Math.ceil(this.totalSesiones / this.tamLlamadas));
  }

  get desdeSesiones(): number {
    return this.totalSesiones ? (this.paginaSesiones - 1) * this.tamLlamadas + 1 : 0;
  }

  get hastaSesiones(): number {
    return Math.min(this.totalSesiones, this.paginaSesiones * this.tamLlamadas);
  }

  get llamadasEnVivo(): boolean {
    return !this.sesionAbierta && this.audioDe == null && this.cargandoAudio == null && this.paginaSesiones === 1;
  }

  get motivoPausaLlamadas(): string {
    if (this.sesionAbierta) return 'En pausa: hay una llamada abierta';
    if (this.audioDe != null || this.cargandoAudio != null) return 'En pausa: reproduciendo un audio';
    if (this.paginaSesiones > 1) return 'En pausa: no estás en la primera página';
    return '';
  }

  get hayFiltrosLlamadas(): boolean {
    return this.colaLlamadas != null || !!this.fechaLlamadas || !!this.pillLlamadas || !!this.busquedaLlamadas.trim();
  }

  get nombreColaLlamadas(): string {
    return this.colasFiltro.find((c) => c.id === this.colaLlamadas)?.nombre ?? `Cola ${this.colaLlamadas}`;
  }

  get hoyIso(): string { return this.aIso(new Date()); }

  get ayerIso(): string {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return this.aIso(d);
  }

  private aIso(d: Date): string {
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  }

  cambiarTamLlamadas(n: number): void {
    this.tamLlamadas = Number(n);
    this.paginaSesiones = 1;
    this.cargarSesiones();
  }

  limpiarFiltrosLlamadas(): void {
    this.busquedaLlamadas = '';
    this.pillLlamadas = null;
    this.colaLlamadas = null;
    this.fechaLlamadas = this.aIsoDe(0);
    this.paginaSesiones = 1;
    this.refrescarColasFiltro(true);
    this.cargarSesiones();
  }

  quitarBusquedaLlamadas(): void {
    this.busquedaLlamadas = '';
    this.paginaSesiones = 1;
    this.cargarSesiones();
  }

  /** Buscar vuelve a la primera pagina: si no, buscas y caes en una que ya no existe.
   *  Y recarga desde el servidor, porque el historico entero no cabe en el navegador.
   *  Los 350 ms evitan una peticion por cada tecla. */
  alBuscarLlamadas(): void {
    this.paginaSesiones = 1;
    clearTimeout(this.tempBusqueda);
    this.tempBusqueda = setTimeout(() => this.cargarSesiones(), 350);
  }

  /** Cambiar de pagina es pedirla al servidor. Sustituye a "Recientes / Más antiguas",
   *  que iba por bloques de 100 encima de un paginador de 5 y volvia siempre al primero. */
  irAPaginaSesiones(n: number): void {
    const destino = Math.min(Math.max(1, n), this.paginasSesiones);
    if (destino === this.paginaSesiones) return;
    this.paginaSesiones = destino;
    this.cargarSesiones();
  }
  totalPaginas(filas: unknown[], tam = this.TAM_PAGINA): number {
    return Math.max(1, Math.ceil(filas.length / tam));
  }
  irA(cual: 'cola' | 'colas' | 'descartes', n: number): void {
    const filas = cual === 'cola' ? this.cola
      : cual === 'colas' ? this.colasVisibles : this.descartes;
    const destino = Math.min(Math.max(1, n), this.totalPaginas(filas, cual === 'colas' ? this.tamColas : this.TAM_PAGINA));
    if (cual === 'cola') this.paginaCola = destino;
    else if (cual === 'colas') this.paginaColas = destino;
    else this.paginaDescartes = destino;
  }

  /** Las colas de la pagina que se ve, ya filtradas. Vienen de la mas nueva a la mas vieja. */
  get colasPagina(): BotCola[] {
    return this.pagina(this.colasVisibles, this.paginaColas, (n) => (this.paginaColas = n), this.tamColas);
  }

  // ----- Descartes: por que una cuota no entro en la cola -----
  //
  // Antes esto era una fila de pastillas con el codigo crudo ("G13 · cuota 2334 —
  // el cliente ya tiene una promesa nueva vigente"). El codigo no dice nada a quien
  // no se sepa las reglas de memoria, y con veinte pastillas seguidas no habia forma
  // de ver que se descarto por que. Ahora cada regla lleva titulo, explicacion en
  // castellano y si es un problema que haya que arreglar o el sistema haciendo bien
  // su trabajo -- que es la pregunta que uno se hace al mirar esta lista.
  private readonly REGLAS: Record<string, { titulo: string; porque: string; ok: boolean }> = {
    G3:  { titulo: 'En lista negra',        ok: true,
           porque: 'El documento está en la blacklist: no se puede contactar a este cliente.' },
    G4:  { titulo: 'Datos incompletos',     ok: false,
           porque: 'La cuota no tiene gestión o cliente asociado. Es un problema de datos, no una regla de negocio.' },
    G6:  { titulo: 'Ya se llamó hoy',       ok: true,
           porque: 'El bot o un asesor ya contactó esta cuota hoy. No se llama dos veces el mismo día.' },
    G8:  { titulo: 'Sin teléfono válido',   ok: false,
           porque: 'El cliente no tiene ningún celular activo de 9 dígitos. Sin número no hay a dónde marcar.' },
    G11: { titulo: 'Tope diario alcanzado', ok: true,
           porque: 'Se llegó al máximo de llamadas que permite la cola. Estas cuotas entran mañana.' },
    G12: { titulo: 'Tiene cita agendada',   ok: true,
           porque: 'Hay una llamada agendada con un asesor. Llamar antes pisaría esa cita.' },
    G13: { titulo: 'Ya tiene promesa nueva', ok: true,
           porque: 'El cliente se comprometió hace poco. Cobrarle la deuda vieja teniendo un acuerdo fresco sería un error.' },
    DUP: { titulo: 'Teléfono repetido',     ok: true,
           porque: 'Otra cuota del mismo cliente ya usa ese número hoy. Se llama una vez y se hablan todas.' },
  };

  reglaTitulo(regla: string): string {
    return this.REGLAS[regla]?.titulo ?? regla;
  }
  /** Falso = hay algo que revisar (datos malos), no el sistema filtrando bien. */
  reglaEsNormal(regla: string): boolean {
    return this.REGLAS[regla]?.ok ?? true;
  }

  /** Resumen por regla, para ver de un vistazo si domina un problema real. */
  /**
   * Los descartes de UNA cola, agrupados por regla.
   *
   * Es la única respuesta a "¿por qué no le llamó a este cliente?". Antes se pintaban
   * los de todas las colas juntos, debajo de la lista; ahora cuelgan de la cola que
   * los generó, que es donde se buscan.
   */
  descartesDe(c: BotCola): { regla: string; titulo: string; n: number; ok: boolean }[] {
    const cuenta = new Map<string, number>();
    for (const d of this.descartes) {
      if (d.idCola !== c.id) continue;
      cuenta.set(d.regla, (cuenta.get(d.regla) ?? 0) + 1);
    }
    return [...cuenta.entries()]
      .map(([regla, n]) => ({ regla, n, titulo: this.reglaTitulo(regla), ok: this.reglaEsNormal(regla) }))
      .sort((a, b) => b.n - a.n);
  }

  abrir(v: 'colas' | 'plantillas' | 'tonos' | 'reglas' | 'llamadas'): void {
    // Un segundo clic en el mismo botón devuelve a las colas: hace de ida y de vuelta.
    this.vista = this.vista === v && v !== 'colas' ? 'colas' : v;
    const t = this.vista;
    if (t === 'llamadas') this.cargarSesiones();
    // Las filas de una cola NO se piden al volver: se piden por `idCola` y solo cuando
    // se abre su detalle. Pedirlas aqui seria bajarse las de todas las colas para
    // pintar una lista de tarjetas que ya lleva sus numeros en `contadores`.
    if (t === 'colas') { this.cargarColas(); this.cargarTonos(); this.cargarContadores(); }
    if (t === 'tonos') this.cargarTonos();
    if (t === 'reglas') { this.cargarReglas(); this.cargarProveedoresReglas(); }
  }

  // ----- Colas -----

  /**
   * Una cola nueva no trae valores puestos: todo en null es "hereda".
   *
   * Rellenarlos con 08:00 y 1 seria peor que dejarlos vacios — la cola se llevaria
   * una copia congelada del horario y cambiar el global dejaria de servir de nada.
   */
  // ---- Condiciones de negociacion de la cola ----
  //
  // Cuelgan de la cola y no de la subcartera porque son lo que cambia cada semana:
  // "esta semana bajamos el minimo de quinientos a cuatrocientos". Antes esto solo se
  // podia tocar por SQL.

  /** Una regla en blanco. `campoBase` viene puesto porque en propia siempre es el
   *  capital, y dejarlo vacio obligaria a elegirlo cada vez para poner lo mismo. */
  private reglaColaVacia(): BotColaRegla {
    return {
      campoBase: 'sld_capital_asig',
      curvaDescuento: '',
      escalonesCastigo: '',
      pagoMinimo: null,
      diasMaxPago: null,
      ultimoTramoSoloHoy: false,
      maxCuotasBot: null,
    };
  }

  /**
   * El bloque esta vacio y la cola tiene que seguir heredando de su subcartera.
   *
   * `campoBase` NO cuenta: viene preseleccionado, asi que si contara, abrir el
   * formulario para cambiar el horario le escribiria a la cola una regla propia sin
   * que nadie lo pidiera — y dejaria de heredar sin que se note.
   */
  sinCondiciones(): boolean {
    const r = this.reglaCola;
    return !r.curvaDescuento?.trim()
        && r.pagoMinimo == null
        && r.diasMaxPago == null
        && r.maxCuotasBot == null
        && !r.ultimoTramoSoloHoy;
  }

  /**
   * El mismo criterio que el backend antes de devolver 400: numeros entre 0 y 100
   * separados por comas. Se comprueba tambien aqui para que el error salga sin ida y
   * vuelta, no porque el servidor sobre.
   *
   * Vacia es valida: significa que la cola no fija curva y hereda.
   */
  curvaValida(): boolean {
    const curva = (this.reglaCola.curvaDescuento || '').trim();
    if (!curva) return true;
    // En castigo la curva NO son porcentajes: son los nombres de las columnas que
    // traen el importe ya calculado (`ltd`, `ltd_plus`…). Sin esta rama, el validador
    // de propia los leía como números, `Number('ltd')` daba NaN y el formulario se
    // quedaba bloqueado con «Revisa las condiciones de negociación» sin decir cuál.
    // Se validan contra los escalones que el backend dijo que existen, que además
    // impide guardar el nombre de una columna vacía.
    if (this.esCastigo) return true;   // en castigo la curva no se usa
    return curva.split(',').every((t) => {
      const v = Number(t.trim());
      return t.trim() !== '' && Number.isFinite(v) && v > 0 && v < 100;
    });
  }

  // ----- La curva de descuentos, por escalones -----
  //
  // El campo de texto con comas se quedo corto: no valida al escribir, no deja ver el
  // orden y, sobre todo, esconde lo unico que importa —cuanto va a DECIR Clara—. El
  // suelo aplasta mas de lo que parece: con 90 % y suelo 200 muerde en el 54 % de la
  // cartera antigua, asi que "70,80,90" acaba siendo tres veces el mismo importe y el
  // backend lo deduplica a uno solo. Configurabas tres rebajas y ofrecias una.
  //
  // `escalones` manda en la pantalla y se vuelca a `curvaDescuento` en cada cambio, asi
  // que el contrato con el backend no se toca: sigue viajando "70,80,90".

  /** Los porcentajes de la curva, en el orden en que Clara los ofrece. */
  escalones: number[] = [];

  /** Importe representativo de la subcartera, para la vista previa. `n: 0` = sin dato. */
  muestra: { campo: string; n: number; mediana?: number; minimo?: number; maximo?: number } | null = null;

  /**
   * Texto -> escalones, y de vuelta.
   *
   * Se reescribe la curva con lo que se pinta para que lo que ves sea lo que se guarda.
   * La columna admite cualquier texto —una fila vieja o un UPDATE a mano pueden traer
   * "90%" o "noventa"— y sin este viaje de ida y vuelta la pantalla enseñaria cero
   * escalones mientras el formulario seguia mandando la basura al guardar: el backend
   * responderia 400 sin que nada en pantalla explicara por que.
   */
  private leerEscalones(): void {
    const crudo = (this.reglaCola.curvaDescuento || '').trim();
    this.escalones = crudo
      .split(',')
      .map((t) => Number(t.trim()))
      .filter((v) => Number.isFinite(v) && v > 0 && v < 100)
      .map((v) => Math.round(v));
    const habia = crudo.split(',').filter((t) => t.trim() !== '').length;
    this.escribirCurva();
    if (habia && this.escalones.length < habia) {
      this.errorCurva = 'La curva guardada tenía valores ilegibles; se han descartado.';
    }
  }

  /** Escalones -> texto. El backend sigue recibiendo lo mismo de siempre. */
  private escribirCurva(): void {
    this.reglaCola.curvaDescuento = this.escalones.join(',');
    this.errorCurva = '';
  }

  cambiarEscalon(i: number, valor: number | string): void {
    const v = Math.round(Number(valor));
    if (!Number.isFinite(v)) return;
    this.escalones[i] = Math.min(99, Math.max(1, v));
    this.escribirCurva();
  }

  /**
   * Un escalon nuevo por encima del ultimo, sin pasar de 99.
   *
   * Se siembra con algo razonable en vez de con 0: un escalon a 0 % no es una oferta,
   * y obligaba a moverlo siempre antes de que sirviera de nada.
   */
  anadirEscalon(): void {
    const ultimo = this.escalones.length ? this.escalones[this.escalones.length - 1] : 70;
    this.escalones.push(Math.min(99, ultimo + 10));
    this.escribirCurva();
  }

  quitarEscalon(i: number): void {
    this.escalones.splice(i, 1);
    this.escribirCurva();
  }

  /** El orden es el orden en que Clara ofrece, asi que se mueve a mano, no se ordena solo. */
  moverEscalon(i: number, salto: number): void {
    const j = i + salto;
    if (j < 0 || j >= this.escalones.length) return;
    [this.escalones[i], this.escalones[j]] = [this.escalones[j], this.escalones[i]];
    this.escribirCurva();
  }

  /**
   * Lo que Clara diria en este escalon: la misma cuenta que hace el backend, con el
   * suelo aplicado y redondeado a soles enteros.
   *
   * Si no hay muestra devuelve null y la pantalla se limita a los porcentajes: preferir
   * no enseñar importe a enseñar uno inventado.
   */
  importeDe(pct: number): number | null {
    const base = this.muestra?.mediana;
    if (base == null || !this.muestra?.n) return null;
    // Mismo redondeo que el backend: a soles enteros primero el importe y luego el
    // suelo. Redondear solo uno de los dos hace que la vista previa diga 200 donde la
    // llamada dice 201.
    const piso = Math.round(Number(this.reglaCola.pagoMinimo ?? 0));
    return Math.max(Math.round(Number(base) * (1 - pct / 100)), piso);
  }

  /** Este escalon dice el mismo importe que el anterior: el suelo lo aplasto. */
  escalonAplastado(i: number): boolean {
    if (i === 0) return false;
    const hoy = this.importeDe(this.escalones[i]);
    return hoy != null && hoy === this.importeDe(this.escalones[i - 1]);
  }

  /** Cuantos escalones distintos oira el cliente de verdad. */
  get escalonesUtiles(): number {
    if (!this.escalones.length) return 0;
    if (this.importeDe(this.escalones[0]) == null) return this.escalones.length;
    return this.escalones.filter((_, i) => !this.escalonAplastado(i)).length;
  }

  // ----- Castigo: los escalones ya existen -----
  //
  // En propia nosotros proponemos la curva de descuentos; en castigo esos escalones ya
  // vienen calculados por cliente en la tabla, asi que aqui no se propone nada: se
  // marca cuales entran en la cola. Por eso el bloque de condiciones cambia de forma
  // segun la subcartera elegida.

  /** Los escalones que existen en esta subcartera, con su importe de ejemplo. */
  escalonesCastigo: { campo: string; etiqueta: string; n: number; mediana?: number;
               minimo?: number; maximo?: number }[] = [];

  /** Los que el usuario marco para esta cola. Viajan en `escalonesCastigo`, que es su
   *  campo propio: la curva de porcentajes es de propia y aqui no significa nada. */
  escalonesElegidos: string[] = [];

  /** Días del mes en que se ofrece cada escalón ("1-7", "8-31" o "15"). Vacío = todo el
   *  mes. Viaja pegado al campo con una arroba —"capital@1-7"—, que es como lo lee el
   *  backend al armar la escalera. */
  diasEscalon: Record<string, string> = {};

  /** Cuotas máximas de cada escalón ("18", "4"). Vacío = manda el tope de la cola.
   *  Viaja pegado al campo con dos puntos —"importe_cancelacion_minimo:4"—, detrás de
   *  los días si los hay. */
  cuotasEscalon: Record<string, string> = {};

  /** Un tope de cuotas que el backend sabe leer: un entero de 1 a 48. */
  cuotasValidas(valor: string | null | undefined): boolean {
    const v = (valor || '').trim();
    if (!v) return true;
    return /^\d{1,2}$/.test(v) && +v >= 1 && +v <= 48;
  }

  /** True si algún escalón marcado tiene las cuotas mal escritas. */
  get cuotasEscalonInvalidas(): boolean {
    return this.escalonesElegidos.some((c) => !this.cuotasValidas(this.cuotasEscalon[c]));
  }

  cambiarCuotasEscalon(campo: string, valor: string): void {
    this.cuotasEscalon[campo] = valor;
    this.armarEscalones();
  }

  /** Un rango de días que el backend sabe leer: un día o desde-hasta, del 1 al 31. */
  diasValidos(valor: string | null | undefined): boolean {
    const v = (valor || '').trim();
    if (!v) return true;
    const m = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(v);
    if (!m) return false;
    const desde = +m[1], hasta = m[2] ? +m[2] : desde;
    return desde >= 1 && hasta <= 31 && desde <= hasta;
  }

  /** True si algún escalón marcado tiene los días mal escritos. */
  get diasEscalonInvalidos(): boolean {
    return this.escalonesElegidos.some((c) => !this.diasValidos(this.diasEscalon[c]));
  }

  /**
   * La subcartera trae los importes de cancelación del banco (Interbank). Ahí el plazo
   * para pagar y el tope de cuotas sí son de la cola —no los fija la política de castigo
   * de Financiera Oh—, así que se ven y se guardan. Se mira también lo guardado, por si
   * la lista de escalones no llega a cargar.
   */
  get esBanco(): boolean {
    return this.escalonesCastigo.some((e) => e.campo.startsWith('importe_cancelacion_'))
        || (this.reglaCola.escalonesCastigo || '').includes('importe_cancelacion_');
  }

  cambiarDiasEscalon(campo: string, valor: string): void {
    this.diasEscalon[campo] = valor;
    this.armarEscalones();
  }

  /** Vuelve a escribir `escalonesCastigo` con los marcados, en orden y con sus días. */
  private armarEscalones(): void {
    this.reglaCola.escalonesCastigo = this.escalonesElegidos
      .map((c) => {
        const dias = (this.diasEscalon[c] || '').trim();
        const cuotas = (this.cuotasEscalon[c] || '').trim();
        return `${c}${dias ? '@' + dias : ''}${cuotas ? ':' + cuotas : ''}`;
      })
      .join(',');
  }

  /** True si la subcartera elegida es de castigo. Decide la forma del formulario. */
  get esCastigo(): boolean {
    const n = (this.nombreSubcartera(this.nuevaCola.idSubcartera) || '').toUpperCase();
    return n.includes('CASTIG');
  }

  alternarEscalon(campo: string): void {
    const i = this.escalonesElegidos.indexOf(campo);
    if (i >= 0) this.escalonesElegidos.splice(i, 1);
    else this.escalonesElegidos.push(campo);
    // Se respeta el orden en que los devuelve el backend —de mas caro a mas barato—,
    // que es el orden en que Clara los ofrece. Dejarlo al orden de los clics haria que
    // la escalera empezara por la rebaja mas grande.
    this.escalonesElegidos.sort(
      (a: string, b: string) => this.escalonesCastigo.findIndex((e) => e.campo === a)
                              - this.escalonesCastigo.findIndex((e) => e.campo === b));
    this.armarEscalones();
    this.normalizarReglaCastigo();
  }

  /**
   * En castigo no hay columna base ni plazo ni tope de cuotas: el importe ya viene en
   * cada escalón y el plazo lo fija la política según ese importe.
   *
   * Se llama al guardar y al cargar, no solo al marcar un escalón. Estaba dentro de
   * `alternarEscalon` y solo corría si tocabas un checkbox: editar la cola sin volver a
   * marcarlos guardaba el `campoBase` por defecto de propia con la curva vacía, y el
   * backend se iba al camino del catálogo y ofrecía la deuda entera como si fuera una
   * rebaja. Visto en la llamada de Martha Mendoza del 24/08.
   */
  private normalizarReglaCastigo(): void {
    if (!this.esCastigo) return;
    this.reglaCola.campoBase = undefined as any;
    if (!this.esBanco) {
      this.reglaCola.diasMaxPago = null;
      this.reglaCola.maxCuotasBot = null;
    }
    // La curva de porcentajes es de propia y aqui no significa nada. Dejarla con el
    // valor heredado del formulario mandaba a castigo por el camino equivocado.
    this.reglaCola.curvaDescuento = '';
  }

  /** Pide los escalones de la subcartera. Silencioso: es una ayuda, no un requisito. */
  cargarEscalones(): void {
    const sub = this.nuevaCola.idSubcartera;
    const inq = this.idInquilinoSel || this.nuevaCola.idInquilino;
    const cart = this.idCarteraSel || this.nuevaCola.idCartera;
    if (!sub || !inq || !cart || !this.esCastigo) { this.escalonesCastigo = []; return; }
    this.svc.getEscalones(inq, cart, sub).subscribe({
      next: (e) => {
        this.escalonesCastigo = e || [];
        // Cada escalón guardado puede llevar sus días ("capital@1-7"): se separan para
        // marcar la casilla del campo y rellenar sus días. Comparar el texto entero
        // dejaba sin marcar el que tenía días y, al guardar, lo borraba.
        this.diasEscalon = {};
        this.cuotasEscalon = {};
        this.escalonesElegidos = [];
        for (const token of (this.reglaCola.escalonesCastigo || '').split(',')) {
          // "capital@1-7:18": primero se separan las cuotas, que van al final, y lo
          // que queda delante es el campo con sus días.
          let resto = token.trim();
          let cuotas = '';
          const dosPuntos = resto.lastIndexOf(':');
          if (dosPuntos > 0) {
            cuotas = resto.slice(dosPuntos + 1).trim();
            resto = resto.slice(0, dosPuntos).trim();
          }
          const [campo, dias] = resto.split('@');
          if (!this.escalonesCastigo.some((x) => x.campo === campo)) continue;
          this.escalonesElegidos.push(campo);
          if (dias) this.diasEscalon[campo] = dias;
          if (cuotas) this.cuotasEscalon[campo] = cuotas;
        }
      },
      error: () => (this.escalonesCastigo = []),
    });
  }

  /** El nombre legible de la columna sobre la que se descuenta, para los avisos. */
  nombreCampoBase(): string {
    const c = this.CAMPOS_BASE.find((x) => x.valor === this.reglaCola.campoBase);
    return c ? c.nombre : (this.reglaCola.campoBase || 'La columna elegida');
  }

  /**
   * Pide el importe de referencia. Silencioso a proposito: es una ayuda visual y su
   * fallo no puede estorbar al que esta montando la cola.
   */
  cargarMuestra(): void {
    const sub = this.nuevaCola.idSubcartera;
    const campo = this.reglaCola.campoBase;
    // Al editar no se pasa por los selectores —la subcartera de una cola no se cambia—
    // asi que ahi los ids salen de la propia cola.
    const inq = this.idInquilinoSel || this.nuevaCola.idInquilino;
    const cart = this.idCarteraSel || this.nuevaCola.idCartera;
    if (!sub || !campo || !inq || !cart) { this.muestra = null; return; }
    this.svc.getMuestra(inq, cart, sub, campo).subscribe({
      next: (m) => (this.muestra = m),
      error: () => (this.muestra = null),
    });
  }

  /**
   * Carga las condiciones de una cola al abrirla.
   *
   * El 204 llega como cuerpo null y NO es un error: quiere decir que la cola no tiene
   * regla propia y usa la de su subcartera. Se avisa y se dejan los campos en blanco,
   * que es justo lo que hay que ver.
   */
  private cargarReglaDeCola(id: number): void {
    this.reglaCola = this.reglaColaVacia();
    this.reglaHeredada = false;
    this.errorCurva = '';
    this.svc.getReglaDeCola(id).subscribe({
      next: (r) => {
        if (!r) { this.reglaHeredada = true; this.escalones = []; this.cargarMuestra(); return; }
        this.reglaCola = {
          campoBase: r.campoBase || 'sld_capital_asig',
          curvaDescuento: r.curvaDescuento || '',
          // Sin esto los escalones de castigo se perdian al abrir la cola para editarla:
          // el formulario se rellenaba sin ellos y al guardar los borraba.
          escalonesCastigo: r.escalonesCastigo || '',
          pagoMinimo: r.pagoMinimo ?? null,
          diasMaxPago: r.diasMaxPago ?? null,
          ultimoTramoSoloHoy: !!r.ultimoTramoSoloHoy,
          maxCuotasBot: r.maxCuotasBot ?? null,
        };
        this.leerEscalones();
        this.cargarMuestra();
        this.cargarEscalones();
      },
      // Sin condiciones a la vista es preferible a un formulario a medio rellenar: si
      // falla la lectura, se deja en blanco y marcado como heredado, que es el estado
      // mas conservador —guardar asi no le escribe una regla propia—.
      error: () => { this.reglaHeredada = true; this.escalones = []; },
    });
  }

  /**
   * Una cola nueva ya NO nace con todo en null.
   *
   * Los tres numeros de abajo eran "hereda del calendario de ritmos" y ese calendario
   * ya no existe, asi que null aqui solo significaria un INSERT contra tres columnas
   * NOT NULL. Se siembran con lo mas conservador: se marca una vez a cada cliente, no
   * se avisa con adelanto y la ventana de vencidas es de un dia.
   */
  private colaVacia(): BotCola {
    return {
      nombre: '', idSubcartera: undefined as any, objetivos: '',
      idTono: null, horaInicio: null, horaFin: null, diasSemana: null,
      maxLlamadasSimultaneas: null,
      intentosMaximos: 1, diasAnticipacion: 0, maxDiasVencida: 1,
      filtroProductos: null, maxTelefonosPorCliente: 1,
    };
  }

  // El ritmo vigente, las tres TAREAS y el enlace al calendario se fueron con la tabla
  // `bot_ritmo`. Los numeros que ensenaban en lectura ahora se editan en el propio
  // formulario, porque son de esta cola y de ninguna otra.

  // Topes del sistema. No son configuración de negocio —son la ley y el techo de
  // canales de la máquina— así que no se editan en el panel: se enseñan como límite.
  //
  // Las llamadas a la vez NO están aquí: son de cada cola. Hubo un techo global en
  // `bot_config` que ninguna cola podía pasar, y con tres colas discando obligaba a
  // repartir un cupo que nadie sabía de dónde salía; peor, sembrado en 1 dejaba el
  // formulario de la cola sin efecto. Ahora cada cola dice cuántas sostiene, entre
  // MIN_SIMULTANEAS y MAX_SIMULTANEAS, y no se resta de ningún bolsón común.
  readonly MIN_SIMULTANEAS = 1;
  readonly MAX_SIMULTANEAS = 50;

  /**
   * El `max` del input frena las flechas, no lo que se teclea ni lo que se pega. El
   * backend vuelve a topar esto mismo; aqui se hace ademas para que lo que se guarda
   * sea lo que el formulario ensena, y no un numero que el servidor corrige a la
   * callada.
   */
  private simultaneasEnRango(n: number | null | undefined): number {
    const v = Math.floor(Number(n));
    if (!Number.isFinite(v) || v < this.MIN_SIMULTANEAS) return this.MIN_SIMULTANEAS;
    return Math.min(v, this.MAX_SIMULTANEAS);
  }
  /**
   * "Modificado por jperez · 10/08 14:32". Vacío si nadie lo ha tocado todavía.
   *
   * Se enseña donde se cambia lo que hace Clara —reglas y tonos— porque hay nueve
   * administradores: sin esto, un cambio en lo que puede pactar el bot no tiene autor.
   */
  firma(x?: { actualizadoPor?: string | null; fechaActualizacion?: string | null }): string {
    if (!x?.actualizadoPor) return '';
    const f = x.fechaActualizacion ? new Date(x.fechaActualizacion) : null;
    const cuando = f && !isNaN(f.getTime())
      ? ` · ${f.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit' })} `
        + f.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })
      : '';
    return `Modificado por ${x.actualizadoPor}${cuando}`;
  }

  get topeHoraInicio(): string { return this.hhmm(this.config?.horaInicio) || '08:00'; }
  get topeHoraFin(): string { return this.hhmm(this.config?.horaFin) || '20:00'; }

  /** La semana en el orden en que se guarda `dias_semana`. */
  private static readonly SEMANA: ReadonlyArray<{ letra: string; nombre: string }> = [
    { letra: 'L', nombre: 'Lun' }, { letra: 'M', nombre: 'Mar' }, { letra: 'X', nombre: 'Mié' },
    { letra: 'J', nombre: 'Jue' }, { letra: 'V', nombre: 'Vie' }, { letra: 'S', nombre: 'Sáb' },
    { letra: 'D', nombre: 'Dom' },
  ];

  /**
   * Los días entre los que se puede elegir: los de la ventana legal, y solo esos.
   *
   * No se ofrecen los siete para tachar después los que no valen. Un día que no se
   * puede marcar no tiene por qué estar en la pantalla.
   */
  get diasPermitidos(): ReadonlyArray<{ letra: string; nombre: string }> {
    const deja = this.letras(this.config?.diasSemana);
    return BotVozComponent.SEMANA.filter((d) => deja.includes(d.letra));
  }

  /** Sin días guardados llama todos los de la ventana: se pintan todos marcados. */
  diaMarcado(letra: string): boolean {
    const puestos = this.letras(this.nuevaCola.diasSemana);
    return puestos.length ? puestos.includes(letra) : this.diasPermitidos.some((d) => d.letra === letra);
  }

  /**
   * Marca o desmarca un día.
   *
   * Ninguno y todos se guardan igual, en null: las dos cosas significan "los de la
   * ventana legal". Congelar la lista entera dejaría a la cola con los días de hoy si
   * mañana la ventana cambia, que es justo lo que hereda evita.
   */
  alternarDia(letra: string): void {
    const guardados = this.letras(this.nuevaCola.diasSemana);
    const puestos = new Set(guardados.length ? guardados : this.diasPermitidos.map((d) => d.letra));
    if (puestos.has(letra)) puestos.delete(letra); else puestos.add(letra);
    const elegidos = this.diasPermitidos.filter((d) => puestos.has(d.letra)).map((d) => d.letra);
    this.nuevaCola.diasSemana =
      elegidos.length === 0 || elegidos.length === this.diasPermitidos.length
        ? null
        : elegidos.join(',');
  }

  /** "L,M , x" -> ['L','M','X']. La columna se edita por SQL y no siempre viene limpia. */
  private letras(dias?: string | null): string[] {
    return (dias || '').toUpperCase().split(',').map((d) => d.trim()).filter(Boolean);
  }

  /** 0,15 -> "15 %". El número crudo no se lee bien en una frase. */
  pct(v?: number | null): string {
    return v == null ? '—' : `${Math.round(Number(v) * 100)} %`;
  }

  cargarColas(): void {
    this.svc.getColas().subscribe({
      // Llegan ordenadas del backend: las que estan discando arriba y luego la ultima creada.
      next: (c) => { this.colas = c; this.componerOpcionesCartera(); this.refrescarColasFiltro(); },
      error: () => this.flash('No se pudieron cargar las colas', true),
    });
    this.cargarPlantillas();
  }

  plantillas: BotCola[] = [];
  generandoPlantilla?: number;

  cargarPlantillas(): void {
    this.svc.getPlantillas().subscribe({
      next: (p) => { this.plantillas = p; this.componerOpcionesCartera(); },
      error: () => {},
    });
  }

  get plantillasVisibles(): BotCola[] {
    const q = this.busquedaCola.trim().toLowerCase();
    return this.plantillas.filter((c) => this.enCartera(c) && (!q || (c.nombre || '').toLowerCase().includes(q)));
  }

  tipoPlantilla(c: BotCola): string {
    const o = (c.objetivos || '').trim().toUpperCase();
    if (o === 'RECORDATORIO') return 'Seguimiento';
    if (o === 'LEVANTAMIENTO') return 'Levantamiento';
    return 'Cobranza';
  }

  nombreQueGenera(c: BotCola): string {
    const o = (c.objetivos || '').trim().toUpperCase();
    const prefijo = o === 'RECORDATORIO' ? 'BOT_SEG' : o === 'LEVANTAMIENTO' ? 'BOT_LEV' : 'BOT_CBRZ';
    return `${prefijo}_dd_mm_aaaa_n`;
  }

  abrirModalPlantilla(): void {
    this.abrirModalCola();
    this.nuevaCola.esPlantilla = true;
    this.nuevaCola.plantillaActiva = false;
  }

  get etiquetaModal(): string {
    return this.nuevaCola?.esPlantilla ? 'plantilla' : 'cola';
  }

  alternarPlantilla(p: BotCola): void {
    if (!p.id) return;
    const activa = !p.plantillaActiva;
    this.svc.activarPlantilla(p.id, activa).subscribe({
      next: (actualizada) => {
        p.plantillaActiva = actualizada.plantillaActiva;
        this.flash(activa ? 'Plantilla activada: creará su cola cada día' : 'Plantilla desactivada');
        this.cargarPlantillas();
      },
      error: () => this.flash('No se pudo cambiar la plantilla', true),
    });
  }

  generarDesdePlantilla(p: BotCola): void {
    if (!p.id) return;
    this.generandoPlantilla = p.id;
    this.svc.generarDesdePlantilla(p.id).subscribe({
      next: (r) => {
        this.generandoPlantilla = undefined;
        this.cargarColas();
        this.cargarContadores();
        if (r.creada) this.flash(`Se creó la cola ${r.cola} con ${this.miles(r.encolados ?? 0)} cliente(s)`);
        else this.flash(r.motivo || 'No se creó la cola', true);
      },
      error: () => {
        this.generandoPlantilla = undefined;
        this.flash('No se pudo crear la cola desde la plantilla', true);
      },
    });
  }

  /**
   * Los seis numeros de cada cola, contados en la base.
   *
   * Un fallo aqui no se avisa: la lista de colas se lee igual sin los contadores, y un
   * aviso rojo cada cinco segundos por un numero que falta taparia el que si importa.
   * Se dejan los anteriores en vez de vaciarlos — un cero mentiria diciendo que la
   * cola se quedo sin trabajo, que es justo lo que dispara "Finalizada".
   */
  cargarContadores(): void {
    this.svc.getContadores().subscribe({
      next: (filas) => {
        const m: Record<number, { pendientes: number; enLlamada: number;
                                  completadas: number; descartadas: number; total: number }> = {};
        for (const f of filas) {
          m[f.idCola] = { pendientes: f.pendientes, enLlamada: f.enLlamada,
                          completadas: f.completadas, descartadas: f.descartadas, total: f.total };
        }
        this.contadores = m;
      },
      error: () => { /* se queda la ultima foto buena */ },
    });
  }

  // ---- Filtro de la cabecera: cliente › cartera › subcartera, y buscador ----
  //
  // Como en Gestión de Tenores. Vale para las dos secciones: en Colas filtra el
  // NAVEGADOR (son un puñado ya cargadas y el orden llega hecho del backend); en
  // Llamadas va al SERVIDOR, porque el histórico no cabe aquí.

  busquedaCola: string = '';
  filtroInquilino: number | null = null;
  filtroCartera: number | null = null;
  filtroSubcartera: number | null = null;

  /** Las opciones salen de las colas: solo clientes, carteras y subcarteras que tienen
   *  alguna. Ofrecer las demás es ofrecer un filtro que solo puede dejar la lista vacía.
   *  Son CAMPOS y no getters: un array nuevo en cada detección de cambios recrea las
   *  <option> mientras el desplegable está abierto. */
  opcionesInquilino: { id: number; nombre: string }[] = [];
  opcionesCartera: { id: number; nombre: string }[] = [];
  opcionesSubcartera: { id: number; nombre: string }[] = [];

  get hayFiltroCartera(): boolean {
    return this.filtroInquilino != null || this.filtroCartera != null || this.filtroSubcartera != null;
  }

  get filtroCarteraActual(): FiltroCartera {
    return { idInquilino: this.filtroInquilino, idCartera: this.filtroCartera, idSubcartera: this.filtroSubcartera };
  }

  private enCartera(c: BotCola): boolean {
    if (this.filtroInquilino != null && c.idInquilino !== this.filtroInquilino) return false;
    if (this.filtroCartera != null && c.idCartera !== this.filtroCartera) return false;
    if (this.filtroSubcartera != null && c.idSubcartera !== this.filtroSubcartera) return false;
    return true;
  }

  /** Las colas que se pintan. NO ordena: el orden llega hecho de `GET /colas`. */
  get colasVisibles(): BotCola[] {
    const q = this.busquedaCola.trim().toLowerCase();
    return this.colas.filter((c) => {
      if (!this.enCartera(c)) return false;
      if (!q) return true;
      return (c.nombre || '').toLowerCase().includes(q);
    });
  }

  /** Rehace los tres desplegables. Solo cambia el array si cambió lo que ofrece: las
   *  colas se recargan cada 5 s y eso no puede cerrar un desplegable abierto. */
  private componerOpcionesCartera(): void {
    const unicas = (filas: BotCola[], id: (c: BotCola) => number | undefined,
                    nombre: (c: BotCola) => string | undefined) => {
      const m = new Map<number, string>();
      for (const c of filas) {
        const i = id(c);
        if (i != null) m.set(i, nombre(c) || `#${i}`);
      }
      return [...m].map(([i, n]) => ({ id: i, nombre: n })).sort((a, b) => a.nombre.localeCompare(b.nombre));
    };
    const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const todas = [...this.colas, ...this.plantillas];
    const inq = unicas(todas, (c) => c.idInquilino, (c) => c.nombreInquilino);
    const car = unicas(todas.filter((c) => c.idInquilino === this.filtroInquilino),
                       (c) => c.idCartera, (c) => c.nombreCartera);
    const sub = unicas(todas.filter((c) => c.idCartera === this.filtroCartera),
                       (c) => c.idSubcartera, (c) => c.nombreSubcartera);
    if (!igual(inq, this.opcionesInquilino)) this.opcionesInquilino = inq;
    if (!igual(car, this.opcionesCartera)) this.opcionesCartera = car;
    if (!igual(sub, this.opcionesSubcartera)) this.opcionesSubcartera = sub;
  }

  readonly LISTA = 'h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-[.875rem] text-foreground disabled:opacity-60';
  readonly BUSCADOR = 'font-cashi m-0! w-full min-w-0 rounded-[.625rem]! border! border-(--campo-ln)! bg-(--campo)! py-2! pr-3! pl-[2.125rem]! text-[.875rem]! leading-[1.5]! text-foreground! outline-none '
    + 'placeholder:text-muted-foreground focus:border-ring! focus:shadow-[0_0_0_3px_rgb(16_185_129/.3)]';

  /** Los arrays del panel se guardan mientras no cambie lo que muestran: un getter que devolviera
   *  uno nuevo en cada ciclo haría repintar el panel cada 5 s y fallaría la comprobación de desarrollo. */
  private panelCache: { clave: string; subs: SubcarteraPanel[] } = { clave: '', subs: [] };
  private etiquetasCache: { clave: string; etiquetas: Record<number, EtiquetaSubcartera> } = { clave: '', etiquetas: {} };

  /** Las subcarteras que tienen colas o plantillas, con su cliente y su cartera. */
  get ayudaPanel(): string {
    const n = this.panelSubs.length;
    return n === 1 ? 'La única subcartera' : `Las ${n} subcarteras`;
  }

  get panelSubs(): SubcarteraPanel[] {
    const m = new Map<number, SubcarteraPanel & { idInquilino?: number; idCartera?: number }>();
    for (const c of [...this.colas, ...this.plantillas]) {
      if (c.idSubcartera == null || m.has(c.idSubcartera)) continue;
      m.set(c.idSubcartera, {
        id: c.idSubcartera,
        cliente: c.nombreInquilino || '',
        cartera: c.nombreCartera || '',
        subcartera: c.nombreSubcartera || `#${c.idSubcartera}`,
      });
    }
    const subs = [...m.values()].sort((a, b) =>
      a.cliente.localeCompare(b.cliente) || a.subcartera.localeCompare(b.subcartera));
    const clave = JSON.stringify(subs);
    if (clave !== this.panelCache.clave) this.panelCache = { clave, subs };
    return this.panelCache.subs;
  }

  /** Qué cuenta cada fila del panel: lo de la vista en la que se está. */
  get etiquetasPanel(): Record<number, EtiquetaSubcartera> {
    const cuenta = new Map<number, number>();
    const sumar = (id: number | undefined | null) => { if (id != null) cuenta.set(id, (cuenta.get(id) ?? 0) + 1); };
    let singular = 'cola', plural = 'colas';
    if (this.vista === 'plantillas') {
      singular = 'plantilla'; plural = 'plantillas';
      this.plantillas.forEach((p) => sumar(p.idSubcartera));
    } else if (this.vista === 'tonos') {
      singular = 'voz'; plural = 'voces';
      const voces = new Map<number, Set<number>>();
      for (const c of [...this.colas, ...this.plantillas]) {
        if (c.idSubcartera == null || c.idTono == null) continue;
        if (!voces.has(c.idSubcartera)) voces.set(c.idSubcartera, new Set());
        voces.get(c.idSubcartera)!.add(c.idTono);
      }
      voces.forEach((v, id) => cuenta.set(id, v.size));
    } else {
      this.colas.forEach((c) => sumar(c.idSubcartera));
    }
    const etiquetas: Record<number, EtiquetaSubcartera> = {};
    cuenta.forEach((n, id) => { etiquetas[id] = { texto: `${n} ${n === 1 ? singular : plural}`, tono: 'neutra' }; });
    const clave = JSON.stringify(etiquetas);
    if (clave !== this.etiquetasCache.clave) this.etiquetasCache = { clave, etiquetas };
    return this.etiquetasCache.etiquetas;
  }

  /** Elegir en el panel fija la cascada completa; 0 («General») la suelta. */
  elegirSubPanel(id: number): void {
    // Con el formulario abierto, el panel elige la subcartera de la cola; al editar está fija.
    if (this.modalCola) {
      if (this.editandoCola) return;
      const c = id ? [...this.colas, ...this.plantillas].find((x) => x.idSubcartera === id) : undefined;
      this.ambitoDelForm(c?.idInquilino, c?.idCartera, c ? id : null);
      return;
    }
    if (!id) {
      this.alCambiarInquilino(null);
      return;
    }
    const c = [...this.colas, ...this.plantillas].find((x) => x.idSubcartera === id);
    if (!c) return;
    this.filtroInquilino = c.idInquilino ?? null;
    this.filtroCartera = c.idCartera ?? null;
    this.filtroSubcartera = id;
    this.alCambiarFiltroCartera();
  }

  readonly PILL = 'inline-flex items-center gap-1.5 rounded-full px-[.5625rem] py-[.1875rem] text-[.75rem] font-semibold whitespace-nowrap '
    + "before:size-[.4375rem] before:flex-none before:rounded-full before:bg-current before:content-['']";
  readonly PILL_OK = 'bg-(--ok-bg) text-(--ok) shadow-[inset_0_0_0_1px_var(--ok-ln)]';
  readonly PILL_NEUTRA = 'bg-transparent text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)]';

  /** Los ajustes de cómo suena una voz, con lo que cambia al subirlos. */
  readonly AJUSTES_VOZ = [
    { clave: 'ttsStability', nombre: 'Estabilidad', ayuda: 'Más alto, más parejo.', paso: 0.05, min: 0, max: 1 },
    { clave: 'ttsStyle', nombre: 'Estilo', ayuda: 'Más alto, más entonación.', paso: 0.05, min: 0, max: 1 },
    { clave: 'ttsSimilarityBoost', nombre: 'Parecido', ayuda: 'Más alto, más fiel a la voz.', paso: 0.05, min: 0, max: 1 },
    { clave: 'ttsSpeed', nombre: 'Velocidad', ayuda: '1 es el ritmo normal.', paso: 0.01, min: 0.7, max: 1.2 },
  ] as const;

  /** Copia de la voz abierta en su ficha; la lista no cambia hasta guardar. */
  tonoEditando: BotTono | null = null;
  private tonoOriginal = '';
  guardandoTono = false;

  abrirTono(t: BotTono): void {
    this.tonoEditando = { ...t };
    this.tonoOriginal = JSON.stringify(this.tonoEditando);
  }

  cerrarTono(): void {
    this.tonoEditando = null;
  }

  get tonoConCambios(): boolean {
    return !!this.tonoEditando && JSON.stringify(this.tonoEditando) !== this.tonoOriginal;
  }

  descartarTono(): void {
    if (this.tonoEditando) this.tonoEditando = JSON.parse(this.tonoOriginal);
  }

  guardarTonoEditado(): void {
    const t = this.tonoEditando;
    if (!t || this.guardandoTono) return;
    this.guardandoTono = true;
    const obs = t.id ? this.svc.actualizarTono(t.id, t) : this.svc.crearTono(t);
    obs.subscribe({
      next: (guardado) => {
        this.guardandoTono = false;
        t.id = guardado.id;
        const i = this.tonos.findIndex((x) => x.id === t.id);
        if (i >= 0) this.tonos[i] = { ...t };
        else this.tonos.push({ ...t });
        this.tonoOriginal = JSON.stringify(t);
        this.flash('Voz guardada');
      },
      error: () => { this.guardandoTono = false; this.flash('No se pudo guardar la voz', true); },
    });
  }

  /** Las voces que usa lo filtrado; sin filtro, todas. */
  get tonosVisibles(): BotTono[] {
    if (!this.hayFiltroCartera) return this.tonos;
    const usados = new Set([...this.colas, ...this.plantillas].filter((c) => this.enCartera(c)).map((c) => c.idTono));
    return this.tonos.filter((t) => usados.has(t.id));
  }

  vozDe(t: BotTono): string {
    return this.VOCES.find((v) => v.id === t.voiceId)?.nombre ?? t.vozEtiqueta ?? 'voz sin nombre';
  }

  estiloDe(t: BotTono): string {
    return this.ESTILOS.find((e) => e.texto === (t.estiloTono || ''))?.nombre ?? 'Personalizado';
  }

  /** En cuántas colas se usa una voz y en qué subcarteras (por colas y plantillas). */
  usoDeTono(t: BotTono): { colas: number; subs: string[] } {
    const colas = this.colas.filter((c) => c.idTono === t.id).length;
    const subs = [...new Set([...this.colas, ...this.plantillas]
      .filter((c) => c.idTono === t.id && c.nombreSubcartera)
      .map((c) => c.nombreSubcartera as string))].sort();
    return { colas, subs };
  }

  /** El estado de una cola en la pastilla, con el tono del sistema. */
  pillEstado(c: BotCola): string {
    const tonos: Record<string, string> = {
      'st-discando': 'bg-(--ok-bg) text-(--ok) shadow-[inset_0_0_0_1px_var(--ok-ln)]',
      'st-espera': 'bg-(--info-bg) text-(--info) shadow-[inset_0_0_0_1px_var(--info-ln)]',
      'st-alerta': 'bg-(--am-bg) text-(--am) shadow-[inset_0_0_0_1px_var(--am-ln)]',
    };
    return this.PILL + ' ' + (tonos[this.estadoCola(c).clase] ?? this.PILL_NEUTRA);
  }

  /** «Cliente · Subcartera» bajo el nombre de la cola. */
  clienteYSubcartera(c: BotCola): string {
    const nombre = (x?: string | null) => (x || '').toLowerCase().replace(/(^|\s)\S/g, (l) => l.toUpperCase());
    return [nombre(c.nombreInquilino), nombre(c.nombreSubcartera)].filter(Boolean).join(' · ');
  }

  /** Las colas de la lista que salieron de esta plantilla. */
  colasDePlantilla(p: BotCola): number {
    return this.colas.filter((c) => c.idPlantilla === p.id).length;
  }

  enLineaDe(c: BotCola): number {
    return c.id != null ? (this.contadores[c.id]?.enLlamada ?? 0) : 0;
  }

  /** El texto de la izquierda de la barra de abajo. */
  get textoPie(): string {
    if (this.vista === 'tonos') {
      const activas = this.tonos.filter((t) => t.activo !== false).length;
      return `${activas} de ${this.tonos.length} voces activas`;
    }
    if (this.vista === 'plantillas') {
      const activas = this.plantillasVisibles.filter((p) => p.plantillaActiva).length;
      return `${activas} de ${this.plantillasVisibles.length} plantillas activas`;
    }
    if (this.vista === 'llamadas') {
      const n = this.ovFilas.reduce((a, f) => a + f.total, 0);
      const f = this.fechaLlamadas;
      const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
      return `${this.miles(n)} ${n === 1 ? 'llamada' : 'llamadas'}${f ? ` el ${+f.slice(8)} de ${meses[+f.slice(5, 7) - 1]}` : ''}`;
    }
    if (this.colaEnDetalle) return `Cola ${this.colaEnDetalle.nombre}`;
    const n = this.colasVisibles.length;
    const d = this.colasDiscando;
    return `${n} ${n === 1 ? 'cola' : 'colas'} · ${d ? `${d} discando` : 'ninguna discando'}`;
  }

  /** Elegir un nivel suelta los de debajo: una cartera de otro cliente no puede
   *  quedarse puesta. Como en Tenores, el siguiente se habilita al elegir el anterior. */
  alCambiarInquilino(id: number | null): void {
    this.filtroInquilino = id;
    this.filtroCartera = null;
    this.filtroSubcartera = null;
    this.alCambiarFiltroCartera();
  }

  alCambiarCartera(id: number | null): void {
    this.filtroCartera = id;
    this.filtroSubcartera = null;
    this.alCambiarFiltroCartera();
  }

  alCambiarSubcartera(id: number | null): void {
    this.filtroSubcartera = id;
    this.alCambiarFiltroCartera();
  }

  private alCambiarFiltroCartera(): void {
    this.componerOpcionesCartera();
    this.paginaColas = 1;
    this.paginaSesiones = 1;
    this.refrescarColasFiltro(true);
    if (this.vista === 'llamadas') this.cargarSesiones();
  }

  cargarTonos(): void {
    this.svc.getTonos(true).subscribe({
      next: (t) => (this.tonos = t),
      error: () => this.flash('No se pudieron cargar los tonos', true),
    });
  }


  cargarSubcarteras(): void {
    if (this.inquilinos.length) return;          // ya cargados
    this.svc.getProveedores().subscribe({
      next: (t) => (this.inquilinos = t || []),
      error: () => this.flash('No se pudieron cargar los proveedores', true),
    });
  }

  alElegirInquilino(): void {
    this.carteras = [];
    this.subcarteras = [];
    this.idCarteraSel = 0;
    this.nuevaCola.idSubcartera = undefined as any;
    this.olvidarFiltros();
    if (!this.idInquilinoSel) return;
    this.svc.getCarteras(this.idInquilinoSel).subscribe({
      next: (c) => (this.carteras = c || []),
      error: () => this.flash('No se pudieron cargar las carteras', true),
    });
  }

  /**
   * Al elegir subcartera se enseñan sus condiciones y se cargan sus campos.
   *
   * Los campos dependen de la subcartera —cada una tiene su tabla dinámica y sus
   * columnas— así que este es el primer momento en que se pueden pedir. Antes vivían
   * en un modal aparte que exigía la cola ya creada.
   */
  /** Si esta subcartera se gestiona por producto. Al cambiarla se olvida el filtro:
   *  dejarlo puesto mandaría al backend un alcance que esa cartera no entiende. */
  private cargarPorProducto(idSubcartera: number): void {
    this.porProducto = false;
    this.nuevaCola.filtroProductos = null;
    this.conteoProductos = undefined;
    this.svc.getPorProducto(idSubcartera).subscribe({
      next: (r) => (this.porProducto = !!r?.porProducto),
      error: () => (this.porProducto = false),
    });
  }

  alElegirSubcartera(): void {
    if (!this.nuevaCola.idSubcartera) return;
    this.verEfectivas(this.nuevaCola.idSubcartera);
    this.cargarPorProducto(this.nuevaCola.idSubcartera);
    this.cargarCampos(this.nuevaCola.idSubcartera);
    this.cargarMuestra();
    this.cargarEscalones();
    this.recalcular();
  }

  alElegirCartera(): void {
    this.subcarteras = [];
    this.nuevaCola.idSubcartera = undefined as any;
    // Los campos son de la subcartera anterior: dejarlos puestos ofrecería filtrar por
    // columnas que la nueva cartera no tiene.
    this.olvidarFiltros();
    if (!this.idCarteraSel) return;
    this.svc.getSubcarteras(this.idCarteraSel).subscribe({
      next: (s) => (this.subcarteras = s || []),
      error: () => this.flash('No se pudieron cargar las subcarteras', true),
    });
  }

  abrirModalCola(): void {
    this.editandoCola = undefined;
    this.errorModal = '';
    this.nuevaCola = this.colaVacia();
    this.franjasForm = [];
    // Sin objetivo preseleccionado: el boton de guardar se queda deshabilitado hasta
    // que alguien elija uno, que es lo que obliga a decidirlo en vez de heredarlo.
    this.objetivo = '';
    this.idInquilinoSel = 0;
    this.idCarteraSel = 0;
    this.carteras = [];
    this.subcarteras = [];
    this.olvidarFiltros();
    // Una cola nueva arranca sin condiciones propias: heredara las de su subcartera
    // salvo que aqui se rellene el bloque.
    this.reglaCola = this.reglaColaVacia();
    this.reglaHeredada = true;
    this.errorCurva = '';
    this.escalones = [];
    this.muestra = null;
    // Como en el artifact: la primera voz activa, para no dejar la lista en blanco.
    this.nuevaCola.idTono = this.tonos.find((t) => t.activo !== false)?.id ?? null;
    this.modalCola = true;
    this.cargarSubcarteras();
    this.ambitoDelForm(this.filtroInquilino, this.filtroCartera, this.filtroSubcartera);
  }

  cerrarModalCola(): void {
    this.modalCola = false;
    this.errorModal = '';
    this.editandoCola = undefined;
  }

  /**
   * Abre el formulario con la cola ya cargada.
   *
   * Se edita la MISMA cola, no se crea otra: con una por subcartera, "crear" no es una
   * alternativa a "editar". Antes solo se podia crear y borrar, asi que cambiar un
   * horario obligaba a eliminar la cola —perdiendo lo encolado— y rehacerla.
   */
  editarCola(c: BotCola): void {
    this.editandoCola = c.id;
    this.nuevaCola = { ...c, maxTelefonosPorCliente: c.maxTelefonosPorCliente ?? 1 };
    const tramos = this.tramosDe(c);
    this.franjasForm = tramos.length ? tramos
      : (c.horaInicio || c.horaFin)
        ? [{ desde: this.hhmm(c.horaInicio ?? undefined), hasta: this.hhmm(c.horaFin ?? undefined) }]
        : [];
    // Se normaliza al leer, no solo al guardar: la columna admite fisicamente una coma
    // y una fila vieja o un UPDATE a mano pueden traerla. Si trae dos objetivos ningun
    // radio queda marcado, que es exactamente lo que hay que ver — y guardar obliga a
    // elegir uno, que es lo que el backend va a exigir de todos modos.
    this.objetivo = (c.objetivos || '').trim().toUpperCase();
    // La subcartera no se cambia al editar: cambiarla convertiria esta cola en la de
    // otra cartera, con las filas de la anterior dentro. Para eso se borra y se crea.
    if (c.idSubcartera) this.verEfectivas(c.idSubcartera);
    if (c.id) this.cargarReglaDeCola(c.id);
    // Si la subcartera va por producto, sin tocar el filtro que la cola ya tiene guardado.
    this.porProducto = false;
    this.conteoProductos = undefined;
    if (c.idSubcartera) {
      this.svc.getPorProducto(c.idSubcartera).subscribe({
        next: (r) => (this.porProducto = !!r?.porProducto),
        error: () => (this.porProducto = false),
      });
    }

    // Los filtros guardados se pintan como marcados: editar parte de lo que hay, no de
    // cero. El catalogo de campos y las marcas llegan por separado y en el orden que
    // quieran; `pintarFiltrosGuardados` se llama desde las dos y la segunda es la que
    // acaba abriendo los campos.
    this.olvidarFiltros();
    this.idInquilinoSel = c.idInquilino ?? 0;
    this.idCarteraSel = c.idCartera ?? 0;
    if (c.idSubcartera) this.cargarCampos(c.idSubcartera);
    this.svc.getFiltros(c.id!).subscribe({
      next: (f) => {
        for (const x of f) {
          if (!x.selectedValues) continue;
          this.marcados[x.fieldCode] = new Set(this.valoresDe(x.selectedValues));
        }
        this.pintarFiltrosGuardados();
        this.recalcular();
      },
      error: () => this.flash('No se pudieron cargar los filtros', true),
    });
    this.modalCola = true;
  }

  eliminarCola(c: BotCola): void {
    if (!c.id) return;
    if (c.estaDiscando) {
      this.flash('Detén la cola antes de eliminarla', true);
      return;
    }
    const aviso = c.esPlantilla
      ? `¿Eliminar la plantilla "${c.nombre}"? Deja de crear su cola cada día; las colas que ya creó se quedan.`
      : `¿Eliminar la cola "${c.nombre}"? Se borra también lo que tenga pendiente hoy.`;
    if (!confirm(aviso)) return;
    const borrada = c.id;
    this.svc.eliminarCola(c.id).subscribe({
      next: () => {
        // Si el detalle abierto era el suyo hay que cerrarlo y soltar sus filas: si no,
        // la tabla seguiria pintando los clientes de una cola que ya no existe y el ojo
        // no se podria volver a pulsar para cerrarla.
        if (this.detalleDe === borrada) { this.cerrarDetalleCola(); this.cola = []; this.descartes = []; }
        this.cargarColas();
        this.cargarContadores();
        this.flash(c.esPlantilla ? 'Plantilla eliminada' : 'Cola eliminada');
      },
      error: () => this.flash('No se pudo eliminar la cola', true),
    });
  }

  crearCola(): void {
    if (!this.objetivo) {
      this.errorModal = 'Elige qué debe hacer Clara.';
      return;
    }
    // La curva se comprueba antes de tocar nada. Si se dejara para el tercer paso, la
    // cola y sus filtros quedarian escritos y las condiciones no, por una coma de mas.
    if (!this.curvaValida()) {
      this.errorCurva = BotVozComponent.ERROR_CURVA;
      this.errorModal = 'Revisa las condiciones de negociación.';
      return;
    }
    if (this.esCastigo && this.diasEscalonInvalidos) {
      this.errorModal = 'Revisa los días de los descuentos: un día o un rango, como 1-7.';
      return;
    }
    if (this.esCastigo && this.cuotasEscalonInvalidas) {
      this.errorModal = 'Revisa las cuotas de los descuentos: un número del 1 al 48.';
      return;
    }
    const franjasMal = this.problemaFranjas();
    if (franjasMal) {
      this.errorModal = franjasMal;
      return;
    }
    this.errorCurva = '';
    this.errorModal = '';
    this.guardandoCola = true;
    // El inquilino y la cartera ya los eligio el usuario en la cascada. Hacen falta
    // para localizar la tabla dinamica de la subcartera, que es de donde salen los
    // clientes sin promesa.
    //
    // Los tres numeros de intensidad viajan dentro de `nuevaCola` y se mandan siempre,
    // tambien los que la pantalla no ensena para este objetivo: son NOT NULL en la base
    // y el backend los normaliza, asi que vaciar uno vale lo que el de por defecto.
    this.volcarFranjas(this.nuevaCola);
    this.guardarCola({
      ...this.nuevaCola, objetivos: this.objetivo,
      maxLlamadasSimultaneas: this.simultaneasEnRango(this.nuevaCola.maxLlamadasSimultaneas),
      idInquilino: this.idInquilinoSel || undefined,
      idCartera: this.idCarteraSel || undefined,
    });
  }

  private guardarCola(cola: BotCola): void {
    const peticion = this.editandoCola
      ? this.svc.actualizarCola(this.editandoCola, cola)
      : this.svc.crearCola(cola);
    peticion.subscribe({
      next: (guardada) => {
        const editaba = !!this.editandoCola;
        // Los filtros van en una segunda petición porque son otra tabla, pero forman
        // parte del mismo guardado: se eligen en este formulario y sin ellos la cola
        // quedaría trayendo la cartera entera. Al crear hace falta el id que acaba de
        // devolver el backend.
        const idCola = this.editandoCola ?? guardada?.id;
        const terminar = () => {
          this.guardandoCola = false;
          this.nuevaCola = this.colaVacia();
          this.reglaCola = this.reglaColaVacia();
          this.errorCurva = '';
          this.escalones = [];
          this.muestra = null;
          this.olvidarFiltros();
          this.modalCola = false;
          this.editandoCola = undefined;
          // La nueva sale la primera: se vuelve a la pagina 1 para que se vea.
          if (!editaba) this.paginaColas = 1;
          this.cargarColas();
          this.flash(cola.esPlantilla ? (editaba ? 'Plantilla actualizada' : 'Plantilla creada')
            : (editaba ? 'Cola actualizada' : 'Cola creada'));
        };

        /**
         * Tercer paso: las condiciones de negociación. Van al final por lo mismo que
         * los filtros —cuelgan del id de la cola, que al crear no existe hasta que
         * responde el backend— y solo se mandan si alguien rellenó el bloque: sin eso
         * la cola sigue heredando las de su subcartera.
         */
        const guardarRegla = () => {
          if (!idCola || this.sinCondiciones()) { terminar(); return; }
          this.normalizarReglaCastigo();
          this.svc.guardarReglaDeCola(idCola, this.reglaCola).subscribe({
            next: () => { this.reglaHeredada = false; terminar(); },
            error: (e) => {
              // La cola YA está guardada. Se apunta su id como "editando" para que el
              // siguiente clic en Guardar la actualice en vez de intentar crearla otra
              // vez, que chocaría con el 409 de "esa subcartera ya tiene una cola".
              this.editandoCola = idCola;
              // El botón vuelve a estar disponible: dejarlo en "Guardando…" tras fallar
              // el segundo paso deja la pantalla colgada sin nada que la desbloquee.
              this.guardandoCola = false;
              this.cargarColas();
              if (e?.status === 400) {
                // El modal se queda abierto y con lo tecleado: la curva es justo lo que
                // el usuario acaba de escribir a mano y hacérsela repetir sería el peor
                // castigo posible por una coma de más.
                this.errorCurva = BotVozComponent.ERROR_CURVA;
                // Además en el pie, porque el bloque 5 puede haber quedado fuera de la
                // parte visible del modal y el botón no diría por qué no cerró.
                this.errorModal = 'La cola se guardó. Revisa las condiciones de negociación.';
              } else {
                this.errorModal = 'La cola se guardó, pero no se pudieron guardar sus '
                  + 'condiciones de negociación. Vuelve a intentarlo.';
              }
            },
          });
        };

        if (!idCola) { terminar(); return; }
        this.svc.guardarFiltros(idCola, this.filtrosDeLoMarcado()).subscribe({
          next: () => guardarRegla(),
          error: () => {
            // La cola sí quedó guardada: decirlo es más útil que un "no se pudo" a
            // secas, que haría pensar que hay que volver a crearla.
            guardarRegla();
            this.flash('La cola se guardó, pero no se pudieron guardar sus filtros', true);
          },
        });
      },
      error: (e) => {
        this.guardandoCola = false;
        // Se queda EN el formulario. Antes salía como aviso de página y el modal lo
        // tapaba: parecía que el botón no hacía nada.
        this.errorModal =
          e?.status === 409 ? 'Esa subcartera ya tiene una cola. Edita la que hay.'
          : e?.status === 403 ? 'No tienes permiso sobre esa subcartera.'
          // El 400 del servidor viene con su motivo: el objetivo, el horario fuera de
          // la ventana legal. Descartarlo por un texto fijo mandaba a revisar el nombre
          // por un fallo que estaba en otro sitio.
          : e?.status === 400 ? (e?.error?.error || 'Faltan datos: revisa el nombre y la subcartera.')
          : 'No se pudo guardar la cola. Vuelve a intentarlo.';
      },
    });
  }

  armarColaDe(c: BotCola): void {
    if (!c.id) return;
    this.armandoCola = c.id;
    this.svc.armarColaDe(c.id).subscribe({
      next: (r) => {
        this.armandoCola = undefined;
        this.cargarColas();
        this.flash(`Encolados ${r?.encolados ?? 0}`
          + (r?.primerContacto ? `, ${r.primerContacto} sin promesa previa` : ''));
      },
      error: () => {
        this.armandoCola = undefined;
        this.flash('No se pudo armar la cola', true);
      },
    });
  }

  /** Un solo boton que alterna, como el de la cabecera. Parar no pierde lo encolado. */
  alternarCola(c: BotCola): void {
    if (!c.id) return;
    const accion = c.estaDiscando ? this.svc.detenerCola(c.id) : this.svc.iniciarCola(c.id);
    accion.subscribe({
      next: (actualizada) => {
        c.estaDiscando = actualizada.estaDiscando;
        this.flash(c.estaDiscando ? 'Cola iniciada' : 'Cola detenida');
        // Encenderla o apagarla la cambia de sitio: las que discan van arriba. Se recarga
        // ya en vez de esperar al refresco, y al iniciarla se vuelve a la pagina 1, que es
        // donde queda; si no, desaparece de la pagina en la que se pulso.
        if (c.estaDiscando) this.paginaColas = 1;
        this.cargarColas();
      },
      error: () => this.flash('No se pudo cambiar el estado de la cola', true),
    });
  }

  /**
   * Los cinco estados de una cola. Son cinco y no dos porque hay tres formas
   * distintas de "no está llamando" y cada una se arregla de otra manera: esperar,
   * volver a armar, o darle a Iniciar.
   */
  estadoCola(c: BotCola): { texto: string; clase: string; ayuda: string } {
    if (!c.estaDiscando) {
      if (c.motivoPausa) {
        return { texto: 'Detenida por el sistema', clase: 'st-alerta',
                 ayuda: c.motivoPausa };
      }
      if (!c.ultimaArmadaAt) {
        return { texto: 'Borrador', clase: 'st-borrador',
                 ayuda: 'Creada pero nunca armada. Dale a Armar para llenarla.' };
      }
      return { texto: 'Pausada', clase: 'st-pausada',
               ayuda: 'La detuvo una persona. Dale a Iniciar para reanudar.' };
    }
    if (!this.dentroDeHorario(c)) {
      return { texto: 'Fuera de horario', clase: 'st-espera',
               ayuda: this.porQueFueraDeHorario(c) };
    }
    if (this.pendientesDe(c) === 0) {
      return { texto: 'Cola agotada', clase: 'st-espera',
               ayuda: 'No quedan clientes por marcar hoy. Vuelve a armarla.' };
    }
    return { texto: 'Discando', clase: 'st-discando', ayuda: 'Marcando ahora mismo.' };
  }

  /** Por qué no puede marcar ahora. Sin esto, "fuera de horario" no dice si es la
   *  hora o el día, que se arreglan distinto. */
  private porQueFueraDeHorario(c: BotCola): string {
    const ahora = new Date();
    const dias = c.diasSemana || this.config?.diasSemana || '';
    const hoy = ['D', 'L', 'M', 'X', 'J', 'V', 'S'][ahora.getDay()];
    if (dias && !dias.toUpperCase().split(',').map((d) => d.trim()).includes(hoy)) {
      return `Hoy no se marca: la ventana permitida es ${dias}. Vuelve el próximo día hábil.`;
    }
    if (this.tramosDe(c).length) {
      return `Fuera de sus franjas (${this.textoHorario(c)}). Sigue sola en la siguiente.`;
    }
    const desde = (c.horaInicio || this.config?.horaInicio || '').slice(0, 5);
    const hasta = (c.horaFin || this.config?.horaFin || '').slice(0, 5);
    return `Fuera del horario ${desde}–${hasta}. Sigue sola cuando vuelva a abrirse.`;
  }

  /** Filas de HOY de esa cola que todavía se pueden marcar. */
  /**
   * El avance mide LO QUE SE VA A LLAMAR, no las filas de la tabla.
   *
   * La primera version contaba descartada como gestionada —"las dos estan cerradas"— y
   * salio mal a la primera prueba: una cola de 8.030 con 8.024 descartadas y ni una
   * llamada hecha marcaba 100%. Y es que una descartada no se trabajo, se quito de en
   * medio: la blacklist, el sin telefono o el "hoy ya le llamaron" no son gestion.
   *
   * Asi que la descartada sale del DENOMINADOR en vez de llenar la barra. Con eso, esa
   * misma cola marca 0 de 6, que es la verdad.
   */
  totalDe(c: BotCola): number {
    if (c.id == null) return 0;
    const x = this.contadores[c.id];
    return x ? Math.max(0, x.total - x.descartadas) : 0;
  }

  gestionadosDe(c: BotCola): number {
    return c.id != null ? (this.contadores[c.id]?.completadas ?? 0) : 0;
  }

  /** Los que se quitaron de en medio. Se dicen aparte, no se esconden: si de 8.030
   *  entran 6, quien mira la cola tiene que ver por que. */
  descartadasDe(c: BotCola): number {
    return c.id != null ? (this.contadores[c.id]?.descartadas ?? 0) : 0;
  }

  /** El porcentaje, entero. Sin total no hay avance que ensenar: devuelve 0 y la
   *  barra no se pinta (el *ngIf de la plantilla mira `totalDe`). */
  avanceDe(c: BotCola): number {
    const total = this.totalDe(c);
    // Hacia abajo: con 3 por marcar de 2.039 redondeaba a "100 %" y la cola parecía terminada.
    return total ? Math.floor((this.gestionadosDe(c) / total) * 100) : 0;
  }

  /**
   * Los que quedan por marcar. Sale de los CONTADORES, no de `this.cola`.
   *
   * `this.cola` son las filas del panel de detalle, y solo están cargadas si abriste
   * el ojo de esa cola. Contando ahí, una cola con filas pendientes en la base decía
   * "0 por marcar" y `estadoCola` la daba por «Cola agotada» — que es justo lo que
   * hacía que una cola recién armada pareciera muerta.
   */
  pendientesDe(c: BotCola): number {
    if (c.id == null) return 0;
    const x = this.contadores[c.id];
    if (!x) return 0;
    return Math.max(0, x.total - x.descartadas - x.completadas);
  }

  /**
   * ¿Puede marcar ahora mismo?
   *
   * Mira el horario de la cola Y el que hereda. Antes solo miraba el suyo, y una cola
   * que lo tiene vacío —lo normal— nunca daba "fuera de horario": decía "Discando" un
   * domingo a las ocho de la tarde sin marcar nada y sin explicar por qué.
   */
  private dentroDeHorario(c: BotCola): boolean {
    const ahora = new Date();
    const hhmm = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
    const tramos = this.tramosDe(c);
    if (tramos.length) {
      if (!tramos.some((t) => hhmm >= t.desde && hhmm <= t.hasta)) return false;
    } else {
      const desde = (c.horaInicio || this.config?.horaInicio || '').slice(0, 5);
      const hasta = (c.horaFin || this.config?.horaFin || '').slice(0, 5);
      if (desde && hhmm < desde) return false;
      if (hasta && hhmm > hasta) return false;
    }
    // Los días también se heredan. Es lo que faltaba: el tope legal es de lunes a
    // viernes y el fin de semana no se marca.
    const dias = c.diasSemana || this.config?.diasSemana || '';
    if (dias) {
      const hoy = ['D', 'L', 'M', 'X', 'J', 'V', 'S'][ahora.getDay()];
      if (!dias.toUpperCase().split(',').map((d) => d.trim()).includes(hoy)) return false;
    }
    return true;
  }

  /** El estado de la fila, en castellano. "EN_LLAMADA" no es una palabra. */
  situacionFila(estado?: string): string {
    switch (estado) {
      case 'PENDIENTE':  return 'Por marcar';
      case 'EN_LLAMADA': return 'Llamando ahora';
      case 'COMPLETADA': return 'Ya se llamó';
      case 'DESCARTADA': return 'Descartada';
      default:           return estado || '—';
    }
  }

  /** Por qué está ese cliente en la cola, dicho para una persona. */
  motivoLlamada(objetivo?: string): string {
    switch (objetivo) {
      case 'RECORDATORIO':    return 'Recordarle una cuota por vencer';
      case 'CREACION':        return 'Negociar una cuota vencida';
      case 'PRIMER_CONTACTO': return 'Abrir su primera promesa';
      case 'LEVANTAMIENTO':   return 'Levantar su promesa rota';
      default:                return '—';
    }
  }

  /** Abre la vista de una cola. Va por la URL para que atrás vuelva a la lista. */
  verDetalle(c: BotCola): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: { cola: c.id },
                               queryParamsHandling: 'merge' });
  }

  // ---- El detalle de una cola: buscador y paginado ----
  //
  // La cola de castigo trae ~9.800 filas. Pintarlas todas cuelga el navegador, y sin
  // buscador la unica forma de encontrar a alguien es bajar por la lista.

  busquedaDetalle = '';
  paginaDetalle = 1;
  readonly POR_PAGINA_DETALLE = 5;

  /** Lo encolado hoy por ESA cola, ya filtrado por lo que se haya escrito. */
  filasDe(c: BotCola): BotContacto[] {
    const q = this.busquedaDetalle.trim().toLowerCase();
    return this.cola.filter((f) => {
      if (f.idCola !== c.id) return false;
      if (!q) return true;
      // Documento, nombre o telefono: los tres campos por los que se busca a alguien.
      return (f.documento || '').toLowerCase().includes(q)
          || (f.nombreCliente || '').toLowerCase().includes(q)
          || (f.telefono || '').includes(q);
    });
  }

  /** La pagina que se pinta. */
  filasDePagina(c: BotCola): BotContacto[] {
    const todas = this.filasDe(c);
    const total = this.paginasDetalle(c);
    if (this.paginaDetalle > total) this.paginaDetalle = total;
    const desde = (this.paginaDetalle - 1) * this.POR_PAGINA_DETALLE;
    return todas.slice(desde, desde + this.POR_PAGINA_DETALLE);
  }

  paginasDetalle(c: BotCola): number {
    return Math.max(1, Math.ceil(this.filasDe(c).length / this.POR_PAGINA_DETALLE));
  }

  pasarPagina(c: BotCola, delta: number): void {
    this.paginaDetalle = Math.min(Math.max(1, this.paginaDetalle + delta), this.paginasDetalle(c));
  }

  /** Buscar reinicia la pagina: si no, buscas y te quedas en una pagina que ya no existe. */
  alBuscarEnDetalle(): void { this.paginaDetalle = 1; }

  /**
   * De quién es la cola: «INTERBANK · CASTIGO».
   *
   * La subcartera sola no basta: dos clientes distintos tienen una subcartera llamada
   * CASTIGO, y en la lista las dos tarjetas decían lo mismo. El nombre del cliente ya
   * viaja con la cola, así que no hace falta pedir nada.
   */
  deQuienEs(c: BotCola): string {
    const sub = c.nombreSubcartera || this.nombreSubcartera(c.idSubcartera);
    const quien = c.nombreInquilino || c.nombreCartera;
    return quien ? `${quien} · ${sub}` : sub;
  }

  nombreSubcartera(id?: number): string {
    // El nombre viaja con la cola, así que no hace falta ninguna lista aparte: en
    // cuanto la tarjeta existe, su nombre existe. Antes salía "#27" hasta que llegara
    // una segunda petición, y si fallaba se quedaba así.
    const deLaCola = this.colas.find((c) => c.idSubcartera === id)?.nombreSubcartera;
    if (deLaCola) return deLaCola;
    const s = this.subcarteras.find((x) => x.id === id);
    return s ? (s.nombreSubcartera || `#${id}`) : `#${id ?? '—'}`;
  }

  /**
   * Las reglas que esta pantalla puede editar: las de subcartera y la fila por defecto.
   *
   * Las de COLA se caen de aqui a proposito. Se veian con el mismo titulo que las de
   * subcartera —cinco tarjetas diciendo "TRAMO PROPIO"— y ademas con los campos
   * equivocados: esta pantalla ofrece enganche y cuotas, que es el trato de castigo, y
   * una regla de cola de propia se negocia con curva de descuento, suelo y plazo, que
   * no aparecen por ningun lado. Se editan donde viven, en el alta de la cola, que es
   * ademas donde se elige la antiguedad a la que aplican.
   */
  get reglasDeSubcartera(): BotRegla[] {
    return this.reglas.filter((r) => r.idCola == null);
  }

  /** De que cartera es esta subcartera, si alguna cola nos lo ha dicho ya. */
  carteraDeSubcartera(id?: number | null): string {
    if (id == null) return '';
    return this.colas.find((c) => c.idSubcartera === id)?.nombreCartera ?? '';
  }

  nombreTono(id?: number | null): string {
    if (!id) return 'Clara (por defecto)';
    return this.tonos.find((t) => t.id === id)?.nombre ?? `#${id}`;
  }

  objetivosDe(c: BotCola): string[] {
    const bonito: Record<string, string> = {
      RECORDATORIO: 'Recordar',
      CREACION: 'Negociar',
      PRIMER_CONTACTO: '1ª promesa',
      LEVANTAMIENTO: 'Levantar',
    };
    return (c.objetivos || '').split(',').filter(Boolean).map((o) => bonito[o.trim()] ?? o);
  }

  /** El objetivo de la tarjeta, dicho entero: una cola tiene uno solo. */
  objetivoTexto(c: BotCola): string {
    const textos: Record<string, string> = {
      RECORDATORIO: 'Recordatorio',
      CREACION: 'Negociar vencidas',
      PRIMER_CONTACTO: 'Primer contacto',
      LEVANTAMIENTO: 'Levantar promesa',
    };
    const o = (c.objetivos || '').split(',')[0]?.trim() || '';
    return textos[o] ?? (o || '—');
  }

  /** El horario de la tarjeta, una cápsula por franja. Vacío = horario general. */
  horarioEnCapsulas(c: BotCola): string[] {
    const tramos = this.tramosDe(c);
    if (tramos.length) return tramos.map((t) => `${t.desde}–${t.hasta}`);
    if (c.horaInicio || c.horaFin) return [this.textoHorario(c)];
    return [];
  }

  // ----- Reglas -----

  // ---- Cascada de Reglas ----
  //
  // Estado propio, separado del alta de una cola. Compartirlo haria que elegir una
  // cartera aqui dejara el formulario de la cola a medio rellenar la proxima vez que
  // se abriera, y viceversa.
  regProveedores: any[] = [];
  regCarteras: any[] = [];
  regSubcarteras: any[] = [];
  regProveedorSel = 0;
  regCarteraSel = 0;

  cargarProveedoresReglas(): void {
    if (this.regProveedores.length) return;
    this.svc.getProveedores().subscribe({
      next: (p) => (this.regProveedores = p || []),
      error: () => this.flash('No se pudieron cargar los proveedores', true),
    });
  }

  regAlElegirProveedor(): void {
    this.regCarteras = [];
    this.regSubcarteras = [];
    this.regCarteraSel = 0;
    this.subcarteraMirada = undefined;
    this.reglasEfectivas = undefined;
    if (!this.regProveedorSel) return;
    this.svc.getCarteras(this.regProveedorSel).subscribe({
      next: (c) => (this.regCarteras = c || []),
      error: () => this.flash('No se pudieron cargar las carteras', true),
    });
  }

  regAlElegirCartera(): void {
    this.regSubcarteras = [];
    this.subcarteraMirada = undefined;
    this.reglasEfectivas = undefined;
    if (!this.regCarteraSel) return;
    this.svc.getSubcarteras(this.regCarteraSel).subscribe({
      next: (s) => (this.regSubcarteras = s || []),
      error: () => this.flash('No se pudieron cargar las subcarteras', true),
    });
  }

  cargarReglas(): void {
    this.svc.getReglas().subscribe({
      next: (r) => (this.reglas = r),
      error: () => this.flash('No se pudieron cargar las reglas', true),
    });
  }

  /** Lo que rige hoy, que no siempre es lo que hay guardado en su fila. */
  verEfectivas(idSubcartera?: number): void {
    this.subcarteraMirada = idSubcartera;
    this.svc.getReglasEfectivas(idSubcartera).subscribe({
      next: (r) => (this.reglasEfectivas = r),
      error: () => this.flash('No se pudieron resolver las reglas', true),
    });
  }

  guardarRegla(r: BotRegla): void {
    const obs = r.id ? this.svc.actualizarRegla(r.id, r) : this.svc.crearRegla(r);
    obs.subscribe({
      next: (g) => { r.id = g.id; this.flash('Reglas guardadas'); },
      error: () => this.flash('No se pudo guardar. ¿Ya hay una fila por defecto?', true),
    });
  }

  // ----- Filtros: a qué parte de la cartera se llama -----
  //
  // Van por SUBCARTERA y viven dentro del formulario, junto a los objetivos. Antes
  // eran un modal aparte que colgaba de `/colas/{id}`, así que había que crear la cola
  // primero y volver después: dos pasos para una sola decisión —a quién llamamos—.
  //
  // Y no filtraban. Los filtros solo se leían en la rama de primera promesa del
  // armado; recordatorios y vencidas salen de `cuotas_promesa` y no los recibían, así
  // que marcabas "solo LTD" y la cola seguía trayendo nueve mil. Eso se arregló en el
  // backend; aquí lo que cambia es que se ven donde se decide.

  /** Borra todo rastro de los filtros de otra cola u otra cartera. */
  private olvidarFiltros(): void {
    this.camposDe = undefined;
    this.campos = [];
    this.agregados = [];
    this.rangos = {};
    this.campoAAgregar = '';
    this.marcados = {};
    this.enCurso.clear();
    this.cargandoCampos = false;
    this.cargandoValores = false;
    this.entran = undefined;
    this.errorPreview = '';
    this.conteoRango = {};
    clearTimeout(this.timerPreview);
  }

  /** Catálogo de campos segmentables. Sin valores: esos se piden campo a campo. */
  campos: any[] = [];
  cargandoCampos = false;
  /** Los campos que el usuario ha añadido, ya con sus valores cargados. */
  agregados: any[] = [];
  campoAAgregar = '';
  cargandoValores = false;
  /** Campos cuyos valores están pedidos y aún no han vuelto. */
  private enCurso = new Set<string>();
  /** Valores marcados, por campo. Es lo que se convierte en filtros al guardar. */
  marcados: Record<string, Set<string>> = {};
  /** La subcartera cuyos campos están cargados. Descarta respuestas que llegan tarde. */
  private camposDe?: number;

  /**
   * Cuánta gente entra con lo que hay marcado ahora. Se recalcula solo.
   *
   * Antes esto era un botón "Ver cuántos entran" y tres números sueltos por la
   * pantalla: los valores de cada chip, el número de valores de cada campo y este.
   * Ninguno contaba lo que iba a entrar de verdad. Ahora hay uno, sale del mismo
   * código que arma la cola, y se refresca al tocar cualquier cosa que lo cambie.
   */
  entran?: number;
  calculando = false;
  errorPreview = '';
  private timerPreview?: any;

  /** Carga los campos de la subcartera elegida. Idempotente: no recarga la misma. */
  private cargarCampos(idSubcartera?: number): void {
    if (!idSubcartera || !this.idInquilinoSel || !this.idCarteraSel) return;
    if (this.camposDe === idSubcartera) return;
    this.camposDe = idSubcartera;
    this.campos = [];
    this.agregados = [];
    this.rangos = {};
    this.campoAAgregar = '';
    this.enCurso.clear();
    this.cargandoCampos = true;
    this.svc.getCampos(this.idInquilinoSel, this.idCarteraSel, idSubcartera).subscribe({
      next: (cs) => {
        if (this.camposDe !== idSubcartera) return;
        this.campos = cs || [];
        this.cargandoCampos = false;
        this.pintarFiltrosGuardados();
      },
      error: () => {
        if (this.camposDe !== idSubcartera) return;
        this.cargandoCampos = false;
        this.flash('No se pudieron cargar los campos', true);
      },
    });
  }

  /**
   * Deja abiertos los campos que ya tenían filtro guardado.
   *
   * Hacen falta las dos cosas y llegan en el orden que quieran: el catálogo dice cómo
   * se llama el campo, los filtros dicen cuáles estaban puestos. La que llegue segunda
   * es la que acaba pintando.
   */
  private pintarFiltrosGuardados(): void {
    if (this.cargandoCampos || !this.campos.length) return;
    for (const codigo of Object.keys(this.marcados)) {
      if (this.agregados.some((a) => a.codigo === codigo)) continue;
      const campo = this.campos.find((c) => c.codigo === codigo);
      if (campo) this.cargarValores(campo);
    }
  }

  /** Los que aún no están puestos: añadir dos veces el mismo campo no significa nada. */
  camposDisponibles(): any[] {
    return this.campos.filter((c) => !this.agregados.some((a) => a.codigo === c.codigo));
  }

  /**
   * Los campos del desplegable por grupos, en el orden en que los manda el backend.
   *
   * El estado del cliente no es una columna de la cartera —sale de
   * `estado_cliente_calculado`, igual que el tipo de contacto de una campaña— y
   * mezclarlo con las columnas haría creer que el fichero del cliente lo trae.
   */
  gruposDeCampos(): { nombre: string; campos: any[] }[] {
    const grupos: { nombre: string; campos: any[] }[] = [];
    for (const c of this.camposDisponibles()) {
      const nombre = c.grupo || 'Campos de la cartera';
      const g = grupos.find((x) => x.nombre === nombre);
      if (g) g.campos.push(c); else grupos.push({ nombre, campos: [c] });
    }
    return grupos;
  }

  /** Los campos que se pueden añadir, para el buscador: por grupo y con cómo se filtran. */
  opcionesCampos(): OpcionCombobox[] {
    return this.camposDisponibles().map((c) => ({
      valor: c.codigo,
      etiqueta: c.etiqueta,
      grupo: c.grupo || 'Campos de la cartera',
      ayuda: this.esRango(c) ? (c.tipo === 'FECHA' ? 'Rango de fechas' : 'Rango') : `${c.valores} valores`,
    }));
  }

  agregarFiltro(): void {
    const campo = this.campos.find((c) => c.codigo === this.campoAAgregar);
    if (!campo) return;
    if (this.esRango(campo)) {
      // Un número o una fecha no se marca de una lista: se escribe el desde-hasta.
      // Pedirle los valores a la cartera traería miles y no diría nada.
      if (!this.agregados.some((a) => a.codigo === campo.codigo)) {
        this.agregados.push({ ...campo, valores: [] });
        this.rangos[campo.codigo] = { desde: '', hasta: '' };
        this.recontarValores();
      }
    } else {
      this.cargarValores(campo);
    }
    this.campoAAgregar = '';
  }

  /** Desde-hasta de cada filtro numérico o de fecha, por código de campo. */
  rangos: Record<string, { desde: string; hasta: string }> = {};

  /** True si ese campo se filtra por rango y no marcando valores. */
  esRango(campo: any): boolean {
    return campo?.tipo === 'NUMERO' || campo?.tipo === 'FECHA';
  }

  /** El tipo que entiende el backend para ese campo. */
  private tipoDe(codigo: string): string {
    return this.campos.find((c) => c.codigo === codigo)?.tipo || 'TEXTO';
  }

  cambiarRango(codigo: string, extremo: 'desde' | 'hasta', valor: string): void {
    const r = this.rangos[codigo] || { desde: '', hasta: '' };
    r[extremo] = valor;
    this.rangos[codigo] = r;
    this.recalcular();
  }

  /**
   * Trae los valores de ese campo y lo añade a la lista de puestos.
   *
   * Los dos guardas no son adorno. `enCurso` evita que el mismo campo se pida dos veces
   * antes de que vuelva la primera —el `agregados.some()` de quien llama no sirve,
   * porque `agregados` no se llena hasta la respuesta— y la comparación con `camposDe`
   * descarta lo que llega tarde: cambiar de subcartera dejaba entrar los valores de la
   * anterior en la nueva.
   */
  private cargarValores(campo: any): void {
    const sub = this.camposDe;
    if (!sub || !this.idInquilinoSel || !this.idCarteraSel) return;
    if (this.enCurso.has(campo.codigo)) return;
    this.enCurso.add(campo.codigo);
    this.cargandoValores = true;
    this.svc.getValoresDeCampo(this.idInquilinoSel, this.idCarteraSel, sub, campo.codigo,
                               this.filtrosDeLoMarcado(), this.nuevaCola.filtroProductos ?? null).subscribe({
      next: (vs) => {
        this.enCurso.delete(campo.codigo);
        this.cargandoValores = this.enCurso.size > 0;
        if (this.camposDe !== sub) return;                   // llegó tarde: otra subcartera
        if (this.agregados.some((a) => a.codigo === campo.codigo)) return;
        this.agregados.push({ ...campo, valores: vs || [] });
        this.recontarValores();
      },
      error: () => {
        this.enCurso.delete(campo.codigo);
        this.cargandoValores = this.enCurso.size > 0;
        if (this.camposDe !== sub) return;
        this.flash(`No se pudieron leer los valores de ${campo.etiqueta}`, true);
      },
    });
  }

  /** Quita el campo de la pantalla y con él sus marcas: si no está, no filtra. */
  quitarFiltro(codigo: string): void {
    this.agregados = this.agregados.filter((a) => a.codigo !== codigo);
    delete this.marcados[codigo];
    delete this.rangos[codigo];
    this.recalcular();
  }

  estaMarcado(campo: string, valor: string): boolean {
    return this.marcados[campo]?.has(valor) ?? false;
  }

  alternarValor(campo: string, valor: string): void {
    const set = this.marcados[campo] ?? new Set<string>();
    if (set.has(valor)) set.delete(valor); else set.add(valor);
    if (set.size) this.marcados[campo] = set; else delete this.marcados[campo];
    this.recalcular();
  }

  /** Cuántos marcados lleva un campo. Nada marcado = ese campo no filtra. */
  marcadosDe(campo: string): number {
    return this.marcados[campo]?.size ?? 0;
  }

  /** Cuántas condiciones acabarían aplicándose. */
  get camposFiltrando(): number {
    return Object.keys(this.marcados).length;
  }

  /**
   * Vuelve a contar, medio segundo después del último cambio.
   *
   * La espera no es cosmética: cada conteo recorre el mismo camino que el armado. Sin
   * ella, marcar cinco valores seguidos dispara cinco recorridos completos y solo
   * importa el último. Lo llaman los objetivos, el ritmo y cada casilla de filtro.
   */
  recalcular(): void {
    this.recontarValores();
    this.entran = undefined;
    this.errorPreview = '';
    clearTimeout(this.timerPreview);
    const sub = this.nuevaCola.idSubcartera;
    const objetivos = this.objetivosMarcados();
    if (!sub || !objetivos || !this.idInquilinoSel || !this.idCarteraSel) return;
    this.calculando = true;
    this.timerPreview = setTimeout(() => {
      this.svc.preview(sub, {
        idCola: this.editandoCola ?? null,
        idInquilino: this.idInquilinoSel,
        idCartera: this.idCarteraSel,
        objetivos,
        // Los tres numeros van al preview porque el recuento depende de ellos: la
        // ventana de anticipacion y la de vencidas deciden que cuotas entran. Los
        // intentos no cambian el universo, pero el backend los quiere en el mismo
        // objeto y mandarlos aparte seria tener dos formas de decir lo mismo.
        intentosMaximos: this.nuevaCola.intentosMaximos,
        diasAnticipacion: this.nuevaCola.diasAnticipacion,
        maxDiasVencida: this.nuevaCola.maxDiasVencida,
        filtroProductos: this.nuevaCola.filtroProductos ?? null,
        filtros: this.filtrosDeLoMarcado(),
      }).subscribe({
        next: (r) => {
          this.calculando = false;
          // El backend puede devolver un motivo en vez de un numero (subcartera sin
          // campos, filtro imposible). Se ensena tal cual como aviso, no como error de
          // la aplicacion.
          if (r?.error) { this.errorPreview = r.error; return; }
          this.entran = r.entran ?? 0;
        },
        error: () => { this.calculando = false; this.errorPreview = 'No se pudo calcular'; },
      });
    }, 500);
  }

  private timerValores?: any;

  /** Cuántos entran con cada alcance de productos, dentro del objetivo elegido. */
  conteoProductos?: { TODOS: number; UNO: number; VARIOS: number };

  /**
   * Vuelve a contar los valores de cada filtro en cascada, de arriba hacia abajo: el
   * objetivo, luego "A qué clientes llama" y luego cada filtro con los que tiene encima,
   * así lo marcado en uno suma lo que muestra el siguiente y cuadra con "entran". Una
   * sola petición para todos. Los valores no cambian de orden ni desaparecen: uno que
   * se queda sin clientes pasa a 0.
   */
  /** Clientes que deja pasar cada filtro por rango, en cascada como los valores. */
  conteoRango: Record<string, number> = {};

  private recontarValores(): void {
    clearTimeout(this.timerValores);
    const sub = this.camposDe;
    if (!sub || !this.idInquilinoSel || !this.idCarteraSel) return;
    const contar = this.agregados.filter((a) => a.valores?.length).map((a) => a.codigo);
    const rangos = this.agregados.filter((a) => this.esRango(a)).map((a) => a.codigo);
    if (!contar.length && !rangos.length && !this.porProducto) return;
    this.timerValores = setTimeout(() => {
      this.svc.getValoresEnCascada(sub, {
        idCola: this.editandoCola ?? null,
        idInquilino: this.idInquilinoSel,
        idCartera: this.idCarteraSel,
        objetivos: this.objetivosMarcados(),
        diasAnticipacion: this.nuevaCola.diasAnticipacion,
        maxDiasVencida: this.nuevaCola.maxDiasVencida,
        filtroProductos: this.nuevaCola.filtroProductos ?? null,
        orden: this.agregados.map((a) => a.codigo),
        contar,
        rangos,
        filtros: this.filtrosDeLoMarcado(),
      }).subscribe({
        next: (r) => {
          if (this.camposDe !== sub) return;                     // llegó tarde: otra subcartera
          this.conteoProductos = r?.productos;
          this.conteoRango = r?.rangos || {};
          for (const [codigo, vs] of Object.entries(r?.campos || {})) {
            const n = new Map(vs.map((v) => [String(v.valor), v.n]));
            const actual = this.agregados.find((x) => x.codigo === codigo);
            if (actual) actual.valores = actual.valores.map((v: any) => ({ ...v, n: n.get(String(v.valor)) ?? 0 }));
          }
        },
      });
    }, 500);
  }

  /**
   * El objetivo en la forma que entiende el backend. Vacio = la cola no trae a nadie.
   *
   * Sigue devolviendo un string y el campo del backend se sigue llamando `objetivos`
   * en plural: no se renombro para no arrastrar una migracion de datos por un nombre.
   * Lo que cambio es que ya solo puede llevar UN valor, y el backend rechaza con 400
   * cualquier cosa que traiga una coma.
   */
  private objetivosMarcados(): string {
    return this.objetivo || '';
  }

  /** Lo marcado, en la forma que entiende el backend. Lo usan contar y guardar. */
  private filtrosDeLoMarcado(): BotColaFiltro[] {
    // Un campo sin nada marcado no genera filtro: no filtrar es distinto de filtrar
    // por nada.
    const porValores: BotColaFiltro[] = Object.entries(this.marcados)
      .filter(([, vals]) => vals.size > 0)
      .map(([fieldCode, vals]) => ({
        fieldCode, dataType: 'TEXTO', selectedValues: JSON.stringify([...vals]),
      }));
    // Un rango con un solo extremo vale: "de 100 a más" es un filtro tan bueno como
    // "entre 100 y 500", y el backend ya lo resuelve con un >= o un <=.
    const porRango: BotColaFiltro[] = Object.entries(this.rangos)
      .filter(([codigo, r]) => this.agregados.some((a) => a.codigo === codigo)
                            && ((r.desde || '').trim() || (r.hasta || '').trim()))
      .map(([fieldCode, r]) => {
        const tipo = this.tipoDe(fieldCode);
        const desde = (r.desde || '').trim();
        const hasta = (r.hasta || '').trim();
        return tipo === 'FECHA'
          ? { fieldCode, dataType: 'FECHA',
              minDate: desde || undefined, maxDate: hasta || undefined }
          : { fieldCode, dataType: 'NUMERO',
              minValue: desde ? +desde : undefined, maxValue: hasta ? +hasta : undefined };
      });
    return [...porValores, ...porRango];
  }

  /**
   * Los valores marcados de un filtro, vengan como vengan.
   *
   * Se guardan en JSON y NO separados por comas, porque los valores de la cartera las
   * llevan dentro: marcar "2.<500 - 1,000]" se partia en "2.<500 - 1" y "000]", y el
   * filtro no encontraba a nadie. Toda la columna `rango_capital` estaba rota asi, y
   * el formulario lo enseñaba como "Entran 0" sin decir por que.
   *
   * Se sigue leyendo el formato viejo: las colas ya guardadas no se migran solas.
   */
  private valoresDe(s: string | null | undefined): string[] {
    const t = (s || '').trim();
    if (!t) return [];
    if (t.startsWith('[')) {
      try {
        const a = JSON.parse(t);
        if (Array.isArray(a)) return a.map((v) => String(v));
      } catch { /* no era JSON: se lee como lista separada por comas */ }
    }
    return t.split(',').map((v) => v.trim()).filter(Boolean);
  }

  // ----- Tonos -----


  guardarTono(t: BotTono): void {
    const obs = t.id ? this.svc.actualizarTono(t.id, t) : this.svc.crearTono(t);
    obs.subscribe({
      next: (guardado) => { t.id = guardado.id; this.flash('Tono guardado'); },
      error: () => this.flash('No se pudo guardar el tono', true),
    });
  }

  /**
   * Genera y reproduce una frase con ESE tono.
   *
   * La frase la escribe el bot con el estilo configurado, no es un texto fijo: la
   * diferencia entre un tono y otro esta sobre todo en las palabras, y una frase
   * fija sonaria igual con todos los tonos.
   */
  escuchar(t: BotTono): void {
    // Ya no hace falta guardar antes: se prueba lo que hay en pantalla.
    // Si ya suena algo, este clic lo para y no pide nada mas: el boton es el mismo
    // para escuchar y para cortar.
    if (this.demoSonando != null) { this.pararDemo(); return; }
    if (this.demoCargando != null) return;          // ya hay una muestra en camino

    this.demoCargando = t.id ?? -1;
    this.svc.demoTono(t).subscribe({
      next: (d) => {
        const clave = t.id ?? -1;
        this.demoCargando = undefined;
        this.demoTexto[clave] = d?.texto ?? '';
        // Solo se factura la primera vez con esos ajustes; luego sale de la cache
        // del micro. Se enseña para que nadie tenga que adivinar cuando gasta.
        this.demoCacheada[clave] = d?.cacheada === true;
        if (!d?.audioBase64) {
          this.flash(d?.error || 'Se generó la frase pero no el audio', true);
          return;
        }
        const audio = new Audio(`data:audio/wav;base64,${d.audioBase64}`);
        this.demoAudio = audio;
        this.demoSonando = clave;
        // Los tres caminos por los que deja de sonar: termina, falla o lo paran.
        audio.onended = () => this.pararDemo();
        audio.onerror = () => { this.pararDemo(); this.flash('No se pudo reproducir', true); };
        audio.play().catch(() => {
          this.pararDemo();
          this.flash('El navegador bloqueó la reproducción', true);
        });
      },
      error: () => {
        this.demoCargando = undefined;
        this.flash('No se pudo generar la muestra', true);
      },
    });
  }

  /** El género lo dice la voz elegida; no es un campo aparte que pueda contradecirla. */
  alElegirVoz(t: BotTono): void {
    const v = this.VOCES.find((x) => x.id === t.voiceId);
    if (v) { t.vozEtiqueta = v.nombre; t.generoVoz = v.genero; }
  }

  pararDemo(): void {
    if (this.demoAudio) {
      this.demoAudio.pause();
      this.demoAudio.currentTime = 0;
    }
    this.demoAudio = undefined;
    this.demoSonando = undefined;
  }

  /** Texto del boton: escuchar, generando o parar. */
  textoEscuchar(t: BotTono): string {
    const clave = t.id ?? -1;
    if (this.demoCargando === clave) return 'Generando…';
    if (this.demoSonando === clave) return 'Detener';
    return 'Escuchar';
  }

  /** Solo se bloquean los OTROS: el del audio que suena tiene que poder pararlo. */
  escucharBloqueado(t: BotTono): boolean {
    const clave = t.id ?? -1;
    if (this.demoCargando != null) return this.demoCargando !== clave;
    if (this.demoSonando != null) return this.demoSonando !== clave;
    return false;
  }

  // ----- Config -----
  cargarPermisos(): void {
    this.svc.getPermisos().subscribe({
      next: (p) => {
        this.esAdmin = !!p.admin;
        this.puedeTecnico = !!p.configuracionTecnica;
        this.misSubcarteras = p.subcarteras || [];
      },
      // Sin permisos resueltos se asume lo mas restrictivo: es preferible que falte un
      // boton a que aparezca uno que el servidor va a rechazar.
      error: () => { this.esAdmin = false; this.puedeTecnico = false; this.misSubcarteras = []; },
    });
  }

  /**
   * ¿Puede crear una cola? Un admin siempre. Un supervisor solo si le queda alguna
   * subcartera suya sin cola — porque es una por subcartera.
   */
  get puedeCrearCola(): boolean {
    if (this.esAdmin) return true;
    const conCola = new Set(this.colas.map((c) => c.idSubcartera));
    return this.misSubcarteras.some((id) => !conCola.has(id));
  }

  get motivoNoCrear(): string {
    if (!this.misSubcarteras.length) {
      return 'No tienes ninguna subcartera asignada, así que no hay cola que crear.';
    }
    return 'Ya existe la cola de tu subcartera. Edítala en vez de crear otra.';
  }

  cargarConfig(): void {
    this.svc.getConfig().subscribe({
      next: (c) => this.fijarConfig(c),
      error: () => this.flash('No se pudo cargar la configuración', true),
    });
  }

  private fijarConfig(c: BotConfig): void {
    // El backend devuelve LocalTime con segundos ("11:00:00") y las opciones
    // del select son "HH:MM". Sin recortar, ninguna opcion coincide con el
    // valor del ngModel y los dos desplegables salen en blanco.
    c.horaInicio = this.hhmm(c.horaInicio);
    c.horaFin = this.hhmm(c.horaFin);
    this.config = c;
    // La copia de referencia se toma ya normalizada: si no, el recorte de los
    // segundos contaria como un cambio sin guardar apenas abres la pantalla.
    this.configGuardada = JSON.stringify(c);
  }


  // El bloque de Ritmos se fue con la tabla `bot_ritmo`. Cargaba el calendario que
  // decidia cuanto insistir segun el dia del mes, y era comun a todas las colas: bajar
  // los intentos de la tuya se los bajaba a las de los demas. Ahora cada cola lleva su
  // propio `intentosMaximos` en su formulario.

  // ----- Detalle de una llamada -----
  sesionAbierta?: BotSesion;
  turnos: BotTurno[] = [];
  cargandoTurnos = false;

  /** Qué fila está bajando su audio; el botón de esa fila gira y se bloquea. */
  descargando: number | null = null;

  /**
   * Guarda el audio de la llamada con el nombre con el que se piden a mano:
   * NOMBRE_DNI_AAAA-MM-DD_HHMM.wav. Para el bloqueo hay un solo estado y no uno por
   * fila: bajar dos a la vez no es un caso de uso.
   */
  descargarGrabacion(s: BotSesion, ev: Event): void {
    ev.stopPropagation();
    if (!s.duracionSeg || this.descargando != null) return;
    this.descargando = s.id;
    this.svc.descargarGrabacion(s.uuidLlamada).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = this.nombreDeGrabacion(s);
        a.click();
        URL.revokeObjectURL(url);
        this.descargando = null;
      },
      error: () => {
        this.descargando = null;
        this.flash('No se encontró la grabación de esta llamada', true);
      },
    });
  }

  private nombreDeGrabacion(s: BotSesion): string {
    const nombre = (s.nombreCliente || 'CLIENTE').trim().split(/\s+/)[0].toUpperCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, '');
    const dni = s.documento || s.telefono || String(s.idCliente ?? s.id);
    const f = s.inicio ? new Date(s.inicio) : null;
    const dos = (n: number) => String(n).padStart(2, '0');
    const fecha = f ? `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}_${dos(f.getHours())}${dos(f.getMinutes())}` : 'sin-fecha';
    return `${nombre}_${dni}_${fecha}.wav`;
  }

  abrirDetalle(s: BotSesion): void {
    if (this.sesionAbierta?.id === s.id) return;
    this.pararAudioLl(true);
    this.sesionAbierta = s;
    this.turnos = [];
    this.iniTurnos = [];
    this.qTr = '';
    this.sigueLl = true;
    this.cargandoTurnos = true;
    this.subTurnos?.unsubscribe();
    this.subTurnos = this.svc.getTurnos(s.id).subscribe({
      next: (t) => {
        this.turnos = t;
        this.iniTurnos = this.calcularInicios(s, t);
        this.cargandoTurnos = false;
      },
      error: () => { this.cargandoTurnos = false; this.flash('No se pudo cargar la transcripción', true); },
    });
    // Como en speech: el audio se baja al abrir la ficha y el play lo encuentra listo.
    if (this.completada(s)) this.prepararAudioLl();
  }
  cerrarDetalle(): void {
    this.pararAudioLl(true);
    this.subTurnos?.unsubscribe();
    this.sesionAbierta = undefined;
    this.turnos = [];
    this.iniTurnos = [];
  }

  // ----- Reproductor de la llamada abierta, como el de speech -----
  //
  // El bot guarda cada turno con `ts` = inicio de la sesión + segundos desde que empezó, así que el
  // segundo de un turno en el audio es `ts - inicio`. La burbuja que suena se pinta de izquierda a
  // derecha (`--k`) y la transcripción la sigue hasta que el usuario la desplaza a mano.

  @ViewChild('zonaTrLl') private zonaTrLl?: ElementRef<HTMLElement>;
  @ViewChild('rielLl') private rielLl?: ElementRef<HTMLElement>;
  private readonly zona = inject(NgZone);
  private subTurnos?: Subscription;
  private audioLl?: HTMLAudioElement;
  private urlLl?: string;
  private descargaLl?: Subscription;
  private pendientesLl: (() => void)[] = [];
  private cuadroLl = 0;
  private static readonly VELOCIDADES = [1, 1.25, 1.5, 2];
  iniTurnos: number[] = [];
  qTr = '';
  sonandoLl = false;
  cargandoAudioLl = false;
  posLl = 0;
  velLl = 1;
  sigueLl = true;
  private durAudioLl = 0;
  private turnoSonando = -1;
  private turnosActivos: number[] = [];

  get durLl(): number { return this.durAudioLl || this.sesionAbierta?.duracionSeg || 0; }
  get velocidadLlTexto(): string { return `${this.velLl.toLocaleString('es-PE')}×`; }

  /** Los turnos que se ven: todos, o los que tienen el texto buscado. */
  get turnosVisibles(): number[] {
    const q = this.qTr.trim().toLowerCase();
    return this.turnos.map((_, i) => i).filter((i) => !q || (this.turnos[i].texto || '').toLowerCase().includes(q));
  }

  private calcularInicios(s: BotSesion, t: BotTurno[]): number[] {
    this.finTurnos = t.map((x) => (x.iniSeg != null && x.finSeg != null ? +x.finSeg : null));
    if (t.length && t.every((x) => x.iniSeg != null)) return t.map((x) => +x.iniSeg!);
    // Sin tiempos medidos, se estiman con la hora de registro de cada turno.
    // LocalDateTime llega con microsegundos; se recortan a milisegundos para que todos los navegadores lo lean.
    const leer = (x?: string) => (x ? Date.parse(x.replace(/(\.\d{3})\d+/, '$1')) : NaN);
    const ts = t.map((x) => leer(x.ts));
    const validos = ts.filter(Number.isFinite);
    const inicio = leer(s.inicio);
    const base = Number.isFinite(inicio) && validos.every((v) => v >= inicio - 1000) ? inicio : Math.min(...validos);
    return ts.map((v, i) => (Number.isFinite(v) && Number.isFinite(base) ? Math.max(0, (v - base) / 1000) : i * 5));
  }

  /** Fin medido de cada turno; vacío si no se midió. */
  private finTurnos: (number | null)[] = [];

  /** Dónde acaba un turno: el fin medido o, si no hay, donde empieza el siguiente; el último, cinco segundos después o al final. */
  private finTurno(i: number): number {
    const medido = this.finTurnos[i];
    if (medido != null) return medido;
    const ini = this.iniTurnos[i] ?? 0;
    return this.iniTurnos[i + 1] ?? Math.min(this.durLl || ini + 5, ini + 5);
  }

  burbujaLl(i: number): string {
    const bot = this.turnos[i]?.hablante === 'BOT';
    let c = 'm-0! cursor-pointer rounded-[.875rem] border px-3 py-[.4375rem] transition-[background-color,border-color,box-shadow] duration-300 hover:border-(--campo-ln) ';
    c += bot ? 'rounded-br-[.25rem] border-(--ok-ln) bg-(--ok-bg) ' : 'rounded-bl-[.25rem] border-(--line2) bg-muted ';
    if (this.turnosActivos.includes(i)) c += bot ? 'border-(--ok)! shadow-[0_0_0_1px_var(--ok)]' : 'border-muted-foreground! shadow-[0_0_0_1px_var(--muted-foreground)]';
    return c;
  }

  /** Al sonar, el texto se pinta en verde hasta `--k`; lo que falta queda en su color. */
  pinturaLl(i: number): string {
    if (!this.turnosActivos.includes(i)) return '';
    return 'bg-[linear-gradient(90deg,var(--ok)_var(--k,0%),var(--foreground)_var(--k,0%))] bg-clip-text text-transparent';
  }

  resaltadoLl(i: number): string {
    const esc = (x: string): string => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const texto = esc(this.turnos[i]?.texto || ''), q = this.qTr.trim();
    if (!q) return texto;
    const re = new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    return texto.replace(re, (m) => `<mark class="rounded-[.125rem] bg-(--am-bg) text-inherit shadow-[0_0_0_1px_var(--am-ln)]">${m}</mark>`);
  }

  alternarAudioLl(): void {
    if (this.sonandoLl) { this.audioLl?.pause(); return; }
    this.prepararAudioLl(() => { this.sigueLl = true; void this.audioLl!.play(); });
  }
  oirTurnoLl(i: number): void {
    if (window.getSelection()?.toString()) return;
    if (!this.sesionAbierta?.duracionSeg) return;
    this.prepararAudioLl(() => { this.audioLl!.currentTime = this.iniTurnos[i] ?? 0; this.sigueLl = true; void this.audioLl!.play(); });
  }
  saltarLl(seg: number): void {
    this.prepararAudioLl(() => { this.audioLl!.currentTime = Math.max(0, Math.min(this.durLl, this.audioLl!.currentTime + seg)); });
  }
  cambiarVelocidadLl(): void {
    const v = BotVozComponent.VELOCIDADES;
    this.velLl = v[(v.indexOf(this.velLl) + 1) % v.length];
    if (this.audioLl) this.audioLl.playbackRate = this.velLl;
  }
  arrastrarLl(ev: PointerEvent): void {
    const riel = this.rielLl?.nativeElement;
    if (!riel) return;
    const ir = (x: number): void => {
      const r = riel.getBoundingClientRect(), p = Math.max(0, Math.min(1, (x - r.left) / r.width));
      this.posLl = p * this.durLl;
      this.pintarBarraLl(this.posLl);
      this.prepararAudioLl(() => { this.audioLl!.currentTime = p * this.durLl; this.sigueLl = true; });
    };
    ir(ev.clientX);
    const mover = (e: PointerEvent): void => ir(e.clientX);
    const soltar = (): void => { window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
  }
  soltarLl(): void { if (this.sonandoLl && this.sigueLl) this.sigueLl = false; }
  seguirLl(): void {
    this.sigueLl = true;
    if (this.turnoSonando >= 0) this.centrarTurno(this.turnoSonando);
  }

  /**
   * Baja el audio entero una sola vez y aplica en orden lo que se pidió mientras llegaba.
   * Sin `luego` es la precarga al abrir la ficha: no muestra la ruedita ni avisa si falla;
   * el play vuelve a pedirlo y ahí sí avisa.
   */
  private prepararAudioLl(luego?: () => void): void {
    if (this.audioLl) { luego?.(); return; }
    if (luego) { this.pendientesLl.push(luego); this.cargandoAudioLl = true; }
    const s = this.sesionAbierta;
    if (this.descargaLl || !s?.duracionSeg) return;
    this.descargaLl = this.svc.descargarGrabacion(s.uuidLlamada).subscribe({
      next: (blob) => {
        this.descargaLl = undefined;
        this.cargandoAudioLl = false;
        this.urlLl = URL.createObjectURL(blob);
        const a = new Audio(this.urlLl);
        a.playbackRate = this.velLl;
        a.addEventListener('play', () => { this.sonandoLl = true; this.pintarMientrasSuenaLl(a); });
        a.addEventListener('pause', () => { this.sonandoLl = false; cancelAnimationFrame(this.cuadroLl); });
        a.addEventListener('ended', () => { this.sonandoLl = false; cancelAnimationFrame(this.cuadroLl); });
        // Fuera de Angular: cada timeupdate revisaba la pantalla entera cuatro veces por segundo.
        this.zona.runOutsideAngular(() => {
          a.addEventListener('timeupdate', () => {
            if (Math.floor(a.currentTime) !== Math.floor(this.posLl)) this.zona.run(() => this.alAvanzarLl(a.currentTime));
          });
          a.addEventListener('seeked', () => { this.pintarBarraLl(a.currentTime); this.zona.run(() => this.alAvanzarLl(a.currentTime)); });
        });
        a.addEventListener('loadedmetadata', () => { if (Number.isFinite(a.duration) && a.duration > 0) this.durAudioLl = a.duration; });
        this.audioLl = a;
        const acciones = this.pendientesLl;
        this.pendientesLl = [];
        acciones.forEach((accion) => accion());
      },
      error: () => {
        this.descargaLl = undefined;
        this.cargandoAudioLl = false;
        if (this.pendientesLl.length) this.flash('No se encontró la grabación de esta llamada', true);
        this.pendientesLl = [];
      },
    });
  }

  /** En cada fotograma, fuera de Angular: la barra y el `--k` de la burbuja que suena. */
  private pintarMientrasSuenaLl(a: HTMLAudioElement): void {
    cancelAnimationFrame(this.cuadroLl);
    this.zona.runOutsideAngular(() => {
      const paso = (): void => {
        const t = a.currentTime;
        this.pintarBarraLl(t);
        for (const i of this.turnosActivos) {
          const ini = this.iniTurnos[i] ?? 0;
          document.getElementById('tl-' + i)?.style.setProperty('--k', Math.max(0, Math.min(1, (t - ini) / ((this.finTurno(i) - ini) || 1))) * 100 + '%');
        }
        const activos = this.turnos.map((_, i) => i).filter((i) => (this.iniTurnos[i] ?? 0) <= t + 0.05 && t < this.finTurno(i));
        if (activos.join() !== this.turnosActivos.join()) this.zona.run(() => this.alAvanzarLl(t));
        if (!a.paused) this.cuadroLl = requestAnimationFrame(paso);
      };
      this.cuadroLl = requestAnimationFrame(paso);
    });
  }

  /** La barra y la bolita las mueve solo el código: con un binding, Angular las devolvía atrás en cada revisión. */
  private pintarBarraLl(t: number): void {
    const p = this.durLl ? Math.min(100, (t / this.durLl) * 100) : 0;
    const barra = document.getElementById('au-ll-i'), bola = document.getElementById('au-ll-b');
    if (barra) barra.style.width = p + '%';
    if (bola) bola.style.left = p + '%';
  }

  private alAvanzarLl(t: number): void {
    this.posLl = t;
    const activos = this.turnos.map((_, i) => i).filter((i) => (this.iniTurnos[i] ?? 0) <= t + 0.05 && t < this.finTurno(i));
    if (activos.join() !== this.turnosActivos.join()) this.turnosActivos = activos;
    const i = activos[0] ?? -1;
    if (i !== this.turnoSonando) {
      this.turnoSonando = i;
      if (this.sigueLl && i >= 0) setTimeout(() => this.centrarTurno(i));
    }
  }

  private centrarTurno(i: number): void {
    const zona = this.zonaTrLl?.nativeElement, el = document.getElementById('tl-' + i);
    if (!zona || !el) return;
    const r = el.getBoundingClientRect(), z = zona.getBoundingClientRect();
    zona.scrollTo({ top: zona.scrollTop + r.top - z.top - (z.height - r.height) / 2, behavior: 'smooth' });
  }

  private pararAudioLl(soltarArchivo: boolean): void {
    this.audioLl?.pause();
    cancelAnimationFrame(this.cuadroLl);
    if (!soltarArchivo) return;
    this.descargaLl?.unsubscribe();
    this.descargaLl = undefined;
    this.pendientesLl = [];
    if (this.audioLl) { this.audioLl.removeAttribute('src'); this.audioLl.load(); }
    if (this.urlLl) URL.revokeObjectURL(this.urlLl);
    this.audioLl = undefined;
    this.urlLl = undefined;
    this.sonandoLl = false;
    this.cargandoAudioLl = false;
    this.posLl = 0;
    this.durAudioLl = 0;
    this.turnoSonando = -1;
    this.turnosActivos = [];
    this.pintarBarraLl(0);
  }

  // ----- Cola -----
  // El armado global se elimino: la cola del dia SIEMPRE es la de una cola concreta.
  // Habia dos botones para lo mismo —"Armar cola del dia" y "Armar" en cada fila— y
  // el global no sabia a que subcartera llamaba, asi que mezclaba todas.

  /**
   * Las filas de UNA cola. Antes se pedia "la cola del dia" sin decir cual, y el
   * backend devolvia lo que hubiera con fecha de hoy: al cambiar el dia, lo que quedo
   * sin marcar desaparecia de la pantalla —y del discador— sin que nadie lo cerrara.
   *
   * Ahora se pide por `id_cola` y la cola es suya, no del calendario. Sin cola abierta
   * no hay nada que pedir: se vacia y se sale.
   *
   * silencioso: sin spinner, para que el refresco automatico no parpadee.
   */
  cargarCola(silencioso = false): void {
    const idCola = this.detalleDe;
    if (!idCola) { this.cola = []; this.descartes = []; this.loadingCola = false; return; }
    this.loadingCola = !silencioso;
    this.svc.getCola(idCola).subscribe({
      next: (c) => { this.cola = c; this.errorCola = false; this.loadingCola = false; },
      error: () => {
        // Sin esto un 500 se veia igual que una cola vacia: la tabla mostraba
        // "La cola esta vacia" mientras en la BD habia 4 filas.
        this.errorCola = true;
        this.loadingCola = false;
        if (!silencioso) this.flash('No se pudo cargar la cola', true);
      },
    });
    this.svc.getDescartes(idCola).subscribe({
      next: (d) => (this.descartes = d),
      error: () => (this.descartes = []),
    });
  }

  // ----- Llamadas (monitoreo) -----
  cargarSesiones(silencioso = false): void {
    // Las colas del día alimentan el selector; las llamadas, solo con una cola elegida.
    this.cargarResumenColas(silencioso);
    if (this.colaLlamadas == null) return;
    if (silencioso && (this.solicitudEnCurso || !this.llamadasEnVivo || document.hidden)) return;
    const seq = ++this.seqLlamadas;
    this.subSesiones?.unsubscribe();
    const g = BotVozComponent.GRUPOS.find((x) => x.clave === this.pillLlamadas);
    const pagina = this.paginaSesiones;
    const cola = this.colaLlamadas;
    const fecha = this.fechaLlamadas || null;
    const filtro = this.filtroCarteraActual;
    const busqueda = this.busquedaLlamadas.trim() || null;
    if (!silencioso) {
      this.cerrarAudio();
      this.cargandoLlamadas = true;
    }
    this.solicitudEnCurso = true;
    this.subSesiones = forkJoin({
      sesiones: this.svc.getSesiones(g?.estados, g?.resultados, cola, fecha, g?.hablo ?? null,
                                     busqueda, pagina - 1, this.tamLlamadas, filtro),
      resumen: this.svc.getResumenSesiones(cola, fecha, filtro).pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ sesiones, resumen }) => {
        if (seq !== this.seqLlamadas) return;
        this.solicitudEnCurso = false;
        this.cargandoLlamadas = false;
        this.primeraCargaLlamadas = false;
        this.errorSesiones = false;
        const firmaFilas = JSON.stringify(sesiones);
        if (firmaFilas !== this.firmaFilas) {
          this.firmaFilas = firmaFilas;
          this.sesiones = sesiones.filas;
          this.totalSesiones = sesiones.total;
        }
        if (resumen != null || !silencioso) {
          const firmaResumen = JSON.stringify(resumen);
          if (firmaResumen !== this.firmaResumen) {
            this.firmaResumen = firmaResumen;
            this.resumenLlamadas = resumen;
          }
          this.errorResumen = resumen == null;
        }
        if (this.paginaSesiones > this.paginasSesiones) {
          this.paginaSesiones = this.paginasSesiones;
          this.cargarSesiones();
          return;
        }
        this.componerColasFiltro();
      },
      error: () => {
        if (seq !== this.seqLlamadas) return;
        this.solicitudEnCurso = false;
        this.cargandoLlamadas = false;
        this.primeraCargaLlamadas = false;
        this.errorSesiones = true;
        if (!silencioso) this.flash('No se pudieron cargar las llamadas', true);
      },
    });
    this.cargarVueltas();
  }

  reproducir(s: BotSesion, ev: Event): void {
    ev.stopPropagation();
    if (!s.duracionSeg || this.cargandoAudio != null) return;
    if (this.audioDe === s.id) {
      this.cerrarAudio();
      return;
    }
    this.cerrarAudio();
    this.cargandoAudio = s.id;
    this.svc.descargarGrabacion(s.uuidLlamada).subscribe({
      next: (blob) => {
        this.audioUrl = URL.createObjectURL(blob);
        this.audioDe = s.id;
        this.cargandoAudio = null;
      },
      error: () => {
        this.cargandoAudio = null;
        this.flash('No se encontró la grabación de esta llamada', true);
      },
    });
  }

  cerrarAudio(): void {
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
    this.audioUrl = null;
    this.audioDe = null;
  }

  exportarLlamadas(): void {
    if (this.exportando || !this.totalSesiones) return;
    this.exportando = true;
    const g = BotVozComponent.GRUPOS.find((x) => x.clave === this.pillLlamadas);
    const paginas = Math.min(Math.ceil(this.totalSesiones / 100), 50);
    const busqueda = this.busquedaLlamadas.trim() || null;
    from(Array.from({ length: paginas }, (_, i) => i)).pipe(
      concatMap((p) => this.svc.getSesiones(g?.estados, g?.resultados, this.colaLlamadas, this.fechaLlamadas || null,
                                            g?.hablo ?? null, busqueda, p, 100, this.filtroCarteraActual)),
      toArray(),
    ).subscribe({
      next: async (bloques) => {
        const filas = bloques.flatMap((b) => b.filas);
        try {
          await this.descargarExcel(filas);
          if (this.totalSesiones > filas.length) {
            this.flash(`Se exportaron las ${this.miles(filas.length)} más recientes de ${this.miles(this.totalSesiones)}`);
          }
        } catch (e) {
          console.error('Exportar llamadas: fallo al armar el Excel', e);
          this.flash('No se pudieron exportar las llamadas', true);
        }
        this.exportando = false;
      },
      error: (e) => {
        console.error('Exportar llamadas: fallo al pedir las llamadas', e);
        this.exportando = false;
        this.flash('No se pudieron exportar las llamadas', true);
      },
    });
  }

  private async descargarExcel(filas: BotSesion[]): Promise<void> {
    const libro = new Workbook();
    const hoja = libro.addWorksheet('Llamadas', { views: [{ state: 'frozen', ySplit: 1 }] });
    const filasTabla = filas.map((s) => [
      s.inicio ? new Date(s.inicio) : null,
      this.nombreDeCola(s),
      s.documento ?? '',
      s.nombreCliente ?? '',
      s.telefono ?? '',
      this.comoTermino(s).texto,
      this.queSeConsiguio(s) === '—' ? '' : this.queSeConsiguio(s),
      s.duracionSeg ?? null,
      s.costoEstimadoUsd != null ? Number(s.costoEstimadoUsd) : null,
    ]);
    hoja.addTable({
      name: 'Llamadas',
      ref: 'A1',
      headerRow: true,
      totalsRow: false,
      style: { theme: 'TableStyleMedium2', showRowStripes: true },
      columns: ['Inicio', 'Cola', 'Documento', 'Cliente', 'Teléfono', 'Cómo terminó', 'Qué salió', 'Duración (s)', 'Costo (USD)']
        .map((name) => ({ name, filterButton: true })),
      rows: filasTabla.length ? filasTabla : [[null, '', '', '', '', '', '', null, null]],
    });
    const anchos = [18, 38, 14, 36, 14, 16, 22, 14, 14];
    anchos.forEach((w, i) => (hoja.getColumn(i + 1).width = w));
    hoja.getColumn(1).numFmt = 'dd/mm/yyyy hh:mm:ss';
    hoja.getColumn(3).numFmt = '@';
    hoja.getColumn(5).numFmt = '@';
    hoja.getColumn(8).numFmt = '#,##0';
    hoja.getColumn(9).numFmt = '"$"#,##0.0000';
    hoja.getRow(1).height = 22;
    hoja.getRow(1).alignment = { vertical: 'middle' };
    const buffer = await libro.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const dos = (n: number) => String(n).padStart(2, '0');
    const ahora = new Date();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `llamadas_bot_${this.aIso(ahora)}_${dos(ahora.getHours())}${dos(ahora.getMinutes())}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /**
   * Aviso efimero. El segundo argumento decide el color.
   *
   * Estaba como `_error` y no se usaba: todas las llamadas pasaban `true` para los
   * fallos y salian igual de verdes que un guardado correcto. "No se pudieron cargar
   * las subcarteras" en verde se lee como que fue bien.
   */
  /** Aviso emergente compartido, arriba a la derecha: no empuja el contenido de la pantalla. */
  private flash(m: string, error = false): void {
    if (error) this.toast.error(m, 3500); else this.toast.success(m, 3500);
  }
}
