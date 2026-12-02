const env = require('../../config/env');
const AppError = require('../../utils/AppError');

/**
 * Paso 1 del asistente: audio -> texto (speech-to-text).
 *
 * Claude no recibe audio, así que esto lo hace un servicio de transcripción.
 * Se usa el formato de la API de OpenAI (/audio/transcriptions), que también
 * implementan otros proveedores como Groq: cambiar de uno a otro es cambiar
 * STT_URL, STT_MODELO y STT_API_KEY.
 */

// El servicio reconoce el formato por la extensión del archivo.
// Chrome y Android graban en webm; Safari (iPhone) en mp4.
const EXTENSIONES = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};

// Pista de vocabulario: el modelo de transcripción tiende a escribir como en este texto.
// Ayuda con marcas, con el formato de patentes y con números de teléfono y kilómetros.
const PISTA = 'Entró la patente AE 482 KT, un Volkswagen Gol Trend. También un Fiat Cronos, '
  + 'Toyota Hilux, Chevrolet Onix, Renault Kangoo, Peugeot 208, Ford Ranger, Honda Wave. '
  + 'El dueño es Juan Pérez, celular 221 555-0143. Tiene 120.000 km, hace ruido al frenar.';

async function transcribir(audio, tipoContenido) {
  const tipo = String(tipoContenido || '').split(';')[0].trim().toLowerCase();
  const extension = EXTENSIONES[tipo];
  if (!extension) {
    throw new AppError(415, 'FORMATO_AUDIO', `No se puede leer audio en formato "${tipo || 'desconocido'}".`);
  }

  const formulario = new FormData();
  formulario.append('file', new Blob([audio], { type: tipo }), `dictado.${extension}`);
  formulario.append('model', env.STT_MODELO);
  formulario.append('language', 'es');
  formulario.append('prompt', PISTA);

  let respuesta;
  try {
    respuesta = await fetch(env.STT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.STT_API_KEY}` },
      body: formulario,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    console.error('Transcripción: no hubo respuesta del servicio', err.message);
    throw new AppError(502, 'TRANSCRIPCION_FALLO', 'No se pudo pasar el audio a texto. Probá de nuevo.');
  }

  if (!respuesta.ok) {
    console.error(`Transcripción: el servicio respondió ${respuesta.status}`, await respuesta.text().catch(() => ''));
    throw new AppError(502, 'TRANSCRIPCION_FALLO', 'No se pudo pasar el audio a texto. Probá de nuevo.');
  }

  const { text } = await respuesta.json();
  return String(text ?? '').trim();
}

module.exports = { transcribir };
