/**
 * Model test: the volcano's hold-to-erupt easter egg, driven by key, pointer and time sequences.
 *
 * The app is the real code, wired the way production wires it, on an injected clock:
 * - `buildVolcano` (its ChargeHold and eruption phases), with auto-eruptions off;
 * - `KeyHold`, the volcano list button's Enter/Space handler (ui.ts), whose quick press opens About;
 * - `PointerHold`, the canvas hold (world.ts), plus the rig's tap rule `isTap` (rig.ts), whose tap
 *   on the volcano opens About. As in production, the rig's pointerup runs before the hold's.
 * - Focus, as the browser moves it: key events reach the button only while it has focus; pressing
 *   on the (unfocusable) canvas blurs it; opening a card focuses the card; Tab focuses it again.
 *
 * Rule: a gesture (one press to its release) ends in About or an eruption, never both.
 */
import { assert, choice, expect, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";
import { isTap, KeyHold, PointerHold, TAP_SLOP_PX } from "../scene/hold";
import { buildVolcano } from "../scene/volcano";

type Act =
  | { op: "key-down"; repeat: boolean }
  | { op: "key-up" }
  | { op: "key-blur" }
  | { op: "focus" }
  | { op: "pointer-down" }
  | { op: "pointer-move"; px: number }
  | { op: "pointer-up" }
  | { op: "wait"; ms: number };

/**
 * A release's outcome: did it open About, and did the volcano erupt during this gesture?
 * `resumed`: the press picked up leftover charge. `mixed`: the other input pressed meanwhile.
 */
type Reply = {
  channel: "key" | "pointer";
  about: boolean;
  erupted: boolean;
  resumed: boolean;
  mixed: boolean;
} | null;

interface Snap {
  charge: number;
  erupting: boolean;
  focused: boolean;
  keyDown: boolean;
  pointerDown: boolean;
}

const FRAME_MS = 50;
const ISSUE_TAP = "https://github.com/blazewalker59/personal/issues/1";
const ISSUE_MIXED = "https://github.com/blazewalker59/personal/issues/2";

class Stage {
  ms = 0;
  volcano = buildVolcano({ now: () => this.ms });
  abouts = 0;
  focused = true; // the volcano's list button
  key = { down: false, erupted: false, resumed: false, mixed: false };
  ptr = { down: false, erupted: false, resumed: false, mixed: false, at: 0, moved: false, dist: 0 };
  keys = new KeyHold(this.volcano, () => this.openAbout());
  pointer = new PointerHold(this.volcano);

  constructor() {
    this.volcano.setAuto(false);
  }

  /** ui.open() focuses the card title, which blurs the volcano button. */
  openAbout() {
    this.abouts++;
    this.blur();
  }

  blur() {
    if (!this.focused) return;
    this.focused = false;
    this.keys.blur();
    this.key.down = false;
  }

  /** Runs frames; an eruption that starts counts for every gesture held at the time. */
  wait(ms: number) {
    for (let left = ms; left > 0; left -= FRAME_MS) {
      const was = this.volcano.erupting;
      this.ms += FRAME_MS;
      this.volcano.update(this.ms / 1000, FRAME_MS / 1000);
      if (!was && this.volcano.erupting) {
        if (this.key.down) this.key.erupted = true;
        if (this.ptr.down) this.ptr.erupted = true;
      }
    }
  }

  act(a: Act): Reply {
    switch (a.op) {
      case "wait":
        this.wait(a.ms);
        return null;
      case "key-down":
        if (!a.repeat && !this.keys.holding) {
          const resumed = this.volcano.charge > 0;
          this.key = { down: true, erupted: false, resumed, mixed: this.ptr.down };
          if (this.ptr.down) this.ptr.mixed = true;
        }
        this.keys.down(a.repeat);
        return null;
      case "key-blur":
        this.blur();
        return null;
      case "focus":
        this.focused = true;
        return null;
      case "key-up": {
        const before = this.abouts;
        this.keys.up();
        const { erupted, resumed, mixed } = this.key;
        const r: Reply = { channel: "key", about: this.abouts > before, erupted, resumed, mixed };
        this.key = { down: false, erupted: false, resumed: false, mixed: false };
        return r;
      }
      case "pointer-down":
        this.ptr = {
          down: true,
          erupted: false,
          resumed: this.volcano.charge > 0,
          mixed: this.key.down,
          at: this.ms,
          moved: false,
          dist: 0,
        };
        if (this.key.down) this.key.mixed = true;
        this.pointer.down(1, 100, 100, true, true);
        this.blur(); // mousedown on the canvas takes focus off the button
        return null;
      case "pointer-move":
        this.ptr.dist += a.px;
        if (this.ptr.dist > TAP_SLOP_PX) this.ptr.moved = true;
        this.pointer.move(1, 100 + this.ptr.dist, 100);
        return null;
      case "pointer-up": {
        // rig.ts's pointerup listener is bound first: a tap on the volcano opens About
        const about = isTap(this.ptr.moved, 0, this.ms - this.ptr.at);
        if (about) this.openAbout();
        this.pointer.end(1);
        const { erupted, resumed, mixed } = this.ptr;
        const r: Reply = { channel: "pointer", about, erupted, resumed, mixed };
        this.ptr = {
          down: false,
          erupted: false,
          resumed: false,
          mixed: false,
          at: 0,
          moved: false,
          dist: 0,
        };
        return r;
      }
    }
  }
}

const stage = host<Stage, Act, Reply, Snap>({
  open: () => new Stage(),
  act: (app, a) => app.act(a),
  observe: (app) => ({
    charge: app.volcano.charge,
    erupting: app.volcano.erupting,
    focused: app.focused,
    keyDown: app.keys.holding,
    pointerDown: app.ptr.down,
  }),
});

export default test<Act, Record<string, never>, { stage: typeof stage }>({
  id: "volcano-hold",
  maxSteps: 12,
  hosts: { stage },
  state: () => ({}),
  choices(w): Choice<Act>[] {
    const s = w.snapshots.stage;
    const out: Choice<Act>[] = [
      choice<Act>({ op: "wait", ms: 100 }, 2),
      choice<Act>({ op: "wait", ms: 300 }, 2),
      choice<Act>({ op: "wait", ms: 700 }),
    ];
    if (!s?.focused) out.push(choice<Act>({ op: "focus" }, 2));
    else if (s.keyDown) {
      out.push(choice<Act>({ op: "key-up" }, 3), choice<Act>({ op: "key-down", repeat: true }));
      out.push(choice<Act>({ op: "key-blur" }));
    } else out.push(choice<Act>({ op: "key-down", repeat: false }, 2));
    if (s?.pointerDown) {
      out.push(choice<Act>({ op: "pointer-up" }, 3));
      out.push(
        choice<Act>({ op: "pointer-move", px: 4 }),
        choice<Act>({ op: "pointer-move", px: 10 }),
      );
    } else out.push(choice<Act>({ op: "pointer-down" }, 2));
    return out;
  },
  act(w, a) {
    w.hosts.stage.send(a);
  },
  reply(_w, _sent, reply) {
    if (!reply) return;
    const r = reply as NonNullable<Reply>;
    const both = r.about && r.erupted;
    const keyWrong = r.channel === "key" && r.about === r.erupted;
    if (both && r.channel === "pointer" && r.resumed && !r.mixed)
      // A press that resumes leftover charge erupts in under TAP_MS; the rig then also counts
      // the release as a tap and opens About.
      knownBug("tap-after-resumed-charge", { issue: ISSUE_TAP });
    if ((both || keyWrong) && r.mixed)
      // Key and pointer share one ChargeHold: one release consumes the other's "fired" flag.
      knownBug("mixed-input-shares-fired", { issue: ISSUE_MIXED });
    assert(!both, "about-xor-erupt", `${r.channel} release opened About and erupted`);
    if (r.channel === "key")
      expect(r.about, "key-release-about-unless-erupted").toEqual(!r.erupted);
  },
  check(w) {
    const c = w.snapshots.stage.charge;
    assert(c >= 0 && c <= 1, "charge-in-range", `charge ${c}`);
  },
});
