const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;

  const c = 2 * Math.asin(Math.sqrt(a));
  return EARTH_RADIUS_KM * c;
}

export function estimateBlockMinutes(
  distanceKm: number,
  cruiseKmph: number,
  fixedMinutes: number,
  minBlockMinutes: number
): number {
  const airborneMinutes = (distanceKm / cruiseKmph) * 60;
  return Math.max(minBlockMinutes, Math.round(airborneMinutes + fixedMinutes));
}
