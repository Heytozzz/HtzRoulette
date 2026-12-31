# HtzRoulette

Ruleta de sorteos que toma participantes automáticamente desde el chat de Twitch.

## Cómo funciona (MVP)

1. Abre la app.
2. Escribe el nombre del canal de Twitch (sin el `#`) y pulsa **Conectar**.
3. Pulsa **Aceptar ingresos** para permitir que la gente entre con `!join` (o el comando que configures). Pulsa **Detener ingresos** para cerrar el sorteo y que ya nadie más pueda entrar.
4. Pulsa **Girar** para elegir un ganador al azar.
5. Pulsa **Reiniciar lista** para vaciar la lista de participantes y empezar de nuevo.

La conexión al chat es de solo lectura y anónima: no hace falta iniciar sesión ni token de Twitch para este MVP.

## Temas e imágenes personalizadas

Junto al `.exe` portable encontrarás una carpeta `themes/` (con un tema `ejemplo` ya creado). Puedes agregar tus propios temas así:

```
themes/
  mi_tema/
    bg/         <- imágenes de fondo para la app (se elige una al azar)
    roulette/   <- imágenes para la ruleta (se eligen al azar)
```

Formatos soportados: png, jpg, jpeg, gif, webp.

**Tamaños sugeridos:**
- Fondo (`bg/`): 1920x1080 (16:9), o al menos 1280x800.
- Ruleta en modo "Imagen por jugador" (`roulette/`): 256x256 o 512x512, cuadrada, PNG con transparencia si quieres que se recorte bien.
- Ruleta en modo "Imagen completa" (`roulette/`): 1000x1000 o 1200x1200, cuadrada (se recorta a círculo).

Selecciona el tema y el modo de imagen de la ruleta desde el botón de engranaje (⚙) → Aspecto.

## Versión web (sin descargar nada)

Además del `.exe` de escritorio, el repo incluye una versión 100% web en la carpeta `web/` — corre en cualquier navegador, sin instalar nada, y se conecta al chat directo desde el navegador.

### Conectar el chat (Twitch, Kick y TikTok)

Las conexiones están en el botón de engranaje (⚙) → **Conexiones**. Se pueden tener varias a la vez: todas alimentan la misma lista y un mismo nombre solo entra una vez.

- **Twitch:** escribe el canal y pulsa **Conectar**. No hace falta iniciar sesión.
- **Kick:** igual que Twitch. Usa el chat público de la web de Kick, que no es una API documentada: si Kick lo cambia, habrá que actualizar `KICK_SOCKET_URL` en `web/app.js`.
- **TikTok:** TikTok no ofrece una API pública para leer el chat del LIVE, así que hace falta la app de escritorio [TikFinity](https://tikfinity.zerody.one/) abierta en el mismo equipo y conectada a tu LIVE. El navegador puede pedir permiso para acceder a apps locales.

En la whitelist de comandos de mod, un nombre solo se refiere a Twitch; para las otras plataformas escribe `kick:usuario` o `tiktok:usuario`.

**Configuración única (una sola vez):** en GitHub, ve a `Settings` → `Pages` → en "Build and deployment" → "Source" elige **GitHub Actions**. Después de eso, cada push a `main` que toque la carpeta `web/` la publica automáticamente en `https://heytozzz.github.io/HtzRoulette/`.

Diferencias con la versión de escritorio:
- No hay carpeta `themes/` en disco: los temas (fondo + imágenes de la ruleta) se crean y se guardan directamente desde la app, en el propio navegador (IndexedDB). No se suben a ningún servidor y solo están disponibles en ese navegador/dispositivo.
- Todo lo demás (modos de ruleta, sub bonus, exportar/importar, paletas, aceptar/detener ingresos) funciona igual que en la app de escritorio.

### Varias ruletas y sorteos guardados (versión web)

Encima de la ruleta hay una pestaña por cada ruleta abierta. **+ Nueva ruleta** abre otra, y al cambiar de pestaña cada una conserva por su cuenta participantes, subs, porcentajes, eliminados, ganadores, resultado y opciones de los grupos "Sorteo" y "Subs". No hace falta guardar para cambiar, y el progreso sigue ahí al recargar la página. No se puede cambiar mientras la ruleta gira. Quien entra desde el chat va a la ruleta que está en pantalla, que es también la que muestran los overlays.

Cerrar una pestaña (×) no borra nada: la ruleta sigue en el selector de encima de la lista, salvo que estuviera vacía. Para borrarla: ⋯ → **Borrar sorteo**.

**Guardar** marca un punto al que volver con **Reiniciar sorteo**. Un punto (●) indica cambios desde el último guardado. Todo queda en el navegador y se incluye en el respaldo.

**Reiniciar sorteo** vuelve al último guardado y devuelve a la ruleta a eliminados y ganadores. **Vaciar lista** quita a todos. Las dos acciones se pueden deshacer durante unos segundos. El botón ↩ junto a cada eliminado lo devuelve al sorteo. Desde el chat, `!htz guardar sorteo <nombre>` y `!htz cargar sorteo <nombre>` usan los mismos sorteos.

### Porcentajes (versión web)

El interruptor **Porcentajes**, en el grupo "Sorteo", da a cada participante su probabilidad de salir en el giro. Está apagado por defecto y cada ruleta tiene el suyo. Funciona como en la ruleta de premios (abajo), con dos diferencias: lo que no se escribe a mano se reparte por cupos, así que quien tiene varios conserva su ventaja, y al apagarlo se recuerda lo escrito. En Eliminatoria, el porcentaje es la probabilidad de quedar eliminado en ese giro. Con varias flechas, cada una se coloca sobre una persona distinta.

### Ruleta de premios (versión web)

El interruptor **Ruleta de premios**, encima de la ruleta, muestra una segunda ruleta junto a la del chat:

- **Ruleta del chat:** recibe a quien entra con el comando y a quien añadas a mano.
- **Ruleta de premios:** solo contiene los premios que escribes. Nadie entra en ella desde el chat.

Cada una tiene su lista y sus resultados, y se gira por separado (clic en la ruleta, o Espacio para la del chat y Mayús + Espacio para la de premios); pueden girar al mismo tiempo. La de premios da siempre un premio por giro: el modo de "Sorteo", las "Reglas", el modo automático, los sorteos guardados y los comandos de chat son solo de la ruleta del chat. Las opciones de "Giro" son comunes. Al desactivar el interruptor, la ruleta de premios conserva su lista. En Overlays hay un enlace propio para ella.

**Porcentajes:** cada premio tiene su probabilidad, y su porción en la ruleta mide lo mismo que ella. El total es siempre 100 %:

- Lo que escribes se queda fijo (en negrita) y el resto se reparte a partes iguales entre los premios sin número propio.
- Si lo que escribes no cabe, los demás se ajustan en proporción.
- Borrar un número lo devuelve al cálculo automático. **Igualar %**, en el menú ⋯, lo hace con todos.
- **+** añade otra unidad del mismo premio sin cambiar su porcentaje.

**Quitar los que ya salieron:** cada premio que sale pierde una unidad y, si era la última, deja la ruleta; los porcentajes se recalculan. Se puede devolver con ↩ o, todos a la vez, con **Reiniciar**.

### Reglas, historial y presentación (versión web)

- **Excluir a quien ya ganó:** quien aparece en el historial no puede entrar desde el chat y se quita de la ruleta al girar.
- **Confirmar en el chat:** el ganador tiene los segundos que elijas para escribir en el chat. Si no responde, se vuelve a girar (en Eliminatoria, su puesto pasa al último eliminado).
- **Resultado a la vista:** al terminar un giro, la ruleta se queda quieta con el ganador marcado hasta el siguiente giro o hasta que cambie la lista. Quien entra durante un giro cuenta para el siguiente.
- **Historial:** fecha, sorteo y ganadores de cada resultado, en el botón "Historial" del panel Ganadores.
- **Modo presentación (⛶):** oculta las opciones y agranda la ruleta.
- **Atajos:** espacio (girar), Mayús + espacio (girar la ruleta de premios), B (barajar), Ctrl+Z (deshacer), / (buscar), M (silenciar), F (presentación).

## Descargar la app

No hace falta instalar Node.js ni Electron en tu PC. Cada vez que se sube un cambio a la rama `main`, GitHub Actions compila automáticamente un `.exe` portable para Windows.

1. Ve a la pestaña **Actions** del repositorio.
2. Entra al workflow más reciente ("Build portable exe") que haya terminado en verde.
3. Descarga el artifact `HtzRoulette-portable`, descomprímelo y ejecuta el `.exe`. No requiere instalación.

## Desarrollo (opcional, solo si quieres correrlo localmente)

```
npm install
npm start
```

## Próximas funcionalidades (roadmap)

- Selección de idioma en ajustes.
- Historial de ganadores.
- Exclusión automática de ganadores anteriores.
- Personalización de colores/sonidos de la ruleta.
- Comandos adicionales (ej. salir del sorteo con `!leave`).
