/** What each control of the race is called on screen, for the HUD hints and the pit panel. */
export interface ControlLabels {
  accel: string;
  brake: string;
  steer: string;
  pit: string;
  tyre: string;
  reset: string;
}

export const KEYBOARD_LABELS: ControlLabels = { accel: 'W', brake: 'S', steer: 'A D', pit: 'B', tyre: 'T', reset: 'R' };
export const PAD_LABELS: ControlLabels = { accel: 'RT', brake: 'LT', steer: 'STICK', pit: 'Y', tyre: 'X', reset: 'BACK' };
