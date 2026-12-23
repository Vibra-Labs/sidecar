// Minimal typings for canvas-confetti (the package ships none and @types/canvas-confetti is not installed).
declare module 'canvas-confetti' {
  export interface ConfettiOptions {
    particleCount?: number;
    angle?: number;
    spread?: number;
    startVelocity?: number;
    decay?: number;
    gravity?: number;
    ticks?: number;
    zIndex?: number;
    scalar?: number;
    origin?: { x?: number; y?: number };
    colors?: string[];
    shapes?: string[];
  }

  export default function confetti(options?: ConfettiOptions): Promise<null> | null;
}
