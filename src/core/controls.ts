/** What each control of the race is called on screen, for the HUD hints and the pit panel. */
export interface ControlLabels {
  accel: string;
  brake: string;
  steer: string;
  boost: string;
  pit: string;
  tyre: string;
  reset: string;
  confirm: string;
}

export const KEYBOARD_LABELS: ControlLabels = { accel: 'W', brake: 'S', steer: 'A D', boost: 'SPACE', pit: 'B', tyre: 'T', reset: 'R', confirm: 'ENTER' };
export const PAD_LABELS: ControlLabels = { accel: 'RT', brake: 'LT', steer: 'STICK', boost: 'RB', pit: 'Y', tyre: 'X', reset: 'BACK', confirm: 'A' };
