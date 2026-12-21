export const CURVE = "cubic-bezier(.23,1,.32,1)";

export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export const prefersReducedMotion = () => matchMedia(REDUCED_MOTION).matches;
