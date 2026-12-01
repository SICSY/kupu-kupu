export type Point2D = [number, number];

const SAMPLE_COUNT = 220;

/**
 * Smooth organic serpentine. X is the horizontal swing, Y travels from the
 * top of the viewport (1) to the bottom (-1) across the whole scroll section.
 */
function pathPoint(t: number): Point2D {
  const x =
    Math.sin(t * Math.PI * 5) * 0.62 +
    Math.sin(t * Math.PI * 2 + 0.6) * 0.22;
  const y = 1 - t * 2;
  return [x, y];
}

/** Normalised -1..1 points used by the WebGL path. */
export const PATH_POINTS: Point2D[] = Array.from({ length: SAMPLE_COUNT }, (_, i) =>
  pathPoint(i / (SAMPLE_COUNT - 1)),
);

/** How many viewport heights the pinned scroll section spans. */
export const SCROLL_SCREENS = 5;
