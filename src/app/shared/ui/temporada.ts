/** Temporada que viste el login y a Cashi del menú lateral. */
export type Temporada = 'normal' | 'navidad' | 'anio';

/** Lima va siempre en UTC−5 (sin horario de verano): las fechas no dependen del reloj de cada PC. */
const LIMA_MS = -5 * 3600 * 1000;

function enLima(ahora: Date): Date {
  return new Date(ahora.getTime() + LIMA_MS);
}

/** Navidad: 1 dic 12:00 al 25 dic. Año Nuevo: 26 dic al 1 ene. El resto del año, normal. Hora de Lima. */
export function temporadaActual(ahora = new Date()): Temporada {
  const lima = enLima(ahora), mes = lima.getUTCMonth(), dia = lima.getUTCDate();
  if (mes === 11 && ((dia === 1 && lima.getUTCHours() >= 12) || (dia > 1 && dia <= 25))) return 'navidad';
  if ((mes === 11 && dia >= 26) || (mes === 0 && dia === 1)) return 'anio';
  return 'normal';
}

/** El año que se celebra: el siguiente hasta el 31 de diciembre; el actual desde el 1 de enero (hora de Lima). */
export function anioNuevo(ahora = new Date()): number {
  const lima = enLima(ahora);
  return lima.getUTCMonth() === 0 ? lima.getUTCFullYear() : lima.getUTCFullYear() + 1;
}

/** Medianoche del 1 de enero de ese año en Lima. */
export function inicioDeAnio(anio: number): number {
  return Date.UTC(anio, 0, 1) - LIMA_MS;
}
