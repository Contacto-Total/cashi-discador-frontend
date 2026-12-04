import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { MenuPermissionService } from '../services/menu-permission.service';
import { ToastService } from '../../shared/services/toast.service';

/**
 * REQ-058: subpantalla que es una acción de una opción del menú (por ejemplo «Nueva campaña» es
 * Crear de Gestión de Campañas). Se abre si el usuario tiene alguna de esas acciones, que se dan por
 * rol en Configuración Menú › Acciones. Va después de menuAccesoGuard, que decide si ve la opción.
 *
 * Uso: `data: { accion: { menu: 'CAMP_GESTION', acciones: ['CREAR'] } }`
 */
export const accionMenuGuard: CanActivateFn = (route) => {
  const menus = inject(MenuPermissionService);
  const router = inject(Router);
  const toast = inject(ToastService);
  const accion = route.data?.['accion'] as { menu: string; acciones: string[]; volver?: string } | undefined;
  if (!accion) {
    return true;
  }
  return menus.puedeAsegurado(accion.menu, accion.acciones).pipe(
    map(puede => {
      if (puede) {
        return true;
      }
      toast.warning('No tienes permiso para esa acción');
      return router.createUrlTree([accion.volver ?? menus.primeraRuta() ?? '/settings']);
    })
  );
};
