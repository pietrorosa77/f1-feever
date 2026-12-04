/**
 * Taking the whole screen for the game: one less thing (the address bar) between a thumb and the road, and on a phone that is a good
 * part of the picture. Not every browser lets a page do it (an iPhone does not), and the ones that do may say no, so nothing here
 * ever throws and the game goes on as it was.
 */

export function fullscreenAvailable(): boolean {
  // An installed app that opens full screen has nothing to go into. The media query also says "fullscreen" while the browser is in the
  // fullscreen this very button asked for, which is when it has to stay (to go back out of it): `fullscreenElement` tells the two apart.
  const appFillsScreen = !inFullscreen() && window.matchMedia?.('(display-mode: fullscreen)').matches === true;
  return document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === 'function' && !appFillsScreen;
}

export function inFullscreen(): boolean {
  return document.fullscreenElement !== null;
}

/** `lock` is not in every browser, and not in the types either. */
type Lockable = ScreenOrientation & { lock?: (orientation: 'landscape') => Promise<void> };

/** Goes into or out of fullscreen; into it, the screen is turned on its side too where the browser allows it, which is how the game is best played. */
export async function setFullscreen(on: boolean): Promise<void> {
  try {
    if (on) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    else if (inFullscreen()) await document.exitFullscreen();
  } catch {
    // The browser said no.
    return;
  }
  try {
    if (on) await (screen.orientation as Lockable).lock?.('landscape');
    else screen.orientation.unlock();
  } catch {
    // A browser that cannot turn the screen leaves it as it is.
  }
}
