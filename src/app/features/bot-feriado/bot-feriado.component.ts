import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { CLASES } from '../bot-voz/bot-voz.component';
import { ToastService } from '../../shared/services/toast.service';
import {
  BotFeriadoService, FeriadoArmado, FeriadoCola, FeriadoColaRequest, FeriadoContacto,
  FeriadoDia, FeriadoInteraccion, FeriadoReporteFila, FeriadoSolicitud,
} from './bot-feriado.service';

type Vista = 'colas' | 'calendario' | 'solicitudes' | 'reporte';

interface CampoAgregado {
  codigo: string;
  etiqueta: string;
  valores: { valor: string; etiqueta?: string; n: number }[];
}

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
  guardandoCola = false;
  errorCola = '';
  feriadosProximos: FeriadoDia[] = [];
  proveedores: any[] = [];
  carteras: any[] = [];
  subcarteras: any[] = [];
  form: { nombre: string; fecha: string; idInquilino: number | null; idCartera: number | null;
          idSubcartera: number | null; intentosMaximos: number | null } = this.formVacio();
  campos: any[] = [];
  cargandoCampos = false;
  agregados: CampoAgregado[] = [];
  marcados: Record<string, Set<string>> = {};
  campoAAgregar = '';
  cargandoValores = false;
  conteo: FeriadoArmado | null = null;
  contando = false;

  colaDetalle: FeriadoCola | null = null;
  contactos: FeriadoContacto[] = [];
  cargandoContactos = false;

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

  solicitudes: FeriadoSolicitud[] = [];
  estadoSolicitudes: 'PENDIENTE' | 'ATENDIDA' | '' = 'PENDIENTE';

  reporte: FeriadoReporteFila[] = [];
  desde = hoyIso(-30);
  hasta = hoyIso(30);
  cargandoReporte = false;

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

  esHoy(c: FeriadoCola): boolean {
    return c.fecha === hoyIso();
  }

  esPasada(c: FeriadoCola): boolean {
    return c.fecha < hoyIso();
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
        this.toast.success(this.esHoy(c) ? 'Cola iniciada' : `Cola lista: llamará el ${c.fecha} dentro del horario del feriado`);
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
      next: (r) => { this.toast.success(`Se añadieron ${r.entran} clientes nuevos`); this.cargarColas(); },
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
    if (!k.uuidUltimaLlamada) return;
    this.soltarAudio();
    this.llamada = null;
    this.cargandoLlamada = true;
    this.svc.getInteraccion(k.uuidUltimaLlamada).subscribe({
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
    return { nombre: '', fecha: '', idInquilino: null, idCartera: null, idSubcartera: null, intentosMaximos: null };
  }

  abrirNuevaCola(): void {
    this.form = this.formVacio();
    this.carteras = [];
    this.subcarteras = [];
    this.olvidarFiltros();
    this.errorCola = '';
    this.modalCola = true;
    this.svc.getDias(true).subscribe({
      next: (d) => {
        this.feriadosProximos = (d || []).filter((x) => x.activo);
        if (this.feriadosProximos.length) this.alElegirFeriado(this.feriadosProximos[0].fecha);
      },
      error: (e) => this.error(e, 'No se pudieron cargar los feriados'),
    });
    if (!this.proveedores.length) {
      this.svc.getProveedores().subscribe({
        next: (p) => (this.proveedores = p || []),
        error: () => this.toast.error('No se pudieron cargar los proveedores'),
      });
    }
  }

  cerrarModalCola(): void {
    if (this.guardandoCola) return;
    this.modalCola = false;
  }

  alElegirFeriado(fecha: string): void {
    this.form.fecha = fecha;
    const dia = this.feriadosProximos.find((d) => d.fecha === fecha);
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
    this.svc.previewCola(req).subscribe({
      next: (r) => { this.conteo = r; this.contando = false; },
      error: (e) => { this.contando = false; this.conteo = null; this.errorCola = e?.error?.error || ''; },
    });
  }

  crearCola(): void {
    const req = this.peticion();
    if (!req) { this.errorCola = 'Elige el feriado y la subcartera.'; return; }
    this.guardandoCola = true;
    this.errorCola = '';
    this.svc.crearCola(req).subscribe({
      next: (r) => {
        this.guardandoCola = false;
        this.modalCola = false;
        this.toast.success(`Cola creada con ${r.entran} clientes. Queda en pausa hasta que la inicies.`);
        this.cargarColas();
      },
      error: (e) => {
        this.guardandoCola = false;
        this.errorCola = e?.error?.error || 'No se pudo crear la cola';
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

  cargarReporte(): void {
    if (!this.desde || !this.hasta) return;
    this.cargandoReporte = true;
    this.svc.getReporte(this.desde, this.hasta).subscribe({
      next: (r) => { this.reporte = r || []; this.cargandoReporte = false; },
      error: (e) => { this.cargandoReporte = false; this.error(e, 'No se pudo cargar el reporte'); },
    });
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
      opcionAsesor: suma('opcionAsesor'), solicitudesAsesor: suma('solicitudesAsesor'), duracionPromedioSeg: null,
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
