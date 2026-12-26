import { MotionGlobalConfig, type Transition } from "motion"

// What is going on, on one beat (spinners, breathing, shimmer): ui/beat.ts.
import "./beat"

/**
 * How things move in the RetainNote (motion, MIT: framer-motion's), one set for all of it (2026-11-26, the author: all of the
 * RetainNote's coming and going in motion). Floating surfaces use short ease-out transitions
 * without overshoot. Inline interactions can still use SPRING. What goes, goes at once and quickly (0.12 s). What opens in the page (a fold, a panel) grows to its size
 * without going past it (a spring critically damped). Nothing moves when the system asks for less motion.
 */

/** What comes up: a spring that goes a little past and settles. */
export const SPRING: Transition = { type: "spring", stiffness: 400, damping: 30, mass: 1 }
/** What opens in place (a height, a column's width): a spring that does not go past (critically damped). */
export const SETTLE: Transition = { type: "spring", stiffness: 500, damping: 45, mass: 1 }
/** A column of the shell opened or shut (the left one, the right panel): no going past, and quick (near still by
 * 0.2 s: what is in the middle is laid out again at each step of it). */
export const COLUMNS: Transition = { type: "spring", stiffness: 700, damping: 53, mass: 1 }
/* The curves and paces both token sets share (design.css's --retainnote-ease-out / -ease / -dur-fast / -dur):
 * what comes in settles, what goes in eases, in the time a feedback takes. */
export const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1]
export const EASE: [number, number, number, number] = [0.2, 0, 0, 1]
/** The standard curve as a CSS string, for WAAPI animations (element.animate), which take no motion transition. */
export const EASE_CSS = 'cubic-bezier(0.2, 0, 0, 1)'
export const DUR_FAST = 0.12
export const DUR = 0.18
/** What goes: quick, easing in. */
export const OUT: Transition = { duration: DUR_FAST, ease: [0.4, 0, 1, 1] }
/** A thing shown in place fading up (a pane switched to): quick, easing out. */
export const FADE_IN: Transition = { duration: DUR_FAST, ease: EASE_OUT }

/** A menu, a pop-over, a card: from a little smaller and clear, toward where it was opened from (the
 * transform origin Radix gives it). */
export const POP = {
  initial: { opacity: 0, scale: 0.985 },
  animate: { opacity: 1, scale: 1, transition: { duration: DUR_FAST, ease: EASE_OUT } },
  exit: { opacity: 0, scale: 0.99, transition: OUT },
} as const

/** A tooltip: there and gone, not growing. */
export const HINT = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.05, ease: "easeOut" } },
  exit: { opacity: 0, transition: { duration: 0.05, ease: "easeOut" } },
} as const

/** What comes up over everything else (a dialog): from a little lower and smaller. */
export const RISE = {
  initial: { opacity: 0, scale: 0.99, y: 4 },
  animate: { opacity: 1, scale: 1, y: 0, transition: { duration: DUR, ease: EASE_OUT } },
  exit: { opacity: 0, scale: 0.99, y: 2, transition: OUT },
} as const

/** The shade behind a dialog. */
export const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: DUR, ease: EASE_OUT } },
  exit: { opacity: 0, transition: OUT },
} as const

// The system's "reduce motion": nothing animated (each change at once), as it asks.
if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)")
  const follow = () => {
    MotionGlobalConfig.skipAnimations = query.matches
  }
  follow()
  query.addEventListener?.("change", follow)
}

