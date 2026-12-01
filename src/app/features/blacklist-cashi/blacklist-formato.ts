import { Bloqueo, TipoBloqueo } from './blacklist-cashi.service';

/** REQ-043: formatos compartidos por la pantalla Blacklist y sus diálogos. */

/** 'AAAA-MM-DD' → 'dd/mm/aaaa' sin pasar por Date (así no se corre un día por la zona horaria). */
export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '';
  const [a, m, d] = iso.substring(0, 10).split('-');
  return d && m && a ? `${d}/${m}/${a}` : iso;
}

/** 'AAAA-MM-DDTHH:mm:ss' → 'dd/mm/aaaa HH:mm'. */
export function fechaHora(iso: string | null | undefined): string {
  if (!iso) return '';
  const hora = iso.length >= 16 ? iso.substring(11, 16) : '';
  return `${fechaCorta(iso)}${hora ? ' ' + hora : ''}`;
}

/** Hoy en Lima como 'AAAA-MM-DD'. */
export function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function sumarDias(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function finDeMes(): string {
  const d = new Date();
  const fin = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  // El último día del mes de hoy ya no es «posterior a hoy»: pasa al del mes siguiente.
  const usar = fin.getDate() === d.getDate() ? new Date(d.getFullYear(), d.getMonth() + 2, 0) : fin;
  return `${usar.getFullYear()}-${String(usar.getMonth() + 1).padStart(2, '0')}-${String(usar.getDate()).padStart(2, '0')}`;
}

export function diasHasta(iso: string | null): number | null {
  if (!iso) return null;
  const [a, m, d] = iso.substring(0, 10).split('-').map(Number);
  const fin = new Date(a, m - 1, d);
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.round((fin.getTime() - hoy.getTime()) / 86400000);
}

export function iniciales(nombre: string | null | undefined): string {
  if (!nombre) return '—';
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 2 ? partes[2][0] : partes[1]?.[0] ?? '')).toUpperCase();
}

/** 987654321 → 987 654 321 */
export function telefono(v: string | null | undefined): string {
  if (!v) return '';
  return /^\d{9}$/.test(v) ? `${v.slice(0, 3)} ${v.slice(3, 6)} ${v.slice(6)}` : v;
}

const SUBTIPOS: Record<string, string> = {
  telefono_principal: 'Principal',
  telefono_secundario: 'Secundario',
  telefono_trabajo: 'Trabajo',
  telefono_referencia_1: 'Referencia',
  telefono_referencia_2: 'Referencia',
  telefono_extra: 'Agregado',
  whatsapp_agendamiento: 'WhatsApp',
  email: 'Correo',
  email_principal: 'Correo',
  no_registrado: 'No está en su ficha',
};

export function subtipo(s: string | null | undefined): string {
  return s ? (SUBTIPOS[s] ?? s.replace(/_/g, ' ')) : '';
}

const CONTACTABILIDAD: Record<string, string> = {
  NUEVO: 'Nuevo',
  NO_CONTACTADO: 'No contactado',
  CONTACTADO: 'Contactado',
  CONTACTO_TITULAR: 'Contacto titular',
  CONTACTO_TERCERO: 'Contacto tercero',
  INVALIDO: 'Inválido',
  INVALIDO_CONFIRMADO: 'Reconfirmado',
};

export function contactabilidad(s: string | null | undefined): string {
  return s ? (CONTACTABILIDAD[s] ?? s) : '';
}

export function tipoTexto(t: TipoBloqueo | string): string {
  return t === 'CLIENTE' ? 'Cliente' : t === 'TELEFONO' ? 'Teléfono' : t === 'CORREO' ? 'Correo' : t;
}

export function contactoTexto(b: Bloqueo): string {
  return b.tipo === 'TELEFONO' ? telefono(b.contacto) : (b.contacto ?? '');
}

export function plural(n: number | null | undefined, uno: string, varios: string): string {
  const v = n ?? 0;
  return `${v} ${v === 1 ? uno : varios}`;
}

/** Línea corta del estado: «Hasta nuevo aviso», «Vence en 12 días», «Venció el …», «Levantado el …». */
export function estadoDetalle(b: Bloqueo): string {
  switch (b.estado) {
    case 'VIGENTE': {
      if (!b.fechaFin) return 'Hasta nuevo aviso';
      const d = diasHasta(b.fechaFin) ?? 0;
      return d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Vence en ${d} días`;
    }
    case 'VENCIDO':
      return `Venció el ${fechaCorta(b.fechaFin)}`;
    case 'LEVANTADO':
      return `Levantado el ${fechaCorta(b.fechaCierre)}`;
    case 'CERRADO':
      return `Cerrado el ${fechaCorta(b.fechaCierre)}`;
  }
}

export function estadoTexto(e: string): string {
  return e === 'VIGENTE' ? 'Vigente' : e === 'VENCIDO' ? 'Vencido' : e === 'LEVANTADO' ? 'Levantado' : e === 'CERRADO' ? 'Cerrado' : e;
}

export function errorTexto(err: any, defecto: string): string {
  const m = err?.error?.message ?? err?.error?.error ?? (typeof err?.error === 'string' ? err.error : null);
  return m && typeof m === 'string' && !m.startsWith('An unexpected error') ? m : defecto;
}

/** Largo máximo del motivo; el back valida lo mismo. */
export const MOTIVO_MAX = 60;

export function chipTipo(t: string): string {
  const base = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ';
  return base + (t === 'CLIENTE'
    ? 'bg-rose-50 text-rose-700 ring-rose-100 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900'
    : t === 'TELEFONO'
      ? 'bg-amber-50 text-amber-800 ring-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900'
      : 'bg-sky-50 text-sky-700 ring-sky-100 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-900');
}

export function iconoTipo(t: string): string {
  return t === 'CLIENTE' ? 'user-x' : t === 'TELEFONO' ? 'phone-off' : 'mail';
}

export function puntoEstado(e: string): string {
  return e === 'VIGENTE' ? 'bg-rose-500' : e === 'VENCIDO' ? 'bg-slate-400' : 'bg-emerald-500';
}

/**
 * Mientras haya un modal abierto, la página de fondo no se desplaza: solo el modal.
 * Lleva la cuenta por si se abre uno sobre otro.
 */
let modalesAbiertos = 0;

export function bloquearScrollFondo(): void {
  if (modalesAbiertos++ === 0) {
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }
}

export function liberarScrollFondo(): void {
  if (modalesAbiertos > 0 && --modalesAbiertos === 0) {
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
  }
}
