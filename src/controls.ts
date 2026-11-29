/**
 * The active control scheme. Touch is assumed on coarse-pointer devices and
 * switched live by whatever input the player last used, so wording, HUD and
 * input handling always match the hands on the controls.
 */
export interface Controls {
  touch: boolean;
  /** Slide (left/right) steering instead of turning circles. */
  linear: boolean;
}

export const controls: Controls = { touch: matchMedia('(pointer: coarse)').matches, linear: false };

/** Text that can vary with the control scheme. */
export type Text = string | ((c: Controls) => string);
export const say = (t: Text | undefined): string => (typeof t === 'function' ? t(controls) : (t ?? ''));

/** Keep receiving a pointer's moves after it leaves the element (no-op if the pointer is gone). */
export function capture(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    /* pointer already released */
  }
}
