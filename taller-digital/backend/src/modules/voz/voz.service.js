const { pool } = require('../../db/pool');
const env = require('../../config/env');
const AppError = require('../../utils/AppError');
const { normalizarPatente, esPatenteValida } = require('../../utils/formato');
const transcripcion = require('./transcripcion');
const extraccion = require('./extraccion');
const patentes = require('./patentes');

/**
 * Asistente por voz para recibir vehículos. El recorrido completo es:
 *
 *   audio --(1) transcripción--> texto --(2) Claude--> datos --(3) reglas del taller--> borrador
 *
 * El resultado es solo un BORRADOR para completar el formulario de "Recibir vehículo":
 * acá no se guarda nada. El mecánico lo revisa y confirma, y la orden se crea con el
 * POST /ordenes de siempre, con todas sus validaciones.
 */

function estado() {
  return { disponible: Boolean(env.ANTHROPIC_API_KEY && env.STT_API_KEY) };
}

function exigirConfigurado({ conAudio }) {
  if (!env.ANTHROPIC_API_KEY || (conAudio && !env.STT_API_KEY)) {
    throw new AppError(503, 'IA_NO_CONFIGURADA', 'El asistente por voz no está configurado en este servidor.');
  }
}

async function recepcionPorAudio(tallerId, audio, tipoContenido) {
  exigirConfigurado({ conAudio: true });
  const texto = await transcripcion.transcribir(audio, tipoContenido);
  return interpretar(tallerId, texto);
}

/** Igual que por audio pero con el texto ya escrito: sirve para probar sin micrófono. */
async function recepcionPorTexto(tallerId, texto) {
  exigirConfigurado({ conAudio: false });
  return interpretar(tallerId, texto);
}

async function interpretar(tallerId, texto) {
  if (!texto) {
    throw new AppError(422, 'AUDIO_SIN_VOZ', 'No se escuchó nada en la grabación. Probá de nuevo, más cerca del celular.');
  }
  const extraido = await extraccion.extraer(texto);
  return { transcripcion: texto, ...(await armarBorrador(tallerId, extraido)) };
}

/** Texto recortado al largo que admite la base; vacío pasa a null. */
function texto(valor, maximo) {
  const limpio = String(valor ?? '').trim().slice(0, maximo);
  return limpio || null;
}

/**
 * Paso 3: lo que devolvió el modelo pasa por las mismas reglas que una carga a mano.
 * La forma del JSON está garantizada, los valores no: la patente se normaliza y se
 * valida con el formato argentino, y los números fuera de rango se descartan.
 */
async function armarBorrador(tallerId, extraido) {
  const patente = normalizarPatente(extraido.patente) || null;
  const km = Number.isFinite(extraido.km) && extraido.km >= 0 && extraido.km <= 2_000_000
    ? Math.round(extraido.km)
    : null;

  return {
    datos: {
      patente,
      tipo: extraido.tipo,
      marca: texto(extraido.marca, 60),
      modelo: texto(extraido.modelo, 80),
      km,
      cliente_nombre: texto(extraido.cliente_nombre, 120),
      cliente_telefono: texto(extraido.cliente_telefono, 30),
      motivo: texto(extraido.motivo, 2000),
    },
    patente_valida: Boolean(patente) && esPatenteValida(patente),
    parecidas: patente ? await buscarParecidas(tallerId, patente) : [],
    aclaraciones: extraido.aclaraciones.map((a) => texto(a, 200)).filter(Boolean).slice(0, 5),
  };
}

/**
 * Si la patente dictada no está cargada pero hay otra a un carácter de distancia,
 * probablemente el reconocedor escuchó mal. Si está cargada tal cual, no hay nada que sugerir.
 */
async function buscarParecidas(tallerId, patente) {
  const [vehiculos] = await pool.query(
    `SELECT v.id, v.patente, v.marca, v.modelo, c.nombre AS cliente
       FROM vehiculos v
       JOIN clientes c ON c.id = v.cliente_id
      WHERE v.taller_id = ? AND v.deleted_at IS NULL AND CHAR_LENGTH(v.patente) BETWEEN ? AND ?`,
    [tallerId, patente.length - 1, patente.length + 1],
  );
  if (vehiculos.some((v) => v.patente === patente)) return [];
  return patentes.parecidas(patente, vehiculos);
}

module.exports = { estado, recepcionPorAudio, recepcionPorTexto, armarBorrador };
