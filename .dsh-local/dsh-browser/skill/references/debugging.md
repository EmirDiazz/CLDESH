# Depuración web en CLDESH

El backend interno captura solicitudes y consola durante la vida de la pestaña. La captura ordinaria no modifica el tráfico. Usa solo estas acciones de `bsk_inspect(action: "debug")`:

- `capabilities`: acciones, límites y filtros disponibles.
- `start` / `stop`: marca el intervalo de una reproducción manual.
- `status`: cuenta solicitudes pendientes, fallidas y mensajes retenidos.
- `requests`: lista metadatos con filtros por URL, método, estado, tipo, estado de captura y `kind=business`.
- `request`: inspecciona una solicitud concreta y, cuando está disponible, partes de su cuerpo.
- `console`: consulta mensajes retenidos; filtra con `runId`, `level` (`error`, `warning`, `info`, `log`, `exception`) y `text` (subcadena sin distinguir mayúsculas).
- `performance`: lee métricas del documento principal: navegación, pintado, nodos, viewport, tamaño desplazable, desbordamiento horizontal, memoria si Chromium la publica y los cinco recursos más lentos.

La pestaña retiene hasta 500 solicitudes y 200 mensajes de consola. Un intervalo de captura marca un tramo de esa retención; no recupera eventos anteriores a `start`. Comprueba truncamientos, estados y datos ausentes antes de concluir.

No están disponibles exportación, reglas de bloqueo/modificación/mock, replay, operaciones grabadas, páginas, agregados, duplicados, espera por comando ni fijar solicitudes. No reintentes esas acciones ni simules su resultado. Las descargas se bloquean y solo aparece un aviso.

En la vista en vivo, **Inspector** (Ctrl+Mayús+I) muestra consola, red, almacenamiento, página y marcos, y el último elemento señalado. El detalle de red muestra solo cabeceras filtradas y vistas previas redactadas cuando están disponibles. El almacenamiento muestra claves, tamaños y metadatos, nunca valores. «Limpiar» vacía la consola de la pestaña activa; «Enviar al chat» añade una referencia al borrador.

Los cuerpos y encabezados pueden contener información sensible. Lee únicamente lo necesario para la tarea autorizada y no copies tokens, cookies ni credenciales.
