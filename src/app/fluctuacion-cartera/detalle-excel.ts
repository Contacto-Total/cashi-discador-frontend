import { Workbook } from 'exceljs';

/** Una fila del Excel del detalle, con los textos tal como se ven en la tabla. */
export interface FilaExcelDetalle {
  documento: string;
  cj: string;
  producto: string;
  capital: number;
  asignacion: string;
  score: number | null;
  prioridad: number | null;
  /** AAAA-MM-DD */
  fechaCastigo: string | null;
  mejorEstado: string;
  ultimaGestion: string;
  tipificacionNivel1: string;
  tipificacionNivel2: string;
}

const VERDE = 'FF047857';
const VERDE_OSCURO = 'FF065F46';

/** REQ-2026-0036: las 10 columnas del detalle y, al final, los niveles 1 y 2 de la mejor gestión. */
export function libroDetalle(filas: FilaExcelDetalle[]): Workbook {
  const libro = new Workbook();
  const hoja = libro.addWorksheet('Detalle de la cartera');
  hoja.columns = [
    { header: 'DNI', key: 'documento', width: 13, style: { numFmt: '@' } },
    { header: 'CJ', key: 'cj', width: 13, style: { numFmt: '@' } },
    { header: 'Producto', key: 'producto', width: 20 },
    { header: 'Capital S/', key: 'capital', width: 14, style: { numFmt: '#,##0.00' } },
    { header: 'Asignación', key: 'asignacion', width: 17 },
    { header: 'Score', key: 'score', width: 9 },
    { header: 'Prioridad', key: 'prioridad', width: 11 },
    { header: 'Fecha castigo', key: 'fechaCastigo', width: 15, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Mejor estado', key: 'mejorEstado', width: 14 },
    { header: 'Última gestión', key: 'ultimaGestion', width: 50 },
    { header: 'Tipificación nivel 1', key: 'tipificacionNivel1', width: 24 },
    { header: 'Tipificación nivel 2', key: 'tipificacionNivel2', width: 50 }
  ];
  filas.forEach(f => hoja.addRow({ ...f, fechaCastigo: fechaExcel(f.fechaCastigo) }));
  hoja.getRow(1).eachCell((celda, n) => {
    celda.numFmt = 'General';
    celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: n > 10 ? VERDE_OSCURO : VERDE } };
  });
  hoja.views = [{ state: 'frozen', ySplit: 1 }];
  return libro;
}

/** En UTC, que es como exceljs escribe las fechas: en hora local podría correrse un día. */
function fechaExcel(iso: string | null): Date | null {
  if (!iso) return null;
  const [a, m, d] = iso.substring(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}
