# Perfil CLDESH (`web` / `web-next`): frentes, compuertas e invariantes

Lee esta referencia desde `loop-mejoras` únicamente cuando el directorio de trabajo sea un perfil de CLDESH (`cordis.patch.yml` + `.dsh-local/`).

## Frentes habituales de reparto

1. **Interfaz y estilos:** `dsh-claude-ui`, `dsh-model-picker`, `dsh-providers`, `dsh-widgets`.
2. **Paquetes locales restantes:** `dsh-extra-tools`, `dsh-session-tools`, `dsh-browser`, `dsh-office`, `dsh-drive`, `dsh-checkpoints`, `dsh-diff-review`, `dsh-git-worktree`, `dsh-safe-mode`.
3. **Preset y composición:** `cordis.patch.yml`, `package.json`, `.dsh-local/agent-presets/`, `.dsh-local/dsh-api-agents/persona-suffix.md`.
4. **Permisos y seguridad:** `dsh-permission-rules`, `dsh-approval-always`, `dsh-agy-bridge`.
5. **Subagentes y proveedores:** `dsh-subagent-routing`, `dsh-subagent-metrics`, `dsh-native-agents`, `dsh-external-agents`, `dsh-opencode-models`, `dsh-model-fallback`, `dsh-model-rotation`.
6. **Skills y compatibilidad:** `.dsh-local/skills/`, `dsh-claude-compat`, `dsh-browser/skill/`.
7. **Pruebas y scripts:** `scripts/`, `tests/`.

## Línea base y pruebas sin Git

El perfil puede no tener carpeta `.git`. No asumas `git status` ni `git diff`:

- Antes de editar, anota los archivos en alcance con su hash SHA-256 (o marca temporal) para contrastar el estado final.
- `scripts/test-changed.mjs` **no usa Git**: opera por fecha de modificación (`--since <minutos>`) o lista explícita (`--files a,b`). Ejecútalo siempre con `--files <rutas-editadas>` para cubrir paquetes afectados, revisión de tipos y pruebas del perfil.

## Compuertas obligatorias según lo tocado

| Cambio realizado | Verificación obligatoria |
|---|---|
| Cualquier archivo del perfil | `node scripts/test-changed.mjs --files <rutas>` |
| `agent.cordis.yml`, `persona-suffix.md`, `cordis.patch.yml`, `package.json` | `node scripts/build-preset-0.2.mjs --profile-dir . --check` y `node scripts/verify-profile.mjs` |
| `.dsh-local/dsh-claude-ui/lib/client.css` o `client.js` | `node .dsh-local/dsh-claude-ui/scripts/build-client-css.mjs --check` |
| `.dsh-local/dsh-claude-ui/lib/locale-es*.js/json` | `node scripts/build-locale-es.mjs --check` y `node scripts/locale-coverage.mjs --check` |
| `.dsh-local/skills/` o `dsh-browser/skill/` | `node scripts/verify-skills.mjs` |
| `AGENTS.md` | `node --test tests/agents-size.test.mjs` (límite `<= 65536` bytes) |
| Cierre de auditoría amplia | `node scripts/evaluate.mjs` |

## Invariantes críticos del perfil

- **No lanzar CLDESH real en sandbox:** nunca ejecutes `launch-dsh.ps1`, `Start-MultiAgent.ps1` ni `dsh` sobre el `DSH_HOME` personal desde el sandbox del agente.
- **Entornos aislados:** cualquier prueba que arranque el host debe usar un `DSH_HOME` temporal. Nunca fijes `TEMP` dentro del directorio del perfil (fallan `promote-web-next` y `temp-workspace-guard`).
- **Interfaz y `DSH_SELF_ORIGIN_DENIAL`:** el navegador del agente bloquea abrir el puerto vivo de CLDESH. Verifica UI en una vista previa en otro puerto (`node scripts/preview-subagent-ui.mjs 3099`) o en instancia aislada, comprobando tema claro, tema oscuro y ancho móvil (`390x844`).
- **Activación real:** los cambios de cliente se ven al recargar el navegador; los cambios de servidor, `cordis.patch.yml` o preset requieren `/restart` de la persona.
- **Informes:** guarda los informes de corridas con cambios en `.dsh-local/reportes/loop-mejoras-YYYYMMDD-HHMM.md` sin sobrescribir archivos existentes.
