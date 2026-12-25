# Third-party notices

CLDESH es un perfil comunitario construido **sobre** DeepSeek Harness (DSH).
Los componentes de terceros se consumen como dependencias (npm) o se descargan
verificados al instalar; sus binarios no se redistribuyen en este repositorio.
Esta lista recoge titular y licencia. Ante cualquier conflicto, el texto de
licencia de cada componente prevalece.

## Host y paquetes base

- **DeepSeek (`@deepseek-ai/dsh` 0.3.0-rc.2 y familia `@deepseek-ai/*`)**
  (fijados en `package.json`): MIT, Copyright (c) 2026 DeepSeek.
  El aviso MIT completo viaja en `node_modules/@deepseek-ai/dsh/LICENSE` tras
  `pnpm install`. Los parches de `patches/` modifican paquetes MIT; se
  redistribuyen con este aviso.
- **`@earendil-works/pi-ai`**: MIT (parcheado en `patches/`).
- **`@opentelemetry/api`**: Apache-2.0.
- **`react`, `react-dom`, `ws`**: MIT.

## Dependencias directas de la comunidad

- **Tencent (`@wxg-prc-cpg/browser-skill-dsh-plugin` 0.7.0)** (BrowserSkill,
  usado por `dsh-browser`): MIT, Copyright (c) 2026 Tencent. `dsh-browser` incluye además una copia sin cambios del plugin 0.4.1 (mismo upstream, MIT) en `.dsh-local/dsh-browser/lib/upstream-browserskill-041/`, con su `LICENSE` y `NOTICE.md`, porque la 0.7.0 ya no registra las herramientas `bsk_*`.
- **`dsh-better-sidebar` 0.35.1** (dsh-external): MIT; incluye un parche local.
- **`dsh-codex-subscription` 3.3.2** (WSL043): MIT. Plugin comunitario de
  terceros; no está respaldado por OpenAI. Ver «Riesgos por proveedor» en el README.
- **`dsh-thinking-levels`** (drscrewdriver): MIT.
- **`dshmarket`** (fkysly): MIT.

## Motores descargados al instalar (no versionados)

- **ArtCraft (storytold): WordCraft 0.10.0, GridCraft 0.11.1, DeckCraft 0.10.0**:
  MIT **or** Apache-2.0, Copyright (c) ArtCraft Team. Se descargan de sus
  releases con `scripts/install-craft.ps1` (SHA-256 y firma Authenticode) a
  `.dsh-local/vendor/craft/` (ignorado por git). Las fuentes embebidas en esos
  binarios llevan licencia **SIL Open Font License 1.1** (texto `OFL-*.txt` en
  cada bundle de vendor): obligación aplicable solo si se redistribuyen los binarios.
- **Cline CLI** (`scripts/install-cline.ps1`, npm `@cline/cli-windows-x64` con
  hash fijado): Apache-2.0 (ver `license`/`licenseUrl` en
  `.dsh-local/dsh-external-agents/cline.json` e `installed.json`).

## Iconos y marcas de proveedores

- Los paths de logos de proveedores vienen de **Simple Icons (CC0-1.0)** y,
  para Groq, de **@lobehub/icons-static-svg (MIT)** (`dsh-provider-logos`).
  CC0/MIT cubren el copyright del icono. **No** cubren las marcas subyacentes:
  los nombres y logos de Anthropic, OpenAI, Google, DeepSeek, X y demás
  proveedores pertenecen a sus respectivos dueños, se citan solo de modo
  nominativo para identificar servicios compatibles, y su inclusión no implica
  afiliación, patrocinio ni respaldo.

## Skills locales

- **antislop** (Miqdad Badjuber): MIT.
- **web-quality-skills** (Addy Osmani): MIT (textos
  `LICENSE-web-quality-skills` dentro de las skills `antislop-human`/`antislop-ui`).
- **thermos** (Cursor): MIT.
- **systematic-debugging** (Jesse Vincent): MIT.
- **sharp-edges** y **fp-check** (Trail of Bits): CC BY-SA 4.0
  (https://creativecommons.org/licenses/by-sa/4.0/), desde
  https://github.com/trailofbits/skills (commit
  `149d7b21f4067765b82e67029730b42d228ef4b4`). Se incluyen adaptadas para
  CLDESH: los cambios locales están documentados en el
  `INSTALL-MANIFEST.json` de cada carpeta, que conserva su `LICENSE`
  (CC BY-SA). Esas dos carpetas se licencian bajo CC BY-SA 4.0; el resto del
  repositorio sigue la licencia MIT de `LICENSE`.

### Skill no incluido en esta publicación

`modern-web-guidance` **no se incluye** porque su paquete no trae licencia
confirmable (solo un build compilado con `skill-version.txt`, sin archivo de
licencia ni atribución). No redistribuirlo hasta confirmar origen y licencia
upstream. El perfil lo trata como opcional: si no está instalada, se anota
como pregunta abierta (ver la persona del preset).

## Sin afiliación

CLDESH is an independent community profile built on DeepSeek Harness (DSH),
with no affiliation or endorsement from DeepSeek, Anthropic, OpenAI, Google
or any other provider named here. All trademarks belong to their owners and
are mentioned only to identify compatible services that you connect with your
own account or API key.
