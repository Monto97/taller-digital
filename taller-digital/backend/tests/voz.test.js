const { test, before, after, afterEach, describe, mock } = require('node:test');
const assert = require('node:assert/strict');
const { recrearBase, crearTaller } = require('./helpers');
const request = require('supertest');
const app = require('../src/app');
const { pool } = require('../src/db/pool');
const env = require('../src/config/env');
const extraccion = require('../src/modules/voz/extraccion');
const transcripcion = require('../src/modules/voz/transcripcion');

// Los tests no llaman a Claude ni al servicio de transcripción: se reemplazan por respuestas
// fijas. Así prueban lo que es código nuestro (validar, normalizar, cruzar con la base)
// sin gastar plata ni depender de internet. La calidad del modelo se mide con scripts/eval-voz.js.

let tallerA;
let tallerB;

const nadaDictado = {
  patente: null, tipo: null, marca: null, modelo: null, km: null,
  cliente_nombre: null, cliente_telefono: null, motivo: null, aclaraciones: [],
};

/** Hace que Claude "devuelva" estos datos. */
function simularExtraccion(datos) {
  return mock.method(extraccion, 'extraer', async () => ({ ...nadaDictado, ...datos }));
}

function dictar(taller, texto) {
  return request(app).post('/api/voz/recepcion/texto').set('Authorization', taller.auth).send({ texto });
}

const clavesOriginales = { ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY, STT_API_KEY: env.STT_API_KEY };

before(async () => {
  await recrearBase();
  tallerA = await crearTaller(app, 'Taller Rodríguez', 'voz-a@taller.com');
  tallerB = await crearTaller(app, 'Taller Pérez', 'voz-b@taller.com');
  await request(app)
    .post('/api/vehiculos')
    .set('Authorization', tallerA.auth)
    .send({ patente: 'AE482KT', marca: 'Fiat', modelo: 'Cronos', cliente: { nombre: 'Juan Pérez' } })
    .expect(201);
});
after(() => {
  Object.assign(env, clavesOriginales);
  return pool.end();
});

describe('Asistente por voz sin configurar', () => {
  before(() => Object.assign(env, { ANTHROPIC_API_KEY: '', STT_API_KEY: '' }));

  test('avisa que no está disponible', async () => {
    const res = await request(app).get('/api/voz/estado').set('Authorization', tallerA.auth).expect(200);
    assert.equal(res.body.disponible, false);
  });

  test('responde 503 en vez de intentar llamar a la IA', async () => {
    const res = await dictar(tallerA, 'Entró la AB 123 CD').expect(503);
    assert.equal(res.body.error.codigo, 'IA_NO_CONFIGURADA');
  });

  test('sin token da 401', async () => {
    await request(app).get('/api/voz/estado').expect(401);
  });
});

describe('Asistente por voz configurado', () => {
  before(() => Object.assign(env, { ANTHROPIC_API_KEY: 'clave-de-prueba', STT_API_KEY: 'clave-de-prueba' }));
  afterEach(() => mock.restoreAll());

  test('está disponible', async () => {
    const res = await request(app).get('/api/voz/estado').set('Authorization', tallerA.auth).expect(200);
    assert.equal(res.body.disponible, true);
  });

  test('arma el borrador con la patente normalizada y los números en rango', async () => {
    const extraer = simularExtraccion({
      patente: 'ab 123 cd', tipo: 'auto', marca: 'Volkswagen', modelo: 'Gol Trend', km: 120000.4,
      cliente_nombre: 'Laura Giménez', cliente_telefono: '2215550143', motivo: 'Ruido al frenar.',
    });
    const res = await dictar(tallerA, 'Entró un Gol Trend, patente a be ciento veintitrés ce de...').expect(200);

    assert.equal(extraer.mock.callCount(), 1);
    assert.equal(res.body.transcripcion, 'Entró un Gol Trend, patente a be ciento veintitrés ce de...');
    assert.equal(res.body.datos.patente, 'AB123CD');
    assert.equal(res.body.datos.km, 120000);
    assert.equal(res.body.datos.cliente_nombre, 'Laura Giménez');
    assert.equal(res.body.patente_valida, true);
    assert.deepEqual(res.body.parecidas, []);
  });

  test('descarta kilómetros imposibles y recorta textos largos', async () => {
    simularExtraccion({ patente: 'AB123CD', km: -5, marca: 'x'.repeat(100), aclaraciones: ['', 'Revisá el teléfono'] });
    const res = await dictar(tallerA, 'algo').expect(200);
    assert.equal(res.body.datos.km, null);
    assert.equal(res.body.datos.marca.length, 60);
    assert.deepEqual(res.body.aclaraciones, ['Revisá el teléfono']);
  });

  test('sugiere una patente ya cargada que difiere en un carácter', async () => {
    simularExtraccion({ patente: 'AE482KD' });
    const res = await dictar(tallerA, 'patente a e cuatro ocho dos ka de').expect(200);
    assert.equal(res.body.parecidas.length, 1);
    assert.equal(res.body.parecidas[0].patente, 'AE482KT');
    assert.equal(res.body.parecidas[0].cliente, 'Juan Pérez');
  });

  test('si la patente dictada ya está cargada, no sugiere otras', async () => {
    simularExtraccion({ patente: 'AE482KT' });
    const res = await dictar(tallerA, 'patente a e cuatro ocho dos ka te').expect(200);
    assert.deepEqual(res.body.parecidas, []);
  });

  test('no sugiere vehículos de otro taller', async () => {
    simularExtraccion({ patente: 'AE482KD' });
    const res = await dictar(tallerB, 'patente a e cuatro ocho dos ka de').expect(200);
    assert.deepEqual(res.body.parecidas, []);
  });

  test('sin patente o con un formato raro, la marca como inválida', async () => {
    simularExtraccion({ patente: null, motivo: 'Cambio de aceite' });
    const sinPatente = await dictar(tallerA, 'cambio de aceite').expect(200);
    assert.equal(sinPatente.body.datos.patente, null);
    assert.equal(sinPatente.body.patente_valida, false);

    simularExtraccion({ patente: 'AE48KT' });
    const rara = await dictar(tallerA, 'patente a e cuatro ocho ka te').expect(200);
    assert.equal(rara.body.datos.patente, 'AE48KT');
    assert.equal(rara.body.patente_valida, false);
  });

  test('el audio pasa por la transcripción antes de interpretarse', async () => {
    const transcribir = mock.method(transcripcion, 'transcribir', async () => 'Entró la AB 123 CD');
    simularExtraccion({ patente: 'AB123CD' });
    const res = await request(app)
      .post('/api/voz/recepcion')
      .set('Authorization', tallerA.auth)
      .set('Content-Type', 'audio/webm;codecs=opus')
      .send(Buffer.from('audio de prueba'))
      .expect(200);

    assert.equal(res.body.transcripcion, 'Entró la AB 123 CD');
    const [audio, tipo] = transcribir.mock.calls[0].arguments;
    assert.equal(audio.toString(), 'audio de prueba');
    assert.equal(tipo, 'audio/webm;codecs=opus');
  });

  test('una grabación sin voz no llega a la IA', async () => {
    mock.method(transcripcion, 'transcribir', async () => '');
    const extraer = simularExtraccion({});
    const res = await request(app)
      .post('/api/voz/recepcion')
      .set('Authorization', tallerA.auth)
      .set('Content-Type', 'audio/webm')
      .send(Buffer.from('silencio'))
      .expect(422);
    assert.equal(res.body.error.codigo, 'AUDIO_SIN_VOZ');
    assert.equal(extraer.mock.callCount(), 0);
  });

  test('sin audio en el body da 400', async () => {
    const res = await request(app)
      .post('/api/voz/recepcion')
      .set('Authorization', tallerA.auth)
      .send({ texto: 'esto no es audio' })
      .expect(400);
    assert.equal(res.body.error.codigo, 'AUDIO_VACIO');
  });
});
