const RADIO_TIERRA_KM = 6371;
const KM_POR_GRADO_LATITUD = 111.32;

const aRadianes = (grados: number) => (grados * Math.PI) / 180;

/** Distancia en km entre dos coordenadas (fórmula de Haversine) */
export function distanciaKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = aRadianes(lat2 - lat1);
  const dLng = aRadianes(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aRadianes(lat1)) * Math.cos(aRadianes(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.sqrt(a));
}

/**
 * Cuadrado que contiene el círculo de búsqueda. Sirve para que la base de datos
 * descarte rápido los locales lejanos antes de calcular la distancia exacta.
 */
export function cajaDelimitadora(lat: number, lng: number, radioKm: number) {
  const deltaLat = radioKm / KM_POR_GRADO_LATITUD;
  const deltaLng = radioKm / (KM_POR_GRADO_LATITUD * Math.cos(aRadianes(lat)));
  return {
    latMin: lat - deltaLat,
    latMax: lat + deltaLat,
    lngMin: lng - deltaLng,
    lngMax: lng + deltaLng,
  };
}