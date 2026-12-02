/**
 * Cantidad mínima de cambios (cambiar, agregar o sacar un carácter) para pasar de `a` a `b`.
 * Es la distancia de Levenshtein: "AE482KT" y "AE482KD" están a 1.
 */
function distancia(a, b) {
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      actual[j] = Math.min(anterior[j] + 1, actual[j - 1] + 1, anterior[j - 1] + costo);
    }
    anterior = actual;
  }
  return anterior[b.length];
}

/**
 * El reconocedor de voz suele errar un solo carácter ("de" por "te", "be" por "ve").
 * De los vehículos del taller, devuelve los que están a un cambio de la patente dictada,
 * para que el front pregunte "¿no será esta?" antes de dar de alta un vehículo repetido.
 */
function parecidas(patente, vehiculos, maximo = 3) {
  return vehiculos
    .filter((v) => v.patente !== patente && distancia(patente, v.patente) === 1)
    .slice(0, maximo);
}

module.exports = { distancia, parecidas };
