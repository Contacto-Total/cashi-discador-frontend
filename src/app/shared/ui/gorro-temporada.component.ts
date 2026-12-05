import { ChangeDetectionStrategy, Component, Input, ViewEncapsulation } from '@angular/core';
import { Temporada } from './temporada';

let siguiente = 0;

/**
 * Gorro de Cashi según la temporada: gorro navideño o sombrero de copa de Año Nuevo.
 * Va dentro de `.mascot-body` y se mide en px del dibujo, así que escala con la mascota.
 * `animado` mece el pompón o el sombrero (login); sin él queda quieto (menú lateral).
 */
@Component({
  selector: 'app-gorro-temporada',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styles: [`
    app-gorro-temporada { display: contents; }
    .nv-gorro { position: absolute; left: -14px; top: -54px; width: 140px; height: 88px; z-index: 6; overflow: visible; pointer-events: none; }
    .nv-gorro .piel { filter: drop-shadow(0 2px 2px rgb(15 23 42 / .18)); }
    .nv-gorro.nv-animado .pompon { transform-box: fill-box; transform-origin: 30% -30%; animation: nvPompon 3.2s ease-in-out infinite; }
    .nv-gorro-fiesta { position: absolute; left: -14px; top: -64px; width: 140px; height: 98px; z-index: 6; overflow: visible; pointer-events: none; transform-origin: 46% 84%; }
    .nv-gorro-fiesta.nv-animado { animation: nvFiesta 3.2s ease-in-out infinite; }
    @keyframes nvPompon { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }
    @keyframes nvFiesta { 0%, 100% { transform: rotate(-1.5deg); } 50% { transform: rotate(1.5deg); } }
    @media (prefers-reduced-motion: reduce) { .nv-gorro .pompon, .nv-gorro-fiesta { animation: none !important; } }
  `],
  template: `
    @if (temporada === 'navidad') {
      <svg class="nv-gorro" [class.nv-animado]="animado" viewBox="-14 -62 140 88" aria-hidden="true">
        <defs>
          <linearGradient [attr.id]="id + 'rojo'" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0485d"/><stop offset=".55" stop-color="#d4213a"/><stop offset="1" stop-color="#9e1428"/></linearGradient>
          <linearGradient [attr.id]="id + 'cola'" gradientUnits="userSpaceOnUse" x1="72" y1="-54" x2="104" y2="-20"><stop offset="0" stop-color="#d6243c"/><stop offset="1" stop-color="#8f1124"/></linearGradient>
          <linearGradient [attr.id]="id + 'piel'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#eef3f6"/><stop offset="1" stop-color="#dbe4ea"/></linearGradient>
          <radialGradient [attr.id]="id + 'pompon'" cx=".38" cy=".35" r=".7"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#eef3f6"/><stop offset="1" stop-color="#cfd9e1"/></radialGradient>
        </defs>
        <path d="M8 2 C10 -20 24 -42 48 -52 C62 -58 80 -57 91 -47 C99 -40 104 -30 106 -20 C100 -24 94 -29 86 -31 C89 -21 92 -10 93 2 Z" [attr.fill]="url('rojo')"/>
        <path d="M70 -56 C80 -57 87 -53 91 -47 C99 -40 104 -30 106 -20 C100 -24 94 -29 86 -31 C83 -40 78 -49 70 -56 Z" [attr.fill]="url('cola')"/>
        <path d="M18 -24 C24 -36 34 -44 46 -48" fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="3" stroke-linecap="round"/>
        <path class="piel" d="M2 6 C2 -2 6 -5 12 -5 C16 -7 22 -7 26 -5.5 C31 -7.5 38 -7.5 43 -5.5 C48 -7.5 55 -7.5 60 -5.5 C65 -7.5 72 -7.5 77 -5.5 C82 -7 87 -6.5 89 -5 C95 -5 98 -1 98 6 C98 13 95 17 89 17.5 C84 19 79 19 75 17.5 C70 19.5 63 19.5 58 17.5 C53 19.5 46 19.5 41 17.5 C36 19.5 29 19.5 25 17.5 C20 19 15 19 11 17.5 C5 17 2 13 2 6 Z" [attr.fill]="url('piel')" stroke="#d3dce2" stroke-width=".8"/>
        <circle class="pompon" cx="106" cy="-17" r="8" [attr.fill]="url('pompon')" stroke="#d3dce2" stroke-width=".8"/>
      </svg>
    } @else if (temporada === 'anio') {
      <svg class="nv-gorro-fiesta" [class.nv-animado]="animado" viewBox="-14 -72 140 98" aria-hidden="true">
        <defs>
          <linearGradient [attr.id]="id + 'copaQ'" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a3a44"/><stop offset=".35" stop-color="#1c1c22"/><stop offset="1" stop-color="#0a0a0d"/></linearGradient>
          <linearGradient [attr.id]="id + 'copaA'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3a44"/><stop offset="1" stop-color="#0a0a0d"/></linearGradient>
          <linearGradient [attr.id]="id + 'copaT'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".5" stop-color="#f2b92c"/><stop offset="1" stop-color="#b8780c"/></linearGradient>
        </defs>
        <g transform="rotate(-3 50 10)">
          <ellipse cx="50" cy="10" rx="58" ry="11" [attr.fill]="url('copaA')"/>
          <path d="M-8 10 A58 11 0 0 0 108 10" fill="none" stroke="#e0a83a" stroke-width="1.6"/>
          <ellipse cx="50" cy="8" rx="52" ry="7" fill="#000" fill-opacity=".22"/>
          <path d="M10 7 L8 -46 Q50 -54 92 -46 L90 7 Q50 15 10 7 Z" [attr.fill]="url('copaQ')"/>
          <path d="M14 4 L11 -42" stroke="#fff" stroke-opacity=".2" stroke-width="3.5" stroke-linecap="round"/>
          <ellipse cx="50" cy="-46" rx="42" ry="6" [attr.fill]="url('copaA')" stroke="#e0a83a" stroke-opacity=".75" stroke-width="1"/>
          <path d="M9.5 -4 Q50 4 90.5 -4 L90 7 Q50 15 10 7 Z" [attr.fill]="url('copaT')"/>
          <path d="M10 -2.2 Q50 5.8 90 -2.2" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width=".9"/>
          <path d="M80 -2.5 Q80.99 2.01 85.5 3 Q80.99 3.99 80 8.5 Q79.01 3.99 74.5 3 Q79.01 2.01 80 -2.5 Z" fill="#fff6d6"/>
          <path d="M73 -13.6 Q73.468 -11.468 75.6 -11 Q73.468 -10.532 73 -8.4 Q72.532 -10.532 70.4 -11 Q72.532 -11.468 73 -13.6 Z" fill="#fff6d6"/>
        </g>
      </svg>
    }
  `
})
export class GorroTemporadaComponent {
  @Input() temporada: Temporada = 'normal';
  @Input() animado = false;
  /** Prefijo de los degradados: cada gorro en pantalla tiene los suyos. */
  readonly id = `gorro${siguiente++}-`;

  url(nombre: string): string {
    return `url(#${this.id}${nombre})`;
  }
}
