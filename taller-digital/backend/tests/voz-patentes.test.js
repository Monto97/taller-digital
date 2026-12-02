const { test } = require('node:test');
const assert = require('node:assert/strict');
const { distancia, parecidas } = require('../src/modules/voz/patentes');

test('mide cuántos caracteres cambian entre dos patentes', () => {
  assert.equal(distancia('AE482KT', 'AE482KT'), 0);
  assert.equal(distancia('AE482KT', 'AE482KD'), 1); // una letra mal escuchada
  assert.equal(distancia('AE482KT', 'AE48KT'), 1); // un número que se perdió
  assert.equal(distancia('ABC123', 'ABC1234'), 1);
  assert.equal(distancia('AE482KT', 'AB123CD'), 6);
});

test('sugiere solo las patentes a un cambio de la dictada', () => {
  const vehiculos = [
    { id: 1, patente: 'AE482KT' },
    { id: 2, patente: 'AE482KD' },
    { id: 3, patente: 'AB123CD' },
    { id: 4, patente: 'VE482KD' },
  ];
  assert.deepEqual(parecidas('AE482KD', vehiculos).map((v) => v.id), [1, 4]);
  assert.deepEqual(parecidas('ZZ999ZZ', vehiculos), []);
});

test('devuelve como máximo tres sugerencias', () => {
  const vehiculos = ['AE482KA', 'AE482KB', 'AE482KC', 'AE482KE'].map((patente, id) => ({ id, patente }));
  assert.equal(parecidas('AE482KD', vehiculos).length, 3);
});
