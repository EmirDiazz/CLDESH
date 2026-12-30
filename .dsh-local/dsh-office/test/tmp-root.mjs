// Carpeta de trabajo para las pruebas con motores reales (`scripts/verify-office.mjs`): dentro de la raíz
// temporal del paquete, porque en este equipo las CLI de Craft reciben «Acceso denegado» al crear archivos
// dentro de %TEMP% (ver lib/tmp.js).
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { FALLBACK_ROOT } from '../lib/tmp.js';

/** Crea una carpeta nueva `<prefix>XXXXXX` y devuelve su ruta real. */
export function officeTmpDir(prefix) {
  mkdirSync(FALLBACK_ROOT, { recursive: true });
  return realpathSync(mkdtempSync(path.join(FALLBACK_ROOT, prefix)));
}
