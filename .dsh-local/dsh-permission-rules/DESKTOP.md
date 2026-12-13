# Permisos de escritorio en Windows

| Herramienta | Política por defecto | Valores que pueden coincidir con una regla |
| --- | --- | --- |
| `desktop_windows` | Lectura | `list`, `title:…`, `process:…` |
| `desktop_screenshot` | Lectura; genera un artefacto local | `primary` o `window`, `title:…`, `pid:…` |
| `desktop_clipboard` | `read` fluido; `write` pide confirmación | `read`, `write` |
| `desktop_window_control` | Confirmación por llamada | `focus`, `minimize`, `maximize`, `restore`, `close`, `title:…`, `pid:…` |
| `desktop_input` | Confirmación por llamada | `click`, `double_click`, `right_click`, `move`, `scroll`, `type`, `hotkey`, `title:…`, `pid:…` |

Por ejemplo, `/deny desktop_screenshot *` deshabilita las capturas y `/ask desktop_clipboard read` exige confirmación también para leer. Una regla `deny` prevalece; ninguna regla `allow` elimina la confirmación de las acciones que modifican el escritorio. Si el chat no tiene un canal de aprobación, se rechazan sin ejecutarse. Los patrones evalúan los selectores enviados, no las propiedades de la ventana antes de resolverla; usa `*` para bloquear una herramienta completa. No se evalúa como patrón el texto tecleado o del portapapeles.

El escritorio es el de la sesión interactiva de Windows del servidor, no el del navegador remoto. Los títulos, el portapapeles y los píxeles pueden contener información privada. No se intenta inferir ni ocultar secretos en una imagen; una captura devuelve solo metadatos y la ruta local, no la imagen ni el título. Cada PNG queda en una carpeta temporal exclusiva `cldesh-capture-*` del sistema; elimina esa carpeta cuando ya no necesites el archivo. No se admiten rutas elegidas por el agente.

La captura de ventana depende de que la aplicación pueda dibujarse con `PrintWindow`. Las acciones interactivas fallan si el selector es ambiguo; la entrada exige la ventana en primer plano y, para el puntero, un punto visible de la misma. No automatices mientras la persona usa el mismo escritorio. `close` solo solicita el cierre: puede aparecer un diálogo de guardado.
