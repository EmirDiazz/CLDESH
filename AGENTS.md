# AGENTS.md: perfil `web` de CLDESH (DSH, DeepSeek Harness)

Configuración y paquetes locales de CLDESH. El host DSH 0.3.x se instala **dentro del perfil** (`node_modules\@deepseek-ai\dsh`, `nodeLinker: hoisted` en `pnpm-workspace.yaml`) con las versiones exactas de `pnpm-lock.yaml`; no hace falta ni se usa un DSH global. El perfil extiende el host, la interfaz y el plano de agentes.

## Mapa
- `package.json`: dependencias (incluidos los paquetes locales enlazados con `link:./.dsh-local/...`) y lista `dsh.profile.bundles` de carga automática. Algunos paquetes también se montan explícitamente desde `cordis.patch.yml` o desde el preset (`dsh-model-rotation`, `dsh-external-agents`, `dsh-browser`, `dsh-safe-mode`, `dsh-user-questions`).
- `pnpm-lock.yaml`: versiones exactas ya resueltas y parches con su hash. `INSTALAR.ps1` corre `pnpm install` con este archivo, así que la instalación reproduce el conjunto probado en vez de resolver versiones nuevas.
- `cordis.patch.yml`: capa de parches del host. El bloque entre `# BEGIN preset-multi-agent` y `# END preset-multi-agent` lo genera `scripts/build-preset-0.2.mjs` a partir del `agent.cordis.yml` del preset; no lo edites a mano: cambia el `agent.cordis.yml` y vuelve a generar con `node scripts/build-preset-0.2.mjs --profile-dir . --name multi-agent` (`--check` compara sin escribir). El bloque `# BEGIN managed multi-agent configuration` guarda las filas del adaptador LLM local y del plano de agentes; en DSH 0.3.x ningún script lo regenera.
- `.dsh-local/agent-presets/multi-agent/agent.cordis.yml`: fuente del preset principal que usan los chats (herramientas, políticas y bloque `persona`). En DSH 0.3.x se convierte a una fila `@deepseek-ai/dsh-agent-preset` con `config.plugins` (`.dsh-local/agent-presets/multi-agent.patch.yml` y el bloque de `cordis.patch.yml`). El preset opt-in `bridge-flash-only` viene solo como `bridge-flash-only.patch.yml`, sin bloque en `cordis.patch.yml`: generarlo con `--name bridge-flash-only` agrega su bloque y lo monta.
- `.dsh-local/dsh-api-agents/persona-suffix.md`: fuente canónica del bloque `persona` del coordinador. Debe mantenerse sincronizado con `agent.cordis.yml`.
- `.dsh-local/dsh-cldesh-ui/`: interfaz CLDESH en español, barra de estado, paleta `Ctrl+P`, estilos de salida (`/output-style`), resumen en vivo y comandos (`/goal`, `/loop`, `/review`, `/security-review`, `/learn`, `/prices`, `/restart`, `/agy`).
- **Logo e indicador de carga:** una sola fuente, `.dsh-local/dsh-cldesh-ui/lib/logo.js` (quieto, entrada, las dieciséis cargas de `LOADERS` y `randomLogo`, que las encadena al azar). Tras cambiarlo, o cambiar `lib/look.js`: `node .dsh-local/dsh-cldesh-ui/scripts/build-logo.mjs` y `build-client-css.mjs`. Los demás paquetes usan `mask:var(--cldesh-mark-quick,…)` con un punto de respaldo; ninguno dibuja su propio aro ni un `@keyframes`. Una carga nueva se suma a `TIMELINES`, `POSES` y `LOADERS`, y tiene que empezar y terminar en el logo. «Al azar» (`auto`, de fábrica) la reparte `installRandomLoaders` (`client.js`); qué carga usa cada herramienta en «Según la tarea» está en `client.css`. El `.ico` de fábrica lo dibuja `install-desktop-shortcut.ps1` con la misma geometría.
- **Aspecto (Ajustes → Aspecto):** acento, carga e ícono. `lib/look.js` tiene los acentos y los íconos; `lib/aspecto.js`, la ruta `/api/dsh-cldesh-ui/aspecto` y `<DSH_HOME>/aspecto/` (`aspecto.json`, `icono.ico`, `propio.*`), que también leen el lanzador y la bandeja. `scripts/desktop-icon.ps1` cambia solo los accesos directos existentes de este perfil, y solo si `DSH_HOME` es el del lanzador; en pruebas y vistas previas, `CLDESH_ASPECTO_ESCRITORIO=<carpeta>` usa un escritorio de mentira. Los colores nuevos van con `--cldesh-accent*`, nunca con el valor.
- **Bandeja:** `scripts/dsh-tray.ps1` (procesos y cierre seguro, contrato en `dsh-tray-restart-contract.md`) y `scripts/dsh-tray-menu.ps1` (textos, colores y dibujo). `scripts/dsh-window-icon.ps1` le pone a la ventana el ícono de 256 px (Chrome le da a Windows uno de 16 estirado). Para ver el menú sin abrirlo, `-SmokeTest -MenuImage <png> -MenuTheme claro|oscuro`.
- **Avisos:** `createNoticeCenter` e `installNotices` en `dsh-cldesh-ui/lib/client.js`. Un motivo nuevo se suma a `NOTICE_REASONS`; los pedidos de todos los chats salen de `ctx.get('uiSession.sessionStatus')`.
- `.dsh-local/dsh-model-picker/`, `.dsh-local/dsh-providers/`, `.dsh-local/dsh-model-rotation/`, `.dsh-local/dsh-model-fallback/`: selector de modelos v3, gestión de cuentas/proveedores, rotación de claves y fallback explícito.
- `.dsh-local/dsh-subagent-routing/` y `.dsh-local/dsh-subagent-metrics/`: enrutamiento y control de subagentes (`select_subagent_model`, `authorized_subagent`, `wait_agent`, árbol de actividad, métricas de consumo y comandos `/status`, `/cost`, `/context`, `/diff`, `/skills`, `/fork`, `/archive`).
- `.dsh-local/dsh-providers/`: panel Proveedores. El inicio de sesión de Claude Code abre la ventana del binario oficial; CLDESH no recibe la dirección, el código ni el token, y `lib/subscription-guard.js` retira la suscripción de Claude del editor de Modelos.
- `.dsh-local/dsh-native-agents/`: adaptadores para subagentes por suscripción de Claude Code (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.1) y OpenAI Codex (gpt-6-astra, gpt-5.6-sol, gpt-5.6-luna).
- `.dsh-local/dsh-external-agents/`: inventario, sondeo ACP y delegación explícita a Cline CLI local (`subagent_cline`, instalado con `scripts/install-cline.ps1`). Kiro CLI va en el mismo inventario y como ruta ACP `acp_kiro`: Kiro no tiene API HTTP pública de modelos (solo su CLI por ACP, con sesión propia o `KIRO_API_KEY` en planes pagos), se instala con `scripts/install-kiro.ps1` y su sesión se inicia con `kiro-cli login`. Devin CLI va en el mismo inventario y como ruta ACP `acp_devin`: tiene API REST pública y ACP por WebSocket en la nube, pero CLDESH usa su CLI local con `devin acp`, se instala con `scripts/install-devin.ps1`. En **Proveedores → Gestionar → Agentes externos**, el apartado **Conectar agentes externos** tiene **Conectar Devin** (lanza `devin auth login --force-manual-token-flow` en una PTY real con node-pty: por tubería el CLI ignora el código; muestra el enlace oficial y el campo para pegarlo, y el código va al proceso, no se guarda) y **Conectar Kiro** (`kiro-cli login --use-device-flow --license free`: muestra el código de dispositivo y el enlace oficial y espera a que lo confirmes). CLDESH no guarda ni devuelve códigos ni credenciales: las guarda cada CLI. También sirven `devin auth login` / `kiro-cli login` en una terminal o `WINDSURF_API_KEY` / `KIRO_API_KEY`. En Windows, llamar `kill()` a la PTY al salir el hijo evita que node-pty deje su worker ConPTY vivo. Cline y OpenCode no tienen botón: su autenticación es una TUI de varios pasos. Las herramientas `acp_*` del preset se habilitan una por una en **Subagentes → Tus subagentes** (`dsh-subagent-routing.acpRoutes`, vacío de fábrica); sin marcar, `guard()` las rechaza. Una `acp_*` nueva se suma también a `DELEGATION_TOOL_KEYS` de `dsh-subagent-metrics/lib/client.js`.
- `.dsh-local/dsh-agy-bridge/`: servidor MCP `dsh` (`server.mjs`) y vigía (`watch.mjs`) para conectar agentes externos (Antigravity / Claude) hacia DSH mediante `/agy` y `/agent-access`. `scripts/dsh-agent.mjs` es el cliente de línea de comandos que nombran las instrucciones de `/agent-access`. Dirección siempre Agente externo → DSH.
- `.dsh-local/dsh-extra-tools/` y `.dsh-local/dsh-session-tools/`: envoltorios mejorados de `read`/`write`/`edit`, `grep`/`glob`, `pwsh` persistente (PTY), `web_fetch`, `enter_plan_mode`, `notebook_edit`, herramientas diferidas (`tool_search`) y sesiones entre chats (`start_session`, `list_sessions`, `send_session_message`, `search_sessions`).
- `.dsh-local/dsh-browser/`: navegador interno headless aislado por conversación con panel «Navegador de DSH» en vivo y herramientas `bsk_session`, `bsk_page`, `bsk_inspect`, `bsk_interact`, `bsk_tabs` y `bsk_assist` (lista en `.dsh-local/dsh-browser/lib/tool-names.js`); diagnóstico de certificados y de CDP con `bsk_inspect` (`action: "security"` y `action: "debug"`).
- `.dsh-local/dsh-office/`: edición y lectura en vivo de Word, Excel y PowerPoint (`word`, `excel`, `powerpoint`, `read`) con motores locales en `.dsh-local/vendor/craft/` (`scripts/install-craft.ps1`).
- `.dsh-local/dsh-drive/`: lista, busca y lee archivos en Google Drive para escritorio; la escritura está desactivada por defecto.
- `.dsh-local/dsh-opencode-models/`: modelos de chat gratuitos de OpenCode, separados de los subagentes ACP.
- `.dsh-local/dsh-widgets/`: visualizaciones HTML/SVG aisladas en el chat (`show_widget`) y apertura de paneles laterales (`show_pane`).
- `.dsh-local/dsh-permission-rules/`, `.dsh-local/dsh-checkpoints/`, `.dsh-local/dsh-diff-review/`, `.dsh-local/dsh-git-worktree/`, `.dsh-local/dsh-approval-always/`: reglas de permisos (`/allow`, `/ask`, `/deny`, `/rules`), puntos de restauración (`/undo`, `/rewind`), revisión de diffs y worktrees aislados.
- `.dsh-local/dsh-workspace-compat/`: carga automática de skills (`.claude/skills`), comandos (`.claude/commands`) y agentes (`.claude/agents`) de cada proyecto, más reglas `deny`/`ask` de `.claude/settings.json`.
- `.dsh-local/skills/`: skills integradas de calidad, auditoría, depuración, Office y web (`antislop`, `antislop-ui`, `antislop-code`, `antislop-human`, `antislop-copywriting`, `antislop-layoutmobile`, `thermos`, `thermo-nuclear-review`, `thermo-nuclear-code-quality-review`, `loop-mejoras`, `systematic-debugging`, `vercel-react-best-practices`, `sharp-edges`, `fp-check`, `skill-creator-cldesh`, `cldesh-office-craft`).

## Comportamiento de agentes, subagentes y agentes externos
1. **Coordinador raíz**:
   - Responde siempre en el idioma de la persona (incluyendo notas de progreso y etiquetas de herramientas).
   - Lee antes de editar, preserva cambios ajenos y verifica con comprobaciones deterministas antes de dar una tarea por cerrada.
   - Nunca ejecuta `git commit` ni `git push` sin pedido explícito de la persona.
2. **Subagentes internos y por suscripción (`subagent`, `subagent_fork`, `subagent_explore`, `subagent_plan`, `authorized_subagent`)**:
   - `subagent_explore` y `subagent_plan` son de solo lectura para investigación rápida o diseño en paralelo.
   - `subagent_fork` hereda el contexto completado del chat actual (reutilizando caché del mismo modelo).
   - Las rutas con costo o suscripción externa (Claude Code, Codex, Gemini API, Zenmux, Cline) requieren que la persona elija primero la ruta con `select_subagent_model` o en el selector de subagentes y luego se invoquen con `authorized_subagent` (o la herramienta fija autorizada).
   - Cada encargo a un subagente debe incluir directorio de trabajo, archivos permitidos, restricciones y la regla de no hacer `commit` ni `push`.
3. **Agentes externos (`dsh-external-agents` y `dsh-agy-bridge`)**:
   - **Cline CLI (`subagent_cline`)**: se ejecuta por ACP con `permission: reject` para lecturas/escrituras fuera de control y sin heredar claves ajenas; requiere elegir conexión y modelo antes de autorizar.
   - **Puente MCP (`dsh-agy-bridge`)**: permite que un agente externo (Antigravity o Claude) consulte estado (`dsh_connection_status`, `dsh_context_health`), lea/escriba contexto compartido (`.agents/dsh-handoff.md`), delegue turnos (`dsh_delegate`) y gestione sesiones (`dsh_sessions`, `dsh_session_read`, `dsh_session_send`, `dsh_respond`, `dsh_cancel`, `dsh_model`, `dsh_goal`). La dirección es exclusivamente Agente externo → DSH.
4. **Herramientas de Office y Navegador**:
   - **Office (`word`, `excel`, `powerpoint`)**: leer primero con `read` o `info`/`outline`/`cells`, editar con las herramientas dedicadas (nunca con scripts sueltos de Python/PowerShell), verificar, guardar y abrir en el panel con `present`. Índices: Word base 1, PowerPoint base 0.
   - **Navegador (`bsk_*`)**: aislado por conversación; `target: "agent"` usa el navegador headless interno y `target: "user"` abre una URL HTTP(S) en el navegador personal de la persona sin compartir cookies ni control.

## Qué probar primero
1. `pnpm agents:verify`: comprueba que los parches estén aplicados, que el perfil y el preset compongan con el host del perfil y que los proveedores nativos respondan. Si falla, no sigas: el mensaje indica qué revisar.
2. Abre `CLDESH` desde el Escritorio, pulsa «Continue» en el aviso de pruebas internas, elige «Español» en Ajustes → General → Idioma y carga una cuenta o API key en Ajustes → Modelos.
3. En un chat nuevo pide algo chico que lea y escriba un archivo del proyecto (por ejemplo, «crea notas.txt con la fecha de hoy y léelo»). Si responde y el archivo aparece, el modelo, las herramientas y el sandbox funcionan.

## Problemas frecuentes
- **`spawn EPERM` al correr pruebas o scripts desde un agente**: el sandbox de Windows no deja que un proceso lance hijos con tuberías. Desde el chat, `pwsh` explica cómo pedir `sandbox_permissions` para ese comando; o corre el comando tú en una consola normal. `CLDESH (acceso total)` lo evita porque trabaja sin sandbox.
- **La interfaz sigue en inglés**: el paquete de idioma no se activa solo. Elige «Español» en Ajustes → General → Idioma.
- **El puerto 3080 está ocupado**: arranca en otro con `powershell -ExecutionPolicy Bypass -File .\Start-MultiAgent.ps1 -Port 3090`. Nunca abras dos CLDESH con el mismo `DSH_HOME`.
- **`word`, `excel` o `powerpoint` fallan y piden `scripts/install-craft.ps1`**: los motores Craft no vienen en el paquete. Instálalos con `& .\scripts\install-craft.ps1` (o vuelve a correr `INSTALAR.ps1` sin `-SinOffice`) y reinicia CLDESH.
- **«Failed to load plugins» al abrir**: el modo seguro (`dsh-safe-mode`) recarga sin el plugin que falló y te dice cuál fue; al reiniciar se vuelve a intentar lo normal.
- **No aparecen los subagentes de Claude Code o Codex**: necesitan su CLI instalado y con sesión iniciada (`claude login`, `codex login`). Revisa con `pnpm agents:doctor`.

## Comandos
- `pnpm agents:verify`: verifica parches instalados, volcado de configuración, proveedores nativos, preset y pruebas base.
- `pnpm agents:test`: corre las pruebas que vienen en el paquete.
- `pnpm agents:web`: arranca CLDESH con el host del perfil, sin lanzador ni bandeja.
- `pnpm agents:doctor`: diagnóstico rápido de rutas, binarios y estado de subagentes.
- `& .\scripts\install-craft.ps1`: descarga, verifica por SHA-256 e instala WordCraft, GridCraft y DeckCraft en `.dsh-local/vendor/craft/`.
- `& .\scripts\install-cline.ps1`: descarga, verifica por SHA-256 e instala Cline CLI en `.dsh-local/vendor/cline/`.
- `& .\scripts\install-desktop-shortcut.ps1`: crea los accesos directos `CLDESH` y `CLDESH (acceso total)` en el Escritorio.
- `node node_modules\@deepseek-ai\dsh\lib\bin.js --profile web --dump-config`: muestra la composición efectiva sin iniciar el servidor (host del perfil).
- `powershell -ExecutionPolicy Bypass -File .\Start-MultiAgent.ps1`: inicia CLDESH con el perfil `web` y el host del perfil.

## Reglas
- Nunca ejecutes dos instancias de DSH apuntando al mismo `DSH_HOME` (`%USERPROFILE%\.dsh`).
- **Claude por suscripción:** solo el binario oficial de Claude Code con tu propio login; nunca la suscripción vía pi-ai (cliente de terceros): usá una clave API propia. Ver README.md, «Riesgos y límites por proveedor».
- **Copia pública de GitHub:** este repositorio es la copia derivada para publicar; el CLDESH verdadero y canónico es el perfil `web-next`, desde donde se sincroniza en la misma tarea. Nunca se edita esta copia como fuente.
- No leas ni modifiques `storages`, `sessions`, `settings.yaml` ni `.credentials.yaml` reales desde pruebas: usa siempre un `DSH_HOME` temporal.
- Después de modificar `.dsh-local/dsh-api-agents/persona-suffix.md`, sincroniza el bloque `persona` en `.dsh-local/agent-presets/multi-agent/agent.cordis.yml`.
- Los cambios en `lib/client.js` se aplican recargando el navegador; los cambios en `lib/index.js`, `cordis.patch.yml` o presets requieren reiniciar DSH (`/restart`).

## Pendientes conocidos
- Las cuentas OAuth de proveedores dependen del servicio `authorization` del host; si el host no ofrece método OAuth para un proveedor, `dsh-providers` informa el bloqueo en español y permite configurar API key.
- Los precios de modelos en `/cost` se configuran con `/prices <modelo> <entrada> <salida> [caché lectura] [caché escritura]`.
- Los webhooks entrantes (`DSH_WEBHOOK_ENABLED`), hooks de Codex (`DSH_CODEX_HOOKS`) y relay de preguntas de subagentes (`DSH_ASK_RELAY`) son opt-in mediante variables de entorno.
