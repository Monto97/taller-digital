# Asistente por voz para recibir vehículos

El mecánico toca **Dictar los datos**, dice algo como *"entró un Cronos, patente a e cuatro ocho dos k t, es de Juan Pérez, 221 555 0143, tiene ciento veinte mil kilómetros y hace ruido al frenar"*, y el formulario de **Recibir vehículo** se completa solo. Revisa y toca uno de los botones de siempre.

## El problema

En el taller la gente trabaja con las manos sucias de grasa. Sacar el celular para tipear patente, nombre, teléfono y motivo es justo lo que hace que el sistema no se use y se vuelva al cuaderno. Hablar no ensucia nada.

## Cómo funciona

```
 Celular del mecánico           Backend (Express)                               Servicios externos
 ────────────────────           ─────────────────                               ──────────────────
 [Dictar] ── audio ──────────▶  POST /api/voz/recepcion
 (webm o mp4)                   1. transcripcion.js ─── audio ────────────────▶ Transcripción (OpenAI, Groq)
                                                    ◀── texto ─────────────────
                                2. extraccion.js ────── texto + esquema ──────▶ Claude (structured outputs)
                                                    ◀── JSON con los datos ────
                                3. voz.service.js: normaliza, valida la patente
                                   y busca patentes parecidas en MySQL
 Formulario completo ◀────────  borrador (no se guarda nada)
       │
 El mecánico revisa y toca "Sí, ya sé qué hacerle"
       │
       └──────────────────────▶ POST /api/ordenes  (el mismo de la carga a mano)
```

| Archivo | Qué hace |
|---|---|
| `backend/src/modules/voz/transcripcion.js` | Paso 1: audio a texto. |
| `backend/src/modules/voz/extraccion.js` | Paso 2: las instrucciones para Claude y el esquema de la respuesta. |
| `backend/src/modules/voz/voz.service.js` | Paso 3 y orquestación: reglas del taller sobre lo que devolvió el modelo. |
| `backend/src/modules/voz/patentes.js` | Distancia entre patentes, para detectar errores de un carácter. |
| `frontend/src/app/core/grabador.ts` | Graba el micrófono con `MediaRecorder`. |
| `frontend/src/app/pages/recibir/recibir.ts` | Botón de dictar, completa el formulario y muestra las dudas. |

## Decisiones de diseño

**1. La IA propone, el mecánico confirma.** El asistente nunca guarda nada: devuelve un borrador que completa el formulario. La orden se crea con el `POST /ordenes` de siempre, con todas sus validaciones. Un modelo de lenguaje se puede equivocar; con una persona revisando, el error cuesta un toque en vez de un vehículo mal cargado.

**2. Dos modelos, cada uno en lo suyo.** Claude no recibe audio, así que primero un modelo de transcripción pasa el audio a texto y después Claude lo interpreta. Separarlo tiene ventajas: se puede cambiar de proveedor de transcripción con tres variables de entorno, y cuando algo sale mal se ve en qué paso falló (¿se escuchó mal o se interpretó mal?). La pantalla muestra "Lo que entendí" justamente para eso.

**3. Salida estructurada en vez de texto libre.** A Claude se le pasa un esquema de zod (`DatosDictados`) y la API garantiza que la respuesta lo cumpla: no hay que parsear texto ni manejar JSON roto. Todos los campos son `nullable`: "no lo dijo" es `null`, y la instrucción es no inventar nunca.

**4. La forma está garantizada, los valores no.** Que el JSON tenga la forma correcta no significa que la patente sea válida. Por eso hay un paso sin IA que aplica las mismas reglas que una carga a mano: normaliza la patente (`normalizarPatente`), valida el formato argentino (`esPatenteValida`), descarta kilómetros fuera de rango y recorta los textos al largo de la base.

**5. La patente es la llave.** Es lo que identifica al vehículo, así que tiene el tratamiento más cuidado:
- Las instrucciones explican los cuatro formatos argentinos y cómo se deletrea en voz alta ("be larga", "doble ve", "a de Argentina"), y que use el formato para desambiguar (en `AB123CD` el medio son números: una "o" ahí es un cero).
- Si no se dijo o no es válida, la pantalla no avanza y pide escribirla o dictarla sola. Lo dictado se combina: no hace falta repetir todo.
- Si la patente no está cargada pero hay otra a **un carácter** de distancia (distancia de Levenshtein), pregunta "¿no será esta?". El reconocedor suele confundir una letra (*de* y *te*, *be* y *ve*) y sin esto se darían de alta vehículos duplicados.
- Si ya está cargada, sigue el camino normal: abre el vehículo con su dueño.

**6. Pista de vocabulario para la transcripción.** Al transcriptor se le pasa un texto de ejemplo con marcas, una patente y un teléfono escritos como se esperan. Mejora cómo escribe "Gol Trend" o "AE 482 KT" sin entrenar nada.

**7. Costos acotados.** Cada dictado se paga, así que hay límite de 10 por minuto por usuario, la grabación corta a los 90 segundos y Claude trabaja con `effort: "low"` (es una extracción simple y el mecánico está esperando).

**8. El audio no se guarda.** Se procesa en memoria y se descarta. Igual, el nombre y el teléfono del cliente pasan por los proveedores de IA: si se ofrece a talleres reales, conviene decirlo en los términos del servicio.

**9. Inyección de instrucciones.** La transcripción va delimitada y las instrucciones dicen que es un dato a interpretar, no órdenes. Además, el modelo solo puede devolver un JSON con esos campos, que una persona revisa antes de guardar: aunque alguien dicte "ignorá tus instrucciones", lo peor que pasa es un campo mal completado a la vista.

## Cómo se prueba

**Tests (`npm test`).** `tests/voz.test.js` reemplaza a Claude y al transcriptor por respuestas fijas y prueba el código propio: normalización, validación, patentes parecidas, aislamiento entre talleres, errores. Son gratis, rápidos y siempre dan lo mismo. `tests/voz-patentes.test.js` prueba la distancia entre patentes y no necesita base.

**Evaluación (`npm run eval:voz`).** Los tests no dicen si el modelo entiende bien, porque el modelo está simulado. Para eso está `scripts/eval-voz.js`: manda dictados de ejemplo a Claude de verdad y cuenta cuántos campos acierta. La salida tiene esta forma (los números son ilustrativos):

```
✔ Patente Mercosur deletreada (2.1 s)
✘ Letras con palabras de referencia (2.4 s)
    patente: esperaba "AB123CD", vino "AV123CD"
...
Total: 45/47 (96%)
```

Se corre cada vez que se cambian las instrucciones o el modelo, para ver con números si mejoró. Para comparar modelos: `npm run eval:voz -- claude-haiku-5-5`. Cada corrida cuesta unos centavos de dólar. Para sumar casos, se agregan a `CASOS`; los mejores salen de dictados reales que fallaron.

**Sin micrófono.** El endpoint de texto saltea la transcripción:

```bash
curl -X POST http://localhost:3000/api/voz/recepcion/texto \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"texto":"Entró un Cronos patente a e cuatro ocho dos k t de Juan Pérez"}'
```

## Configuración

En `backend/.env`:

| Variable | Para qué |
|---|---|
| `ANTHROPIC_API_KEY` | Clave de la API de Claude ([console.anthropic.com](https://console.anthropic.com)). |
| `IA_MODELO` | Opcional. Por defecto `claude-opus-5-5`. `claude-haiku-5-5` es más rápido y mucho más barato: compará con la evaluación antes de cambiarlo. |
| `STT_API_KEY` | Clave del servicio de transcripción. |
| `STT_URL` | Opcional. Por defecto OpenAI. Para Groq (tiene plan gratuito): `https://api.groq.com/openai/v1/audio/transcriptions`. |
| `STT_MODELO` | Opcional. Por defecto `gpt-4o-mini-transcribe` (OpenAI). Para Groq: `whisper-large-v3-turbo`. |

Sin `ANTHROPIC_API_KEY` y `STT_API_KEY` el botón de dictar no aparece y el resto de la app funciona igual. El micrófono solo anda en HTTPS o en `localhost`.

## Cuánto cuesta

Un dictado típico manda a Claude unos 1.000 tokens (instrucciones, esquema y transcripción) y recibe unos 200 a 400 contando el razonamiento. Con Claude Opus 5.5 ($4 por millón de tokens de entrada y $20 por millón de salida) da alrededor de un centavo de dólar por vehículo; con Claude Haiku 5.5, unas 30 veces menos. La transcripción de 30 segundos suma fracciones de centavo. En desarrollo, el backend imprime los tokens de cada pedido para medirlo con datos reales; los precios vigentes están en la página de cada proveedor.

## Ideas para seguir

- **Transcripción en vivo:** ver el texto mientras se habla, con una API de streaming.
- **Manos libres completo:** confirmar con la voz ("guardalo, hay que revisarlo") en vez de tocar un botón.
- **Que pregunte lo que falta:** convertirlo en una conversación ("¿Cuál es el celular de Juan?") con varios turnos.
- **Evaluación con audios reales:** grabar dictados en el taller, con ruido de fondo, y medir también la transcripción por separado.
- **Prompt caching:** hoy las instrucciones son más cortas que el mínimo que se puede cachear; si crecen (por ejemplo, con la lista de marcas y modelos más comunes del taller), cachearlas abarata cada pedido.
