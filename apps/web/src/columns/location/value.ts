export interface LocationValue { address: string; lat?: number; lng?: number }

export function isLocation(v: unknown): v is LocationValue {
  return typeof v === "object" && v !== null && typeof (v as { address?: unknown }).address === "string" && (v as LocationValue).address !== "";
}

/** The place on OpenStreetMap: a pin at the coordinates, or a search for the address. */
export function osmUrl(v: LocationValue): string {
  if (v.lat !== undefined && v.lng !== undefined) {
    return `https://www.openstreetmap.org/?mlat=${v.lat}&mlon=${v.lng}#map=16/${v.lat}/${v.lng}`;
  }
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(v.address)}`;
}

/** An address saved as typed, without coordinates. */
export function typedLocation(input: string): LocationValue | null {
  const address = input.trim().slice(0, 500);
  return address ? { address } : null;
}
