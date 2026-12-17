/** The test encryption key (AI keys, Google tokens). Its own module so fake-google.ts and helpers.ts can both import it. */
export const TEST_SECRET = Buffer.alloc(32, 7).toString("base64");
