'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  CanvasTexture,
  CatmullRomCurve3,
  DoubleSide,
  MathUtils,
  Mesh,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
} from 'three';

type PhotoSlot = {
  id: string;
  variant: number;
  /** Normalized position along the 5-section curve (0..1) */
  t: number;
  /** Horizontal offset from the curve */
  offsetX: number;
  /** Depth offset */
  offsetZ: number;
  /** Base tilt Y (radians) */
  rotY: number;
  /** Parallax multiplier */
  parallax: number;
  /** Starting vertical offset (Section 1 starts lower and rises on scroll) */
  initialDropY: number;
  title: string;
  subtitle: string;
  accent: string;
  accent2: string;
};

const PHOTO_SLOTS: PhotoSlot[] = [
  {
    id: 'sec1-hero',
    variant: 0,
    t: 0.04,
    offsetX: 1.55,
    offsetZ: -0.55,
    rotY: -0.26,
    parallax: 1.45,
    initialDropY: -1.35, // starts from below in Section 1, glides up with parallax on scroll
    title: 'SPECIMEN // 01',
    subtitle: 'HOLOGRAM RIPPLE',
    accent: '#00f0ff',
    accent2: '#0044ff',
  },
  {
    id: 'sec2-lens',
    variant: 1,
    t: 0.15,
    offsetX: -1.65,
    offsetZ: -0.65,
    rotY: 0.28,
    parallax: 1.25,
    initialDropY: -0.4,
    title: 'HARMONIC // 02',
    subtitle: 'LIQUID SWIRL',
    accent: '#38bdf8',
    accent2: '#7c3aed',
  },
  {
    id: 'sec3-signal',
    variant: 2,
    t: 0.25,
    offsetX: 1.65,
    offsetZ: -0.6,
    rotY: -0.25,
    parallax: 1.3,
    initialDropY: -0.35,
    title: 'TELEMETRY // 03',
    subtitle: 'GLITCH SLICE',
    accent: '#22d3ee',
    accent2: '#ec4899',
  },
  {
    id: 'sec4-mono',
    variant: 3,
    t: 0.35,
    offsetX: -1.6,
    offsetZ: -0.5,
    rotY: 0.24,
    parallax: 1.35,
    initialDropY: -0.35,
    title: 'DISPERSION // 04',
    subtitle: 'NOIR LIGHT LEAK',
    accent: '#e2e8f0',
    accent2: '#64748b',
  },
  {
    id: 'sec5-prism',
    variant: 4,
    t: 0.45,
    offsetX: 1.5,
    offsetZ: -0.55,
    rotY: -0.22,
    parallax: 1.2,
    initialDropY: -0.3,
    title: 'CONVERGE // 05',
    subtitle: 'PRISM SHIMMER',
    accent: '#00ffd5',
    accent2: '#3b82f6',
  },
  {
    id: 'sec6-echo',
    variant: 5,
    t: 0.54,
    offsetX: -1.68,
    offsetZ: -0.45,
    rotY: 0.34,
    parallax: 1.35,
    initialDropY: -0.3,
    title: 'PRISM // 06',
    subtitle: 'CRYSTAL LUT',
    accent: '#fb923c',
    accent2: '#a855f7',
  },
  {
    id: 'sec7-aether',
    variant: 4,
    t: 0.63,
    offsetX: 1.55,
    offsetZ: -0.5,
    rotY: -0.24,
    parallax: 1.25,
    initialDropY: -0.25,
    title: 'OVERDRIVE // 07',
    subtitle: 'THERMAL HALFTONE',
    accent: '#facc15',
    accent2: '#06b6d4',
  },
];

/** Generates a crisp cyber-editorial artwork texture on an offscreen canvas. */
function makeEditorialTexture(slot: PhotoSlot, index: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 680;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 512, 680);
  bg.addColorStop(0, '#040814');
  bg.addColorStop(0.55, '#071226');
  bg.addColorStop(1, '#02040a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 680);

  const aura = ctx.createRadialGradient(256, 310, 20, 256, 310, 260);
  aura.addColorStop(0, slot.accent + 'cc');
  aura.addColorStop(0.45, slot.accent2 + '55');
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, 512, 680);

  ctx.save();
  ctx.translate(256, 310);
  for (let r = 0; r < 6; r++) {
    ctx.beginPath();
    ctx.strokeStyle = r % 2 === 0 ? slot.accent + '99' : '#ffffff44';
    ctx.lineWidth = r === 0 ? 2.5 : 1;
    ctx.ellipse(
      Math.sin(index + r) * 18,
      Math.cos(index + r) * 14,
      70 + r * 28,
      115 + r * 24,
      index * 0.4 + r * 0.25,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(140, 230, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let y = 40; y < 680; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  for (let x = 40; x < 512; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 680);
    ctx.stroke();
  }

  ctx.strokeStyle = slot.accent + '88';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 476, 644);

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(slot.title, 38, 66);

  ctx.fillStyle = slot.accent;
  ctx.font = '16px monospace';
  ctx.fillText(slot.subtitle, 38, 96);

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '13px monospace';
  ctx.fillText(`PATH_NODE: ${(slot.t * 100).toFixed(0)}%`, 38, 632);
  ctx.fillText(`FX_VARIANT // 0${slot.variant + 1}`, 300, 632);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const VERT_PHOTO = /* glsl */ `
  uniform float uTime;
  uniform float uScrollVel;
  uniform float uUnfold;   // 0.0 = wrapped/folded ("terbungkus"), 1.0 = open & flying
  uniform float uVariant;
  varying vec2 vUv;
  varying float vCurl;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float wrap = 1.0 - clamp(uUnfold, 0.0, 1.0);
    float cx = uv.x - 0.5;
    float cy = uv.y - 0.5;

    if (uVariant < 0.5) {
      // ── Variant 0 (Sec 1): Tightly rolled vertical scroll -> unrolls & flies ──
      float turns = wrap * 9.5;
      float r = mix(2.5, 0.16, wrap);
      float angle = cx * (1.55 / max(0.08, r)) * wrap + turns * 0.15;
      vec3 rolled = vec3(
        sin(angle) * r,
        pos.y + sin(cx * 3.14159) * 0.12 * wrap,
        (cos(angle) - 1.0) * r
      );
      pos = mix(pos, rolled, smoothstep(0.0, 0.85, wrap));
      // Flying wing-like arch when open
      pos.z += (1.0 - wrap) * (cos(cx * 3.14159) * 0.18 + sin(cy * 4.0 + uTime * 2.6) * (0.04 + uScrollVel * 0.08));

    } else if (uVariant < 1.5) {
      // ── Variant 1 (Sec 2): Origami / Butterfly Wing-Fold -> flaps open ──
      float foldAngle = wrap * 1.48 + sin(uTime * 2.8) * 0.12 * (1.0 - wrap * 0.5);
      float side = sign(cx + 0.0001);
      float distX = abs(pos.x);
      pos.x = side * distX * cos(foldAngle);
      pos.z += distX * sin(foldAngle);
      // Aerodynamic wave
      pos.z += sin(uv.x * 6.0 - uTime * 3.2) * (0.04 + uScrollVel * 0.08);

    } else if (uVariant < 2.5) {
      // ── Variant 2 (Sec 3): Twisted 3D Helix Ribbon -> untwists ──
      float twist = cy * (wrap * 5.2 + sin(uTime * 2.2) * 0.35);
      float nx = pos.x * cos(twist) - pos.z * sin(twist);
      float nz = pos.x * sin(twist) + pos.z * cos(twist);
      pos.x = nx;
      pos.z = nz + sin((cx - cy) * 8.0 + uTime * 4.5) * (0.04 + uScrollVel * 0.09);
      pos.y *= mix(1.0, 0.72, wrap);

    } else if (uVariant < 3.5) {
      // ── Variant 3 (Sec 4): Horizontal Envelope / Scroll Curl -> unfolds ──
      float curlAngle = cy * wrap * 6.5;
      float radius = 0.24;
      vec3 curled = vec3(
        pos.x,
        sin(curlAngle) * radius,
        (1.0 - cos(curlAngle)) * radius * 1.5
      );
      pos = mix(pos, curled, wrap);
      pos.z += cos(uv.y * 4.5 + uTime * 2.0) * 0.06 * (1.0 - wrap);

    } else if (uVariant < 4.5) {
      // ── Variant 4 (Sec 5): Compact 3D Sphere/Pod Wrap -> blooms open ──
      float phi = cx * 3.14159 * 1.6;
      float theta = cy * 3.14159 * 0.9;
      float rad = 0.55;
      vec3 spherePos = vec3(
        cos(theta) * sin(phi) * rad,
        sin(theta) * rad,
        (cos(theta) * cos(phi) - 1.0) * rad
      );
      pos = mix(pos, spherePos, wrap);
      pos.z += sin(uv.x * 8.0 + uTime * 3.0) * cos(uv.y * 8.0 - uTime * 2.5) * (0.045 + uScrollVel * 0.08);
    } else {
      // ── Variant 5 (Sec 6): Faceted Crystal Diamond Fold + Spiral Twist ──
      float twist = (cx + cy) * (wrap * 3.6 + 0.35 * sin(uTime * 1.8));
      float nx = pos.x * cos(twist) - pos.z * sin(twist);
      float nz = pos.x * sin(twist) + pos.z * cos(twist);
      pos.x = nx;
      pos.z = nz + abs(abs(cx) - abs(cy)) * (0.32 + wrap * 0.48);
      pos.y += sin(cx * 6.283 + uTime * 2.4) * (0.04 + uScrollVel * 0.06);
    }

    vCurl = wrap;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FRAG_PHOTO = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uScrollVel;
  uniform float uMode;
  uniform float uOpacity;
  uniform float uVariant;
  varying vec2 vUv;
  varying float vCurl;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    vec2 uv = vUv;
    vec3 col = vec3(0.0);

    if (uVariant < 0.5) {
      // ── Variant 0 (Sec 1): Hologram radial ripple + scanning beam ──
      vec2 ctr = uv - 0.5;
      float d = length(ctr);
      float rip = sin(d * 26.0 - uTime * 4.2) * (0.006 + uScrollVel * 0.015);
      vec2 rUv = uv + normalize(ctr + 0.0001) * rip;
      float split = 0.004 + uScrollVel * 0.014;
      col = vec3(
        texture2D(uMap, rUv + vec2(split, 0.0)).r,
        texture2D(uMap, rUv).g,
        texture2D(uMap, rUv - vec2(split, 0.0)).b
      );
      float beam = exp(-abs(fract(uTime * 0.35) - uv.y) * 24.0);
      col += vec3(0.15, 0.85, 1.0) * beam * 0.45;

    } else if (uVariant < 1.5) {
      // ── Variant 1 (Sec 2): Liquid domain-warp swirl + chroma pulse ─
      vec2 wUv = uv;
      wUv.x += sin(uv.y * 12.0 + uTime * 3.0) * (0.012 + uScrollVel * 0.02);
      wUv.y += cos(uv.x * 10.0 - uTime * 2.4) * (0.010 + uScrollVel * 0.018);
      float split = 0.008 + 0.005 * sin(uTime * 4.0) + uScrollVel * 0.02;
      col = vec3(
        texture2D(uMap, wUv + vec2(split, 0.0)).r,
        texture2D(uMap, wUv).g,
        texture2D(uMap, wUv - vec2(split, 0.0)).b
      );

    } else if (uVariant < 2.5) {
      // ── Variant 2 (Sec 3): Animated cyber glitch slices + RGB tear ─
      float tk = floor(uTime * 14.0);
      float band = floor(uv.y * 22.0 + tk * 3.7);
      float trig = step(0.72, hash(vec2(band, tk)));
      float shift = trig * (hash(vec2(tk, band)) - 0.5) * (0.08 + uScrollVel * 0.14);
      vec2 gUv = vec2(uv.x + shift, uv.y);
      float split = 0.010 + abs(shift) * 0.6;
      col = vec3(
        texture2D(uMap, gUv + vec2(split, 0.0)).r,
        texture2D(uMap, gUv).g,
        texture2D(uMap, gUv - vec2(split, 0.0)).b
      );
      col += trig * vec3(0.12, 0.0, 0.18);

    } else if (uVariant < 3.5) {
      // ── Variant 3 (Sec 4): Noir monochrome + animated diagonal light leak ─
      vec3 raw = texture2D(uMap, uv).rgb;
      float lum = dot(raw, vec3(0.2126, 0.7152, 0.0722));
      float contrast = smoothstep(0.05, 0.92, lum);
      float leakPos = fract(uTime * 0.25);
      float leak = exp(-abs((uv.x + uv.y) * 0.5 - leakPos) * 14.0);
      float grain = (hash(uv * 300.0 + floor(uTime * 24.0)) - 0.5) * 0.09;
      col = vec3(contrast) + vec3(0.85, 0.9, 1.0) * leak * 0.35 + grain;

    } else if (uVariant < 4.5) {
      // ── Variant 4 (Sec 5): Pixel shimmer wave + prismatic edge glow ─
      float waveMask = smoothstep(0.2, 0.8, sin(uv.y * 8.0 - uTime * 2.8) * 0.5 + 0.5);
      float grid = mix(220.0, 48.0, waveMask * 0.55);
      vec2 pUv = floor(uv * grid) / grid;
      float split = 0.006 + vCurl * 0.008;
      col = vec3(
        texture2D(uMap, pUv + vec2(split, 0.0)).r,
        texture2D(uMap, pUv).g,
        texture2D(uMap, pUv - vec2(split, 0.0)).b
      );
      vec3 prism = 0.5 + 0.5 * cos(uTime * 2.5 + uv.xyx * 5.0 + vec3(0.0, 2.0, 4.0));
      col += prism * waveMask * 0.14;
    } else {
      // ── Variant 5 (Sec 6): Crystal facet refraction + Amber/Violet LUT ─
      vec2 ctr = uv - 0.5;
      float ang = atan(ctr.y, ctr.x);
      float facet = floor(ang * 3.0 / 3.14159 + 3.0);
      vec2 refractOff = vec2(cos(facet * 1.047 + uTime * 0.9), sin(facet * 1.047 + uTime * 0.9)) * (0.012 + uScrollVel * 0.02);
      vec2 fUv = clamp(uv + refractOff * 0.55, 0.01, 0.99);
      col = vec3(
        texture2D(uMap, fUv + refractOff * 0.45).r,
        texture2D(uMap, fUv).g,
        texture2D(uMap, fUv - refractOff * 0.45).b
      );
      float l6 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.14, 0.04, 0.26);
      vec3 highTint = vec3(1.18, 0.65, 0.28);
      col = mix(shadowTint, col * highTint, smoothstep(0.06, 0.88, l6));
      float glint = exp(-abs(dot(ctr, vec2(0.7, 0.7)) - sin(uTime * 1.6) * 0.25) * 28.0);
      col += vec3(1.0, 0.68, 0.25) * glint * 0.35;
    }

    // Subtle scanline shimmer
    float scan = 0.93 + 0.07 * sin(uv.y * 180.0 + uTime * 9.0);
    col *= scan;

    // Tint shift when pink mode is active
    col = mix(col, col * vec3(1.12, 0.85, 1.15), uMode * 0.35);

    // Soft edge fade
    vec2 edge = smoothstep(0.0, 0.06, vUv) * smoothstep(1.0, 0.94, vUv);
    float alpha = edge.x * edge.y * uOpacity;

    gl_FragColor = vec4(max(col, 0.0), alpha);
  }
`;

export default function PhotoPlanes({
  curve,
  progressRef,
  modeRef,
}: {
  curve: CatmullRomCurve3;
  progressRef: RefObject<number>;
  modeRef: RefObject<number>;
}) {
  const meshRefs = useRef<(Mesh | null)[]>([]);
  const prevProgRef = useRef(0);
  const velRef = useRef(0);

  const items = useMemo(() => {
    return PHOTO_SLOTS.map((slot, idx) => {
      const anchor = curve.getPointAt(slot.t);
      const tex = makeEditorialTexture(slot, idx);
      const mat = new ShaderMaterial({
        uniforms: {
          uMap: { value: tex },
          uTime: { value: 0 },
          uScrollVel: { value: 0 },
          uUnfold: { value: 0 },
          uMode: { value: 0 },
          uOpacity: { value: 0.9 },
          uVariant: { value: slot.variant },
        },
        vertexShader: VERT_PHOTO,
        fragmentShader: FRAG_PHOTO,
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
      });
      return { slot, anchor, tex, mat };
    });
  }, [curve]);

  const planeGeo = useMemo(() => new PlaneGeometry(1.55, 2.05, 48, 48), []);

  useEffect(() => {
    return () => {
      planeGeo.dispose();
      items.forEach((item) => {
        item.tex.dispose();
        item.mat.dispose();
      });
    };
  }, [planeGeo, items]);

  useFrame((state, delta) => {
    const dt = Math.max(0.001, Math.min(delta, 0.05));
    const time = state.clock.elapsedTime;
    const progress = MathUtils.clamp(progressRef.current ?? 0, 0, 1);

    const rawVel = Math.abs(progress - prevProgRef.current) / dt;
    prevProgRef.current = progress;
    velRef.current = MathUtils.lerp(
      velRef.current,
      Math.min(1, rawVel * 2.2),
      Math.min(1, dt * 8),
    );

    items.forEach((item, idx) => {
      const mesh = meshRefs.current[idx];
      if (!mesh) return;

      const { slot, anchor, mat } = item;
      const deltaT = progress - slot.t;

      // Parallax vertical motion: starts below in Section 1 and glides up as you scroll
      const parallaxY =
        deltaT * (slot.parallax - 1) * 6.5 +
        slot.initialDropY * (1 - MathUtils.smoothstep(progress, 0, 0.25));
      const floatY = Math.sin(time * (1.1 + idx * 0.2) + idx * 1.4) * 0.11;
      const floatX = Math.cos(time * (0.8 + idx * 0.15) + idx) * 0.07;

      const aspect = state.size.width / Math.max(1, state.size.height);
      const mobileXScale = MathUtils.clamp(aspect * 1.15, 0.42, 1);
      const mobileSizeScale = MathUtils.clamp(aspect * 1.35, 0.65, 1);

      mesh.position.set(
        anchor.x + slot.offsetX * mobileXScale + floatX,
        anchor.y +
          (idx === 0 ? parallaxY : deltaT * slot.parallax * 2.2 + slot.initialDropY * 0.4) +
          floatY,
        anchor.z + slot.offsetZ + Math.sin(time * 0.9 + idx) * 0.08,
      );

      // Unique continuous 3D motion per card + pointer parallax
      const swayY = Math.sin(time * (0.9 + idx * 0.25) + idx) * 0.12;
      const swayX = Math.cos(time * (0.75 + idx * 0.2) + idx) * 0.08;
      const swayZ = Math.sin(time * 0.65 + idx * 2.1) * 0.05;

      mesh.rotation.y = slot.rotY + state.pointer.x * 0.09 + swayY;
      mesh.rotation.x = -state.pointer.y * 0.07 + swayX;
      mesh.rotation.z = swayZ;

      const pulseScale = (1 + Math.sin(time * 1.4 + idx) * 0.025) * mobileSizeScale;
      mesh.scale.setScalar(pulseScale);

      // Unfold from wrapped/folded ("terbungkus") to open & flying when near active scroll section
      const unfold = 1 - MathUtils.smoothstep(Math.abs(deltaT), 0.06, 0.26);

      // Fade opacity smoothly when far from active scroll region and hide completely before Section 8/9+
      const distFade = 1 - MathUtils.smoothstep(Math.abs(deltaT), 0.12, 0.24);
      const lateFade = 1 - MathUtils.smoothstep(progress, 0.68, 0.75);
      const opacity = (0.05 + 0.93 * distFade) * lateFade;

      mesh.visible = opacity > 0.015;
      if (!mesh.visible) return;

      mat.uniforms.uTime.value = time;
      mat.uniforms.uScrollVel.value = velRef.current;
      mat.uniforms.uUnfold.value = unfold;
      mat.uniforms.uMode.value = modeRef.current ?? 0;
      mat.uniforms.uOpacity.value = opacity;
    });
  });

  return (
    <group>
      {items.map((item, idx) => (
        <mesh
          key={item.slot.id}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          geometry={planeGeo}
          material={item.mat}
        />
      ))}
    </group>
  );
}
