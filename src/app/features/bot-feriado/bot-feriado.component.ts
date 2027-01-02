import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { forkJoin } from 'rxjs';
import { Workbook } from 'exceljs';
import { CLASES } from '../bot-voz/bot-voz.component';
import { ToastService } from '../../shared/services/toast.service';
import {
  BotFeriadoService, FeriadoArmado, FeriadoCola, FeriadoColaRequest, FeriadoContacto,
  FeriadoDia, FeriadoFiltroLlamadas, FeriadoInteraccion, FeriadoLlamadaExportada, FeriadoPaginaLlamadas, FeriadoReporteFila,
  FeriadoResumenLlamadas, FeriadoSolicitud, FeriadoConsultasSubcartera,
} from './bot-feriado.service';

type Vista = 'colas' | 'calendario' | 'solicitudes' | 'reporte';
type EstadoCola = 'TODAS' | FeriadoCola['estado'];

interface CampoAgregado {
  codigo: string;
  etiqueta: string;
  valores: { valor: string; etiqueta?: string; n: number }[];
}

interface Kpi { clave: string; etiqueta: string; valor: string; detalle: string; tono: string; ayuda: string; }
interface Etapa { clave: string; etiqueta: string; n: number; ancho: number; paso: string; barra: string; ayuda: string; }
interface Tramo { clave: string; etiqueta: string; n: number; ancho: number; pct: string; barra: string; }
interface Segmento { clave: string; etiqueta: string; n: number; pct: string; muestra: string; trazo: string; dash: string; offset: number; }
interface GraficoConsultas { idSubcartera: number | null; nombre: string; total: number; segmentos: Segmento[]; }
interface Hora { hora: number; etiqueta: string; marcadas: number; contestadas: number; alto: number; altoContestadas: number; }

const TONO_ESTADO: Record<string, string> = {
  COMPLETADA: 'bg-[#15803d] dark:bg-emerald-400',
  COLGO_CLIENTE: 'bg-[#2563eb] dark:bg-blue-400',
  SIN_RESPUESTA: 'bg-[#d97706] dark:bg-amber-400',
  SIN_IDENTIDAD: 'bg-[#7c3aed] dark:bg-violet-400',
  BUZON: 'bg-[#64748b] dark:bg-slate-400',
  NO_CONTESTA: 'bg-[#cbd5e1] dark:bg-slate-600',
  OCUPADO: 'bg-[#94a3b8] dark:bg-slate-500',
  NUMERO_INVALIDO: 'bg-[#f87171] dark:bg-red-300',
  ERROR: 'bg-[#b91c1c] dark:bg-red-500',
};

const ORDEN_ESTADO = ['COMPLETADA', 'COLGO_CLIENTE', 'SIN_RESPUESTA', 'SIN_IDENTIDAD', 'BUZON', 'NO_CONTESTA',
  'OCUPADO', 'NUMERO_INVALIDO', 'ERROR'];

const OPCIONES = [
  { clave: '1', campo: 'deuda', etiqueta: 'Deuda', corta: 'Deuda', muestra: 'bg-[#2563eb] dark:bg-blue-400', trazo: 'stroke-[#2563eb] dark:stroke-blue-400' },
  { clave: '2', campo: 'fecha', etiqueta: 'Fecha de pago', corta: 'Fecha', muestra: 'bg-[#d97706] dark:bg-amber-400', trazo: 'stroke-[#d97706] dark:stroke-amber-400' },
  { clave: '3', campo: 'canales', etiqueta: 'Dónde pagar', corta: 'Pago', muestra: 'bg-[#15803d] dark:bg-emerald-400', trazo: 'stroke-[#15803d] dark:stroke-emerald-400' },
  { clave: '4', campo: 'asesor', etiqueta: 'Asesor', corta: 'Asesor', muestra: 'bg-[#7c3aed] dark:bg-violet-400', trazo: 'stroke-[#7c3aed] dark:stroke-violet-400' },
  { clave: 'D', campo: 'descuento', etiqueta: 'Campaña de descuento', corta: 'Desc.', muestra: 'bg-[#db2777] dark:bg-pink-400', trazo: 'stroke-[#db2777] dark:stroke-pink-400' },
  { clave: 'C', campo: 'carta', etiqueta: 'Carta de no adeudo', corta: 'Carta', muestra: 'bg-[#0891b2] dark:bg-cyan-400', trazo: 'stroke-[#0891b2] dark:stroke-cyan-400' },
] as const;

function hoyIso(desplazamiento = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + desplazamiento);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'app-bot-feriado',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './bot-feriado.component.html',
})
export class BotFeriadoComponent implements OnInit, OnDestroy {
  readonly ui = CLASES;
  vista: Vista = 'colas';

  colas: FeriadoCola[] = [];
  cargandoColas = false;
  private refresco?: ReturnType<typeof setInterval>;

  modalCola = false;
  colaEditando: FeriadoCola | null = null;
  guardandoCola = false;
  errorCola = '';
  feriadosProximos: FeriadoDia[] = [];
  proveedores: any[] = [];
  carteras: any[] = [];
  subcarteras: any[] = [];
  form: { nombre: string; idDia: number | null; fecha: string; idInquilino: number | null; idCartera: number | null;
          idSubcartera: number | null; intentosMaximos: number | null } = this.formVacio();
  campos: any[] = [];
  cargandoCampos = false;
  agregados: CampoAgregado[] = [];
  marcados: Record<string, Set<string>> = {};
  campoAAgregar = '';
  cargandoValores = false;
  conteo: FeriadoArmado | null = null;
  contando = false;

  buscarCola = '';
  filtroEstadoCola: EstadoCola = 'TODAS';
  readonly estadosCola: { valor: EstadoCola; etiqueta: string }[] = [
    { valor: 'TODAS', etiqueta: 'Todas' }, { valor: 'ACTIVA', etiqueta: 'Activas' }, { valor: 'PAUSADA', etiqueta: 'En pausa' },
  ];

  colaDetalle: FeriadoCola | null = null;
  contactos: FeriadoContacto[] = [];
  cargandoContactos = false;
  buscarContacto = '';

  llamada: FeriadoInteraccion | null = null;
  cargandoLlamada = false;
  audioUrl: string | null = null;
  cargandoAudio = false;

  colaPrueba: FeriadoCola | null = null;
  telefonoPrueba = '';
  documentoPrueba = '';
  enviandoPrueba = false;
  errorPrueba = '';

  dias: FeriadoDia[] = [];
  diaForm: FeriadoDia = this.diaVacio();
  editandoDia = false;
  guardandoDia = false;
  readonly aniosNacionales = [new Date().getFullYear(), new Date().getFullYear() + 1];
  anioNacionales = this.aniosNacionales[0];
  cargandoNacionales = false;

  solicitudes: FeriadoSolicitud[] = [];
  estadoSolicitudes: 'PENDIENTE' | 'ATENDIDA' | '' = 'PENDIENTE';

  reporte: FeriadoReporteFila[] = [];
  desde = hoyIso(-30);
  hasta = hoyIso(30);
  cargandoReporte = false;
  readonly hoy = hoyIso();
  filtroCola: number | null = null;
  buscarLlamadas = '';
  filtroEstado: string | null = null;
  filtroOpcion: string | null = null;
  filtroSubcartera: number | null = null;
  resumen: FeriadoResumenLlamadas | null = null;
  llamadas: FeriadoPaginaLlamadas | null = null;
  paginaLlamadas = 0;
  readonly tamanoPagina = 50;
  cargandoLlamadas = false;
  exportando = false;
  kpis: Kpi[] = [];
  embudo: Etapa[] = [];
  reparto: Tramo[] = [];
  graficosConsultas: GraficoConsultas[] = [];
  subcarteraGrafico: number | null = null;
  horas: Hora[] = [];
  private esperaBusqueda?: ReturnType<typeof setTimeout>;

  constructor(private svc: BotFeriadoService, private toast: ToastService) {}

  ngOnInit(): void {
    this.cargarColas();
    this.refresco = setInterval(() => {
      if (this.vista === 'colas' && this.colas.some((c) => c.estado === 'ACTIVA' || c.enLlamada > 0)) {
        this.cargarColas(true);
        if (this.colaDetalle) this.cargarContactos(this.colaDetalle.id, true);
      }
    }, 10000);
  }

  ngOnDestroy(): void {
    if (this.refresco) clearInterval(this.refresco);
    if (this.esperaBusqueda) clearTimeout(this.esperaBusqueda);
    this.soltarAudio();
  }

  irA(v: Vista): void {
    this.vista = v;
    if (v === 'colas') this.cargarColas();
    if (v === 'calendario') this.cargarDias();
    if (v === 'solicitudes') this.cargarSolicitudes();
    if (v === 'reporte') this.cargarReporte();
  }

  private error(e: any, porDefecto: string): void {
    this.toast.error(e?.error?.error || porDefecto);
  }

  get hayActivas(): boolean {
    return this.colas.some((c) => c.estado === 'ACTIVA');
  }

  cargarColas(silencioso = false): void {
    if (!silencioso) this.cargandoColas = true;
    this.svc.getColas().subscribe({
      next: (c) => {
        this.colas = c || [];
        this.cargandoColas = false;
        if (this.colaDetalle) this.colaDetalle = this.colas.find((x) => x.id === this.colaDetalle!.id) ?? null;
      },
      error: (e) => { this.cargandoColas = false; if (!silencioso) this.error(e, 'No se pudieron cargar las colas'); },
    });
  }

  get colasVisibles(): FeriadoCola[] {
    const q = this.buscarCola.trim().toLowerCase();
    return this.colas.filter((c) =>
      (this.filtroEstadoCola === 'TODAS' || c.estado === this.filtroEstadoCola)
      && (!q || [c.nombre, c.nombreSubcartera, c.nombreFeriado, String(c.id)]
        .some((v) => (v || '').toLowerCase().includes(q))));
  }

  get resumenColas(): { colas: number; activas: number; clientes: number; pendientes: number; enLlamada: number; llamados: number; avance: number } {
    const suma = (k: 'total' | 'pendientes' | 'enLlamada' | 'completadas') => this.colas.reduce((a, c) => a + (c[k] || 0), 0);
    const clientes = suma('total');
    const llamados = suma('completadas');
    return {
      colas: this.colas.length,
      activas: this.colas.filter((c) => c.estado === 'ACTIVA').length,
      clientes, pendientes: suma('pendientes'), enLlamada: suma('enLlamada'), llamados,
      avance: clientes ? Math.round((llamados * 100) / clientes) : 0,
    };
  }

  cuentaEstado(e: EstadoCola): number {
    return e === 'TODAS' ? this.colas.length : this.colas.filter((c) => c.estado === e).length;
  }

  get contactosVisibles(): FeriadoContacto[] {
    const q = this.buscarContacto.trim().toLowerCase();
    if (!q) return this.contactos;
    return this.contactos.filter((k) => [k.nombreCliente, k.documento, k.telefono]
      .some((v) => (v || '').toLowerCase().includes(q)));
  }

  get conteoContactos(): { pendientes: number; enLlamada: number; terminados: number } {
    return {
      pendientes: this.contactos.filter((k) => k.estado === 'PENDIENTE').length,
      enLlamada: this.contactos.filter((k) => k.estado === 'EN_LLAMADA').length,
      terminados: this.contactos.filter((k) => k.estado !== 'PENDIENTE' && k.estado !== 'EN_LLAMADA').length,
    };
  }

  etiquetaEstadoContacto(e: string): string {
    const m: Record<string, string> = { PENDIENTE: 'Pendiente', EN_LLAMADA: 'En llamada', COMPLETADA: 'Terminado' };
    return m[e] ?? e;
  }

  tonoEstadoContacto(e: string): string {
    if (e === 'EN_LLAMADA') return this.ui.chipAzul;
    if (e === 'PENDIENTE') return this.ui.chipAviso;
    return this.ui.chip;
  }

  iniciales(nombre: string | null | undefined): string {
    const p = (nombre || '').trim().split(/\s+/).filter(Boolean);
    return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '·';
  }

  esHoy(c: FeriadoCola): boolean {
    return c.fecha === hoyIso();
  }

  esPasada(c: FeriadoCola): boolean {
    return c.fecha < hoyIso();
  }

  horarioTerminado(c: FeriadoCola): boolean {
    if (this.esPasada(c)) return true;
    if (!this.esHoy(c) || !c.horaFin) return false;
    const ahora = new Date();
    const hora = [ahora.getHours(), ahora.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
    return hora >= this.hhmm(c.horaFin);
  }

  avisoConteo(r: FeriadoArmado | null): string {
    if (!r) return '';
    const esperan = r.enHorarioAnterior ?? 0;
    const pasaran = esperan
      ? `${this.miles(esperan)} clientes están en la cola de un horario anterior: los que queden sin llamar pasarán a esta cuando ese horario termine.`
      : '';
    if (r.entran > 0) return pasaran;
    return pasaran ? `Por ahora entran 0 clientes. ${pasaran}`
      : 'Con estos filtros no entra ningún cliente nuevo. Cámbialos o revisa las otras colas del día.';
  }

  avance(c: FeriadoCola): number {
    return c.total ? Math.round((c.completadas * 100) / c.total) : 0;
  }

  textoFiltros(c: FeriadoCola): string {
    if (!c.filtros?.length) return 'Toda la subcartera';
    return c.filtros.map((f) => `${f.fieldName || f.fieldCode}: ${this.valoresDe(f.selectedValues).join(', ')}`).join(' · ');
  }

  iniciar(c: FeriadoCola): void {
    this.svc.iniciarCola(c.id).subscribe({
      next: () => {
        this.toast.success(this.esHoy(c) ? 'Cola iniciada' : `Cola lista: llamará el ${c.fecha} de ${this.hhmm(c.horaInicio)} a ${this.hhmm(c.horaFin)}`);
        this.cargarColas();
      },
      error: (e) => this.error(e, 'No se pudo iniciar la cola'),
    });
  }

  pausar(c: FeriadoCola): void {
    this.svc.pausarCola(c.id).subscribe({
      next: () => { this.toast.success('Cola pausada'); this.cargarColas(); },
      error: (e) => this.error(e, 'No se pudo pausar la cola'),
    });
  }

  rearmar(c: FeriadoCola): void {
    this.svc.rearmarCola(c.id).subscribe({
      next: (r) => {
        if (r.entran) {
          const heredados = r.heredados ? ` (${this.miles(r.heredados)} pendientes de un horario anterior)` : '';
          this.toast.success(`Se añadieron ${this.miles(r.entran)} clientes${heredados}`);
        } else {
          this.toast.warning(r.enHorarioAnterior ? this.avisoConteo(r) : 'No hay clientes nuevos para esta cola');
        }
        this.cargarColas();
      },
      error: (e) => this.error(e, 'No se pudo actualizar la cola'),
    });
  }

  eliminar(c: FeriadoCola): void {
    if (!confirm(`¿Eliminar la cola "${c.nombre}"? Se borran sus clientes pendientes.`)) return;
    this.svc.eliminarCola(c.id).subscribe({
      next: () => {
        if (this.colaDetalle?.id === c.id) this.cerrarDetalle();
        this.toast.success('Cola eliminada');
        this.cargarColas();
      },
      error: (e) => this.error(e, 'No se pudo eliminar la cola'),
    });
  }

  verDetalle(c: FeriadoCola): void {
    if (this.colaDetalle?.id === c.id) { this.cerrarDetalle(); return; }
    this.colaDetalle = c;
    this.buscarContacto = '';
    this.cargarContactos(c.id);
  }

  cerrarDetalle(): void {
    this.colaDetalle = null;
    this.contactos = [];
  }

  private cargarContactos(id: number, silencioso = false): void {
    if (!silencioso) this.cargandoContactos = true;
    this.svc.getContactos(id).subscribe({
      next: (c) => { this.contactos = c || []; this.cargandoContactos = false; },
      error: (e) => { this.cargandoContactos = false; if (!silencioso) this.error(e, 'No se pudieron cargar los clientes'); },
    });
  }

  verLlamada(k: FeriadoContacto): void {
    if (k.uuidUltimaLlamada) this.abrirLlamada(k.uuidUltimaLlamada);
  }

  abrirLlamada(uuid: string): void {
    this.soltarAudio();
    this.llamada = null;
    this.cargandoLlamada = true;
    this.svc.getInteraccion(uuid).subscribe({
      next: (i) => {
        this.llamada = i;
        this.cargandoLlamada = false;
        if (i.tieneAudio) this.cargarAudio(i.uuidLlamada);
      },
      error: (e) => {
        this.cargandoLlamada = false;
        this.error(e, 'No se encontró el registro de esa llamada');
      },
    });
  }

  private cargarAudio(uuid: string): void {
    this.cargandoAudio = true;
    this.svc.getAudio(uuid).subscribe({
      next: (b) => { this.audioUrl = URL.createObjectURL(b); this.cargandoAudio = false; },
      error: () => { this.cargandoAudio = false; this.toast.warning('No se pudo cargar el audio de la llamada'); },
    });
  }

  descargarAudio(): void {
    if (!this.audioUrl || !this.llamada) return;
    const a = document.createElement('a');
    a.href = this.audioUrl;
    a.download = `feriado_${this.llamada.telefono || ''}_${this.llamada.uuidLlamada}.wav`;
    a.click();
  }

  cerrarLlamada(): void {
    this.llamada = null;
    this.cargandoLlamada = false;
    this.soltarAudio();
  }

  private soltarAudio(): void {
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
    this.audioUrl = null;
  }

  segundos(s: number): string {
    const t = Math.max(0, Math.round(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  abrirPrueba(c: FeriadoCola): void {
    this.colaPrueba = c;
    this.telefonoPrueba = '';
    this.documentoPrueba = '';
    this.errorPrueba = '';
  }

  enviarPrueba(): void {
    if (!this.colaPrueba) return;
    const tel = this.telefonoPrueba.replace(/\D/g, '');
    if (!/^9\d{8}$/.test(tel)) {
      this.errorPrueba = 'El celular debe tener 9 dígitos y empezar con 9.';
      return;
    }
    this.enviandoPrueba = true;
    this.errorPrueba = '';
    const cola = this.colaPrueba;
    this.svc.llamadaPrueba(cola.id, tel, this.documentoPrueba.trim() || null).subscribe({
      next: () => {
        this.enviandoPrueba = false;
        this.colaPrueba = null;
        this.toast.success(this.esHoy(cola)
          ? `Llamada de prueba en cola: el bot llamará al ${tel} en unos segundos`
          : `Prueba registrada: se llamará al ${tel} el ${cola.fecha} dentro del horario`);
        this.cargarColas();
        if (this.colaDetalle?.id === cola.id) this.cargarContactos(cola.id);
      },
      error: (e) => {
        this.enviandoPrueba = false;
        this.errorPrueba = e?.error?.error || 'No se pudo registrar la llamada de prueba';
      },
    });
  }

  private formVacio() {
    return { nombre: '', idDia: null, fecha: '', idInquilino: null, idCartera: null, idSubcartera: null, intentosMaximos: null };
  }

  abrirNuevaCola(): void {
    this.colaEditando = null;
    this.form = this.formVacio();
    this.carteras = [];
    this.subcarteras = [];
    this.olvidarFiltros();
    this.errorCola = '';
    this.modalCola = true;
    this.svc.getDias(true).subscribe({
      next: (d) => {
        this.feriadosProximos = (d || []).filter((x) => x.activo);
        if (this.feriadosProximos.length) this.alElegirFeriado(this.feriadosProximos[0].id ?? null);
      },
      error: (e) => this.error(e, 'No se pudieron cargar los feriados'),
    });
    this.cargarProveedores();
  }

  abrirEditarCola(c: FeriadoCola): void {
    this.colaEditando = c;
    this.form = { nombre: c.nombre, idDia: c.idDia ?? null, fecha: c.fecha, idInquilino: c.idInquilino,
                  idCartera: c.idCartera, idSubcartera: c.idSubcartera, intentosMaximos: c.intentosMaximos };
    this.carteras = [];
    this.subcarteras = [];
    this.olvidarFiltros();
    this.errorCola = '';
    this.modalCola = true;
    this.cargarProveedores();
    this.svc.getDias(true).subscribe({
      next: (d) => {
        this.feriadosProximos = (d || []).filter((x) => x.activo && x.fecha === c.fecha);
        if (!this.feriadosProximos.some((x) => x.id === this.form.idDia)) this.form.idDia = this.feriadosProximos[0]?.id ?? null;
      },
      error: (e) => this.error(e, 'No se pudieron cargar los feriados'),
    });
    this.svc.getCarteras(c.idInquilino).subscribe({ next: (x) => (this.carteras = x || []) });
    this.svc.getSubcarteras(c.idCartera).subscribe({ next: (x) => (this.subcarteras = x || []) });
    this.cargandoCampos = true;
    this.svc.getCampos(c.idInquilino, c.idCartera, c.idSubcartera).subscribe({
      next: (campos) => {
        if (this.colaEditando !== c) return;
        this.campos = campos || [];
        const filtros = (c.filtros || []).filter((f) => this.campos.some((x) => x.codigo === f.fieldCode));
        if (!filtros.length) { this.cargandoCampos = false; this.contar(); return; }
        forkJoin(filtros.map((f) => this.svc.getValores(c.idInquilino, c.idCartera, c.idSubcartera, f.fieldCode))).subscribe({
          next: (listas) => {
            if (this.colaEditando !== c) return;
            filtros.forEach((f, i) => {
              const campo = this.campos.find((x) => x.codigo === f.fieldCode);
              this.agregados.push({ codigo: f.fieldCode, etiqueta: campo?.etiqueta ?? f.fieldName ?? f.fieldCode,
                                    valores: (listas[i] || []).map((x) => ({ ...x, valor: String(x.valor) })) });
              const valores = this.valoresDe(f.selectedValues);
              if (valores.length) this.marcados[f.fieldCode] = new Set(valores);
            });
            this.cargandoCampos = false;
            this.contar();
          },
          error: () => { this.cargandoCampos = false; this.toast.error('No se pudieron cargar los valores'); },
        });
      },
      error: () => { this.cargandoCampos = false; this.toast.error('No se pudieron cargar los campos'); },
    });
  }

  private cargarProveedores(): void {
    if (this.proveedores.length) return;
    this.svc.getProveedores().subscribe({
      next: (p) => (this.proveedores = p || []),
      error: () => this.toast.error('No se pudieron cargar los proveedores'),
    });
  }

  cerrarModalCola(): void {
    if (this.guardandoCola) return;
    this.modalCola = false;
  }

  alElegirFeriado(idDia: number | null): void {
    const dia = this.feriadosProximos.find((d) => d.id === idDia);
    this.form.idDia = dia?.id ?? null;
    this.form.fecha = dia?.fecha ?? '';
    this.form.intentosMaximos = dia?.intentosMaximos ?? 2;
    this.conteo = null;
  }

  alElegirProveedor(id: number | null): void {
    this.form.idInquilino = id;
    this.form.idCartera = null;
    this.form.idSubcartera = null;
    this.carteras = [];
    this.subcarteras = [];
    this.olvidarFiltros();
    if (!id) return;
    this.svc.getCarteras(id).subscribe({
      next: (c) => (this.carteras = c || []),
      error: () => this.toast.error('No se pudieron cargar las carteras'),
    });
  }

  alElegirCartera(id: number | null): void {
    this.form.idCartera = id;
    this.form.idSubcartera = null;
    this.subcarteras = [];
    this.olvidarFiltros();
    if (!id) return;
    this.svc.getSubcarteras(id).subscribe({
      next: (s) => (this.subcarteras = s || []),
      error: () => this.toast.error('No se pudieron cargar las subcarteras'),
    });
  }

  alElegirSubcartera(id: number | null): void {
    this.form.idSubcartera = id;
    this.olvidarFiltros();
    if (!id || !this.form.idInquilino || !this.form.idCartera) return;
    this.cargandoCampos = true;
    this.svc.getCampos(this.form.idInquilino, this.form.idCartera, id).subscribe({
      next: (c) => {
        if (this.form.idSubcartera !== id) return;
        this.campos = c || [];
        this.cargandoCampos = false;
        this.contar();
      },
      error: () => { this.cargandoCampos = false; this.toast.error('No se pudieron cargar los campos'); },
    });
  }

  private olvidarFiltros(): void {
    this.campos = [];
    this.agregados = [];
    this.marcados = {};
    this.campoAAgregar = '';
    this.conteo = null;
  }

  camposDisponibles(): any[] {
    return this.campos.filter((c) => !this.agregados.some((a) => a.codigo === c.codigo));
  }

  gruposDeCampos(): { nombre: string; campos: any[] }[] {
    const grupos: Record<string, any[]> = {};
    for (const c of this.camposDisponibles()) (grupos[c.grupo || 'Campos'] ??= []).push(c);
    return Object.entries(grupos).map(([nombre, campos]) => ({ nombre, campos }));
  }

  agregarFiltro(): void {
    const campo = this.campos.find((c) => c.codigo === this.campoAAgregar);
    if (!campo || !this.form.idInquilino || !this.form.idCartera || !this.form.idSubcartera) return;
    this.cargandoValores = true;
    this.svc.getValores(this.form.idInquilino, this.form.idCartera, this.form.idSubcartera, campo.codigo).subscribe({
      next: (v) => {
        this.cargandoValores = false;
        this.agregados.push({ codigo: campo.codigo, etiqueta: campo.etiqueta, valores: (v || []).map((x) => ({ ...x, valor: String(x.valor) })) });
        this.campoAAgregar = '';
      },
      error: () => { this.cargandoValores = false; this.toast.error('No se pudieron cargar los valores'); },
    });
  }

  quitarFiltro(codigo: string): void {
    this.agregados = this.agregados.filter((a) => a.codigo !== codigo);
    delete this.marcados[codigo];
    this.contar();
  }

  estaMarcado(campo: string, valor: string): boolean {
    return this.marcados[campo]?.has(valor) ?? false;
  }

  marcadosDe(campo: string): number {
    return this.marcados[campo]?.size ?? 0;
  }

  alternarValor(campo: string, valor: string): void {
    const set = this.marcados[campo] ?? new Set<string>();
    if (set.has(valor)) set.delete(valor); else set.add(valor);
    if (set.size) this.marcados[campo] = set; else delete this.marcados[campo];
    this.contar();
  }

  private valoresDe(s: string | null | undefined): string[] {
    const t = (s || '').trim();
    if (!t) return [];
    if (t.startsWith('[')) {
      try {
        const a = JSON.parse(t);
        if (Array.isArray(a)) return a.map((v) => String(v));
      } catch { }
    }
    return t.split(',').map((v) => v.trim()).filter(Boolean);
  }

  private peticion(): FeriadoColaRequest | null {
    const f = this.form;
    if (!f.fecha || !f.idInquilino || !f.idCartera || !f.idSubcartera) return null;
    return {
      nombre: f.nombre.trim() || null,
      idDia: f.idDia,
      fecha: f.fecha,
      idInquilino: f.idInquilino,
      idCartera: f.idCartera,
      idSubcartera: f.idSubcartera,
      intentosMaximos: f.intentosMaximos,
      filtros: Object.entries(this.marcados)
        .filter(([, v]) => v.size > 0)
        .map(([fieldCode, v]) => ({
          fieldCode,
          fieldName: this.agregados.find((a) => a.codigo === fieldCode)?.etiqueta,
          selectedValues: JSON.stringify([...v]),
        })),
    };
  }

  contar(): void {
    const req = this.peticion();
    if (!req) { this.conteo = null; return; }
    this.contando = true;
    this.svc.previewCola(req, this.colaEditando?.id).subscribe({
      next: (r) => { this.conteo = r; this.contando = false; },
      error: (e) => { this.contando = false; this.conteo = null; this.errorCola = e?.error?.error || ''; },
    });
  }

  crearCola(): void {
    const req = this.peticion();
    if (!req) { this.errorCola = 'Elige el feriado y la subcartera.'; return; }
    const editando = this.colaEditando;
    this.guardandoCola = true;
    this.errorCola = '';
    (editando ? this.svc.editarCola(editando.id, req) : this.svc.crearCola(req)).subscribe({
      next: (r) => {
        this.guardandoCola = false;
        this.modalCola = false;
        this.colaEditando = null;
        this.toast.success(editando
          ? `Cola actualizada: ${r.entran} clientes por llamar con los nuevos filtros. Los ya llamados se mantienen.`
          : `Cola creada con ${r.entran} clientes. Queda en pausa hasta que la inicies.`);
        if (this.avisoConteo(r)) this.toast.warning(this.avisoConteo(r));
        this.cargarColas();
      },
      error: (e) => {
        this.guardandoCola = false;
        this.errorCola = e?.error?.error || (editando ? 'No se pudo guardar la cola' : 'No se pudo crear la cola');
      },
    });
  }

  nombreSubcarteraForm(): string {
    return this.subcarteras.find((s) => s.id === this.form.idSubcartera)?.nombreSubcartera ?? '';
  }

  private diaVacio(): FeriadoDia {
    return { fecha: '', nombre: '', horaInicio: '09:00', horaFin: '18:00', maxLlamadasSimultaneas: 5, intentosMaximos: 2, activo: true };
  }

  cargarDias(): void {
    this.svc.getDias().subscribe({
      next: (d) => (this.dias = d || []),
      error: (e) => this.error(e, 'No se pudo cargar el calendario'),
    });
  }

  hhmm(h?: string | null): string {
    return (h || '').slice(0, 5);
  }

  editarDia(d: FeriadoDia): void {
    this.diaForm = { ...d, horaInicio: this.hhmm(d.horaInicio), horaFin: this.hhmm(d.horaFin) };
    this.editandoDia = true;
  }

  otroHorario(d: FeriadoDia): void {
    this.diaForm = { ...d, id: undefined, horaInicio: this.hhmm(d.horaInicio), horaFin: this.hhmm(d.horaFin) };
    this.editandoDia = false;
  }

  nuevoDia(): void {
    this.diaForm = this.diaVacio();
    this.editandoDia = false;
  }

  guardarDia(): void {
    const d = this.diaForm;
    if (!d.fecha || !d.nombre.trim()) { this.toast.warning('Indica la fecha y el nombre del feriado'); return; }
    if (d.horaInicio && d.horaFin && d.horaInicio >= d.horaFin) { this.toast.warning('La hora de inicio debe ser antes que la de fin'); return; }
    this.guardandoDia = true;
    this.svc.guardarDia({ ...d, nombre: d.nombre.trim() }).subscribe({
      next: () => {
        this.guardandoDia = false;
        this.toast.success(this.editandoDia ? 'Feriado actualizado' : 'Feriado registrado');
        this.nuevoDia();
        this.cargarDias();
      },
      error: (e) => { this.guardandoDia = false; this.error(e, 'No se pudo guardar el feriado'); },
    });
  }

  cargarNacionales(): void {
    this.cargandoNacionales = true;
    this.svc.cargarNacionales(this.anioNacionales).subscribe({
      next: (r) => {
        this.cargandoNacionales = false;
        const ya = r.existentes ? ` (${r.existentes} ya estaban registrados)` : '';
        if (r.creados) this.toast.success(`Se agregaron ${r.creados} feriados nacionales de ${r.anio}${ya}`);
        else this.toast.warning(`No hay feriados nacionales nuevos por agregar en ${r.anio}${ya}`);
        this.cargarDias();
      },
      error: (e) => { this.cargandoNacionales = false; this.error(e, 'No se pudieron cargar los feriados nacionales'); },
    });
  }

  eliminarDia(d: FeriadoDia): void {
    if (!d.id || !confirm(`¿Eliminar el feriado "${d.nombre}" del ${d.fecha}?`)) return;
    this.svc.eliminarDia(d.id).subscribe({
      next: () => { this.toast.success('Feriado eliminado'); this.cargarDias(); },
      error: (e) => this.error(e, 'No se pudo eliminar el feriado'),
    });
  }

  cargarSolicitudes(): void {
    this.svc.getSolicitudes(this.estadoSolicitudes || null).subscribe({
      next: (s) => (this.solicitudes = s || []),
      error: (e) => this.error(e, 'No se pudieron cargar las solicitudes'),
    });
  }

  atender(s: FeriadoSolicitud): void {
    this.svc.atenderSolicitud(s.id).subscribe({
      next: () => { this.toast.success('Solicitud marcada como atendida'); this.cargarSolicitudes(); },
      error: (e) => this.error(e, 'No se pudo marcar la solicitud'),
    });
  }

  private get filtroLlamadas(): FeriadoFiltroLlamadas {
    return { idCola: this.filtroCola, desde: this.desde, hasta: this.hasta, buscar: this.buscarLlamadas,
             estado: this.filtroEstado, opcion: this.filtroOpcion, idSubcartera: this.filtroOpcion ? this.filtroSubcartera : null };
  }

  cargarReporte(): void {
    if (!this.desde || !this.hasta) return;
    if (this.hasta < this.desde) { this.toast.warning('La fecha «Hasta» es anterior a «Desde»'); return; }
    if (!this.colas.length) this.cargarColas(true);
    this.cargandoReporte = true;
    this.svc.getResumenLlamadas(this.filtroLlamadas).subscribe({
      next: (r) => { this.resumen = r; this.armarGraficos(r); this.cargandoReporte = false; },
      error: (e) => { this.cargandoReporte = false; this.error(e, 'No se pudo cargar el reporte'); },
    });
    this.svc.getReporte(this.desde, this.hasta, this.filtroCola).subscribe({
      next: (r) => { this.reporte = r || []; },
      error: () => { this.reporte = []; },
    });
    this.cargarLlamadas(0);
  }

  cargarLlamadas(pagina: number): void {
    this.cargandoLlamadas = true;
    this.svc.getLlamadas(this.filtroLlamadas, pagina, this.tamanoPagina).subscribe({
      next: (p) => { this.llamadas = p; this.paginaLlamadas = p.pagina; this.cargandoLlamadas = false; },
      error: (e) => { this.cargandoLlamadas = false; this.error(e, 'No se pudieron cargar las llamadas'); },
    });
  }

  exportarLlamadas(): void {
    if (this.exportando || !this.llamadas?.total) return;
    this.exportando = true;
    this.svc.exportarLlamadas(this.filtroLlamadas).subscribe({
      next: async (filas) => {
        try {
          await this.descargarExcel(filas || []);
          if (this.llamadas && this.llamadas.total > filas.length) {
            this.toast.warning(`Se exportaron las ${this.miles(filas.length)} más recientes de ${this.miles(this.llamadas.total)}`);
          }
        } catch (e) {
          console.error('Exportar llamadas de feriados: fallo al armar el Excel', e);
          this.toast.error('No se pudieron exportar las llamadas');
        }
        this.exportando = false;
      },
      error: (e) => { this.exportando = false; this.error(e, 'No se pudieron exportar las llamadas'); },
    });
  }

  private async descargarExcel(filas: FeriadoLlamadaExportada[]): Promise<void> {
    const libro = new Workbook();
    const hoja = libro.addWorksheet('Llamadas', { views: [{ state: 'frozen', ySplit: 1 }] });
    const fecha = (v: string | null) => {
      if (!v) return null;
      const [a, m, d] = v.substring(0, 10).split('-').map(Number);
      return new Date(a, m - 1, d);
    };
    const filasTabla = filas.map((l) => [
      l.inicio ? new Date(l.inicio) : null,
      fecha(l.feriado),
      l.cola ?? (l.prueba ? 'Llamada de prueba' : ''),
      l.proveedor ?? '',
      l.cartera ?? '',
      l.subcartera ?? '',
      l.documento ?? '',
      l.cliente ?? '',
      l.telefono ?? '',
      this.etiquetaResultado(l.estado),
      l.contestada ? 'Sí' : 'No',
      l.identidadConfirmada ? 'Sí' : 'No',
      l.consultas ?? '',
      l.pidioAsesor ? 'Sí' : 'No',
      fecha(l.llamarEl),
      l.duracionSeg ?? null,
    ]);
    const columnas = ['Fecha y hora', 'Feriado', 'Cola', 'Proveedor', 'Cartera', 'Subcartera', 'Documento', 'Cliente',
      'Teléfono', 'Resultado', 'Contestó', 'Titular confirmado', 'Consultó', 'Pidió asesor', 'Llamar el', 'Duración (s)'];
    hoja.addTable({
      name: 'Llamadas',
      ref: 'A1',
      headerRow: true,
      totalsRow: false,
      style: { theme: 'TableStyleMedium2', showRowStripes: true },
      columns: columnas.map((name) => ({ name, filterButton: true })),
      rows: filasTabla.length ? filasTabla : [columnas.map(() => null)],
    });
    [18, 12, 30, 16, 18, 20, 14, 36, 14, 18, 10, 12, 40, 12, 12, 12].forEach((w, i) => (hoja.getColumn(i + 1).width = w));
    hoja.getColumn(1).numFmt = 'dd/mm/yyyy hh:mm:ss';
    hoja.getColumn(2).numFmt = 'dd/mm/yyyy';
    hoja.getColumn(7).numFmt = '@';
    hoja.getColumn(9).numFmt = '@';
    hoja.getColumn(15).numFmt = 'dd/mm/yyyy';
    hoja.getColumn(16).numFmt = '#,##0';
    hoja.getRow(1).height = 22;
    hoja.getRow(1).alignment = { vertical: 'middle' };
    const buffer = await libro.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `llamadas_bot_feriados_${this.desde}_${this.hasta}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  cambiarCola(id: number | null): void {
    this.filtroCola = id;
    this.cargarReporte();
  }

  rangoRapido(dias: number): void {
    this.desde = hoyIso(-dias);
    this.hasta = this.hoy;
    this.cargarReporte();
  }

  soloHoy(): void {
    this.desde = this.hoy;
    this.hasta = this.hoy;
    this.cargarReporte();
  }

  get esSoloHoy(): boolean {
    return this.desde === this.hoy && this.hasta === this.hoy;
  }

  buscar(texto: string): void {
    this.buscarLlamadas = texto;
    if (this.esperaBusqueda) clearTimeout(this.esperaBusqueda);
    this.esperaBusqueda = setTimeout(() => this.cargarReporte(), 400);
  }

  alternarEstado(estado: string): void {
    this.filtroEstado = this.filtroEstado === estado ? null : estado;
    this.cargarLlamadas(0);
  }

  alternarOpcion(opcion: string, idSubcartera: number | null = null): void {
    const mismo = this.filtroOpcion === opcion && this.filtroSubcartera === idSubcartera;
    this.filtroOpcion = mismo ? null : opcion;
    this.filtroSubcartera = mismo ? null : idSubcartera;
    this.cargarLlamadas(0);
  }

  limpiarFiltrosLlamadas(): void {
    this.filtroCola = null;
    this.buscarLlamadas = '';
    this.filtroEstado = null;
    this.filtroOpcion = null;
    this.filtroSubcartera = null;
    this.cargarReporte();
  }

  get hayFiltrosLlamadas(): boolean {
    return this.filtroCola != null || !!this.buscarLlamadas.trim() || !!this.filtroEstado || !!this.filtroOpcion;
  }

  get nombreFiltroCola(): string {
    return this.colas.find((c) => c.id === this.filtroCola)?.nombre ?? `#${this.filtroCola}`;
  }

  private menuDe(idSubcartera: number | null | undefined): FeriadoConsultasSubcartera['menu'] {
    return this.resumen?.porSubcartera?.find((s) => s.idSubcartera === idSubcartera)?.menu ?? null;
  }

  get graficoActual(): GraficoConsultas | null {
    return this.graficosConsultas.find((g) => g.idSubcartera === this.subcarteraGrafico) ?? this.graficosConsultas[0] ?? null;
  }

  nombreSubcartera(idSubcartera: number | null): string {
    return this.resumen?.porSubcartera?.find((s) => s.idSubcartera === idSubcartera)?.subcartera ?? '';
  }

  etiquetaOpcion(o: string | null, idSubcartera: number | null = null): string {
    const delMenu = this.menuDe(idSubcartera)?.find((m) => m.codigo === o)?.etiqueta;
    return delMenu ?? OPCIONES.find((x) => x.clave === o)?.etiqueta ?? '';
  }

  get totalPaginas(): number {
    return this.llamadas ? Math.max(1, Math.ceil(this.llamadas.total / this.llamadas.tamano)) : 1;
  }

  opcionesDe(texto: string | null): { clave: string; veces: number }[] {
    const veces = new Map<string, number>();
    for (const o of (texto || '').split(',')) if (o) veces.set(o, (veces.get(o) ?? 0) + 1);
    return [...veces.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([clave, n]) => ({ clave, veces: n }));
  }

  cortaOpcion(o: string, idSubcartera: number | null = null): string {
    const delMenu = this.menuDe(idSubcartera)?.find((m) => m.codigo === o)?.etiqueta;
    return delMenu ?? OPCIONES.find((x) => x.clave === o)?.corta ?? o;
  }

  muestraOpcion(o: string): string {
    return OPCIONES.find((x) => x.clave === o)?.muestra ?? 'bg-[#94a3b8]';
  }

  tonoEstado(estado: string): string {
    return TONO_ESTADO[estado] ?? 'bg-[#94a3b8] dark:bg-slate-500';
  }

  private armarGraficos(r: FeriadoResumenLlamadas): void {
    const total = r.total;
    this.kpis = [
      { clave: 'marcadas', etiqueta: 'Marcadas', valor: this.miles(total), detalle: 'llamadas del bot',
        tono: '', ayuda: 'Llamadas que hizo el bot en el rango' },
      { clave: 'contestadas', etiqueta: 'Contestaron', valor: this.miles(r.contestadas), detalle: `${this.pct(r.contestadas, total)} de las marcadas`,
        tono: 'text-[#92400e] dark:text-amber-300', ayuda: 'Contestó una persona (sin contar buzones)' },
      { clave: 'identidad', etiqueta: 'Titular confirmado', valor: this.miles(r.identidad), detalle: `${this.pct(r.identidad, r.contestadas)} de las contestadas`,
        tono: 'text-[#1d4ed8] dark:text-blue-300', ayuda: 'Presionó 1 en el saludo' },
      { clave: 'asesor', etiqueta: 'Pidieron asesor', valor: this.miles(r.asesor), detalle: `${this.pct(r.asesor, r.identidad)} de los titulares`,
        tono: 'text-[#6d28d9] dark:text-violet-300', ayuda: 'Pidió que un asesor lo llame: quedan en Solicitudes de asesor' },
      { clave: 'duracion', etiqueta: 'Duración promedio', valor: r.duracionProm != null ? this.duracion(r.duracionProm) : '—',
        detalle: 'de las contestadas', tono: '', ayuda: 'Promedio de las llamadas contestadas' },
    ];

    const pasos = [
      { clave: 'marcadas', etiqueta: 'Marcadas', n: total, barra: 'bg-[#94a3b8] dark:bg-slate-500', ayuda: 'Llamadas del bot' },
      { clave: 'contestadas', etiqueta: 'Contestaron', n: r.contestadas, barra: 'bg-[#d97706] dark:bg-amber-400', ayuda: 'Contestó una persona' },
      { clave: 'identidad', etiqueta: 'Titular', n: r.identidad, barra: 'bg-[#2563eb] dark:bg-blue-400', ayuda: 'Confirmó ser el titular' },
      { clave: 'menu', etiqueta: 'Usó el menú', n: r.usaronMenu, barra: 'bg-[#15803d] dark:bg-emerald-400', ayuda: 'Marcó al menos una opción' },
      { clave: 'asesor', etiqueta: 'Pidió asesor', n: r.asesor, barra: 'bg-[#7c3aed] dark:bg-violet-400', ayuda: 'Pidió que un asesor lo llame' },
    ];
    this.embudo = pasos.map((p, i) => ({
      ...p,
      ancho: total ? Math.max(p.n ? 1.5 : 0, (p.n * 100) / total) : 0,
      paso: i === 0 ? '' : `${this.pct(p.n, pasos[i - 1].n)} del paso anterior`,
    }));

    const estados = Object.keys(r.porEstado || {}).sort((a, b) => {
      const ia = ORDEN_ESTADO.indexOf(a), ib = ORDEN_ESTADO.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    this.reparto = estados.map((e) => {
      const n = r.porEstado[e];
      return { clave: e, etiqueta: this.etiquetaResultado(e), n, ancho: total ? (n * 100) / total : 0,
               pct: this.pct(n, total), barra: this.tonoEstado(e) };
    });

    const grupos: FeriadoConsultasSubcartera[] = r.porSubcartera ?? [{
      idSubcartera: null, subcartera: null, total: r.total, deuda: r.deuda, fecha: r.fecha, canales: r.canales,
      asesor: r.asesor, descuento: r.descuento, carta: r.carta, menu: null }];
    this.graficosConsultas = grupos.map((g) => {
      const opciones = g.menu
        ? g.menu.map((m) => ({ m, o: OPCIONES.find((x) => x.clave === m.codigo) })).filter((x) => !!x.o)
            .map(({ m, o }) => ({ ...o!, etiqueta: m.etiqueta }))
        : OPCIONES.map((o) => ({ ...o }));
      const valores = opciones.map((o) => ({ o, n: Number((g as any)[o.campo]) || 0 }));
      const total = valores.reduce((a, v) => a + v.n, 0);
      let acumulado = 0;
      const segmentos = valores.map(({ o, n }) => {
        const s: Segmento = { clave: o.clave, etiqueta: o.etiqueta, n, pct: this.pct(n, total),
          muestra: o.muestra, trazo: o.trazo, dash: `${n} ${Math.max(0, total - n)}`, offset: -acumulado };
        acumulado += n;
        return s;
      });
      const repetido = grupos.filter((x) => x.subcartera === g.subcartera).length > 1;
      const origen = g.proveedor || g.cartera;
      const nombre = repetido && origen ? `${origen} · ${g.subcartera ?? ''}` : (g.subcartera ?? '');
      return { idSubcartera: g.idSubcartera, nombre, total, segmentos };
    });
    if (this.filtroSubcartera != null && this.graficosConsultas.some((g) => g.idSubcartera === this.filtroSubcartera)) {
      this.subcarteraGrafico = this.filtroSubcartera;
    } else if (!this.graficosConsultas.some((g) => g.idSubcartera === this.subcarteraGrafico)) {
      this.subcarteraGrafico = this.graficosConsultas[0]?.idSubcartera ?? null;
    }

    const porHora = new Map((r.porHora || []).map((h) => [h.hora, h]));
    const horasConDatos = [...porHora.keys()];
    this.horas = [];
    if (horasConDatos.length) {
      const desde = Math.min(...horasConDatos), hasta = Math.max(...horasConDatos);
      const max = Math.max(...(r.porHora || []).map((h) => h.marcadas), 1);
      for (let h = desde; h <= hasta; h++) {
        const d = porHora.get(h);
        const marcadas = d?.marcadas ?? 0, contestadas = d?.contestadas ?? 0;
        this.horas.push({ hora: h, etiqueta: `${String(h).padStart(2, '0')}h`, marcadas, contestadas,
                          alto: (marcadas * 100) / max, altoContestadas: (contestadas * 100) / max });
      }
    }
  }

  miles(n: number | null | undefined): string {
    return (n ?? 0).toLocaleString('es-PE');
  }

  duracion(s: number): string {
    const t = Math.max(0, Math.round(s));
    return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${t % 60} s`;
  }

  pct(n: number, total: number): string {
    return total ? `${Math.round((n * 100) / total)}%` : '—';
  }

  get totalReporte(): FeriadoReporteFila | null {
    if (!this.reporte.length) return null;
    const suma = (k: keyof FeriadoReporteFila) => this.reporte.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    return {
      fecha: '', nombreFeriado: 'Total', cartera: '', subcartera: '',
      marcadas: suma('marcadas'), contestadas: suma('contestadas'), identidadConfirmada: suma('identidadConfirmada'),
      opcionDeuda: suma('opcionDeuda'), opcionFecha: suma('opcionFecha'), opcionCanales: suma('opcionCanales'),
      opcionAsesor: suma('opcionAsesor'), opcionDescuento: suma('opcionDescuento'), opcionCarta: suma('opcionCarta'),
      solicitudesAsesor: suma('solicitudesAsesor'), duracionPromedioSeg: null,
    };
  }

  etiquetaResultado(r: string | null): string {
    const m: Record<string, string> = {
      COMPLETADA: 'Escuchó el menú', SIN_IDENTIDAD: 'No era el titular', SIN_RESPUESTA: 'No marcó opción',
      COLGO_CLIENTE: 'Colgó', BUZON: 'Contestadora', NO_CONTESTA: 'No contesta', OCUPADO: 'Ocupado',
      ERROR: 'Error', NUMERO_INVALIDO: 'Número inválido', SIN_CLIENTE: 'Sin datos del cliente',
    };
    return r ? (m[r] ?? r) : '—';
  }
}
