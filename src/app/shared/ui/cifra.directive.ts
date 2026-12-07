import { Directive, ElementRef, Input, NgZone, OnDestroy, inject } from '@angular/core';

/**
 * Cifra que llega rodando hasta su valor.
 *
 * Es para los indicadores de una pantalla que se refresca sola: cuando el número
 * salta de 13 a 14 sin más, el que está mirando otra parte de la pantalla no se
 * entera de que algo avanzó. Rodando, el movimiento lo delata.
 *
 * La primera vez NO rueda: al abrir la pantalla todos los indicadores subiendo
 * desde cero a la vez es un espectáculo, no información. Rueda a partir del
 * segundo valor, que es cuando el cambio significa algo.
 *
 * Cuenta FUERA DE LA ZONA DE ANGULAR y escribe directo en el nodo de texto. En la
 * zona, cada cuadro de cada cifra dispara una detección de cambios de toda la
 * aplicación: con veinte cifras a 60 cuadros por segundo son mil doscientas
 * pasadas por segundo para animar unos números. Aquí no se dispara ninguna.
 *
 * Quien la use le da un elemento vacío, porque el contenido lo pone esto:
 *   <span [appCifra]="c.padronActivo"></span>
 */
@Directive({
  selector: '[appCifra]',
  standalone: true
})
export class CifraDirective implements OnDestroy {

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zona = inject(NgZone);

  /** Lo que dura el recorrido, en milisegundos. */
  @Input() duracionCifra = 650;

  private desde = 0;
  private hacia = 0;
  private actual = 0;
  private cuadro = 0;
  private arranque = 0;
  private yaPinto = false;

  @Input({ required: true })
  set appCifra(valor: number | null | undefined) {
    const meta = Math.round(Number(valor ?? 0));
    const destino = Number.isFinite(meta) ? meta : 0;
    if (this.yaPinto && destino === this.hacia) return;

    this.hacia = destino;

    // Sin animación la primera vez, y tampoco para quien pidió que la pantalla no
    // se mueva: se escribe el valor y listo.
    if (!this.yaPinto || this.quieto()) {
      this.yaPinto = true;
      this.actual = destino;
      cancelAnimationFrame(this.cuadro);
      this.escribir(destino);
      return;
    }

    // Arranca desde donde se quedó, no desde el valor anterior: si llega otro
    // refresco a mitad del recorrido, la cifra sigue desde donde está.
    this.desde = this.actual;
    this.arranque = 0;
    cancelAnimationFrame(this.cuadro);
    this.zona.runOutsideAngular(() => {
      this.cuadro = requestAnimationFrame(this.paso);
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.cuadro);
  }

  private readonly paso = (ahora: number): void => {
    if (!this.arranque) this.arranque = ahora;
    const t = Math.min(1, (ahora - this.arranque) / Math.max(1, this.duracionCifra));
    // Sale rápido y frena al llegar, como el resto de las transiciones del sistema.
    const suave = 1 - Math.pow(1 - t, 3);
    this.actual = this.desde + (this.hacia - this.desde) * suave;
    this.escribir(Math.round(this.actual));
    if (t < 1) {
      this.cuadro = requestAnimationFrame(this.paso);
      return;
    }
    this.actual = this.hacia;
    this.escribir(this.hacia);
  };

  private escribir(n: number): void {
    this.el.textContent = String(n);
  }

  private quieto(): boolean {
    return typeof matchMedia === 'function'
      && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}
