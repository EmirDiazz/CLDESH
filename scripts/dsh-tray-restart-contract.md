# Contrato de ciclo de vida de DSH (bandeja ↔ lanzador ↔ /restart)

Archivo del agente de bandeja (`dsh-tray-*`). Describe **solo** el contrato que la bandeja ya
implementa; la bandeja **no edita** `launch-dsh.ps1`, `dsh-cldesh-ui` ni el código de `/restart`.

## Mutex compartido

```
Local\DSHWebLauncher-8f473d9a
```

Es el mutex que **ya usa `launch-dsh.ps1`** (arranque/coordinación de la instancia) y el que
`/restart` adoptó. La bandeja lo toma **antes de cerrar** con `WaitOne(3 s)`:

- si lo consigue → revalida el objetivo y cierra;
- si está ocupado (arranque o reinicio en curso) → **no cierra nada** y avisa.

Nadie necesita cambiar su código: el punto de encuentro es el nombre del mutex.

## Evidencia de reinicio en curso

La bandeja enumera `powershell.exe`/`pwsh.exe` lanzados con `-File …restart*.ps1` y lee el script
(solo lectura). Acepta los **dos** nombres de archivo que produce `/restart`:

- `restart.ps1` (forma clásica), y
- `restart-<ms>-<hex>.ps1` (intento único: un script por intento).

Y reconoce el pid viejo en **las dos** formas del script:

- `Stop-Process -Id <pid>` literal, o
- `$oldPid = <pid>` seguido de `Stop-Process -Id $oldPid`.

Considera el reinicio **relacionado** con esta instancia si:

- el script referencia el pid del objetivo (por cualquiera de las dos formas), o
- el script sondea `127.0.0.1:<puerto>` con el puerto registrado, o
- el script parece de DSH pero no se puede leer (no se puede descartar → se falla cerrado).

Un reinicio de **otra** instancia no bloquea el cierre: solo se registra en el log. Si el script no
parece de DSH (`dsh-cldesh-ui`, `reinicio solicitado`, `restart.log`), se ignora.

Esta comprobación es **independiente del mutex**: el helper de `/restart` puede estar corriendo
antes de tomar `Local\DSHWebLauncher-8f473d9a`, así que la bandeja no se apoya solo en el mutex.

## Qué cierra la bandeja

Acción `Cerrar CLDESH…` (y `Reiniciar…`, que sigue los mismos pasos y, solo si el cierre salió bien, vuelve a
correr `launch-dsh.ps1` en el modo en que estaba):

1. Resuelve el objetivo **sin adivinar**:
   - puerto real = el registrado por el lanzador en `%LOCALAPPDATA%\dsh-web-next\dsh.log` (o `.err.log`),
     última línea `http://127.0.0.1:<puerto>/?token=…`;
   - candidatos = procesos `node.exe` cuyo argv contiene `@deepseek-ai\dsh\lib\bin.js`
     **y** `--profile` con valor exacto igual al nombre de la carpeta del perfil (`web-next` hoy, `web` tras promover; `Split-Path -Leaf` de la carpeta que contiene a `scripts`);
   - objetivo = **exactamente un** candidato que además es el dueño del socket en escucha del
     puerto registrado.
2. Se niega (cero cierre, con diagnóstico) si: no hay registro, no hay proceso, el puerto no tiene
   nadie escuchando, el puerto lo ocupa otro programa, hay más de un dueño, o no pudo inspeccionar.
3. Pide confirmación en un `MessageBox` de WinForms (`YesNo`, icono `Warning`, botón por defecto
   **No**). `No`/`Cancelar`/cerrar el diálogo = cero cierre.
4. Toma el mutex compartido y **revalida** el objetivo (pid + `CreationDate` + línea de comando)
   antes de tocar nada.
5. Cierra **solo** ese árbol: descendientes por `ParentProcessId` (hojas primero, el padre al
   final), cada pid validado por `CreationDate` para no matar un pid reciclado. Un proceso que
   declara padre pero **nació antes** que él se descarta (los huérfanos conservan el
   `ParentProcessId` original y los pid se reciclan). Nunca `taskkill`, nunca `node.exe` por
   nombre, nunca barridos globales.
6. Verifica el resultado: proceso raíz terminado, sin hijos restantes y el puerto registrado libre.
   Si no, informa los pids restantes en vez de reintentar a lo bruto.

Acción `Quitar solo este ícono`: termina únicamente el proceso de la bandeja.
No toca ningún proceso de DSH.

## Qué más hace el menú

- El encabezado dice el estado en una frase («Abierto hace 2 h»); el puerto, el pid y el diagnóstico van en la
  confirmación de cierre y en `tray.log`. Con CLDESH cerrado no se ofrecen `Reiniciar…` ni `Cerrar CLDESH…`.
- `Iniciar con Windows` crea o borra `CLDESH.lnk` en la carpeta Inicio de la persona. Abre la bandeja con
  `-Background`: corre el lanzador con `-NoWindow` y no muestra la ventana. Si ahí hay un `CLDESH.lnk` que no abre
  esta bandeja, no lo toca.
- El estado se resuelve entero (procesos y puertos) una vez; mientras viva ese pid con la misma hora de inicio,
  cada vuelta solo comprueba eso. El cierre nunca usa ese dato: vuelve a resolver y a validar el objetivo.
- El ícono es el de `<DSH_HOME>\aspecto\icono.ico` (Ajustes → Aspecto) o, sin elección, `assets\dsh.ico`.

- Mientras vive, le pone a la ventana de CLDESH (Chrome o Edge en modo aplicación) su ícono en 256 px
  (`dsh-window-icon.ps1`). Al salir, la ventana recupera el de Chrome. No cierra ni mueve ninguna ventana.

## Registro del lanzador

El puerto del objetivo sale de `%LOCALAPPDATA%\dsh-web-next\dsh.log`, que escribe `launch-dsh.ps1`.
Quien arranque la instancia del perfil `web` debería dejar ese registro (lo hace el lanzador) o la
bandeja se negará a cerrarla y explicará que el registro puede estar viejo. La bandeja **solo lee**
ese archivo y escribe su propio `tray.log` al lado.

## Códigos de `-CloseNow` (solo pruebas)

| Código | Significado |
| --- | --- |
| 0 | `DSH_TRAY_CLOSE_OK` — árbol cerrado, puerto libre |
| 3 | `DSH_TRAY_CLOSE_REFUSED` — sin objetivo validado (diagnóstico en el log) |
| 4 | `DSH_TRAY_CLOSE_CANCELLED` — la confirmación no fue afirmativa |
| 5 | `DSH_TRAY_CLOSE_BLOCKED` — reinicio relacionado en curso o mutex compartido ocupado |
| 6 | `DSH_TRAY_CLOSE_CHANGED` / `DSH_TRAY_CLOSE_FAILED` — el objetivo cambió o quedó algo vivo |
