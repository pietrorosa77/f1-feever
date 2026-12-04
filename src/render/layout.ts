/** The reference height of the world seen at normal zoom, in world units. */
export const BASE_VIEW_HEIGHT = 720;

/** Pixels per world unit for a view `h` pixels tall: the height decides, as it always has in Turbo Mayhem. */
export function viewScale(h: number): number {
  return h / BASE_VIEW_HEIGHT;
}
