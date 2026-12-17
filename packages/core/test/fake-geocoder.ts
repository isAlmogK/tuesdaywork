import type { Geocoder, Place } from "../src/geo/geocoder.ts";

/** Set places for the next searches; set fail to make them throw. */
export const fakeGeocoder = {
  places: [] as Place[],
  fail: false,
  queries: [] as string[],
  reset() { this.places = []; this.fail = false; this.queries = []; },
};

export const testGeocoder: Geocoder = {
  async search(query) {
    fakeGeocoder.queries.push(query);
    if (fakeGeocoder.fail) throw new Error("fake geocoder failure");
    return fakeGeocoder.places;
  },
};
