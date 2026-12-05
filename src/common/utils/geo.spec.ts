import { cajaDelimitadora, distanciaKm } from './geo';

describe('geo', () => {
  it('calcula la distancia entre dos puntos de Managua (Haversine)', () => {
    // Metrocentro → Galerías Santo Domingo ≈ 3.4 km
    expect(distanciaKm(12.1286, -86.2655, 12.1025, -86.2491)).toBeCloseTo(3.41, 1);
    expect(distanciaKm(12.1286, -86.2655, 12.1286, -86.2655)).toBe(0);
  });

  it('la caja delimitadora llega exactamente hasta el radio indicado', () => {
    const caja = cajaDelimitadora(12.1286, -86.2655, 3);

    expect(distanciaKm(12.1286, -86.2655, caja.latMax, -86.2655)).toBeCloseTo(3, 1);
    expect(distanciaKm(12.1286, -86.2655, 12.1286, caja.lngMax)).toBeCloseTo(3, 1);
  });
});