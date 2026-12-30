# Claude Code, Codex y agentes API en DSH

El perfil `web` incluye el preset **Multiagente** (Claude Code, Codex y API). Los proveedores nativos ejecutan sesiones reales de Claude Code y Codex en el directorio del proyecto del chat; los agentes API usan el loop de DSH y las herramientas del mismo preset.

## Empezar

1. Reinicia DSH con `dsh --profile web` o `./Start-MultiAgent.ps1`. Si otra instancia ocupa el puerto, usa `./Start-MultiAgent.ps1 -Port 3081`.
2. Crea un chat nuevo, elige tu proyecto y selecciona el preset **Multiagente** (Claude Code, Codex y API). Los chats anteriores conservan su preset.
3. Elige el modelo principal en el selector de modelos. Puede ser cualquiera de tus proveedores configurados.
4. Si quieres usar este preset como predeterminado y agregar Gemini a la selección de modelos de subagentes, ejecuta `node scripts/activate-multi-agent.mjs`. Este comando cambia sólo esas preferencias, hace un respaldo junto a `settings.yaml` y no usa credenciales. También puedes elegir el preset y las rutas de subagentes desde la interfaz de configuración de DSH.

## Herramientas disponibles

| Herramienta | Comportamiento |
| --- | --- |
| `subagent_claude_code` | Sesión real de Claude Code con el modelo de tu configuración nativa. |
| `subagent_claude_opus` / `_sonnet` / `_haiku` | Igual, fijando el alias `opus`, `sonnet` o `haiku`. Pueden usar tus agentes de `~/.claude/agents`. |
| `subagent_codex` | Sesión real de Codex con `gpt-6-astra`. |
| `subagent_codex_sol` / `_luna` | Igual, con `gpt-5.6-sol` o `gpt-5.6-luna` (más rápido). |
| `subagent_claude_api` | Agente DSH continuable con `anthropic/claude-opus-5` vía Zenmux (API; la clave ya está configurada). |
| `subagent_gemini` | Agente DSH continuable con `google/gemini-3.1-pro-preview` vía Zenmux. |
| `subagent` | Agente DSH nuevo; puede elegir proveedor, modelo y razonamiento entre las rutas permitidas. |
| `subagent_fork` | Agente DSH que hereda la conversación del padre. |
| `list_subagent_models` | Muestra las rutas permitidas y los niveles de razonamiento disponibles. |
| Controles de subagentes | Listar, esperar, interrumpir y enviar mensajes a agentes DSH continuables. |
| Controles de trabajos | Recuperar o cancelar ejecuciones en segundo plano, incluidas Claude Code y Codex. |
| Archivos, búsqueda y PowerShell | Leer, escribir, editar, buscar archivos y ejecutar comandos en Windows. |
| Skills, web, planes y tareas | Catálogo de Skills, búsqueda/fetch web según proveedor, planificación y seguimiento de trabajo. |
| MCP | Se conservan los servidores configurados, incluido Jev. No se consultaron con tus claves en la verificación. |
| `subagent_cline` | Se conserva tu integración ACP existente con Cline. |
| `acp_opencode_free` | OpenCode por ACP con un modelo gratuito fijado (`opencode/big-pickle`). Probado: devuelve texto real. Un relay propio manda la opción de modelo al crear la sesión. |
| `acp_opencode` | OpenCode por ACP con el modelo que tengas elegido en la aplicación. Si ese modelo pide saldo, el proveedor responde `provider.quota`. |
| `acp_cline_free` / `acp_cline` | Cline por ACP. La variante `_free` fija `nvidia/nemotron-3.5-lightning:free`; exige tener la sesión de Cline iniciada, si no el CLI responde «cline requires re-authentication». |
| `acp_kiro` | Kiro por ACP (`kiro-cli acp`), con los modelos de tu plan de Kiro. Kiro **no** publica una API HTTP de modelos: `app.kiro.dev` es su app web y `KIRO_API_KEY` solo autentica su CLI en planes pagos. Instala el CLI con `scripts/install-kiro.ps1`. Para iniciar sesión sin terminal, en **Proveedores → Gestionar → Agentes externos**, el apartado **Conectar agentes externos** tiene **Conectar Kiro**: CLDESH muestra el código de dispositivo y el enlace oficial (Builder ID, `--license free`) y espera a que lo confirmes en la página; no guarda credenciales. Para Identity Center o desde una terminal: «kiro-cli login» (o `KIRO_API_KEY` en planes pagos). Comprobado el 23/12/2026: el CLI 3.14.0 responde el handshake ACP; sin sesión el agente responde «Authentication required»; no se verificó ningún modelo utilizable (sin prompts de prueba). |
| `acp_devin` | Devin por ACP (`devin acp`), con el agente local de Devin CLI y su modelo configurado. Devin tiene API REST propia (`api.devin.ai/v3`) y ACP por WebSocket en la nube, pero CLDESH lo usa como CLI local por stdio; `devin acp --cloud` existe para relayar sesiones de Devin Cloud. Instala el CLI con `scripts/install-devin.ps1`. Para iniciar sesión no hace falta terminal: en **Proveedores → Gestionar → Agentes externos**, el apartado **Conectar agentes externos** tiene el botón **Conectar Devin**. CLDESH abre el inicio de sesión interactivo de Devin en una terminal real (PTY), muestra la página oficial y el campo para pegar el código que entrega esa página, y se lo reenvía al CLI (si lo arrancara por tubería, el CLI ignoraría el código); no guarda ni devuelve el código ni tu credencial: la guarda el propio CLI en tu equipo. También sirven «devin auth login» en una terminal o `WINDSURF_API_KEY`. Comprobado el 23/12/2026: Devin CLI 3000.18.2 responde `initialize` (protocolo 1) y `session/new` sin sesión iniciada; como crea la sesión antes de autenticar, un handshake correcto no prueba login ni un modelo utilizable (el 23/12 no se envió ningún prompt). El 24/12/2026, ya con la sesión iniciada, `devin acp` respondió a un prompt mínimo (`stopReason: end_turn`, texto «OK») con su modelo configurado (`swe-2-flash-medium`); el inventario anuncia los modelos de `configOptions` sin enviar prompts. |

**Cómo usar un agente externo por ACP después de conectarlo.** El panel **Subagentes** (barra lateral) → **Tus subagentes** → **Modelos permitidos** lista también los grupos **Devin CLI**, **Kiro CLI**, **Cline CLI** y **OpenCode CLI** con la marca **Externo** (las variantes gratuitas de OpenCode y Cline aparecen dentro de su grupo). Hay que **marcar** el agente (por ejemplo **Devin**) para habilitar su herramienta `acp_devin`: mientras no esté marcado, el modelo recibe una negativa que le pide a la persona habilitarlo en «Tus subagentes». La selección se guarda en `dsh-subagent-routing.acpRoutes` (`[]` al empezar); marcar no inicia sesión ni prueba cuota, solo el estado del proveedor dice si la CLI está registrada. Al abrir **Gestionar** se comprueba el estado real de los CLIs, también sin pulsar «Actualizar agentes». Tras conectar Devin, su tarjeta muestra los modelos que anuncia `devin acp` en `configOptions` (p. ej. **SWE-2 Flash Medium** y **SWE-1.6 Slow**) y cuál es el actual. Comprobado el 24/12/2026: `devin acp` con la sesión iniciada respondió a un prompt mínimo (`stopReason: end_turn`, texto «OK») con el modelo `swe-2-flash-medium`; el sondeo del inventario sigue sin enviar prompts.

Claude Code y Codex son ejecuciones de una tarea: devuelve el resultado final o un error y puedes iniciarlas en segundo plano. Los agentes DSH pueden continuar y recibir mensajes. Las herramientas y conectores exclusivos de las aplicaciones de escritorio no se exportan automáticamente al CLI; los MCP y Skills de cada CLI sí siguen su configuración nativa.

## Interfaz CLDESH

Dos paquetes locales, cargados como bundles del perfil (`dsh-cldesh-ui` y `dsh-model-picker` en `.dsh-local/`; especificación en `.dsh-local/CLAUDE-UI-SPEC.md`):

- **Tema**: neutros sin tinte, en claro y oscuro (Ajustes → General → Apariencia), y un solo color de acento.
- **Aspecto** (Ajustes → Aspecto): se ve en el acto y se guarda solo.
  - *Color*: verde (el de fábrica), cobre, ciruela o grafito.
  - *Carga*: al azar (de fábrica), según la tarea o una fija entre dieciséis. Al azar, cada espera arma su propia serie, en cualquier orden y con velocidad, giro y sentido distintos, y sigue cambiando mientras dura; también en las pantallas de arranque. Según la tarea: late mientras el agente piensa, hace un relevo al leer y buscar, el molino al ejecutar y el cruce al escribir; pasados unos 5 segundos arma la «C».
  - *Ícono*: seis incluidos o una imagen tuya (PNG, JPG, WebP, SVG o ICO, hasta 10 MB). Cambia los accesos directos de CLDESH que ya estén en el escritorio, el ícono de la bandeja y el de la ventana. No crea accesos nuevos. Si lo anclaste a la barra de tareas, vuelve a anclarlo. En la barra se ve nítido mientras el ícono de la bandeja esté abierto; sin él, Chrome muestra una versión estirada de 16 px.
  - Todo queda en `<DSH_HOME>/aspecto/`; borrar esa carpeta vuelve a lo de fábrica.
- **Ícono de la bandeja**: el menú dice hace cuánto está abierto CLDESH y permite abrirlo, reiniciarlo, ver los registros, dejarlo listo al iniciar Windows (sin abrir la ventana), cerrarlo o quitar solo el ícono. Cerrar y reiniciar piden confirmación.
- **Logo**: un centro y cuatro pétalos. Es también el indicador de carga de toda la app: los pétalos se encogen a puntos, giran, se estiran y vuelven. Al arrancar, parte de la marca anterior (✻). Con «reducir movimiento» del sistema queda quieto.
- **Avisos**: el botón «Avisos», al pie de la barra, muestra qué chats te esperan y qué terminó o falló. Ahí eliges los motivos (pide permiso, hace una pregunta, tiene un plan, un turno falló, terminó un turno largo, CLDESH dejó de responder), el sonido y si además quieres notificaciones de escritorio cuando la ventana no está al frente. La pestaña lleva la cuenta: «(2) Mi chat · CLDESH». `/notify` hace lo mismo desde el chat. Los motivos y el sonido se guardan por navegador.
- **Aprobar con el teclado**: `Ctrl+Shift+Enter` permite una vez lo que pide el agente y `Ctrl+Shift+Backspace` lo rechaza, sin sacar el cursor del texto.
- **Línea de estado** bajo el composer: modo de permisos, plan on/off, % de contexto y atajos.
- **Atajos**: `Esc` interrumpe, `Shift+Tab` cicla escritura → plan → solo lectura (nunca acceso total), `Ctrl+Alt+N` nueva sesión, `?` con el composer vacío muestra la ayuda.
- **Comandos nuevos**: `/clear`, `/new`, `/resume`, `/fast` (modo rápido de la suscripción Codex), `/help` en el navegador; `/init`, `/review`, `/security-review` y `/loop` en el host. `/loop 5m <prompt>` repite cada 5 minutos si el agente está libre; `/loop <prompt>` repite a su ritmo hasta que el modelo responda `LOOP_DONE`; `/loop stop` lo detiene; `/loop` muestra el estado. Máximo 200 rondas.
- **Selector de modelos**: búsqueda, filtro por proveedor, favoritos (★) y recientes guardados en Settings, insignia de razonamiento, control de esfuerzo y Fast para `openai-codex`. Teclado: ↑/↓, Enter, Tab entre proveedores, Esc.
- **Orquestación**: el preset indica al modelo principal cuándo delegar, qué subagente usar (Opus/Sonnet/Haiku, Codex Astra/Sol/Luna, API), cómo lanzar varios en paralelo y esperar resultados. El texto está en `.dsh-local/dsh-api-agents/persona-suffix.md` y `scripts/build-multi-agent.mjs` lo reinyecta.

Los cambios en `lib/client.js` se ven al recargar la página; los de `lib/index.js` o del preset requieren reiniciar CLDESH.

## Preferencias personales y lecciones

- `/preferencias` muestra las preferencias administradas por CLDESH. `/preferencias agregar Responde en español` y `/preferencias quitar <id>` modifican solo la sección **Preferencias personales** del `AGENTS.md` del home de CLDESH. Ese archivo está fuera del repositorio y su contenido se incorpora al contexto de los chats; no guardes secretos ahí.
- `/learn <texto>` sigue guardando una lección directamente en `.agents/learnings.md` de la carpeta de trabajo del chat. `/learn list` lista las lecciones y `/learn olvidar <n>` quita una.
- Si todavía no sabes si una corrección debería ser global o local, usa `/learn sugerir <texto>` y luego `/learn pendientes`. `/learn aceptar <id> global|proyecto` indica el destino. `/learn descartar <id>` cierra la sugerencia. `/learn deshacer <id>` revierte una aceptación sin pisar ediciones posteriores.
- La captura automática está desactivada hasta que vincules tu navegador. Después de reiniciar CLDESH, desde **tu terminal local** y en la carpeta del perfil, ejecuta `node scripts/vincular-memoria.mjs` (usa el mismo `DSH_HOME` que CLDESH). Abre `/api/cldesh/memoria/vincular` en el mismo navegador y origen local donde usas el chat. En el diálogo del navegador, el usuario es `memoria` y la contraseña es el código de un solo uso que imprime la terminal. No pegues ese código en el chat.
- La vinculación dura ocho horas o hasta reiniciar el servidor. `/preferencias auto off` la corta antes. `/preferencias capturas` muestra los últimos avisos de ese chat durante el proceso actual y cómo deshacer. Una indicación global inequívoca de idioma puede guardarse sola; las correcciones de proyecto y otras duraderas van a `/learn pendientes`. Un pedido puntual como «hacelo más corto» no se guarda.
- La captura comprueba el vínculo adicional del navegador, no la credencial habitual de los puentes. No protege frente a quien controle el navegador o la cuenta del sistema operativo. Quitar una entrada tampoco borra lo que ya se envió o quedó registrado en chats anteriores.

## Dar acceso a un agente externo

Abre el chat que quieres controlar y ejecuta **`/agent-access`**. El panel **Acceso para agentes** permite copiar el token del proceso actual o un bloque con URL, puerto, PID, chat, carpeta e instrucciones. El token queda oculto hasta que elijas mostrarlo. El comando no lo publica en el historial del chat.

Desde el puente **0.6.0**, el helper y MCP pueden obtener el acceso de un descriptor privado renovado por la instancia local. El helper admite conexión v2 con `discovery: "profile-local"` sin token, o puede ejecutarse sin `--connection` usando `DSH_WEB_URL` (por defecto `http://127.0.0.1:3080`). El JSON v1 ya copiado sigue funcionando y puede renovar un token vencido. El emisor requiere cargar el plugin actualizado en el próximo arranque libre de DSH; cambiar archivos no lo activa en un servidor que ya está abierto. Hasta entonces se conservan las fuentes anteriores de entorno y registro.

El agente que reciba el bloque puede crear chats, enviar tareas, añadir contexto durante un turno, cancelar y leer los mensajes, eventos, preguntas y permisos pendientes. El acceso conserva la autoridad y las preguntas de DSH. Es local: el agente debe poder conectarse a esa máquina. Al reiniciar, el cliente renueva su acceso desde el registro del lanzador; si ese registro no existe o no sirve, vuelve a copiar el acceso. El cliente nunca arranca ni reinicia DSH por su cuenta.

El bloque incluye el cliente `scripts/dsh-agent.mjs`. Guarda el JSON de conexión como `acceso.json` fuera del repositorio y el encargo como `tarea.txt`. Desde esta carpeta, los comandos principales son:

```powershell
node scripts/dsh-agent.mjs --connection acceso.json list
node scripts/dsh-agent.mjs --connection acceso.json bind
node scripts/dsh-agent.mjs --connection acceso.json prompt --text-file tarea.txt --wait-ms 600000
node scripts/dsh-agent.mjs --connection acceso.json context --text-file contexto.txt
node scripts/dsh-agent.mjs --connection acceso.json result --request-id ID --wait-ms 600000
node scripts/dsh-agent.mjs --connection acceso.json events
node scripts/dsh-agent.mjs --connection acceso.json cancel
node scripts/dsh-agent.mjs --connection acceso.json commands
node scripts/dsh-agent.mjs --connection acceso.json command goal pause
node scripts/dsh-agent.mjs --connection acceso.json notifications --after 0 --wait-ms 30000
node scripts/dsh-agent.mjs --connection acceso.json acknowledge --delivery-id DELIVERY
node scripts/dsh-agent.mjs --connection acceso.json delivery-status
node scripts/dsh-agent.mjs --connection acceso.json watcher-status
node scripts/dsh-agent.mjs --connection acceso.json --session SESSION respond --event-id EVENT --args-file respuesta.json
node scripts/dsh-agent.mjs --connection acceso.json catalog
node scripts/dsh-agent.mjs --connection acceso.json model --provider river --model deepseek-ai/DeepSeek-V4.1-Flash-1017 --reasoning-effort max
node scripts/dsh-agent.mjs --connection acceso.json model-check --provider river --model deepseek-ai/DeepSeek-V4.1-Flash-1017
```

`bind` fija el chat principal del proyecto y no envía tareas. `prompt` encola una tarea; `context` solicita `steer`, que no garantiza frenar una acción ya iniciada. Conserva `requestId`. `needs_attention` entrega los formularios originales; `pending` indica que no se confirmó el cierre; `ended` conserva el motivo exacto, los mensajes y los eventos, incluso ante un error. No repitas la tarea ni crees otro chat para responder. `create` crea un chat solo por petición expresa; `--session ID` elige uno existente. `cancel` distingue detención `confirmed` de `unconfirmed` y no revierte acciones ni garantiza detener programas externos.

### Comandos «/» desde el agente externo

Desde el puente **0.8.0**, un agente externo usa los comandos del chat igual que tú. `commands` (MCP: `dsh_commands`) lista los que acepta ese chat con sus argumentos, sus skills y los que solo existen en la interfaz, como `/new` o `/model`. `command NOMBRE ARGUMENTOS` (MCP: `dsh_command`) ejecuta uno y devuelve su resultado. Un `prompt`, `context` o `dsh_session_send` que empieza con «/comando» también lo ejecuta; antes llegaba al modelo como texto. Para enviarlo como texto, escribe algo antes de la barra. `dsh_delegate` no ejecuta comandos: avisa y no envía nada.

- El nombre se escribe sin barra en la línea de comandos: Git Bash convierte `/compact` en una ruta. Los argumentos largos van en `--text-file`.
- Un comando mal escrito no se envía: responde con los nombres parecidos.
- Los que amplían permisos, revierten archivos, archivan, borran subagentes, reinician CLDESH, abren otro programa o envían datos fuera responden `person-authorization-required`. El agente tiene que consultarte y repetirlo con `--authorized` (MCP: `person_authorized`). Es un freno para no ejecutarlos por descuido, no un bloqueo técnico: el acceso ya equivale a la interfaz.
- La espera es de 300 segundos por defecto. En MCP, un comando más largo sigue en curso (`running`) o avisa si abrió una pregunta (`needs_attention`); repetir la misma llamada recoge el resultado sin ejecutarlo otra vez. En el helper, agotar `--wait-ms` cierra la conexión y DSH cancela el comando.
- Solo corren en el chat principal, no en subsesiones. DSH los registra a tu nombre, sin distinguir al agente externo.

El vigía observa todas las raíces del mismo proyecto, incluidas las antiguas que quedaron esperando, y sus hijos/nietos según el catálogo nativo. Distingue formularios vivos de preguntas en texto y preguntas históricas. `notifications` conserva avisos en una base local ignorada por Git; leerlos no los consume. Guarda `cursor` y vuelve a consultar con `--after CURSOR`. Si `hasMore` es verdadero, continúa sin esperar. El primer arranque establece una base con el estado reciente; después recupera los eventos posteriores al último cursor procesado. Los formularios vivos se recuperan del canal nativo al reconectar y llegan incrementalmente: `snapshotComplete:false` significa que el protocolo no tiene un marcador de fin de la lista. `health.connected:false` indica desconexión; `health.complete:false` puede indicar revisión histórica en curso (`scanning:true`) o errores concretos. Ninguno equivale a «no hay preguntas».

Cada copia de acceso incluye un `consumerId` distinto. Conserva ese JSON para el mismo agente; si lo compartes entre varios, cada agente debe elegir su propio `--consumer-id`. En MCP pasa `consumer_id` y `cwd` en **cada** llamada, porque el cliente puede compartir un proceso entre conversaciones. Los proyectos y acuses se conservan por consumidor. Un JSON antiguo sin identidad permite seguir conectando, pero para conservar el acuse entre comandos debe usarse un `--consumer-id` estable.

El puente **0.6.0** entrega los avisos también en `dshNotifications` de las respuestas normales y de los comandos del helper. Después de leer todo el lote, confirma su `deliveryId` con `dsh_acknowledge` (MCP: mismo `consumer_id`, `delivery_id`, `cwd`) o `acknowledge --delivery-id DELIVERY` (helper). Sin ese acuse, vuelve a entregar el mismo lote incluso tras reconectar. El cursor permite paginar y no confirma recepción. Acusar el segundo lote antes del primero no oculta el hueco; los agentes A y B tienen acuses independientes. `dsh_delivery_status` o `delivery-status` muestran entregados, acusados y pendientes, con ejemplos de los avisos aún sin acuse. **Un acuse de recepción no responde preguntas, no aprueba permisos ni certifica que la tarea terminó.** Si una respuesta ordinaria de MCP no incluye `consumer_id`, su vista es de solo lectura y trae `receiptRequired:true`; hay que pedir un lote identificado antes de acusarlo.

Para un formulario de preguntas, `respuesta.json` contiene `{"answers":[{"id":"ID_PREGUNTA","selected":["ETIQUETA_EXACTA"],"custom":"texto opcional"}]}` con todas las preguntas del lote. Para un permiso contiene la cadena JSON `"allowed-once"` o `"rejected"`. `respond` valida el formulario, la sesión y las opciones. Las decisiones personales o permisos fuera del encargo se consultan a la persona. El Gateway nativo admite respuestas simultáneas y no identifica al ganador: `submitted:true, applied:"unconfirmed"` confirma el envío, no su aplicación. Los avisos posteriores `question-result` y `approval-decided` permiten revisar el resultado registrado. Un `callId` histórico no es un `eventId` respondible. Si el formulario venció, aclara o reanuda en la misma sesión con un mensaje normal.

El MCP ofrece `dsh_notifications`, `dsh_acknowledge`, `dsh_delivery_status`, `dsh_respond`, `dsh_session_send`, `dsh_cancel` y `dsh_model`, además de sus herramientas anteriores. Puede emitir avisos y actualizaciones del recurso `dsh://notifications`. El cliente externo decide cómo atenderlos: para mantener seguimiento aunque no despierte automáticamente al modelo, el agente debe consultar `dsh_notifications` con `consumer_id`, `after` y `wait_seconds:30` mientras haya tareas o preguntas. `dsh_delegate` devuelve `needs_attention` al observar un formulario, en vez de esperar silenciosamente hasta agotar el plazo. Una posible pregunta escrita al final del mensaje también devuelve `needs_attention` y conserva el cierre original en `turnStatus`: se contesta con un mensaje en ese mismo chat, no inventando un formulario. Los hijos continuables se leen y reciben mensajes por su padre directo; un hijo one-shot no acepta continuación. Un proceso MCP abierto antes de la actualización necesita reconectarse para cargar las herramientas nuevas; eso no exige reiniciar DSH ni parar sus agentes.

El presupuesto de cancelación cubre descubrimiento, solicitud y comprobación. Si vence, devuelve `unconfirmed` e identifica la fase y las operaciones sin confirmar. Una solicitud ya recibida por DSH puede surtir efecto aunque se cierre la espera HTTP; consulta el estado antes de interpretar el timeout como detención o como ausencia de efecto. No se envían solicitudes nuevas desde ese intento tras observar el vencimiento.

Las tareas nuevas se fijan por defecto en `river / deepseek-ai/DeepSeek-V4.1-Flash-1017 / max`, verificado contra el catálogo real antes de enviarse. Una selección explícita puede cambiarlo. El vigía registra el proveedor/modelo real de cada mensaje del principal y sus hijos y señala desviaciones o datos no verificables. Esto detecta cambios; no impide técnicamente que un modelo invoque otro proveedor. Cada encargo añade la instrucción de dejar diferencias, pruebas y pendientes para revisión y prohíbe commit/push sin orden humana explícita. Esa instrucción tampoco es un bloqueo técnico de Git; una aprobación del agente externo no reemplaza la de la persona.

Para impedir otras rutas registradas, `dsh_delegate` acepta **`agent_preset: "bridge-flash-only"`**. Este preset aplica Flash 1017 Max al principal y sus hijos nativos, conserva la restricción al restaurar y no modifica las selecciones de otros chats. Solo admite `agent: "auto"` o `"explore"`; los overrides incompatibles fallan antes de enviar. La compactación interna mantiene proveedor/modelo Flash, pero su API no expresa esfuerzo. Shell y MCP externos quedan fuera de esta restricción. El helper puede crear ese preset con `create --preset bridge-flash-only` únicamente cuando se pidió una raíz nueva. Si se solicita el preset sobre un principal antiguo incompatible, el puente falla sin migrarlo ni crear otro; hay que elegir un principal estricto explícitamente. El routing actualizado debe estar cargado: descubrir el YAML nuevo no basta para habilitar la garantía.

Un cierre nativo `completed` sin pasos del asistente se informa como **`empty-response`**, con resultado no confirmado y el motivo original conservado. No se inventa una causa de cuota. La lectura del historial tiene un presupuesto de 30 segundos y 64 páginas por defecto; la espera de la tarea además limita lecturas y monitor al plazo restante. Agotar esa espera devuelve `pending` con la misma sesión y solicitud, sin cancelar, reenviar ni abrir un chat. La compactación automática del modelo y la lectura de su registro son procesos distintos.

El helper conserva su contrato de cierre `status: "ended"`; añade `nativeTurnStatus`, `isError` y `cause` para evaluar el resultado. Si detecta una pregunta escrita devuelve `status: "needs_attention"` y conserva `turnStatus: "ended"`, con el cierre nativo en `nativeTurnStatus`. El MCP mantiene sus estados nativos. Consultar una solicitud con `wait` no acredita que fue enviada: `submitted: true` solo aparece cuando ese flujo acaba de enviarla.

El seguimiento que escribe el puente en `.agents/dsh-handoff.md` se guarda en UTF-8 sin BOM y con LF, también al anexar a un archivo previo con otro final de línea. Los demás archivos conservan las reglas del repositorio de destino; no se normalizan masivamente. Las instrucciones impiden inventar coautorías o nombres de modelos no comprobados.

Para ver el intercambio en el chat que compartiste, el agente debe usar el `sessionId` del JSON. No hace falta crear otro chat. Las solicitudes nuevas del cliente llevan una marca visible **Agente externo**; con `--agent-name` puedes añadir su nombre:

```powershell
node scripts/dsh-agent.mjs --connection acceso.json prompt --agent-name "Mi agente" --text-file tarea.txt --wait-ms 600000
node scripts/dsh-agent.mjs --connection acceso.json context --agent-name "Mi agente" --text-file contexto.txt
```

El contexto externo se identifica también como **contexto**. Los mensajes enviados desde la interfaz muestran **Interfaz** cuando el registro conserva esa señal. Las respuestas del agente principal se identifican como **DSH** y conservan sus herramientas, archivos y controles habituales. Las etiquetas son de la vista y no añaden instrucciones al texto enviado al modelo. Recargar la página carga esta presentación sin reiniciar DSH ni cancelar sus tareas.

Los identificadores `--request-id` explícitos se conservan exactamente y no reciben una marca automática. Los mensajes sin marca ni señal de interfaz no permiten reconstruir quién los envió con certeza: se muestran como **Origen sin identificar**. El nombre de un agente es declarado por quien envía la solicitud; no representa una identidad autenticada separada. Las instrucciones copiadas también explican el formato de la marca para agentes que hacen llamadas HTTP propias.

El vigía independiente conserva avisos aunque se cierre la conexión del agente externo. Comprueba `watcher-status` o `dsh_watcher_status`: `running` confirma que sigue vivo; `health.connected` y `health.complete` indican el estado de la observación. Si está `stopped`, se puede mantener `watch` del helper en un proceso aparte. No inicies otro cuando esté `running` o `unverified`. No responde formularios ni envía tareas, y su estado no confirma la recepción por el agente externo: al reconectar, ese agente debe leer `notifications` y acusar cada lote.

El ejecutable independiente también admite `node .dsh-local/dsh-agy-bridge/watch.mjs watch|status|stop --cwd RUTA_ABSOLUTA`. `stop` solicita el cierre exclusivamente al vigía propietario mediante su identidad interna; nunca mata DSH ni sus agentes. El proceso no instala inicio automático de Windows y termina al cerrar el sistema. Si DSH se reinicia mientras el vigía sigue abierto, busca el descriptor renovado de la instancia y conserva las fuentes de entorno y registro como respaldo; durante la desconexión no puede capturar un formulario efímero que nunca llegue al historial. Tampoco puede despertar por sí solo un modelo externo inactivo.

Las respuestas identificadas incluyen además `priorityDelivery`: un lote separado de preguntas y permisos que no espera a que se lean los pasos normales. Atiéndelo primero y confirma su propio `deliveryId`, además del lote normal. Acusar un aviso prioritario no salta huecos del historial ni acusa otros avisos. `requiresStateCheck:true` indica que es un registro histórico: lee el estado actual de su chat y `pending` antes de responder; puede haber cerrado o haber sido respondido por otra interfaz. Si cualquiera de los lotes tiene `hasMore`, continúa consultando.

### Conectar el puente `dsh` a Claude Code

El puente es un servidor MCP que Claude levanta en cada sesión; no corre dentro de DSH. Para que Claude lo cargue:

1. **Entrada en el proyecto.** El `.mcp.json` del proyecto necesita la entrada `mcpServers.dsh`. Hay una lista para copiar en `.dsh-local/dsh-agy-bridge/claude-mcp.example.json` (ruta absoluta de esta instalación, sin token). También sirve `claude mcp add-json --scope project dsh <JSON_DE_LA_ENTRADA>`. Conservar los demás servidores del archivo.
2. **Aprobarlo (lo hace la persona).** Claude no carga un servidor de `.mcp.json` hasta que se aprueba. Abrir una terminal en la carpeta del proyecto, ejecutar `claude`, escribir `/mcp`, elegir `dsh` y aprobarlo. En la app de escritorio ese panel no está: se hace desde la terminal. Nadie lo aprueba ni escribe esa decisión en nombre de la persona.
3. **DSH abierto con el acceso directo.** Así el puente encuentra el acceso solo (descriptor de acceso renovable) y no hay que pegar el token.
4. **Comprobar.** En una sesión nueva de Claude tienen que aparecer `dsh_delegate`, `dsh_notifications`, `dsh_respond`, `dsh_session_send`, `dsh_cancel`, `dsh_command` y `dsh_goal`. Si falta alguna, la integración no está lista.

El archivo `.agents/mcp_config.json` que genera `/agy` es de Antigravity y no acredita esta conexión. Este perfil no modifica la configuración personal de Claude ni sus aprobaciones.

Un cambio en el código del puente rige en la siguiente sesión de Claude (vuelve a levantar el servidor); no hace falta reiniciar DSH. `dsh_goal` usa el `/goal` que DSH ya tiene, por la misma vía que la interfaz (`commands/execute`).

## Identificar al agente y su modelo

Desde la versión **0.6.0**, el puente conserva la aplicación, el nombre del agente y su modelo externo en cada solicitud nueva. En MCP, registra `dsh_identity` con el mismo `consumer_id` que usas para los avisos y los encargos, más `client`, `app`, `agent`, `provider` y `model` cuando los conozcas. Puedes omitir cualquier dato desconocido. La identidad se mantiene por consumidor durante esa conexión; al reconectar, vuelve a declararla. El registro no envía tareas ni cambia el modelo de DSH. El nombre recibido en `clientInfo` al conectar identifica una declaración del cliente; no permite deducir su modelo.

El helper acepta `--agent-client`, `--agent-app`, `--agent-name`, `--agent-provider` y `--agent-model` al enviar tareas o contexto. Estos dos últimos describen al agente externo; `--provider` y `--model` siguen seleccionando el destino en DSH. No rellenes un modelo que no puedas consultar en tu propia aplicación. Los identificadores de solicitud explícitos se conservan exactamente.

La interfaz distingue la identidad externa declarada del modelo registrado por DSH en una respuesta. Cuando solo dispone de una configuración solicitada o de una selección para otro turno, lo indica expresamente. Un mensaje antiguo sin metadatos no permite reconstruir el modelo externo: se muestra como no informado. La atribución visual no autentica a otro agente ni amplía sus permisos.

## Encontrar el trabajo de otro agente

Desde el puente **0.7.0**, `dsh_connection_status` (MCP: `cwd`, `consumer_id`) o `connection-status --cwd RUTA --consumer-id ID` (helper) consultan el vínculo con el principal, los chats en curso, el vigía y los recibos del consumidor. Avisan si la afinidad guardada apunta a un principal distinto de los que están trabajando. No cambian ese vínculo ni crean chats. Las listas están acotadas y conservan conteos y marcas de recorte; un error de lectura conserva el estado desconocido.

`dsh_context_health` con `session_id`, o `context-health --session SESSION`, consulta la presión nativa de ese chat y una página reciente de compactación. Advierte desde el 80% de la ventana observada. No confunde consumo acumulado con tamaño de contexto; si no dispone de la proyección o del historial suficiente lo indica. Estas dos consultas no envían tareas, no compactan, no arrancan otro vigía ni registran recepción de avisos. Un proceso MCP anterior debe reconectarse para cargar las herramientas nuevas.

La vista de actividad conserva los errores nativos de cuota o tiempo agotado. Cuando dispone del turno completo y un cierre normal no contiene ninguna respuesta confirmada, lo señala como error sin atribuirle una causa inventada. Una página parcial no basta para clasificarlo así.

Pulsa **Actividad** en la cabecera del chat; la barra lateral contraída ofrece también su icono. Puedes entrar desde **Ver actividad** en el panel de acceso. La lista muestra primero los chats que DSH registra en ejecución; busca los demás por título, carpeta o identificador. Incluye los encargos antiguos que se crearon por la API y quedaron fuera de los grupos del proyecto.

La barra lateral muestra el nombre del principal y sus subsesiones en un árbol compacto, con los nombres de las tareas y puntos de estado. La flecha pliega los hijos; el título abre el principal. Puedes abrir un hijo y volver al principal; el árbol sigue mostrando la misma familia y marca el chat seleccionado. Si el principal todavía no tiene hijos, no añade un bloque vacío. Actividad permite buscar las subsesiones por el nombre de su tarea. Si falla la consulta del catálogo, **Reintentar** vuelve a consultarlo sin enviar trabajo al agente.

Al elegir un chat se abre su conversación y se muestran su estado y salida publicada. **Pasos y salida de DSH** despliega respuestas, notas y resultados de herramientas; **Detalles del chat** muestra su identificador y carpeta. Abrirlo solo cambia la vista: no envía instrucciones, cancela turnos ni crea otra conversación. El panel distingue ejecución, respuesta en curso, mensajes pendientes, preguntas, permisos y desconexión. La barra sobre el editor solo aparece cuando hay actividad o un aviso. La lista muestra hasta 80 chats inicialmente y permite mostrar más; la búsqueda consulta todos.

La herramienta `monitor_output` entrega completo el texto nuevo de un trabajo, con cursor acumulado de caracteres; para un subagente el cursor es un índice de eventos. No recupera texto de un trabajo que otra herramienta ya haya consumido.

El panel de acceso prioriza **Copiar acceso e instrucciones**. Dirección, puerto, PID, chat y token están dentro de **Datos de conexión**; el token permanece oculto hasta que se elige mostrarlo. Allí también está **Copiar JSON**.

El agente externo puede estar trabajando en otra aplicación sin haber enviado nada a DSH. Este panel muestra lo que DSH registra y publica; no observa la conversación privada ni el proceso del agente externo. **Origen sin identificar** no impide abrir el chat ni ver su actividad.

El acceso conserva el **chat principal** desde el que se compartió. Si se abre desde una subsesión, el paquete identifica su principal y conserva también el chat desde el que se abrió. Las tareas se envían al principal; el coordinador usa sus herramientas nativas de subagentes para crear las subsesiones vinculadas.

El puente de Antigravity reutiliza el principal guardado para el proyecto, incluso después de terminar una tarea, fallar, agotar una espera o reconectarse. `/agy` guarda el chat de origen; `bind` hace lo mismo con el acceso copiado. `dsh_delegate` acepta `session_id` para elegir y recordar otro principal de la misma carpeta. Solo si no hay origen ni principal guardado crea uno y lo conserva para los siguientes encargos. `new_session: true` pide expresamente otro principal; no se combina con `session_id`.

Si el principal guardado desaparece o pertenece a otro proyecto, la solicitud devuelve un error para que se elija un destino válido. No crea otro como respaldo. La respuesta conserva `sessionId`, `requestId` y ubicación, y los encargos llevan la marca **Agente externo · Antigravity**. Los historiales anteriores se conservan; no se convierten artificialmente en subsesiones.

Una espera agotada solo indica que el puente todavía no confirmó el resultado. No afirma si el modelo sigue trabajando. Los errores terminales, como un límite de uso del proveedor, se conservan como fallos y pueden consultarse con `dsh_session_read`.

La vista se actualiza al recargar la página de DSH. El cliente externo carga el puente nuevo al reconectar su servidor MCP; deja terminar sus encargos activos antes de hacerlo. El emisor de acceso automático y los nuevos controles del host requieren que DSH cargue sus módulos actualizados en un arranque libre. No se interrumpen agentes para forzar esa activación.

## Estado verificado (13/10/2026)

- **Codex**: funciona. El runtime fijado (codex-cli 0.153.4) **no acepta `gpt-6.1-sol`**, el modelo que la app de Codex escribió en `~/.codex/config.toml`. Por eso cada instancia fija un modelo compatible (`gpt-6-astra`, `gpt-5.6-sol`, `gpt-5.6-luna`). Probado en vivo, incluida la escritura dentro del sandbox.
- **Claude Code** (estado del 13/10/2026; el panel de Proveedores muestra el actual): el login del CLI recibía **403 «Your organization has disabled Claude subscription access for Claude Code»**. Es un estado de la cuenta, no del perfil. Opciones: `claude auth logout` y luego `claude auth login`, revisar la cuenta en claude.ai, o usar una clave de Console: define `DSH_CLAUDE_CODE_API_KEY` en tu entorno antes de iniciar DSH y se pasará al hijo como `ANTHROPIC_API_KEY`. Mientras tanto, `subagent_claude_api` ofrece modelos Claude por API.
- **Prueba en vivo**: `pnpm agents:live` (o `node scripts/probe-native-live.mjs codex-luna claude-haiku`) envía una tarea mínima a cada proveedor nativo. Gasta poca cuota.
- **Rutas de `subagent`**: el preset `multi-agent` es el predeterminado. Además se permiten `openai-codex` (suscripción ChatGPT), Claude, Gemini y GPT vía Zenmux, Mimo y `google/gemini-4-argon` (este último requiere `GEMINI_API_KEY`). Las rutas `commandcode/*` siguen en la lista, pero ese proveedor no está instalado en este perfil.
- **No ejecutes dos instancias de DSH a la vez** con el mismo `~/.dsh`: el almacenamiento es «la última escritura gana» y cada proceso guarda su copia completa en memoria. Durante la prueba, una segunda instancia dejó vacío `storages/workspace.json`. Para reconstruirlo desde el historial: cierra DSH, cambia `"initialized": true` por `false` en ese archivo y vuelve a iniciar. Tampoco edites archivos de `~/.dsh/storages` con DSH abierto.

## TOS

- **Anthropic** (revisado el 22/12/2026 en [autenticación y uso de credenciales](https://code.claude.com/docs/en/legal-and-compliance), [guía de marca del Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), [política de uso](https://www.anthropic.com/legal/aup) y [créditos mensuales de API](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)):
  - **Permitido:** ejecutar el binario oficial de Claude Code, sin modificar, con tu propio inicio de sesión y para tu uso personal. Es lo que hacen `subagent_claude_*`; consumen los límites normales de tu plan.
  - **No permitido:** ofrecer el inicio de sesión de claude.ai dentro de otra aplicación, o recibir, guardar o reenviar sus códigos y tokens. Por eso **Proveedores → Claude Code** abre la ventana del programa oficial y CLDESH no ve ni la dirección ni el código.
  - **Bloqueado en CLDESH:** el método «Anthropic (Claude Pro/Max)» del editor de Modelos. Queda solo la clave API. Si guardaste una sesión así antes, el panel de Proveedores te avisa para que la quites.
  - Para usar Claude como modelo principal o como agente de CLDESH hace falta una clave API (Console, Bedrock, Vertex o un gateway como Zenmux). Los planes Max, Ultra y Team incluyen un crédito mensual de API que va a una organización de Console y se usa con la clave de esa organización.
  - **Marca:** se puede decir en texto que CLDESH ejecuta Claude Code; no se puede usar su mascota, su arte ASCII ni parecer un producto de Anthropic.
- **OpenAI**: `subagent_codex*` usa el binario oficial de Codex con tu login (cubierto). `dsh-codex-subscription` usa tu cuenta de ChatGPT dentro de DSH; OpenAI lo ha tolerado públicamente en harnesses de terceros, pero no hay un texto contractual que lo garantice. La alternativa sin ambigüedad es una clave API.
- No compartas este perfil ni ofrezcas estos accesos a otras personas.

## Configurar Claude Code manualmente

- Abre **Proveedores → Claude Code → Iniciar sesión**, que muestra la ventana del programa oficial, o ejecuta `claude auth login` en una terminal. No pongas una clave en el prompt.
- Tus agentes de usuario y proyecto siguen en `~/.claude/agents` y `<proyecto>/.claude/agents`. Los Skills y MCP siguen la configuración de Claude Code, incluidos los archivos de proyecto y `CLAUDE.md`.
- Para fijar un modelo, agrega `model: <modelo>` en la fila `subagent-claude-code` de `.dsh-local/dsh-native-agents/cordis.patch.yml`. Si lo omites, se respeta el modelo nativo.
- Se usa `permissionMode: auto`: el clasificador nativo decide permisos. Las operaciones rechazadas se informan como errores; no se omiten silenciosamente.
- Si usas una clave API en lugar de cuenta nativa, el backend elimina claves ambientales por defecto. Configura explícitamente `env` en esa fila con `ANTHROPIC_API_KEY: !!js process.env.ANTHROPIC_API_KEY`, después de definir esa variable tú mismo. No escribas el valor literal en YAML.

## Configurar Codex manualmente

- Ejecuta `codex login` o tu flujo nativo de inicio de sesión.
- Se conservan `~/.codex/config.toml`, los Skills, MCP y agentes configurados allí y los `AGENTS.md` del proyecto.
- Puedes fijar `model: <modelo>` en la fila `subagent-codex` del mismo archivo de bundle. Sin ese campo, se usa la configuración nativa.
- Se usa `permissionMode: approve-for-me`: sandbox `workspace-write` y revisión automática de permisos. No se activa acceso sin sandbox.
- Para API, configura explícitamente `OPENAI_API_KEY` en `env`, como muestra el bloque siguiente. El proveedor nativo conserva las opciones de conexión de Codex; no copia claves de DSH automáticamente.

La forma válida del bloque YAML (agregado dentro de `config`) es:

```yaml
env:
  OPENAI_API_KEY: !!js process.env.OPENAI_API_KEY
```

En Claude Code usa el mismo bloque con `ANTHROPIC_API_KEY` y sólo después de definir esa variable. Los valores literales de claves no se guardan en el bundle.

## Configurar Gemini 4 Argon manualmente

La ruta **Google Gemini (configuración manual)** ya existe. El adaptador Google nativo mantiene las firmas de razonamiento de llamadas a herramientas. Un parche local de pi-ai añade el reconocimiento de `gemini-4-argon` y sus niveles `low`, `medium` y `high`.

1. Abre la configuración de **Modelos** en DSH y edita el proveedor `google`.
2. Guarda tu clave de Google en la referencia `GEMINI_API_KEY` mediante el editor de credenciales del proveedor. También puedes definir tú esa variable antes de iniciar DSH. No la escribas en estos archivos ni en el chat.
3. El modelo es `gemini-4-argon`. DSH ofrece razonamiento bajo, medio y alto. La herramienta fija `subagent_gemini` usa Zenmux; para usar esta ruta directa, utiliza `subagent` con `provider: google`, `model: gemini-4-argon` y `reasoning_effort: low|medium|high`.
4. Agrega la ruta a la selección de modelos de subagentes en DSH, o ejecuta `node scripts/activate-multi-agent.mjs` para agregarla sin tocar claves.

Si usas Gemini mediante Zenmux, OpenRouter u otro gateway, crea o edita ese proveedor manualmente en **Modelos**, usa el identificador exacto que ese proveedor anuncie y agrega esa pareja proveedor/modelo a las rutas de subagentes. La herramienta `subagent` puede usar esa ruta. `subagent_gemini` apunta a `zenmux` / `google/gemini-3.1-pro-preview`; cámbialo en `agentOptions` del preset (y en `.dsh-local/dsh-api-agents/preset.fragment.yml` para reconstrucciones).

## Otros agentes API

Configura el proveedor en **Modelos**: endpoint, protocolo compatible, referencia de credencial y modelos. El adaptador admite catálogos nativos y gateways OpenAI Chat Completions, Responses y Anthropic Messages. Usa modelos con llamadas a herramientas para tareas que editan código.

Agrega el modelo a la configuración de selección de subagentes. Alternativamente, después de configurarlo, ejecuta:

```powershell
node scripts/activate-multi-agent.mjs --allow proveedor identificador-del-modelo
```

Cada agente API recibe las herramientas DSH del preset. El proyecto aporta `AGENTS.md`, `CLAUDE.md`, `.agents/skills` y `.dsh/skills`; también se descubren los Skills de usuario de `~/.claude/skills` y `~/.codex/skills`. Los Skills de proyecto de Claude Code siguen disponibles dentro de su subagente nativo.

## Ejemplos para el chat

- «Usa mi agente de Claude Code `revisor` para revisar este cambio y Codex para proponer las correcciones. No hagas commit ni push.»
- «Consulta `list_subagent_models`, elige mi modelo API y delega la implementación a un subagente. Verifica el diff y ejecuta las pruebas.»
- «Delega el análisis a Gemini 4 Argon con razonamiento medio y usa Codex para implementar. Incluye en cada tarea el directorio, los archivos permitidos y la prohibición de commit y push.»

Los backends nativos reciben una tarea independiente, no todo el historial del chat. Identifica en esa tarea el agente de Claude que quieres usar y las restricciones del proyecto.

## Comandos dentro del mensaje

Puedes escribir `/goal`, `/grill-me`, `/learn`, `/loop`, `/review`, `/security-review`, `/init`, `/plan` y `/schedule` en cualquier parte del mensaje, varios a la vez y junto con skills. Por ejemplo, `arregla el login /goal /grill-me /learn` crea el objetivo «arregla el login», te interroga antes de tocar nada y guarda las lecciones al terminar.

El color es la señal: **lo que se pinta se aplica**. El mensaje se envía tal cual lo escribiste.

Un solo comando al principio funciona como siempre (`/goal pausa`, `/learn list`, `/grill-me la migración`). `pausa /goal` también pausa el objetivo. Los demás comandos (`/clear`, `/status`, `/deny`…) solo valen al inicio; en medio quedan como texto y sin color. Para nombrar un comando sin que se aplique, ponlo entre comillas invertidas.

## Ajustes, modelos y proveedores

- **Abrir Ajustes:** escribe `/ajustes` en el chat o búscalo con **Ctrl+P**. `/config` abre el archivo YAML, no la ventana de Ajustes.
- **Gestionar o conectar cuentas:** **Proveedores** en la barra lateral abre **Gestionar**. `/connect` abre **Conectar** directamente.
- **Elegir el modelo del chat:** en la tarjeta de un proveedor conectado con modelos, pulsa **Elegir modelo para el chat**. El selector se filtra por ese proveedor y no cambia tu modelo hasta que elijas uno. Si no puede abrir el selector, Proveedores se mantiene abierto. **Configurar modelos visibles** solo cambia cuáles aparecen en la lista.
- **Preparar una delegación:** en **Ajustes → Subagentes → Modelos permitidos**, usa **Conectar proveedor** si necesitas añadir una cuenta. Conectarla no autoriza por sí sola ningún modelo para delegar.
- **Configurar respaldos:** **Ajustes → Rotación** y el acceso lateral **Rotación** muestran el mismo formulario y el mismo historial. En la vista lateral puedes volver al chat con **Volver al chat**.

## Modelos de OpenCode y Cline

La integración conecta los mismos proveedores directamente a DSH; no exporta sus cuentas ni ejecuta sus agentes como si fueran un modelo. El catálogo de origen sirve para revisar correspondencias exactas de proveedor y modelo. Estar listado no demuestra autenticación, acceso gratuito ni cuota.

La conexión se hace desde Proveedores con una cuenta o clave introducida por la persona en DSH. Las suscripciones y ofertas exclusivas de una aplicación no se transfieren: sin una ruta directa compatible, el modelo se muestra sin correspondencia y no se sustituye por otro.

### Modelos gratuitos de OpenCode y Cline

Los gratuitos de las dos aplicaciones **solo funcionan dentro de ellas**. OpenCode lo documenta así: «Free-tier chat models require OpenCode». Cline los ofrece como promociones dentro de sus propios proveedores y pide cuenta de Cline. Ninguna de las dos publica una API para que otra herramienta use su capa gratuita, así que DSH no puede ofrecerlos como modelo de chat.

Lo que sí funciona desde DSH es delegarles el trabajo:

1. Elige el modelo gratuito dentro de la aplicación (`FREE` en el selector de Cline; el selector de modelos de OpenCode).
2. Pide la tarea en el chat y usa `subagent_cline` o `subagent_opencode`. La aplicación la ejecuta con su propio modelo y devuelve el resultado.

DSH no ve ni copia esas credenciales, y no elige el modelo por ti.

## Verificar y mantener

```powershell
pnpm agents:doctor
pnpm agents:verify
pnpm agents:test
```

La suite usa dos procesos de prueba a la vez para evitar la saturación observada al arrancar varios navegadores y hosts en Windows. El evaluador `node scripts/evaluate.mjs` incluye los tipos del servidor, cliente y pruebas de `dsh-subagent-routing`, además de los de `dsh-extra-tools`. Son 19 criterios; el chequeo ampliado de pruebas también corre con `--quick`. `--quick` o `--only` producen una evaluación parcial, aunque los criterios seleccionados pasen.

`node scripts/build-multi-agent.mjs --check` compara las tres salidas del generador sin escribirlas; informa diferencias con código 1. El generador conserva ahora las herramientas, wrappers y grupos del preset actual, comprobados en una copia y un Host temporal. Siguen existiendo diferencias de comentarios y formato: no se debe regenerar el perfil personal solo para borrarlas. El preset estricto tiene su propio comprobador `node scripts/build-bridge-flash-preset.mjs --check`.

Estas comprobaciones son locales y no ejecutan modelos con tus claves. La verificación del transporte Gemini usa credenciales ficticias y respuestas simuladas, incluyendo llamadas a herramientas y sus firmas. Debes iniciar sesión/configurar claves manualmente antes de una delegación real; no se ha comprobado la disponibilidad, cuota ni aceptación de tus cuentas.

`pnpm peers check` informa peers ausentes porque este perfil recibe servicios del DSH instalado globalmente y tiene `autoInstallPeers: false`. `agents:verify` comprueba las 21 restricciones peer de las tres integraciones nuevas contra las versiones reales del host y monta el preset con sus servicios. No se instalaron copias adicionales de esos servicios para silenciar el diagnóstico de pnpm.

La activación depende del componente: la interfaz se actualiza al recargar la página; el helper carga su código en la siguiente invocación; un servidor MCP o vigía ya abierto conserva el módulo cargado hasta reconectarlo o reiniciarlo individualmente. Los cambios del servidor que DSH ya cargó requieren reiniciar DSH cuando sus chats estén libres. Al actualizar DSH, compara el preset con la versión nueva de `standard` antes de ejecutar `node scripts/build-multi-agent.mjs`: el comando reconstruye el preset y sobrescribe las personalizaciones de ese archivo. El parche está fijado a pi-ai `0.85.1` para que una actualización no lo elimine silenciosamente.

Hay un respaldo de los cuatro archivos iniciales del perfil en `.dsh-local/backups/before-multi-agent`. No se hizo commit ni push.

Fuentes: [integraciones oficiales de Codex](https://developers.openai.com/blog/codex-as-a-platform), [modelo Gemini 4 Argon](https://ai.google.dev/gemini-api/docs/models/gemini-4-argon) y los README de los proveedores oficiales instalados en `node_modules/@deepseek-ai/dsh-subagent-claude-code` y `node_modules/@deepseek-ai/dsh-subagent-codex`.
