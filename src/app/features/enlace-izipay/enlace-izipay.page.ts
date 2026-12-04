import { Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EnlaceIzipayService, DatosIzipay } from './enlace-izipay.service';

@Component({
  selector: 'app-enlace-izipay',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="p-6 max-w-5xl mx-auto">
      <h1 class="text-xl font-bold text-gray-900 dark:text-white mb-1">Enlace Izipay</h1>
      <p class="text-sm text-gray-500 dark:text-gray-400 mb-4">Busca por DNI y copia la tabla para enviarla a la Financiera.</p>

      <div class="flex gap-2 mb-5">
        <input [(ngModel)]="dni" (keyup.enter)="buscar()" type="text" inputmode="numeric"
               placeholder="Ingrese DNI"
               class="flex-1 border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 bg-white dark:bg-gray-800 text-gray-900 dark:text-white" />
        <button (click)="buscar()" [disabled]="cargando()"
                class="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg font-medium">
          {{ cargando() ? 'Buscando...' : 'Buscar' }}
        </button>
      </div>

      @if (error()) {
        <div class="text-sm text-red-600 dark:text-red-400 mb-4">{{ error() }}</div>
      }

      @if (datos(); as d) {
        <div class="overflow-x-auto border border-gray-200 dark:border-gray-700 rounded-lg">
          <table class="min-w-full text-sm">
            <thead class="bg-gray-100 dark:bg-gray-800">
              <tr>
                @for (f of filas(d); track f[0]) {
                  <th class="border border-gray-300 dark:border-gray-600 px-3 py-2 text-left font-semibold text-gray-700 dark:text-gray-200 whitespace-nowrap">{{ f[0] }}</th>
                }
              </tr>
            </thead>
            <tbody>
              <tr>
                @for (f of filas(d); track f[0]) {
                  <td class="border border-gray-300 dark:border-gray-600 px-3 py-2 text-gray-900 dark:text-gray-100 whitespace-nowrap">
                    @if (f[0] === 'FACILIDAD') {
                      <select [ngModel]="facilidad()" (ngModelChange)="facilidad.set($event)"
                              class="border border-gray-300 dark:border-gray-600 rounded px-2 py-1 bg-white dark:bg-gray-800 text-gray-900 dark:text-white">
                        <option value="">Seleccione</option>
                        @for (o of facilidades; track o) {
                          <option [value]="o">{{ o }}</option>
                        }
                      </select>
                    } @else {
                      {{ f[1] }}
                    }
                  </td>
                }
              </tr>
            </tbody>
          </table>
        </div>

        <div class="flex items-center gap-3 mt-4">
          <button (click)="copiarTabla()"
                  class="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-medium">
            Copiar tabla completa
          </button>
          @if (aviso()) {
            <span class="text-sm text-green-600 dark:text-green-400">{{ aviso() }}</span>
          }
        </div>
      }
    </div>
  `
})
export class EnlaceIzipayPage {
  dni = '';
  readonly cargando = signal(false);
  readonly datos = signal<DatosIzipay | null>(null);
  readonly error = signal('');
  readonly aviso = signal('');
  readonly facilidad = signal('');
  readonly facilidades = [
    'AUTORIZACION',
    'CONVENIO',
    'LTD',
    'LTD ESPECIAL',
    'LTD PLUS',
    'LTD FERIA',
    'PAGO A CTA-AUTORIZACION',
    'PAGO A CTA-CONVENIO',
    'PAGO A CTA-LTD',
    'PAGO A CTA-LTD ESPECIAL',
    'PAGO A CTA-LTD PLUS',
    'PAGO A CTA-LTD FERIA',
    'CONVENIO CUOTA INICIAL'
  ];

  constructor(private service: EnlaceIzipayService) {}

  buscar(): void {
    const doc = this.dni.trim();
    if (!doc) return;
    this.cargando.set(true);
    this.error.set('');
    this.datos.set(null);
    this.facilidad.set('');
    this.service.buscarPorDni(doc).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); },
      error: () => { this.error.set('No se encontraron datos para ese DNI.'); this.cargando.set(false); }
    });
  }

  filas(d: DatosIzipay): [string, string][] {
    return [
      ['ESTUDIO', d.estudio],
      ['DNI', d.dni],
      ['NOMBRE COMPLETO DEL CLIENTE', d.nombreCompleto],
      ['NUM_CUENTA_PMCP', d.numCuentaPmcp],
      ['FACILIDAD', this.facilidad()],
      ['FECHA DE VENCIMIENTO', d.fechaVencimiento],
      ['IMPORTE DE PDP', d.importe],
      ['CELULAR', d.celular],
      ['mail', d.correo]
    ];
  }

  private tablaHtml(d: DatosIzipay): string {
    const cols = this.filas(d);
    const th = cols.map(c => `<th style="border:1px solid #000;padding:4px;background:#d9d9d9;font-family:Calibri,Arial,sans-serif">${c[0]}</th>`).join('');
    const td = cols.map(c => `<td style="border:1px solid #000;padding:4px;font-family:Calibri,Arial,sans-serif">${c[1] ?? ''}</td>`).join('');
    return `<table border="1" cellpadding="3" cellspacing="0" style="border-collapse:collapse"><tr>${th}</tr><tr>${td}</tr></table>`;
  }

  private tablaTexto(d: DatosIzipay): string {
    const cols = this.filas(d);
    return cols.map(c => c[0]).join('\t') + '\n' + cols.map(c => c[1] ?? '').join('\t');
  }

  async copiarTabla(): Promise<void> {
    const d = this.datos();
    if (!d) return;
    if (!this.facilidad()) {
      this.avisar('Selecciona la facilidad antes de copiar.');
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([this.tablaHtml(d)], { type: 'text/html' }),
        'text/plain': new Blob([this.tablaTexto(d)], { type: 'text/plain' })
      })]);
      this.avisar('Tabla copiada. Pegala en el correo a la Financiera.');
    } catch {
      try {
        await navigator.clipboard.writeText(this.tablaTexto(d));
        this.avisar('Tabla copiada como texto.');
      } catch {
        this.avisar('No se pudo copiar. Selecciona la tabla y usa Ctrl+C.');
      }
    }
  }

  private avisar(m: string): void {
    this.aviso.set(m);
    setTimeout(() => this.aviso.set(''), 3500);
  }
}
