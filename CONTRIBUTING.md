# Contribuir a CLDESH

Gracias por mejorar CLDESH. Este repositorio es un **perfil de DSH** (no el
host): la raíz del repo es la carpeta del perfil, que se clona en
`%USERPROFILE%\.dsh\profiles\web`.

## Antes de empezar

- Windows 10/11 x64, PowerShell 5.1+, Node.js 24.22.3 o superior (o 26.13.1+), pnpm e Internet
  la primera vez (`pnpm install` baja el host fijado en `pnpm-lock.yaml`).
- Instalación: `powershell -ExecutionPolicy Bypass -File .\INSTALAR.ps1`
  (ver el README para las opciones `-SinOffice`/`-SinCline`/`-SinAccesoDirecto`).

## Verificación obligatoria

Antes de dar un cambio por terminado, comprobá que sigue funcionando lo que
tocaste **y** lo que consume esos datos. Evidencia mínima por cambio:

```powershell
pnpm agents:verify   # parches, composición del perfil y preset
pnpm agents:test     # pruebas de los paquetes incluidos
pnpm agents:doctor   # diagnóstico rápido de rutas y binarios
```

- Para un bug: primero reproducilo y agregá una regresión que falle sin el arreglo.
- Probá el caso normal, los bordes y el error (no solo el camino feliz).
- Si cambia la interfaz (`lib/client.js` y afines), recorré el flujo en el
  navegador con un entorno aislado (home temporal, nunca el real).

## Reglas del repo

- **Nunca** subas credenciales, sesiones, `settings.yaml`, `.credentials.yaml`,
  `auth.json`, informes de `reportes/`, capturas con cuentas ni archivos de
  `scratch/`. El `.gitignore` ya bloquea lo obvio; si dudas, revisá
  `git status` antes del commit.
- Si instalaste en-sitio, el Paso 4 de `INSTALAR.ps1` ya reemplazó los
  placeholders `{{USERPROFILE}}` por tu ruta: antes de commitear, revisá
  `git diff` (sobre todo `cordis.patch.yml`) y revertí cualquier ruta o dato
  de tu máquina.
- Las pruebas usan un `DSH_HOME` temporal. Nunca dos instancias de DSH con el
  mismo home (`%USERPROFILE%\.dsh`): el almacenamiento se pisa.
- No leas ni modifiques `storages`, `sessions`, `settings.yaml` ni
  `.credentials.yaml` reales desde pruebas.
- `cordis.patch.yml`: el bloque del preset lo genera
  `scripts/build-preset-0.2.mjs`; no lo edites a mano (cambiá el preset y regenerá).
- Después de cambiar `.dsh-local/dsh-api-agents/persona-suffix.md`, sincronizá
  el bloque `persona` del preset con el mismo texto.
- Los paquetes nuevos van a `dependencies` y a `dsh.profile.bundles` en
  `package.json`, seguidos de `pnpm install` para fijar el lockfile.
- Español también en notas, `description` y documentación visible.

## Estilo

Cambios mínimos y en el estilo del código vecino. Nada de refactors, features
ni comentarios que no se pidieron. Decí explícitamente qué se probó en tests
y qué se probó en vivo; «funciona en DSH» exige evidencia, no solo verde unitario.
