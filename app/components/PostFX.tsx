'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import {
  HalfFloatType,
  LinearFilter,
  MathUtils,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  WebGLRenderTarget,
} from 'three';
import { DEFAULT_PARAMS, type FXParams } from './fxParams';

const VERT_QUAD = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Afterimage: keep a damped copy of the previous frame. */
const FRAG_TRAIL = /* glsl */ `
  uniform sampler2D tCurrent;
  uniform sampler2D tPrevious;
  uniform float uDamp;
  varying vec2 vUv;
  void main() {
    vec4 cur = texture2D(tCurrent, vUv);
    vec4 prev = texture2D(tPrevious, vUv);
    gl_FragColor = max(cur, prev * uDamp);
  }
`;

/** Bright-pass for the two bloom layers. */
const FRAG_THRESHOLD = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D(tDiffuse, vUv);
    float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    float s = smoothstep(uThreshold - uKnee, uThreshold + uKnee, lum);
    gl_FragColor = vec4(c.rgb * s, 1.0);
  }
`;

/** Separable blur with a controllable radius. */
const FRAG_BLUR = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uDirection;
  uniform vec2 uResolution;
  uniform float uRadius;
  varying vec2 vUv;
  void main() {
    vec2 texel = uDirection * uRadius / uResolution;
    vec4 c = vec4(0.0);
    c += texture2D(tDiffuse, vUv - texel * 3.0) * 0.0625;
    c += texture2D(tDiffuse, vUv - texel * 2.0) * 0.1250;
    c += texture2D(tDiffuse, vUv - texel * 1.0) * 0.1875;
    c += texture2D(tDiffuse, vUv)              * 0.2500;
    c += texture2D(tDiffuse, vUv + texel * 1.0) * 0.1875;
    c += texture2D(tDiffuse, vUv + texel * 2.0) * 0.1250;
    c += texture2D(tDiffuse, vUv + texel * 3.0) * 0.0625;
    gl_FragColor = c;
  }
`;

/**
 * Final composite: fisheye lens layer, horizontal glitch bands,
 * radial/directional chromatic aberration, two additive bloom layers,
 * ACES, blue/pink colour mode, scanlines, purple lift, film grain and vignette.
 */
const FRAG_COMPOSITE = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloomWide;
  uniform sampler2D tBloomSharp;
  uniform float uTime;
  uniform float uMode;
  uniform float uGlitch;
  uniform float uChroma;
  uniform float uFisheye;
  uniform float uAspect;
  uniform float uGrain;
  uniform float uScan;
  uniform float uBloomWide;
  uniform float uBloomSharp;
  uniform float uGrayscale;
  uniform float uSection1;
  uniform float uBeat;
  uniform float uSection6;
  uniform float uSection7;
  uniform float uAscii;
  uniform float uSection9;
  uniform float uSection10;
  uniform float uSection11;
  uniform float uSmoke;
  uniform vec2 uRes;
  varying vec2 vUv;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  /* ── 2D value noise + 4-octave FBM for refractive smoke ───── */
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbmSmoke(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  /* ── 5x5 bit-packed ASCII glyph lookup (WebGL1 safe) ──────── */
  float asciiGlyph(float code, vec2 p) {
    if (p.x < 0.0 || p.x >= 5.0 || p.y < 0.0 || p.y >= 5.0) return 0.0;
    float idx = floor(p.y) * 5.0 + floor(p.x);
    return mod(floor(code / exp2(idx)), 2.0);
  }

  float sampleAsciiChar(float lum, vec2 localUv) {
    vec2 g = floor(localUv * vec2(6.0, 6.0));
    if (lum < 0.08) return 0.0;
    if (lum < 0.18) return asciiGlyph(4096.0, g);          // '.'
    if (lum < 0.30) return asciiGlyph(1040.0 + 4096.0, g); // ':'
    if (lum < 0.42) return asciiGlyph(28672.0, g);         // '-'
    if (lum < 0.56) return asciiGlyph(148808.0, g);        // '+'
    if (lum < 0.70) return asciiGlyph(695396.0, g);        // '*'
    if (lum < 0.84) return asciiGlyph(11512810.0, g);      // '#'
    return asciiGlyph(15255086.0, g);                      // '@'
  }

  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  void main() {
    /* ── spherical fisheye lens layer (aspect-safe on mobile) ─── */
    vec2 p = (vUv - 0.5) * 2.0;
    float safeAspect = max(0.35, uAspect);
    p.x *= safeAspect;
    float r = length(p);
    float theta = atan(p.y, p.x);
    float phi = min(r, 1.0) * 1.5707963;
    vec3 dir = vec3(sin(phi) * cos(theta), sin(phi) * sin(theta), cos(phi));
    vec2 sphereUv = vec2(dir.x / safeAspect, dir.y) / (1.0 + dir.z) * 0.5 + 0.5;
    vec2 uv = mix(vUv, sphereUv, uFisheye);
    vec2 lensUv = uv;

    /* ── section 1: wingbeat wind-gust shockwave impulse ──────── */
    float shockMask = 0.0;
    if (uSection1 > 0.005) {
      vec2 wDir = uv - 0.5;
      float wr = length(vec2(wDir.x * safeAspect, wDir.y));
      float shockR = fract(uTime * 0.85) * 0.95;
      float ring = exp(-pow((wr - shockR) * 9.5, 2.0));
      float gust = ring * (0.35 + 0.65 * uBeat) * uSection1;
      vec2 windPush = normalize(wDir + 0.0001) * sin((wr - shockR) * 26.0) * 0.018 * gust;
      uv = clamp(uv + windPush, 0.002, 0.998);
      shockMask = gust;
    }

    /* ── section 2: swirling FBM smoke refraction (edge-safe, no UV clip) ─ */
    float smokeDensity = 0.0;
    float smokeWisp = 0.0;
    if (uSmoke > 0.005) {
      vec2 aspectScale = uAspect < 1.0 ? vec2(1.0, 1.0 / safeAspect) : vec2(safeAspect, 1.0);
      vec2 sp = (uv - 0.5) * aspectScale * 2.6;
      float s1 = fbmSmoke(sp + vec2(uTime * 0.22, -uTime * 0.35));
      float s2 = fbmSmoke(sp * 1.45 + vec2(s1 * 1.4 - uTime * 0.18, uTime * 0.26));
      float eps = 0.05;
      float sx = fbmSmoke(sp * 1.45 + vec2(eps, 0.0) + vec2(s1 * 1.4 - uTime * 0.18, uTime * 0.26)) - s2;
      float sy = fbmSmoke(sp * 1.45 + vec2(0.0, eps) + vec2(s1 * 1.4 - uTime * 0.18, uTime * 0.26)) - s2;
      vec2 refractDir = clamp(vec2(sx, sy) / eps, -2.0, 2.0);

      // Softly attenuate refraction near viewport edges so UV never clips/smears on mobile
      vec2 edgeSafe = smoothstep(0.0, 0.14, uv) * smoothstep(1.0, 0.86, uv);
      float safeMask = edgeSafe.x * edgeSafe.y;
      float centerFalloff = 1.0 - smoothstep(0.28, 0.78, length(uv - 0.5));

      uv = clamp(uv + refractDir * 0.022 * uSmoke * safeMask, 0.002, 0.998);
      smokeDensity = smoothstep(0.30, 0.82, s2) * (0.35 + 0.65 * centerFalloff);
      smokeWisp = smoothstep(0.42, 0.88, s1 * s2 * 1.7) * (0.35 + 0.65 * centerFalloff);
    }

    /* ── section 6: peripheral crystal prism kaleidoscope fold ── */
    if (uSection6 > 0.005) {
      vec2 kc = uv - 0.5;
      float kr = length(kc);
      float kang = atan(kc.y, kc.x) + uTime * 0.14;
      float sector = 1.0471975; // 60 deg (6-fold crystal)
      float foldedAng = abs(mod(kang + sector * 0.5, sector) - sector * 0.5);
      vec2 kUv = vec2(cos(foldedAng), sin(foldedAng)) * kr + 0.5;
      float edgePrism = smoothstep(0.24, 0.68, kr) * uSection6 * 0.55;
      uv = clamp(mix(uv, kUv, edgePrism), 0.002, 0.998);
    }

    /* ── section 9: gravitational Einstein-ring lens warp ──────── */
    if (uSection9 > 0.005) {
      vec2 gDir = uv - 0.5;
      float gr = length(gDir);
      float einstein = exp(-pow((gr - 0.34) * 5.2, 2.0));
      vec2 warped = uv - normalize(gDir + 0.0001) * einstein * 0.055 * uSection9;
      uv = clamp(warped, 0.002, 0.998);
    }

    /* ── section 11: rising thermal heat-haze UV shimmer ──────── */
    if (uSection11 > 0.005) {
      float hazeX = sin(uv.y * 32.0 - uTime * 9.5 + uv.x * 12.0) * 0.0045;
      float hazeY = cos(uv.x * 24.0 - uTime * 7.2) * 0.003;
      uv = clamp(uv + vec2(hazeX, hazeY) * uSection11, 0.002, 0.998);
    }

    /* ── horizontal glitch bands (dynamic bursts, non-static) ─ */
    float tk = floor(uTime * 18.0);
    float burstNoise = hash(vec2(floor(uTime * 4.5), 19.3));
    float burstEnv = smoothstep(0.25, 0.85, burstNoise);
    float gAmp = uGlitch * (0.25 + 0.95 * burstEnv);

    float macroBand = floor(uv.y * (10.0 + 18.0 * hash(vec2(tk, 3.1))) + tk * 5.7);
    float microBand = floor(uv.y * 64.0 + tk * 13.9);
    float hMacro = hash(vec2(macroBand, tk));
    float hMicro = hash(vec2(microBand, tk * 1.7));

    float sh = 0.0;
    if (hMacro > 1.0 - min(0.55, gAmp * 0.38)) {
      sh += (hash(vec2(macroBand, tk + 2.0)) - 0.5) * 0.18 * gAmp;
    }
    if (hMicro > 1.0 - min(0.45, gAmp * 0.25)) {
      sh += (hash(vec2(microBand, tk + 7.0)) - 0.5) * 0.045 * gAmp;
    }
    sh += (hash(vec2(floor(uv.y * uRes.y * 0.35), floor(uTime * 48.0))) - 0.5) * 0.005 * gAmp;
    uv.x += sh;

    /* ── subtle vertical block tear during heavy glitch bursts ─ */
    float vTear = hMacro > 0.92 ? (hash(vec2(tk, macroBand)) - 0.5) * 0.018 * gAmp : 0.0;
    uv.y = clamp(uv.y + vTear, 0.0, 1.0);

    /* ── chromatic aberration, boosted by the glitch offset ─── */
    vec2 dd = uv - 0.5;
    float ca = uChroma * (0.0015 + dot(dd, dd) * 0.007) + abs(sh) * 0.14 * max(0.4, uChroma);
    vec3 c = vec3(
      texture2D(tScene, uv + vec2(ca, 0.0) + dd * ca).r,
      texture2D(tScene, uv).g,
      texture2D(tScene, uv - vec2(ca, 0.0) - dd * ca).b
    );

    /* ── wide + sharp bloom ──────────────────────────────────── */
    c += texture2D(tBloomWide, lensUv).rgb * uBloomWide;
    c += texture2D(tBloomSharp, lensUv).rgb * uBloomSharp;

    /* ── tonemap + gamma ─────────────────────────────────────── */
    c = aces(c);
    c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));

    /* ── blue / pink colour mode ─────────────────────────────── */
    c = mix(c, c * vec3(1.15, 0.72, 1.12) + vec3(0.02, 0.0, 0.03), uMode * 0.35);

    /* ── section 1: cyan-aqua wind-gust rim glow along shockwave ─ */
    if (uSection1 > 0.005) {
      c += vec3(0.14, 0.78, 1.0) * shockMask * 0.28;
    }

    /* ── section 2: luminous volumetric smoke wisps ──────────── */
    if (uSmoke > 0.005) {
      vec3 smokeCol = mix(vec3(0.08, 0.32, 0.62), vec3(0.48, 0.28, 0.92), smokeWisp);
      c += smokeCol * smokeDensity * 0.42 * uSmoke;
      c += vec3(0.25, 0.75, 1.0) * smokeWisp * 0.22 * uSmoke;
    }

    /* ── section 4 grayscale transition ──────────────────────── */
    float lumGray = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 grayCol = vec3(smoothstep(0.02, 0.98, lumGray));
    c = mix(c, grayCol, uGrayscale);

    /* ── section 6: amber-violet cinema LUT + anamorphic streak ─ */
    if (uSection6 > 0.005) {
      float l6 = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      vec3 shadowLut = vec3(0.05, 0.01, 0.13);
      vec3 midLut = vec3(0.72, 0.26, 0.92);
      vec3 highLut = vec3(1.24, 0.70, 0.24);
      vec3 lutTone = mix(shadowLut, midLut, smoothstep(0.02, 0.45, l6));
      lutTone = mix(lutTone, highLut, smoothstep(0.45, 0.95, l6));
      vec3 sCurve = smoothstep(vec3(0.03), vec3(0.96), c);
      vec3 graded = mix(sCurve * 0.55, sCurve * lutTone * 1.25, 0.75);

      // Anamorphic horizontal golden flare on bright highlights
      vec3 streak = (
        texture2D(tBloomSharp, clamp(lensUv + vec2(0.035, 0.0), 0.0, 1.0)).rgb +
        texture2D(tBloomSharp, clamp(lensUv - vec2(0.035, 0.0), 0.0, 1.0)).rgb
      ) * 0.5;
      graded += streak * vec3(1.15, 0.62, 0.22) * 0.75;
      c = mix(c, graded, uSection6);
    }

    /* ── section 7: holographic edge-glow + iridescent thermal + halftone ─ */
    if (uSection7 > 0.005) {
      vec2 px = 1.5 / uRes;
      float eL = dot(texture2D(tScene, uv - vec2(px.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
      float eR = dot(texture2D(tScene, uv + vec2(px.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
      float eU = dot(texture2D(tScene, uv + vec2(0.0, px.y)).rgb, vec3(0.299, 0.587, 0.114));
      float eD = dot(texture2D(tScene, uv - vec2(0.0, px.y)).rgb, vec3(0.299, 0.587, 0.114));
      float edge = clamp(length(vec2(eR - eL, eU - eD)) * 4.5, 0.0, 1.0);

      float l7 = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      vec3 irid = 0.5 + 0.5 * cos(l7 * 5.2 + uTime * 1.4 + vec3(0.0, 1.9, 3.8));
      vec3 edgeCol = mix(vec3(0.1, 0.95, 1.0), vec3(1.0, 0.82, 0.25), 0.5 + 0.5 * sin(uTime * 2.2));

      // Subtle animated halftone dot matrix
      vec2 cell = fract(gl_FragCoord.xy / 5.0) - 0.5;
      float dotMask = smoothstep(0.42, 0.15, length(cell) - l7 * 0.28);

      vec3 s7Col = mix(c * 0.35, irid * (0.45 + 0.75 * dotMask), 0.72) + edgeCol * edge * 1.35;
      c = mix(c, s7Col, uSection7);
    }

    /* ── section 8: ASCII terminal matrix shader ─────────────── */
    if (uAscii > 0.005) {
      float cell = 8.0;
      vec2 gridRes = max(vec2(1.0), floor(uRes / cell));
      vec2 cellCoord = floor(vUv * gridRes);
      vec2 sampleUv = (cellCoord + 0.5) / gridRes;
      vec2 localUv = fract(vUv * gridRes);

      vec3 cellCol = texture2D(tScene, sampleUv).rgb + texture2D(tBloomWide, sampleUv).rgb * uBloomWide * 0.6;
      cellCol = pow(clamp(aces(cellCol), 0.0, 1.0), vec3(1.0 / 2.2));
      float cellLum = clamp(dot(cellCol, vec3(0.2126, 0.7152, 0.0722)) * 1.25, 0.0, 1.0);

      float ch = sampleAsciiChar(cellLum, localUv);
      vec3 termCol = mix(vec3(0.05, 0.95, 0.85), cellCol * 1.45, 0.55) * (0.45 + 0.75 * cellLum);
      vec3 asciiOut = termCol * ch + vec3(0.004, 0.014, 0.02);
      c = mix(c, asciiOut, uAscii);
    }

    /* ── section 9: quantum singularity solarized plasma LUT ─── */
    if (uSection9 > 0.005) {
      vec2 sc = uv - 0.5;
      float sr = length(sc);
      float sang = atan(sc.y, sc.x);
      float warpLines = smoothstep(0.75, 0.99, sin(sang * 44.0 + sr * 8.0 - uTime * 7.5))
                        * smoothstep(0.22, 0.75, sr);
      float l9 = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      // Partial solarization curve on mid-highlights
      float solar = abs(l9 * 2.0 - 0.85);
      vec3 abyss = vec3(0.04, 0.005, 0.025);
      vec3 crimson = vec3(0.95, 0.14, 0.34);
      vec3 gold = vec3(1.18, 0.82, 0.38);
      vec3 s9Col = mix(abyss, crimson, smoothstep(0.05, 0.55, solar));
      s9Col = mix(s9Col, gold, smoothstep(0.55, 0.95, l9));
      s9Col = mix(c * 0.45 + s9Col * 0.75, s9Col, 0.68);
      s9Col += vec3(1.0, 0.25, 0.45) * warpLines * 0.28;
      c = mix(c, s9Col, uSection9);
    }

    /* ── section 10: NFS Unbound cel-ink outlines, halftone & neon pop ─ */
    if (uSection10 > 0.005) {
      vec2 px10 = 1.6 / uRes;
      float gL = dot(texture2D(tScene, uv - vec2(px10.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
      float gR = dot(texture2D(tScene, uv + vec2(px10.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
      float gU = dot(texture2D(tScene, uv + vec2(0.0, px10.y)).rgb, vec3(0.299, 0.587, 0.114));
      float gD = dot(texture2D(tScene, uv - vec2(0.0, px10.y)).rgb, vec3(0.299, 0.587, 0.114));
      float inkEdge = smoothstep(0.14, 0.36, length(vec2(gR - gL, gU - gD)) * 3.8);

      float l10 = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      // 4-band cel posterization
      float celL = floor(l10 * 4.0 + 0.35) / 4.0;

      // 45-deg rotated comic halftone dot screen
      vec2 rotFrag = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy;
      vec2 hCell = fract(rotFrag / 6.5) - 0.5;
      float halfDot = smoothstep(0.42, 0.18, length(hCell) - l10 * 0.28);

      // 12fps stepped comic speed-lines at screen periphery
      float t12 = floor(uTime * 12.0);
      vec2 sc10 = uv - 0.5;
      float sr10 = length(sc10);
      float ang10 = atan(sc10.y, sc10.x);
      float speedLine = step(0.86, sin(ang10 * 32.0 + t12 * 1.9)) * smoothstep(0.32, 0.72, sr10);

      vec3 bgInk = mix(vec3(0.04, 0.05, 0.07), vec3(0.14, 0.18, 0.22), halfDot * 0.65);
      vec3 neonPop = mix(c * 1.35, vec3(0.68, 0.98, 0.22), 0.35) + vec3(0.99, 0.90, 0.18) * speedLine * 0.45;
      vec3 s10Col = mix(bgInk, neonPop, smoothstep(0.12, 0.65, celL));
      s10Col = mix(s10Col, vec3(0.02, 0.02, 0.03), inkEdge * 0.85);
      c = mix(c, s10Col, uSection10);
    }

    /* ── section 11: molten ember grade & seamless fullscreen rising fire ── */
    if (uSection11 > 0.005) {
      float l11 = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);

      // Seamless fullscreen procedural rising fire backdrop (no oval ring, no quad edges)
      vec2 fUv = vec2((uv.x - 0.5) * safeAspect * 2.4, uv.y * 2.8 - uTime * 1.15);
      float fn1 = fbmSmoke(fUv);
      float fn2 = fbmSmoke(fUv * 1.7 + vec2(fn1 * 1.1, -uTime * 0.75));
      float verticalEnv = (1.0 - smoothstep(0.10, 0.95, uv.y)) * smoothstep(0.0, 0.12, uv.y);
      float bgFlame = smoothstep(0.32, 0.86, fn2) * verticalEnv;
      vec3 bgFireCol = mix(vec3(0.45, 0.04, 0.01), vec3(1.0, 0.44, 0.05), bgFlame) * bgFlame * 0.68;

      // Preserve contrast on the cracked volcanic egg while warming shadows/highlights
      vec3 fireGrade = mix(c * vec3(1.05, 0.85, 0.75), c * vec3(1.12, 0.92, 0.72), smoothstep(0.2, 0.85, l11));
      fireGrade += bgFireCol * (1.0 - smoothstep(0.04, 0.38, l11));

      c = mix(c, fireGrade, uSection11);
    }

    /* ── scanlines, purple lift, grain, vignette ────────────── */
    float ln = 0.5 + 0.5 * sin(vUv.y * uRes.y * 1.6);
    c *= 1.0 - uScan * (0.18 + 0.3 * uMode) * ln;
    c += vec3(0.01, 0.0, 0.03) * (1.0 - clamp(length(c), 0.0, 1.0));
    c += (hash(vUv * uRes + uTime) - 0.5) * uGrain;
    c *= 1.0 - dot(dd, dd) * 1.1;
    c *= mix(1.0, smoothstep(1.25, 0.85, r), uFisheye * 0.4);

    gl_FragColor = vec4(max(c, 0.0), 1.0);
  }
`;

type FXResources = {
  rtScene: WebGLRenderTarget;
  rtTrailA: WebGLRenderTarget;
  rtTrailB: WebGLRenderTarget;
  rtThreshWide: WebGLRenderTarget;
  rtThreshSharp: WebGLRenderTarget;
  rtWideA: WebGLRenderTarget;
  rtWideB: WebGLRenderTarget;
  rtSharpA: WebGLRenderTarget;
  rtSharpB: WebGLRenderTarget;
  quadScene: Scene;
  quadCamera: OrthographicCamera;
  quad: Mesh<PlaneGeometry, ShaderMaterial>;
  trail: ShaderMaterial;
  threshold: ShaderMaterial;
  blur: ShaderMaterial;
  composite: ShaderMaterial;
  trailFlip: boolean;
  pink: boolean;
  nextMode: number;
};

function makeTarget(depth: boolean) {
  return new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: depth,
    stencilBuffer: false,
  });
}

function createResources(): FXResources {
  const trail = new ShaderMaterial({
    uniforms: {
      tCurrent: { value: null },
      tPrevious: { value: null },
      uDamp: { value: DEFAULT_PARAMS.trail },
    },
    vertexShader: VERT_QUAD,
    fragmentShader: FRAG_TRAIL,
    depthTest: false,
    depthWrite: false,
  });

  const threshold = new ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uThreshold: { value: 0.25 },
      uKnee: { value: 0.15 },
    },
    vertexShader: VERT_QUAD,
    fragmentShader: FRAG_THRESHOLD,
    depthTest: false,
    depthWrite: false,
  });

  const blur = new ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uDirection: { value: new Vector2(1, 0) },
      uResolution: { value: new Vector2(1, 1) },
      uRadius: { value: 1 },
    },
    vertexShader: VERT_QUAD,
    fragmentShader: FRAG_BLUR,
    depthTest: false,
    depthWrite: false,
  });

  const composite = new ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tBloomWide: { value: null },
      tBloomSharp: { value: null },
      uTime: { value: 0 },
      uMode: { value: 0 },
      uGlitch: { value: 0 },
      uChroma: { value: 1 },
      uFisheye: { value: DEFAULT_PARAMS.fisheye },
      uAspect: { value: 1 },
      uGrain: { value: DEFAULT_PARAMS.grain },
      uScan: { value: DEFAULT_PARAMS.scan },
      uBloomWide: { value: DEFAULT_PARAMS.bloom },
      uBloomSharp: { value: DEFAULT_PARAMS.tight },
      uGrayscale: { value: 0 },
      uSection1: { value: 0 },
      uBeat: { value: 0 },
      uSection6: { value: 0 },
      uSection7: { value: 0 },
      uAscii: { value: 0 },
      uSection9: { value: 0 },
      uSection10: { value: 0 },
      uSection11: { value: 0 },
      uSmoke: { value: 0 },
      uRes: { value: new Vector2(1, 1) },
    },
    vertexShader: VERT_QUAD,
    fragmentShader: FRAG_COMPOSITE,
    depthTest: false,
    depthWrite: false,
  });

  const quad = new Mesh(new PlaneGeometry(2, 2), composite);
  quad.frustumCulled = false;
  const quadScene = new Scene();
  quadScene.add(quad);
  const quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  return {
    rtScene: makeTarget(true),
    rtTrailA: makeTarget(false),
    rtTrailB: makeTarget(false),
    rtThreshWide: makeTarget(false),
    rtThreshSharp: makeTarget(false),
    rtWideA: makeTarget(false),
    rtWideB: makeTarget(false),
    rtSharpA: makeTarget(false),
    rtSharpB: makeTarget(false),
    quadScene,
    quadCamera,
    quad,
    trail,
    threshold,
    blur,
    composite,
    trailFlip: false,
    pink: false,
    nextMode: 0,
  };
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Manual, multi-layer post-processing — no @react-three/postprocessing. */
export default function PostFX({
  params,
  modeRef,
  progressRef,
}: {
  params: FXParams;
  modeRef: RefObject<number>;
  progressRef: RefObject<number>;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const fxRef = useRef<FXResources | null>(null);
  const prevProgressRef = useRef(0);
  const scrollVelRef = useRef(0);
  const glitchBurstRef = useRef(0);
  const nextGlitchBurstRef = useRef(0);

  const W = Math.max(1, Math.round(size.width * dpr));
  const H = Math.max(1, Math.round(size.height * dpr));
  const HW = Math.max(1, Math.round(W / 2));
  const HH = Math.max(1, Math.round(H / 2));

  useEffect(() => {
    const fx = createResources();
    fxRef.current = fx;
    return () => {
      [
        fx.rtScene,
        fx.rtTrailA,
        fx.rtTrailB,
        fx.rtThreshWide,
        fx.rtThreshSharp,
        fx.rtWideA,
        fx.rtWideB,
        fx.rtSharpA,
        fx.rtSharpB,
      ].forEach((rt) => rt.dispose());
      fx.trail.dispose();
      fx.threshold.dispose();
      fx.blur.dispose();
      fx.composite.dispose();
      fx.quad.geometry.dispose();
      fxRef.current = null;
    };
  }, []);

  useEffect(() => {
    const fx = fxRef.current;
    if (!fx) return;

    fx.rtScene.setSize(W, H);
    fx.rtTrailA.setSize(W, H);
    fx.rtTrailB.setSize(W, H);
    [
      fx.rtThreshWide,
      fx.rtThreshSharp,
      fx.rtWideA,
      fx.rtWideB,
      fx.rtSharpA,
      fx.rtSharpB,
    ].forEach((rt) => rt.setSize(HW, HH));

    fx.blur.uniforms.uResolution.value.set(HW, HH);
    fx.composite.uniforms.uRes.value.set(W, H);

    // Clear the feedback buffers so the first frame has no garbage trail.
    const previous = gl.getRenderTarget();
    gl.setRenderTarget(fx.rtTrailA);
    gl.clear();
    gl.setRenderTarget(fx.rtTrailB);
    gl.clear();
    gl.setRenderTarget(previous);
  }, [gl, W, H, HW, HH]);

  useFrame((state, delta) => {
    const fx = fxRef.current;
    if (!fx) return;

    const { trail, threshold, blur, composite, quadScene, quadCamera, quad } = fx;
    const time = state.clock.elapsedTime;
    const dt = Math.max(0.001, Math.min(delta, 0.05));
    const progress = MathUtils.clamp(progressRef.current ?? 0, 0, 1);

    /* ── scroll velocity for active trail ("jejak") ───────────── */
    const rawVel = Math.abs(progress - prevProgressRef.current) / dt;
    prevProgressRef.current = progress;
    const targetVel = Math.min(1.5, rawVel * 2.4);
    scrollVelRef.current = MathUtils.lerp(
      scrollVelRef.current,
      targetVel,
      Math.min(1, dt * (targetVel > scrollVelRef.current ? 14 : 3.5)),
    );
    const scrollBoost = Math.min(1, scrollVelRef.current);

    /* ── colour mode: auto switches blue <-> pink ─────────────── */
    if (params.mode === 'auto') {
      if (time > fx.nextMode) {
        fx.pink = !fx.pink;
        fx.nextMode = time + (0.3 + Math.random() * 0.6) / params.speed;
      }
    } else {
      fx.pink = params.mode === 'pink';
    }
    const mode = fx.pink ? 1 : 0;
    modeRef.current = mode;

    /* ── section-driven FX curves ────────────────────────────── */
    // Section 1 (progress 0.00 - 0.14): Wingbeat wind-gust shockwave pulse
    const section1Bell = 1 - smoothstep(0.08, 0.16, progress);
    const beatPulse = Math.pow(Math.max(0, Math.sin(time * 5.2)), 3);

    // Section 2 (progress ~0.094 - 0.321): Fisheye + Refractive Smoke + Active Trail
    const section2Bell =
      smoothstep(0.08, 0.14, progress) * (1 - smoothstep(0.28, 0.34, progress));
    const activeFisheye = MathUtils.clamp(
      params.fisheye * (0.08 + section2Bell * 2.35),
      0,
      0.95,
    );

    // Section 3+ (progress >= 0.321): Dynamic non-static glitch bursts
    const section3On = smoothstep(0.30, 0.36, progress);
    if (time > nextGlitchBurstRef.current) {
      glitchBurstRef.current = Math.random() < 0.45 ? 0.5 + Math.random() * 1.4 : 0.15;
      nextGlitchBurstRef.current = time + 0.08 + Math.random() * 0.35;
    }
    const dynamicGlitch =
      params.glitch *
      section3On *
      (glitchBurstRef.current + scrollBoost * 0.9) *
      (mode ? 1.15 : 0.75);

    // Trail ("jejak"): on mobile, ONLY active in Section 2; on desktop, active on scroll + Section 2
    const isMobile = size.width < 768;
    const scrollTrail = params.trail * 0.35 + scrollBoost * (0.58 + params.trail * 0.22);
    const activeTrail = isMobile
      ? section2Bell > 0.02
        ? MathUtils.clamp(section2Bell * 0.9, 0, 0.94)
        : 0
      : MathUtils.clamp(Math.max(scrollTrail, section2Bell * 0.89), 0, 0.94);

    // Section 4 (progress ~0.415 - 0.623): Extended black & white grayscale
    const section4Gray =
      smoothstep(0.40, 0.46, progress) * (1 - smoothstep(0.59, 0.65, progress));

    // Section 6 (progress ~0.54 - 0.65): Crystal prism refraction + Amber/Violet Cinema LUT
    const section6Bell =
      smoothstep(0.54, 0.58, progress) * (1 - smoothstep(0.61, 0.65, progress));

    // Section 7 (progress ~0.62 - 0.72): Holographic edge-glow + thermal iridescent + halftone
    const section7Style =
      smoothstep(0.62, 0.66, progress) * (1 - smoothstep(0.69, 0.73, progress));

    // Section 8 (progress ~0.70 - 0.80): ASCII terminal matrix style
    const section8Ascii =
      smoothstep(0.70, 0.74, progress) * (1 - smoothstep(0.77, 0.81, progress));

    // Section 9 (progress ~0.78 - 0.88): Quantum singularity gravitational lensing + solarized plasma LUT
    const section9Singularity =
      smoothstep(0.78, 0.82, progress) * (1 - smoothstep(0.85, 0.89, progress));

    // Section 10 (progress ~0.85 - 0.945): NFS Unbound cel-ink outlines, halftone & neon pop
    const section10Unbound =
      smoothstep(0.85, 0.89, progress) * (1 - smoothstep(0.915, 0.945, progress));

    // Section 11 (progress ~0.94 - 1.00): Ember Chrysalis heat-haze + molten fire grade
    const section11Fire = smoothstep(0.94, 0.975, progress);

    trail.uniforms.uDamp.value = activeTrail;
    composite.uniforms.uTime.value = time;
    composite.uniforms.uAspect.value = size.width / Math.max(1, size.height);
    composite.uniforms.uMode.value = mode;
    composite.uniforms.uGlitch.value =
      dynamicGlitch *
      (1 - section8Ascii * 0.65) *
      (1 - section6Bell * 0.85) *
      (1 - section9Singularity * 0.9) *
      (1 - section10Unbound * 0.95) *
      (1 - section11Fire);
    composite.uniforms.uChroma.value =
      params.chroma *
      (mode ? 1.5 : 1) *
      (0.75 + scrollBoost * 0.9 + section3On * 0.35 + section6Bell * 0.55 + section7Style * 0.65 + section9Singularity * 0.8 + section10Unbound * 0.45 + section11Fire * 0.25);
    composite.uniforms.uFisheye.value = activeFisheye;
    composite.uniforms.uGrain.value = params.grain;
    composite.uniforms.uScan.value = params.scan;
    composite.uniforms.uBloomWide.value =
      params.bloom * (mode ? 1.25 : 1) * (1 + scrollBoost * 0.25 + section7Style * 0.35 + section9Singularity * 0.4 + section10Unbound * 0.3);
    composite.uniforms.uBloomSharp.value = params.tight + section6Bell * 0.35 + section9Singularity * 0.3 + section10Unbound * 0.4;
    composite.uniforms.uGrayscale.value = section4Gray;
    composite.uniforms.uSection1.value = section1Bell;
    composite.uniforms.uBeat.value = beatPulse;
    composite.uniforms.uSection6.value = section6Bell;
    composite.uniforms.uSection7.value = section7Style;
    composite.uniforms.uAscii.value = section8Ascii;
    composite.uniforms.uSection9.value = section9Singularity;
    composite.uniforms.uSection10.value = section10Unbound;
    composite.uniforms.uSection11.value = section11Fire;
    composite.uniforms.uSmoke.value = section2Bell;

    /* ── 1. scene -> HDR target ───────────────────────────────── */
    gl.setRenderTarget(fx.rtScene);
    gl.clear();
    gl.render(scene, camera);

    /* ── 2. afterimage feedback ping-pong ────────────────────── */
    fx.trailFlip = !fx.trailFlip;
    const prevTrail = fx.trailFlip ? fx.rtTrailA : fx.rtTrailB;
    const nextTrail = fx.trailFlip ? fx.rtTrailB : fx.rtTrailA;
    quad.material = trail;
    trail.uniforms.tCurrent.value = fx.rtScene.texture;
    trail.uniforms.tPrevious.value = prevTrail.texture;
    gl.setRenderTarget(nextTrail);
    gl.clear();
    gl.render(quadScene, quadCamera);
    const sceneTexture = nextTrail.texture;

    /* ── 3. two bright-passes ─────────────────────────────────── */
    quad.material = threshold;
    threshold.uniforms.tDiffuse.value = sceneTexture;
    threshold.uniforms.uThreshold.value = 0.25;
    threshold.uniforms.uKnee.value = 0.15;
    gl.setRenderTarget(fx.rtThreshWide);
    gl.clear();
    gl.render(quadScene, quadCamera);

    threshold.uniforms.tDiffuse.value = sceneTexture;
    threshold.uniforms.uThreshold.value = 0.8;
    threshold.uniforms.uKnee.value = 0.1;
    gl.setRenderTarget(fx.rtThreshSharp);
    gl.clear();
    gl.render(quadScene, quadCamera);

    /* ── 4. blur: wide + sharp bloom ─────────────────────────── */
    const runBlur = (
      source: Texture,
      ping: WebGLRenderTarget,
      pong: WebGLRenderTarget,
      radius: number,
      iterations: number,
    ) => {
      blur.uniforms.uRadius.value = radius;
      let input = source;
      for (let i = 0; i < iterations; i++) {
        blur.uniforms.uDirection.value.set(1, 0);
        blur.uniforms.tDiffuse.value = input;
        gl.setRenderTarget(pong);
        gl.clear();
        gl.render(quadScene, quadCamera);

        blur.uniforms.uDirection.value.set(0, 1);
        blur.uniforms.tDiffuse.value = pong.texture;
        gl.setRenderTarget(ping);
        gl.clear();
        gl.render(quadScene, quadCamera);
        input = ping.texture;
      }
      return ping.texture;
    };

    quad.material = blur;
    const wideBloom = runBlur(
      fx.rtThreshWide.texture,
      fx.rtWideA,
      fx.rtWideB,
      params.radius * 2.2,
      6,
    );
    const sharpBloom = runBlur(
      fx.rtThreshSharp.texture,
      fx.rtSharpA,
      fx.rtSharpB,
      1.4,
      2,
    );

    /* ── 5. final glitch / chroma / film composite ───────────── */
    quad.material = composite;
    composite.uniforms.tScene.value = sceneTexture;
    composite.uniforms.tBloomWide.value = wideBloom;
    composite.uniforms.tBloomSharp.value = sharpBloom;
    gl.setRenderTarget(null);
    gl.clear();
    gl.render(quadScene, quadCamera);
  }, 1);

  return null;
}
