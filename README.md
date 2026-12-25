# CLDESH

Perfil multiagente en español construido **sobre DeepSeek Harness (DSH)**:
interfaz traducida y extendida, selector de modelos, gestión de
proveedores/cuentas, orquestación de subagentes (nativos por suscripción,
vía API y agentes externos por ACP), navegador interno aislado por chat,
Office en vivo (Word, Excel, PowerPoint), Google Drive de escritorio,
reglas de permisos, checkpoints, widgets y sesiones entre chats.

> **Aviso de afiliación.** CLDESH es un proyecto comunitario e independiente
> sobre DSH, **sin afiliación ni respaldo de DeepSeek, Anthropic, OpenAI,
> Google ni ningún otro proveedor citado**. Todas las marcas, nombres de
> producto y logos pertenecen a sus respectivos dueños y se mencionan solo
> de modo nominativo/funcional, para identificar servicios compatibles que
> cada persona conecta con **su propia cuenta o su propia clave API**.
> Ninguna referencia debe leerse como presentación como producto oficial.

El host DSH (`@deepseek-ai/dsh`, MIT © DeepSeek) se instala **dentro del
perfil** con `pnpm-lock.yaml` (`nodeLinker: hoisted`): no hace falta ni se
toca un DSH global. Licencia del código propio: MIT (ver [`LICENSE`](LICENSE));
licencias de terceros en [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

## Qué incluye

- Interfaz CLDESH en español: paleta `Ctrl+P`, barra de estado en vivo,
  estilos de salida, `/cost` `/usage` `/prices`, modo seguro ante plugins rotos.
- Selector de modelos v3, proveedores OAuth/API, rotación de claves y
  fallback explícito con el esfuerzo de razonamiento preservado.
- Subagentes: Claude Code y Codex nativos (CLI oficiales con tu login),
  agentes API (Claude/Gemini vía gateway, si configurás tu clave), Cline por
  ACP y modelos gratuitos de chat de OpenCode (separados de los subagentes).
- Herramientas: PowerShell persistente (PTY) y panel «Shells y trabajos»,
  navegador interno headless con panel en vivo, `word`/`excel`/`powerpoint`
  con motores locales verificados, lectura de Google Drive de escritorio
  (escritura apagada por defecto), `show_widget`/`show_pane`, sesiones entre
  chats, `/allow` `/ask` `/deny`, `/undo` `/rewind`, diff-review y worktrees.
- Puente MCP hacia DSH para agentes externos (`/agy`), siempre en dirección
  agente externo → DSH.
- Skills preinstaladas de calidad web, auditoría, depuración y Office.

Guía completa de uso: [`GUIA-MULTIAGENTE.md`](GUIA-MULTIAGENTE.md).
Resumen para agentes que trabajan en el perfil: [`AGENTS.md`](AGENTS.md).
Texto del paquete ZIP original: [`LEEME.txt`](LEEME.txt).

## Requisitos

- **Windows 10/11 x64** y **PowerShell 5.1 o superior** (los instaladores y
  binarios opcionales son de Windows; no hay instalador para Linux/macOS).
- **Node.js 24.22.3 o superior (o 26.13.1+)**. `INSTALAR.ps1` lo verifica y aborta si falta.
- **pnpm**: si no lo tenés, el instalador lo instala globalmente con npm;
  se recomienda fijar una versión concreta en tu entorno para reproducir
  exactamente el lockfile.
- Internet la primera vez: `pnpm install --frozen-lockfile` descarga el host
  y las dependencias fijadas, sin subir versiones.
- Opcional: Python 3, solo para el MCP local de contraste (si no está, el
  instalador avisa y sigue).

## Instalación desde release (ZIP) o clon

`INSTALAR.ps1` espera una carpeta `web\` junto al script (la estructura del
ZIP de release). Para instalar desde el ZIP, descomprimilo y ejecutá:

```powershell
powershell -ExecutionPolicy Bypass -File .\INSTALAR.ps1
```

`INSTALAR.ps1` hace, en orden:

1. Verifica Node ≥24.22.3 (o 26.13.1+), pnpm y Python opcional.
2. Verifica que `pnpm-lock.yaml` fije el host `@deepseek-ai/dsh` 0.3.x.
3. Copia la carpeta `web\` a `%USERPROFILE%\.dsh\profiles\web`, respaldando
   el perfil anterior si existía.
4. Sustituye los placeholders `{{USERPROFILE}}`/`{{PYTHON_CMD}}`/`{{NODE_CMD}}`
   del árbol por las rutas de tu usuario.
5. `pnpm install --frozen-lockfile` **dentro del perfil**: instala el host
   0.3.x y enlaza los paquetes locales `link:./.dsh-local/...`.
6. Descarga y verifica por SHA-256/firma los motores Office y Cline CLI,
   salvo `-SinOffice` / `-SinCline`.
7. Crea los accesos directos `CLDESH` y `CLDESH (acceso total)` en el
   Escritorio, salvo `-SinAccesoDirecto`.
8. Verifica con el host del perfil: binario local, `--dump-config` y
   `scripts/verify-profile.mjs`.

Si clonás este repositorio directamente, ubicá su contenido dentro de una
carpeta `web\` junto a `INSTALAR.ps1` antes de correr el instalador.

Si algo falla, queda registrado en `%TEMP%\cldesh-instalar-<fecha>.log`.
Desinstalar: cerrar CLDESH, borrar los accesos directos y la carpeta del
perfil. Tus chats y ajustes viven fuera del perfil, en `%USERPROFILE%\.dsh`.

### Primer arranque

- Acceso directo `CLDESH` (recomendado) o `.\Start-MultiAgent.ps1`.
  La primera vez el host muestra un aviso de pruebas internas: pulsá
  **Continue** (está en inglés). Después elegí **Español** en
  Ajustes → General → Idioma: el paquete de idioma no se activa solo.
- Dos modos: `CLDESH` (sandbox `workspace-write`, pide aprobación para salir
  del proyecto) y `CLDESH (acceso total)` (**sin sandbox ni aprobación**:
  los agentes leen, escriben y ejecutan en todo tu equipo: usalo solo con
  intención). No pueden estar abiertos a la vez con el mismo home.
- Nunca abras dos instancias con el mismo `DSH_HOME`: el almacenamiento se pisa.

## Configurar tus cuentas (no vienen incluidas)

El paquete **no incluye claves, sesiones ni datos de quien lo armó**.

- Dentro de CLDESH → Ajustes → Modelos (o el botón «Proveedores»): conectá
  tus cuentas o cargá tus API keys.
- Agentes nativos por suscripción (opcionales, con tu propio login):
  `npm install -g @anthropic-ai/claude-code` + `claude login`, y
  `npm install -g @openai/codex` + `codex login`.
- Variables de entorno opcionales (marcadores, nunca valores reales en el repo):

```powershell
[Environment]::SetEnvironmentVariable('GEMINI_API_KEY', 'AIza...', 'User')        # Gemini directo
[Environment]::SetEnvironmentVariable('ZENMUX_API_KEY', 'sk-...', 'User')         # gateway API
[Environment]::SetEnvironmentVariable('GOOGLE_CLOUD_PROJECT', 'tu-proyecto', 'User')
```

## Riesgos y límites por proveedor (leer antes de usar)

Las menciones a proveedores en este proyecto son **nominativas y funcionales**
(interoperabilidad con servicios que vos conectás), nunca una presentación
como producto oficial ni una garantía de compatibilidad contractual. Cada
ruta tiene límites propios; el resumen honesto es este:

### Claude / Anthropic: riesgo alto si se usa la vía equivocada

- **Vía contemplada (nativa):** `dsh-native-agents` ejecuta el binario
  **oficial de Claude Code sin modificar**, con **tu propio login** y para tu
  uso personal. Esa es la única ruta de suscripción que este proyecto asume.
  En **Proveedores → Claude Code**, «Iniciar sesión» abre la ventana de ese
  programa: CLDESH no ve la dirección, el código ni el token.
- **Vía prohibida por Anthropic; CLDESH la bloquea a propósito:** el inicio
  de sesión «Anthropic (Claude Pro/Max)» que ofrece el editor de modelos
  vía pi-ai enruta tu suscripción por un cliente de terceros, algo que
  Anthropic prohíbe. `dsh-providers` retira ese método del editor (queda la
  clave API), lo rechaza si alguien lo pide por la API, no lee archivos
  de credenciales de Claude y limpia `ANTHROPIC_*`/`CLAUDE_*` del entorno de
  los subagentes. **No eludas ese bloqueo** ni conectes tu suscripción de
  Claude a CLDESH por una ruta de terceros.
- Para usar Claude como modelo principal o como agente DSH dentro del
  perfil, usá una **clave API propia** (Console, Bedrock, Vertex o un
  gateway que vos configures).
- **Marca:** CLDESH no usa la imagen de Claude Code; lo nombra en texto porque
  ejecuta ese programa. No es un producto de Anthropic.
- Fuentes: [autenticación y credenciales](https://code.claude.com/docs/en/legal-and-compliance)
  y [guía de marca del Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)
  (consultadas el 22/12/2026).
- Tu organización puede deshabilitar el acceso por suscripción a Claude Code
  (error 403): es un estado de tu cuenta, no del perfil. Los términos de
  Anthropic pueden cambiar; el uso es bajo tu responsabilidad y nunca
  compartas tu cuenta ni ofrezcas estos accesos a otras personas.

### ChatGPT / OpenAI / Codex: sin fricción en la vía oficial

- **Vía oficial (cubierta):** `subagent_codex*` usa el binario **oficial de
  Codex con tu `codex login`**, igual que la ruta nativa de Claude Code:
  login propio, sin intermediarios, sin extracción de credenciales.
- **Vía suscripción dentro de DSH:** `dsh-codex-subscription` es un plugin
  **comunitario de terceros** (MIT, sin respaldo de OpenAI) que usa tu cuenta
  de ChatGPT dentro de DSH. OpenAI lo ha tolerado públicamente en harnesses
  de terceros, pero **no hay un texto contractual que lo garantice**; el
  propio código lo etiqueta como ruta «review». La alternativa sin
  ambigüedad es, acá también, una clave API propia.
- Ninguna de las dos vías convierte a CLDESH en un producto de OpenAI:
  ChatGPT/Codex se citan solo para identificar la integración.

### Otros proveedores

- Gemini/Google: clave API propia del usuario (o gateway); el puente
  Antigravity nunca toca tu cuenta de Google desde DSH.
- GitHub Copilot vía OAuth de terceros: clasificada «review» en el código: revisá sus términos antes de usarla.
- Precios de modelos: la tabla nace vacía a propósito; se cargan con
  `/prices <modelo> <entrada> <salida> [caché lectura] [caché escritura]`.
  Sin tarifa, `/cost` muestra «sin precio».

## Verificación

```powershell
pnpm agents:verify   # parches aplicados, composición y preset con el host del perfil
pnpm agents:test     # pruebas de los paquetes incluidos (sin modelo real)
pnpm agents:doctor   # diagnóstico rápido de rutas, binarios y estado de subagentes
```

`verify-profile` no prueba modelos, cuentas reales ni cuota: es evidencia de
composición, no de servicio en vivo. Ver [`CONTRIBUTING.md`](CONTRIBUTING.md)
y [`SECURITY.md`](SECURITY.md) antes de reportar o enviar cambios.

## Arquitectura en una vista

| Pieza | Qué es |
| --- | --- |
| `package.json` + `pnpm-lock.yaml` | Versiones exactas (host 0.3.x dentro del perfil, `link:` locales) y bundles de carga automática |
| `cordis.patch.yml` | Capa de parches del host (el bloque del preset lo genera `scripts/build-preset-0.2.mjs`) |
| `.dsh-local/dsh-cldesh-ui`, `dsh-model-picker` | Interfaz en español, barra de estado, paleta y comandos |
| `.dsh-local/dsh-providers`, `dsh-model-rotation`, `dsh-model-fallback` | Cuentas/proveedores, rotación de claves y fallback explícito |
| `.dsh-local/dsh-subagent-routing`, `dsh-native-agents`, `dsh-external-agents` | Routing, nativos por suscripción (CLI oficiales) y ACP externo |
| `.dsh-local/dsh-browser`, `dsh-office`, `dsh-drive`, `dsh-widgets` | Navegador aislado, Office con motores locales, Drive de lectura y widgets |
| `.dsh-local/dsh-permission-rules`, `dsh-checkpoints`, `dsh-diff-review`, `dsh-git-worktree` | Permisos `/deny`…, restauración, revisión de diffs y worktrees |

Nota: no todo paquete carga desde `dsh.profile.bundles`; algunos se montan
desde `cordis.patch.yml` o el preset. El detalle completo está en `AGENTS.md`.

## Problemas frecuentes

- **«La ejecución de scripts está deshabilitada»**: corré el instalador con
  `powershell -ExecutionPolicy Bypass -File .\INSTALAR.ps1`.
- **Puerto ocupado**: otro puerto con `.\Start-MultiAgent.ps1 -Port 3090`.
- **«Failed to load plugins»**: el modo seguro recarga sin el plugin que
  falló y avisa cuál fue; al reiniciar se reintenta lo normal.
- **`spawn EPERM` desde un agente**: el sandbox de Windows no deja lanzar
  hijos con tuberías; pedí el permiso para ese comando o corrélo en una
  consola normal.
- **`word`/`excel`/`powerpoint` piden reinstalar**: corré
  `.\scripts\install-craft.ps1` (los motores no vienen versionados) y reiniciá.
- **Subagentes nativos que no aparecen**: necesitan su CLI oficial instalado
  y con sesión iniciada (`claude login` / `codex login`); revisá `pnpm agents:doctor`.

## Limitaciones conocidas

- Solo Windows x64 (PowerShell, bandeja, accesos directos y binarios
  opcionales). Sin cuentas ni modelo verificados por defecto.
- El español se elige a mano la primera vez (Ajustes → General → Idioma).
- El fence de permisos no es un sandbox de shell (ver `SECURITY.md`).
