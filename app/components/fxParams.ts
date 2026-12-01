export type FXMode = 'auto' | 'blue' | 'pink';

export type FXParams = {
  mode: FXMode;
  speed: number;
  flap: number;
  trail: number;
  bloom: number;
  radius: number;
  tight: number;
  chroma: number;
  fisheye: number;
  glitch: number;
  grain: number;
  scan: number;
  markers: boolean;
};

export const DEFAULT_PARAMS: FXParams = {
  mode: 'auto',
  speed: 1,
  flap: 1.6,
  trail: 0.62,
  bloom: 1.25,
  radius: 0.95,
  tight: 0.6,
  chroma: 0.75,
  fisheye: 0.35,
  glitch: 0.6,
  grain: 0.12,
  scan: 0.4,
  markers: true,
};
