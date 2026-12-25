# BrowserSkill 0.4.1 vendorizado

Origen: paquete npm `@wxg-prc-cpg/browser-skill-dsh-plugin@0.4.1` (licencia MIT, ver `LICENSE`).
Copia sin cambios de `lib/index.mjs` (sha256 `ca0f9c284758b336da38889a33be64d75519e133d4eadf2bcc7a52d7c8f35b63`)
y de `skill/` (`SKILL.md` y `references/`).

Se vendoriza porque la versión instalada en el perfil, 0.7.0, dejó de registrar las herramientas
`bsk_*` (solo publica la skill del CLI `bsk` con daemon y extensión del navegador personal). Esa capa es
la que usa `dsh-browser` para el navegador interno: herramientas, sesiones con dueño, observación y la
skill embebida. `dsh-browser/lib/index.js` monta este módulo en lugar del paquete instalado; la skill del
navegador interno se sigue reemplazando con `dsh-browser/skill/SKILL.md` (`INTERNAL_SKILL_OVERRIDE`).
