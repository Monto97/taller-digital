/**
 * Evaluación del asistente por voz: manda dictados de ejemplo a Claude (de verdad, no simulado)
 * y compara lo que extrae con lo esperado. Sirve para saber con números si un cambio en las
 * instrucciones o en el modelo mejora o empeora, en vez de probar a mano con un caso.
 *
 * Uso (necesita ANTHROPIC_API_KEY en el .env; cada corrida cuesta unos centavos de dólar):
 *   npm run eval:voz                       con el modelo de IA_MODELO
 *   npm run eval:voz -- claude-haiku-5-5   con otro modelo, para comparar
 *
 * Los dictados están escritos como los devolvería el servicio de transcripción, con sus
 * errores típicos. Para sumar un caso, agregalo a CASOS: solo se comparan los campos de `esperado`.
 */
const env = require('../src/config/env');
const { extraer } = require('../src/modules/voz/extraccion');
const { normalizarPatente } = require('../src/utils/formato');

const CASOS = [
  {
    nombre: 'Patente Mercosur deletreada',
    dictado: 'Bueno, entró un Fiat Cronos, patente a e cuatro ocho dos k t. Es de Juan Pérez, el celular es 221 555 0143. '
      + 'Tiene ciento veinte mil kilómetros y hace ruido al frenar.',
    esperado: {
      patente: 'AE482KT', tipo: 'auto', marca: 'Fiat', modelo: 'Cronos', km: 120000,
      cliente_nombre: 'Juan Pérez', cliente_telefono: '2215550143',
    },
  },
  {
    nombre: 'Formato viejo con números en palabras',
    dictado: 'Patente ene ka ele cuatrocientos ochenta y dos, un Gol Trend de Laura Giménez. Service de los diez mil.',
    esperado: { patente: 'NKL482', tipo: 'auto', marca: 'Volkswagen', modelo: 'Gol Trend', cliente_nombre: 'Laura Giménez', km: null },
  },
  {
    nombre: 'Moto con patente Mercosur',
    dictado: 'Llegó una Honda Wave, patente A cero cincuenta y siete J K R, la trae Marcos Díaz, cambio de cadena y piñón.',
    esperado: { patente: 'A057JKR', tipo: 'moto', marca: 'Honda', modelo: 'Wave', cliente_nombre: 'Marcos Díaz' },
  },
  {
    nombre: 'Letras con palabras de referencia',
    dictado: 'La patente es a de Argentina, be larga, uno dos tres, ce de casa, de de dedo. Toyota Hilux de la empresa '
      + 'Agro Sur, 85 mil kilómetros, no arranca en frío.',
    esperado: { patente: 'AB123CD', tipo: 'auto', marca: 'Toyota', modelo: 'Hilux', km: 85000, cliente_nombre: 'Agro Sur' },
  },
  {
    nombre: 'Sin patente',
    dictado: 'Entró el Corsa de Ramón, el celu es 11 4444 5555, cambio de aceite y filtro.',
    esperado: { patente: null, marca: 'Chevrolet', modelo: 'Corsa', cliente_nombre: 'Ramón', cliente_telefono: '1144445555' },
  },
  {
    nombre: 'Se corrige a mitad del dictado',
    dictado: 'Eh, bueno, anotá: dueño Carlos Gómez, eh, la Kangoo, Renault Kangoo, blanca, patente o ere te... no, perdón, '
      + 'o ele te nueve nueve uno. Tiene el embrague duro.',
    esperado: { patente: 'OLT991', tipo: 'auto', marca: 'Renault', modelo: 'Kangoo', cliente_nombre: 'Carlos Gómez' },
  },
  {
    nombre: 'Números ya escritos por el transcriptor',
    dictado: 'Peugeot 208 patente AF 123 BC de María López, 221 15 667 7889. 45.000 km, luz de check engine encendida.',
    esperado: {
      patente: 'AF123BC', tipo: 'auto', marca: 'Peugeot', modelo: '208', km: 45000,
      cliente_nombre: 'María López', cliente_telefono: '221156677889',
    },
  },
  {
    nombre: 'No inventa datos',
    dictado: 'Probando, probando, uno dos tres.',
    esperado: { patente: null, marca: null, modelo: null, cliente_nombre: null, cliente_telefono: null, km: null },
  },
];

/** Compara sin importar mayúsculas, tildes ni espacios de más. */
function comparable(valor, campo) {
  if (valor == null) return null;
  if (campo === 'patente') return normalizarPatente(valor) || null;
  if (typeof valor === 'number') return valor;
  return String(valor).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

async function main() {
  if (!env.ANTHROPIC_API_KEY) {
    console.error('Falta ANTHROPIC_API_KEY en el .env.');
    process.exit(1);
  }
  if (process.argv[2]) env.IA_MODELO = process.argv[2];
  console.log(`Evaluando ${CASOS.length} dictados con ${env.IA_MODELO}\n`);

  const porCampo = {};
  for (const caso of CASOS) {
    const inicio = Date.now();
    let extraido;
    try {
      extraido = await extraer(caso.dictado);
    } catch (err) {
      console.log(`✘ ${caso.nombre}: falló el pedido (${err.message})`);
      for (const campo of Object.keys(caso.esperado)) {
        porCampo[campo] ??= { bien: 0, total: 0 };
        porCampo[campo].total++;
      }
      continue;
    }

    const errores = [];
    for (const [campo, esperado] of Object.entries(caso.esperado)) {
      porCampo[campo] ??= { bien: 0, total: 0 };
      porCampo[campo].total++;
      if (comparable(extraido[campo], campo) === comparable(esperado, campo)) porCampo[campo].bien++;
      else errores.push(`${campo}: esperaba ${JSON.stringify(esperado)}, vino ${JSON.stringify(extraido[campo])}`);
    }
    const segundos = ((Date.now() - inicio) / 1000).toFixed(1);
    console.log(`${errores.length ? '✘' : '✔'} ${caso.nombre} (${segundos} s)`);
    for (const error of errores) console.log(`    ${error}`);
    if (extraido.aclaraciones.length) console.log(`    aclaraciones: ${extraido.aclaraciones.join(' | ')}`);
  }

  console.log('\nAciertos por campo:');
  let bien = 0;
  let total = 0;
  for (const [campo, r] of Object.entries(porCampo)) {
    console.log(`  ${campo.padEnd(17)} ${r.bien}/${r.total}`);
    bien += r.bien;
    total += r.total;
  }
  console.log(`\nTotal: ${bien}/${total} (${Math.round((bien / total) * 100)}%)`);
}

main();
