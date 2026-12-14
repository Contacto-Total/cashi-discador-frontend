import * as XLSX from 'xlsx';

/** Columnas del Excel de Nueva campaña que sirven para ubicar a los clientes. */
export interface ExcelClientes {
  nombre: string;
  columnaDni: string[];
  columnaCj: string[];
  /** Filas escondidas (por un filtro de Excel o a mano): no se toman. */
  ocultasDni: number;
  ocultasCj: number;
}

/** El Excel diario de Financiera Oh trae el DNI como IDENTITY_CODE. */
const NOMBRES_DNI = ['DNI', 'IDENTITYCODE', 'DOCUMENTO', 'NRODOCUMENTO', 'NUMDOCUMENTO', 'NUMERODOCUMENTO'];
const NOMBRES_CJ = ['CJ'];
const FILAS_CABECERA = 10;

/** Lee las columnas DNI y CJ. Solo toma hojas y filas visibles, para respetar lo que la persona filtró en Excel. */
export async function leerExcelClientes(archivo: File): Promise<ExcelClientes> {
  let libro: XLSX.WorkBook;
  try {
    // cellStyles: sin él la librería no informa qué filas están ocultas
    libro = XLSX.read(await archivo.arrayBuffer(), { cellStyles: true });
  } catch {
    throw new Error('No se pudo leer el archivo. Sube un Excel .xlsx o .xls.');
  }
  const hojas = libro.SheetNames
    .filter((_, i) => !libro.Workbook?.Sheets?.[i]?.Hidden)
    .map(nombre => libro.Sheets[nombre]);
  const dni = leerColumna(hojas, NOMBRES_DNI);
  const cj = leerColumna(hojas, NOMBRES_CJ);
  if (!dni.valores.length && !cj.valores.length) {
    throw new Error(dni.ocultas + cj.ocultas > 0
      ? 'Todas las filas del Excel están ocultas por un filtro.'
      : 'El Excel no tiene clientes. Debe traer la columna DNI (Financiera Oh) o CJ (Interbank).');
  }
  return {
    nombre: archivo.name,
    columnaDni: dni.valores,
    columnaCj: cj.valores,
    ocultasDni: dni.ocultas,
    ocultasCj: cj.ocultas
  };
}

function leerColumna(hojas: XLSX.WorkSheet[], nombres: string[]): { valores: string[]; ocultas: number } {
  for (const hoja of hojas) {
    if (!hoja?.['!ref']) continue;
    const rango = XLSX.utils.decode_range(hoja['!ref']);
    const cabecera = buscarCabecera(hoja, rango, nombres);
    if (!cabecera) continue;
    const valores = new Set<string>();
    let ocultas = 0;
    for (let r = cabecera.r + 1; r <= rango.e.r; r++) {
      const valor = texto(hoja[XLSX.utils.encode_cell({ r, c: cabecera.c })]);
      if (!valor) continue;
      if (hoja['!rows']?.[r]?.hidden) ocultas++;
      else valores.add(valor);
    }
    return { valores: [...valores], ocultas };
  }
  return { valores: [], ocultas: 0 };
}

function buscarCabecera(hoja: XLSX.WorkSheet, rango: XLSX.Range, nombres: string[]): XLSX.CellAddress | null {
  for (let r = rango.s.r; r <= Math.min(rango.e.r, rango.s.r + FILAS_CABECERA - 1); r++) {
    for (const nombre of nombres) {
      for (let c = rango.s.c; c <= rango.e.c; c++) {
        const titulo = texto(hoja[XLSX.utils.encode_cell({ r, c })])
          .normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (titulo === nombre) return { r, c };
      }
    }
  }
  return null;
}

function texto(celda: XLSX.CellObject | undefined): string {
  if (!celda || celda.t === 'e' || celda.v === undefined || celda.v === null) return '';
  return String(celda.v).trim();
}
