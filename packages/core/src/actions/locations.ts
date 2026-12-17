import { z } from "zod";
import { defineAction } from "../runtime/define.ts";
import { unavailable } from "../runtime/errors.ts";

const PlaceSchema = z.object({ address: z.string(), lat: z.number(), lng: z.number() });
const DOWN = "Search isn't available right now. You can still save the address as typed.";

export const locationsSearch = defineAction({
  name: "locations.search",
  description: "Find places by address or name (OpenStreetMap). Returns up to 5, each { address, lat, lng }: the value to put in a Location column.",
  input: z.object({ query: z.string().trim().min(2).max(200) }),
  output: z.object({ results: z.array(PlaceSchema) }),
  kind: "read",
  role: "member",
  async run(ctx, input) {
    if (!ctx.geocoder) throw unavailable(DOWN);
    try {
      return { results: (await ctx.geocoder.search(input.query)).slice(0, 5) };
    } catch {
      throw unavailable(DOWN);
    }
  },
});
