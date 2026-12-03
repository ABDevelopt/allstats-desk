/**
 * Shared Motion curves & spring configurations tuned following
 * Emil Kowalski interaction principles: fast onset, natural deceleration,
 * zero bouncy overshoot on productivity/data UI.
 */

export const EMIL_EASE = [0.22, 1, 0.36, 1] as const;

export const EMIL_SPRING = {
  type: "spring" as const,
  stiffness: 460,
  damping: 36,
  mass: 0.75,
};

export const EMIL_ENTER = {
  duration: 0.22,
  ease: EMIL_EASE,
};

export const EMIL_STAGE_TRANSITION = {
  duration: 0.18,
  ease: EMIL_EASE,
};
