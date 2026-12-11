/**
 * The hold-to-erupt easter egg, split from the DOM and three.js so it can be driven by tests.
 *
 * - `ChargeHold` is the volcano's charge: it fills over `HOLD_MS` of wall-clock time, fires once,
 *   and drains when released (a quick re-press resumes from the leftover glow).
 * - `KeyHold` is the keyboard path (Enter/Space on the volcano's list button): a quick press opens
 *   About, a long one erupts.
 * - `PointerHold` is the mouse/touch path on the canvas: a hold charges, moving or releasing ends it.
 * - `isTap` is the camera rig's rule for a click/tap (which opens the volcano's card).
 */

export const HOLD_MS = 700; // holding this long erupts
export const TAP_MS = 500; // a press shorter than this (and not moved) is a tap
export const TAP_SLOP_PX = 6; // the rig counts a pointer as moved past this
export const HOLD_SLOP_PX = 8; // the hold is cancelled past this

/** The rig's click/tap rule: not dragged, the last pointer up, and quick. */
export const isTap = (moved: boolean, pointersLeft: number, heldMs: number) =>
  !moved && pointersLeft === 0 && heldMs < TAP_MS;

export class ChargeHold {
  /** Current charge, 0–1. */
  charge = 0;
  private charging = false;
  private fired = false;
  private chargeStart = 0;

  constructor(
    private now: () => number,
    private holdMs = HOLD_MS,
  ) {}

  /** Starts (or resumes) a hold. Ignored while an eruption is bursting. */
  start(bursting: boolean) {
    if (bursting) return;
    this.charging = true;
    this.fired = false;
    this.chargeStart = this.now() - this.charge * this.holdMs; // resume from any leftover glow
  }

  /** Ends the hold; returns true if this hold set off an eruption. */
  stop(): boolean {
    this.charging = false;
    const f = this.fired;
    this.fired = false;
    return f;
  }

  /** Per frame. Returns true on the frame the charge completes (the caller bursts). */
  tick(dt: number, bursting: boolean): boolean {
    if (this.charging && !this.fired && !bursting) {
      // wall-clock based so slow frames can't stretch the hold
      this.charge = Math.min(1, (this.now() - this.chargeStart) / this.holdMs);
      if (this.charge >= 1) {
        this.fired = true;
        this.charge = 0;
        return true;
      }
    } else this.charge = Math.max(0, this.charge - dt * 3);
    return false;
  }
}

/** What a hold drives: start charging, and stop (true if that hold erupted). */
export interface Chargeable {
  startCharge(): void;
  stopCharge(): boolean;
}

/** Keyboard hold on the volcano's button. `onAbout` runs on a quick press. */
export class KeyHold {
  private down_ = false;
  get holding() {
    return this.down_;
  }
  constructor(
    private target: Chargeable,
    private onAbout: () => void,
  ) {}

  down(repeat: boolean) {
    if (repeat || this.down_) return;
    this.down_ = true;
    this.target.startCharge();
  }

  up() {
    if (!this.down_) return;
    this.down_ = false;
    if (!this.target.stopCharge()) this.onAbout();
  }

  blur() {
    if (!this.down_) return;
    this.down_ = false;
    this.target.stopCharge();
  }
}

/** Pointer hold on the volcano. Only the primary pointer, and only when it lands on the volcano. */
export class PointerHold {
  private id: number | null = null;
  private sx = 0;
  private sy = 0;
  constructor(private target: Chargeable) {}

  down(pointerId: number, x: number, y: number, isPrimary: boolean, onVolcano: boolean) {
    if (this.id !== null || !isPrimary || !onVolcano) return;
    this.id = pointerId;
    this.sx = x;
    this.sy = y;
    this.target.startCharge();
  }

  move(pointerId: number, x: number, y: number) {
    if (pointerId === this.id && Math.hypot(x - this.sx, y - this.sy) > HOLD_SLOP_PX)
      this.end(pointerId);
  }

  /** pointerup, pointercancel or lostpointercapture. */
  end(pointerId: number) {
    if (pointerId !== this.id) return;
    this.id = null;
    this.target.stopCharge();
  }
}
