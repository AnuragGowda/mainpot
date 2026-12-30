import { SPADE_PATH } from "@/lib/spade";

/** The app icon: a white chip with a spade in the middle on a plum tile. */
export function brandTileSvg({ radius = 15, chip = 1.025 }: { radius?: number; chip?: number } = {}): string {
  const offset = 32 - 24 * chip;
  const notches = [
    "M18.61 2.88A21.8 21.8 0 0 1 29.39 2.88L28.45 6.56A18 18 0 0 0 19.55 6.56Z",
    "M39.6 8.77A21.8 21.8 0 0 1 44.99 18.11L41.33 19.14A18 18 0 0 0 36.88 11.42Z",
    "M44.99 29.89A21.8 21.8 0 0 1 39.6 39.23L36.88 36.58A18 18 0 0 0 41.33 28.86Z",
    "M29.39 45.12A21.8 21.8 0 0 1 18.61 45.12L19.55 41.44A18 18 0 0 0 28.45 41.44Z",
    "M8.4 39.23A21.8 21.8 0 0 1 3.01 29.89L6.67 28.86A18 18 0 0 0 11.12 36.58Z",
    "M3.01 18.11A21.8 21.8 0 0 1 8.4 8.77L11.12 11.42A18 18 0 0 0 6.67 19.14Z",
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="#5a2a6b"/><g transform="translate(${offset} ${offset}) scale(${chip})"><circle cx="24" cy="24" r="24" fill="#fff"/><g fill="#5a2a6b"><path d="${notches}"/><path transform="translate(14.4 13.4) scale(.8)" d="${SPADE_PATH}"/></g></g></svg>`;
}
