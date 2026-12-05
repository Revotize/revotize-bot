/** The MaxBounty macros a postback URL carries. A macro MaxBounty does not know is sent unreplaced, and its `#` would
 * start a URL fragment and cut off every parameter after it, so this list holds only documented macros. */
export const MAXBOUNTY_MACROS = [
  ["offid", "#OFFID#"],
  ["rate", "#RATE#"],
  ["txid", "#CONVERSION_ID#"],
  ["s1", "#S1#"],
  ["s2", "#S2#"],
  ["s3", "#S3#"],
  ["s4", "#S4#"],
  ["s5", "#S5#"],
] as const;

/** The postback URL to paste into MaxBounty's tracking settings. It carries the webhook's secret. */
export function maxBountyPostbackUrl(endpointUrl: string, secret: string): string {
  const query = MAXBOUNTY_MACROS.map(([name, macro]) => `${name}=${macro}`).join("&");
  return `${endpointUrl.replace(/\/+$/, "")}/maxbounty/${encodeURIComponent(secret)}?${query}`;
}
