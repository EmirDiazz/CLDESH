# Selección explícita de subagentes

Paquete local del perfil web. No ejecuta un modelo ni cambia credenciales al instalarse.

## Uso

Tras reiniciar **la instancia existente** de DSH, abre **Tus subagentes** en la barra lateral o **Ajustes → Subagentes**. También hay accesos desde Claude Code/Codex en Proveedores y desde la sección de suscripciones del selector.

Cada casilla identifica **proveedor + modelo exacto + tipo de ejecución**. Puedes buscar y mostrar solo los elegidos. Conectar una cuenta no permite todos sus modelos.

- **Claude Code / Codex nativos**: CLI oficial y su configuración de autenticación, sin prometer que sea una suscripción (el CLI puede estar configurado con una API key).
- **Zenmux / River / otros modelos de DSH**: conexión de ese proveedor; nunca se presentan como Claude Code nativo.
- Los modelos nativos se derivan de los pins literales de `dsh-native-agents/cordis.patch.yml`. No se ejecutan expresiones `!!js` ni se leen credenciales. Herramientas nativas sin un modelo fijado y backends sin un pin conocido se bloquean.
- La selección API ya existente se conserva. La selección nativa comienza vacía: no se habilitan modelos a tu nombre. Puedes quitar cualquier ruta desde el panel.

## Peticiones en el chat

`select_subagent_model({query, provider?, model?})` consulta las rutas reales. No se debe adivinar un proveedor que el humano no especificó.

1. Si hay varios candidatos, pregunta al humano **aunque uno ya esté elegido**.
2. Si hay un único candidato aún no autorizado, también pregunta.
3. Solo una opción exacta ofrecida y respondida a través de `UserQuestionService` habilita esa ruta. Cancelaciones, respuestas inventadas y campos de autorización suministrados por el modelo no conceden nada.
4. No cambia versión/proveedor si no encuentra coincidencias o falla una ruta.
5. Una ruta exacta ya seleccionada y disponible se puede resolver sin preguntar otra vez.

La pregunta habilita solo la combinación elegida para **este perfil**, no todos los modelos del proveedor. Un subagente delegado no puede pedirle confirmación al humano directamente: debe devolver la ambigüedad al padre.

Para modelos de DSH, `authorized_subagent` exige proveedor y modelo exactos y usa la política actual. Esto permite utilizar una ruta recién habilitada sin reescribir el snapshot histórico del `subagent`/`list_subagent_models` original. Por defecto crea un hijo continuable en segundo plano, conserva el límite de profundidad y transmite cancelación; no posee fallback a otra ruta.

## Defensa en runtime

- `ctx.tools.guard` deniega delegaciones genéricas, heredadas, nativas y alias API si la ruta no está elegida. La denegación es monotónica: un pre-listener permisivo no la sobreescribe.
- Se vuelve a comprobar autorización después de resolver metadatos y antes de iniciar un hijo API.
- `agent/request` verifica los hijos DSH (incluidas las rutas internas que lleguen al Host mediante workflow/Ralph), conserva la ruta del primer request y rechaza sustituciones por middleware. Una revocación bloquea el siguiente request del hijo; no cancela una respuesta ya en curso.
- `dsh-model-fallback` conserva su comportamiento para el chat padre, pero no sustituye modelos de agentes delegados.
- Las instrucciones del preset identifican explícitamente `subagent_claude_api` como **Zenmux → anthropic/claude-opus-5**, no Claude Code ni Opus 5.5 nativo. Ante fallo requieren una nueva elección del humano.
- Esto no es una frontera adversarial contra un agente al que el propio usuario haya concedido escritura irrestricta del sistema/configuración. No modifica mecanismos internos del CLI oficial ni cancela procesos nativos ya iniciados. Trabajadores en otro Host requieren el mismo paquete/política allí.

## Persistencia y endpoints

- API/modelos de DSH: namespace existente `subagent-model-selection`, `{enabled, allowedModels:[{provider,model}]}`.
- Nativos: `subagent-routing`, `{nativeRoutes:[{provider,model}]}`.
- `POST /api/dsh-subagent-routing/catalog` devuelve rutas y fallos parciales.
- `POST /api/dsh-subagent-routing/selection/set` acepta `{provider,model,selected}`. Valida el catálogo, persiste solo la ruta exacta con revisión y no sobrescribe namespaces ajenos.
- Envelopes RPC: `client-request` con method `dsh-subagent-routing/<endpoint>`; resultado `{ok:true,value}` / `{ok:false,error}`.

## Módulos (desde el 05/11/2026)

- `wait-agent.js`: montaje del plugin, `wait_agent`, liquidación de `subagent/end` y comandos /retry-agent, /accept-edits, /undo.
- `delete-route.js`: endpoints `POST /api/dsh-subagent-routing/subagents/delete` y `…/subagents/progress` (progreso de las tarjetas), su validación y la espera de `connection` cuando el preset se monta antes que el host web.
- `settlement.js`: presupuesto de texto de `wait_agent`, liquidación única por `subagent/end`, largo del prompt por hijo y rutas alternativas ya autorizadas.
- `subagent-report.js`: informe final (pruebas corridas, archivos, pendientes). `delegation-gate.js`: cola opt-in `DSH_SUBAGENT_MAX_CONCURRENT` / `DSH_SUBAGENT_QUEUE_WAIT_MS` y qué trabajos son shells.
- `lifecycle.js`: estado y resultados de los hijos, vigía de inactividad, cancelación en cascada, borrado (con lápidas contra fines tardíos).
- `slash-commands.js` (/status, /usage, /cost, /context, /agents, /archive, /mcp, /plugins, /skills, /diff, /fork, /effort y el freno E28), `usage-accounting.js`, `context-metrics.js`, `session-fork.js`, `skills-discovery.js`.
- `workspace-tools.js` (`task_board`, worktrees, `monitor_output`, `delete_subagents`, /stop, /ps, /tasks), `task-board.js`, `worktrees.js`, `monitor-output.js`, `native-resume.js`.
- `cross-review.js`: `cross_review` y utilidades de traspaso.
- `commands-f7-f9.js`, `tools-f4.js` y `fusion-f8-f10.js` solo reexportan (rutas viejas por ronda); no agregues código ahí.

## Verificación

`node --test .dsh-local/dsh-subagent-routing/test/*.test.mjs`

Incluye pruebas del cliente, guardas, preguntas, cancelación, revocación, rutas heredadas, requests internos y montaje/disposición con servicios reales Cordis/Settings/UserQuestions/ToolRuntime en memoria. No se lanzan modelos, procesos nativos ni se tocan credenciales.

La prueba visual en `http://127.0.0.1:3080` quedó pendiente: la instancia activa aún no carga este paquete. El panel anterior de proveedores agotó sus RPC a los 15 s y la pestaña de prueba dejó de responder al refrescar. Se exportó evidencia en `browser-baseline.json` y se cerró la sesión de navegador. No se arrancó otra instancia ni se cerró la del usuario.
