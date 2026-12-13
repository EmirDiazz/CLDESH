---
name: skill-creator-cldesh
description: "Crea, audita o mejora skills compatibles con CLDESH (DSH 0.2.x): frontmatter valido, tope de 500 caracteres en description, divulgacion progresiva, herramientas reales de CLDESH, traduccion en locale-es.js y verificacion en host temporal."
disable-model-invocation: true
---

# Creacion y auditoria de skills en CLDESH

Usa esta guia para crear, adaptar o revisar una skill dentro de este perfil (`web-next`) o en un proyecto del usuario.

## 1. Ubicacion y precedencia real

DSH (`@deepseek-ai/dsh-skill-filesystem`) escanea solo un nivel de profundidad (`<raiz>/<nombre>/SKILL.md`) y aplica esta precedencia de menor a mayor rango (gana el numero mas bajo):

1. `<proyecto>/.dsh/skills/<nombre>/SKILL.md` (rango 100): solo para skills especificas de ese proyecto.
2. `<proyecto>/.agents/skills/<nombre>/SKILL.md` (rango 200).
3. `<proyecto>/.claude/skills/<nombre>/SKILL.md` (rango 250..270 via `dsh-claude-compat`).
4. `.dsh-local/skills/<nombre>/SKILL.md` (rango 300 via `customSkillDirs`): skills globales del perfil CLDESH.
5. `~/.dsh/skills/<nombre>/SKILL.md` (rango 400): evitar duplicar aqui skills que ya viven en `.dsh-local/skills/`.

Nunca pongas skills de desarrollo interno de Cordis/DSH dentro de `.dsh-local/skills/` si contaminan otros proyectos; colocalas en `web-next/.dsh/skills/`.

## 2. Contrato de `SKILL.md`

### Frontmatter obligatorio

```yaml
---
name: nombre-en-kebab-case
description: Que hace la skill y cuando activarla en una sola linea clara (maximo 480 caracteres).
disable-model-invocation: true # incluir solo si debe ejecutarse unicamente por pedido explicito
---
```

Reglas estrictas:
- `name`: 1 a 64 caracteres, solo `a-z`, `0-9` y `-`, sin `--`, igual al nombre de la carpeta.
- `description`: una sola linea YAML entre comillas si incluye `:` o caracteres especiales (sin bloques `>` ni `|`), maximo 480 caracteres. El catalogo de DSH trunca a 500 caracteres con `...`, y las pruebas de `dsh-claude-ui` leen `description:` en una sola linea.
- `disable-model-invocation: true`: obligatorio en skills pesadas, auditorias profundas, generadores de skills o workflows costosos. Omitir solo en skills de activacion automatica justificada (depuracion, calidad UI, Office, guia web).
- Sin campos muertos de otros clientes (`allowed-tools`, `context: fork`, `agent:`).

### Cuerpo y divulgacion progresiva

- Manten `SKILL.md` por debajo de 350 lineas cuando sea posible; mueve listas largas, referencias por lenguaje o runbooks especificos a `references/<tema>.md`.
- Referencia archivos locales con rutas relativas (`references/archivo.md`) o con el marcador `Base directory for this skill` que inyecta DSH al cargar la skill. Nunca uses `${CLAUDE_SKILL_DIR}` ni `{baseDir}`.
- Usa nombres reales de herramientas de CLDESH: `read`, `edit`, `multi_edit`, `write`, `grep`, `glob`, `pwsh`, `web_search`, `web_fetch`, `word`, `excel`, `powerpoint`, `show_widget`, `show_pane`, `present`, `bsk_*`, `todo_write`, `task_board`, `ask_user_question`, `report_findings`, `turn_summary`, `subagent`, `subagent_explore`, `subagent_plan`, `subagent_fork`, `select_subagent_model`, `authorized_subagent`, `wait_agent`, `delete_subagents`, `cross_review`.
- Nunca pidas herramientas inexistentes en CLDESH (`Task`, `Agent`, `subagent_type`, `Bash`, `AskUserQuestion`, `TaskCreate`).
- Nunca incluyas rayas largas (`U+2014`) ni relleno de IA.

## 3. Reglas de seguridad para skills externas

Antes de incorporar una skill externa a `.dsh-local/skills/`:
1. Verifica licencia compatible (MIT, Apache-2.0, BSD, CC-BY-SA-4.0 con atribucion y lista de adaptaciones) e incluye `LICENSE` y `INSTALL-MANIFEST.json` con repositorio, commit exacto, hashes SHA-256 y `localChanges`.
2. Prohibido ejecutar descargas en tiempo de ejecucion (`npx -y <pkg>@latest`, `curl | sh`, `pip install` silencioso) o telemetria activa por defecto. Empaqueta el binario o script localmente y desactiva telemetria (`DISABLE_TELEMETRY=1`).
3. Prohibido inyectar instrucciones que debiliten permisos, sandbox, confirmaciones o lectura de secretos/credenciales reales (`settings.yaml`, `.credentials.yaml`, `sessions`).
4. Excluye scripts POSIX que no corran en Windows sin equivalente (`*.sh`) salvo que sean opcionales y documentados.

## 4. Integracion completa en el perfil CLDESH

Cuando agregues, renombres o borres una skill en `.dsh-local/skills/`:

1. **Menu `/` en espanol**: agrega `'description.<nombre>'` en `.dsh-local/dsh-claude-ui/lib/locale-es.js` (maximo 90 caracteres, sin raya larga `U+2014`, sin palabras sueltas en ingles como `the/and/with/for/when/use/your/load`, distinto de la `description` del `SKILL.md`).
2. **Recompilar traducciones**: ejecuta `node scripts/build-locale-es.mjs` y comprueba con `node scripts/build-locale-es.mjs --check` y `node scripts/locale-coverage.mjs --check`.
3. **Prueba de mapa de skills**: actualiza `SKILL_FILES` en `.dsh-local/dsh-claude-ui/test/client.test.mjs` y ejecuta `node --test .dsh-local/dsh-claude-ui/test/client.test.mjs`.
4. **Exportador limpio**: actualiza el listado de skills en `CLEAN_AGENTS_MD` dentro de `scripts/export-clean.mjs` y comprueba `node scripts/export-clean.mjs --no-zip`.
5. **Verificador del perfil**: actualiza y ejecuta `node scripts/verify-skills.mjs` (levanta un host DSH 0.2.x en un `DSH_HOME` temporal, valida carga real, longitud de `description`, politica `modelInvocable` y ausencia de fugas externas).

## 5. Criterio de calidad antes de cerrar

- `SKILL.md` se entiende sin leer otras skills no instaladas.
- Cada ejemplo usa rutas y comandos reales de Windows/PowerShell o multiplataforma.
- La prueba `node scripts/verify-skills.mjs` pasa con salida 0 sin tocar la instancia viva de CLDESH.
