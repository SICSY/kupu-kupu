'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  AdditiveBlending,
  BackSide,
  CapsuleGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
} from 'three';

const VERT_BASIC = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Cel-shaded 3-band toon shader with dorsal yellow bio-stripes for the Caterpillar rig.
 */
const FRAG_CATERPILLAR_CEL = /* glsl */ `
  uniform float uTime;
  uniform float uSegIdx;
  varying vec2 vUv;
  varying vec3 vNormal;

  void main() {
    vec3 lightDir = normalize(vec3(0.45, 0.85, 0.6));
    float ndl = dot(normalize(vNormal), lightDir);
    float cel = ndl > 0.45 ? 1.0 : (ndl > -0.1 ? 0.62 : 0.25);

    vec3 deepGreen = vec3(0.08, 0.18, 0.04);
    vec3 acidLime = vec3(0.62, 0.96, 0.18);
    vec3 neonYellow = vec3(0.99, 0.90, 0.22);

    // Dorsal glowing stripe + segmented ring accent
    float stripe = smoothstep(0.42, 0.56, abs(vUv.y - 0.5) * 2.0);
    float ringBand = smoothstep(0.75, 0.92, sin(vUv.x * 12.56 + uSegIdx * 0.6));
    vec3 base = mix(acidLime, neonYellow, ringBand * 0.65 + (1.0 - stripe) * 0.35);

    // Crisp rim highlight
    float rim = pow(1.0 - max(0.0, normalize(vNormal).z), 2.5);
    vec3 col = mix(deepGreen, base, cel) + neonYellow * rim * 0.55;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * NFS Unbound-style 12fps stepped-frame comic lightning shader.
 */
const FRAG_UNBOUND_LIGHTNING = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float bolt(vec2 uv, float seed, float freq) {
    float y = uv.y * freq;
    float i = floor(y);
    float f = fract(y);
    float x0 = hash(vec2(i, seed)) - 0.5;
    float x1 = hash(vec2(i + 1.0, seed)) - 0.5;
    float x = mix(x0, x1, f) * 0.26;
    return smoothstep(0.038, 0.006, abs(uv.x - 0.5 - x));
  }

  void main() {
    float fps12 = floor(uTime * 12.0);
    vec2 p = vUv - 0.5;
    float r = length(p);

    float b1 = bolt(vUv, fps12 + 1.0, 9.0);
    float b2 = bolt(vec2(vUv.y, vUv.x), fps12 + 7.3, 11.0);
    float b3 = bolt(vUv + vec2(0.18, 0.0), fps12 + 13.7, 7.0);

    float sparks = max(max(b1, b2), b3);
    float env = smoothstep(0.95, 0.25, r * 1.9);

    vec3 yellow = vec3(1.0, 0.92, 0.18);
    vec3 lime = vec3(0.64, 0.98, 0.22);
    vec3 col = mix(lime, yellow, hash(vec2(fps12, 3.1)));

    float alpha = sparks * env * uIntensity;
    gl_FragColor = vec4(col * 1.45, clamp(alpha, 0.0, 0.95));
  }
`;

/**
 * NFS Unbound-style animated "GIF-like" cel-shaded graffiti smoke, speed spikes & X-decals.
 */
const FRAG_UNBOUND_GRAFFITI = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    // 12fps stepped comic animation
    float t12 = floor(uTime * 12.0) / 12.0;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);

    // Cel-shaded billowing graffiti smoke
    float n = vnoise(p * 3.2 + vec2(t12 * 1.8, -t12 * 1.2));
    float n2 = vnoise(p * 5.8 - vec2(t12 * 2.4, t12 * 1.5));
    float cloud = n * 0.65 + n2 * 0.35;
    float smokeFill = step(0.46, cloud + (1.0 - r) * 0.38);
    float smokeOutline = step(0.42, cloud + (1.0 - r) * 0.38) - smokeFill;

    // Jagged radial speed spikes
    float spikes = step(0.76, sin(ang * 10.0 + t12 * 6.0) * 0.5 + 0.5) * smoothstep(0.85, 0.35, r);

    // Spinning street X-crosshair decal in corner
    vec2 dp = p - vec2(0.55, 0.45);
    float ca = cos(t12 * 3.0), sa = sin(t12 * 3.0);
    dp = mat2(ca, -sa, sa, ca) * dp;
    float xDecal = (smoothstep(0.025, 0.01, abs(dp.x - dp.y)) + smoothstep(0.025, 0.01, abs(dp.x + dp.y)))
                   * step(length(dp), 0.16);

    vec3 ink = vec3(0.03, 0.03, 0.05);
    vec3 yellow = vec3(0.99, 0.90, 0.18);
    vec3 lime = vec3(0.64, 0.98, 0.22);

    vec3 col = mix(lime, yellow, step(0.55, n2));
    col = mix(col, ink, smokeOutline);
    col = mix(col, yellow * 1.3, spikes + xDecal);

    float outerMask = 1.0 - smoothstep(0.55, 0.96, r);
    float alpha = clamp(smokeFill + smokeOutline + spikes + xDecal, 0.0, 1.0) * outerMask * uIntensity;
    gl_FragColor = vec4(col, alpha * 0.88);
  }
`;

/**
 * Stylized urban halftone + perspective crosswalk ground plane.
 */
const FRAG_UNBOUND_GROUND = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv - 0.5;
    float r = length(p);

    // Moving street crosswalk / speed stripes
    float scrollY = fract(vUv.y * 8.0 + uTime * 1.4);
    float stripe = step(0.55, scrollY) * step(abs(p.x), 0.32);

    // Halftone dot grid
    vec2 cell = fract(vUv * 26.0) - 0.5;
    float dots = smoothstep(0.32, 0.18, length(cell));

    vec3 col = mix(vec3(0.05, 0.06, 0.09), vec3(0.64, 0.96, 0.20), dots * 0.35 + stripe * 0.45);
    float fade = 1.0 - smoothstep(0.22, 0.48, r);
    gl_FragColor = vec4(col, fade * 0.78 * uIntensity);
  }
`;

const SEGMENT_COUNT = 11;

export default function Section10Effects({
  curve,
  progressRef,
}: {
  curve: CatmullRomCurve3;
  progressRef: RefObject<number>;
}) {
  const groupRef = useRef<Group>(null);
  const segRefs = useRef<(Group | null)[]>([]);
  const headRef = useRef<Group>(null);
  const antLRef = useRef<Mesh>(null);
  const antRRef = useRef<Mesh>(null);
  const lightRef = useRef<PointLight>(null);

  const anchor = useMemo(() => curve.getPointAt(1), [curve]);

  const segGeo = useMemo(() => new SphereGeometry(0.18, 18, 14), []);
  const legGeo = useMemo(() => new CapsuleGeometry(0.032, 0.07, 4, 8), []);
  const eyeGeo = useMemo(() => new SphereGeometry(0.045, 12, 12), []);
  const antGeo = useMemo(() => new CylinderGeometry(0.012, 0.02, 0.24, 8), []);
  const fxPlaneGeo = useMemo(() => new PlaneGeometry(4.4, 3.2, 1, 1), []);
  const groundGeo = useMemo(() => new PlaneGeometry(6.5, 6.5, 1, 1), []);

  const segMats = useMemo(
    () =>
      Array.from({ length: SEGMENT_COUNT }, (_, idx) =>
        new ShaderMaterial({
          vertexShader: VERT_BASIC,
          fragmentShader: FRAG_CATERPILLAR_CEL,
          uniforms: {
            uTime: { value: 0 },
            uSegIdx: { value: idx },
          },
          toneMapped: false,
        }),
      ),
    [],
  );

  const inkMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#050508',
        side: BackSide,
      }),
    [],
  );

  const eyeMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#fde047',
        toneMapped: false,
      }),
    [],
  );

  const legMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#1a2e05',
      }),
    [],
  );

  const lightningMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_BASIC,
        fragmentShader: FRAG_UNBOUND_LIGHTNING,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
        },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  const graffitiMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_BASIC,
        fragmentShader: FRAG_UNBOUND_GRAFFITI,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  const groundMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_BASIC,
        fragmentShader: FRAG_UNBOUND_GROUND,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      segGeo.dispose();
      legGeo.dispose();
      eyeGeo.dispose();
      antGeo.dispose();
      fxPlaneGeo.dispose();
      groundGeo.dispose();
      segMats.forEach((m) => m.dispose());
      inkMat.dispose();
      eyeMat.dispose();
      legMat.dispose();
      lightningMat.dispose();
      graffitiMat.dispose();
      groundMat.dispose();
    };
  }, [
    segGeo,
    legGeo,
    eyeGeo,
    antGeo,
    fxPlaneGeo,
    groundGeo,
    segMats,
    inkMat,
    eyeMat,
    legMat,
    lightningMat,
    graffitiMat,
    groundMat,
  ]);

  useFrame((state) => {
    const t = MathUtils.clamp(progressRef.current ?? 0, 0, 1);
    const time = state.clock.elapsedTime;
    const sec10 =
      MathUtils.smoothstep(t, 0.85, 0.89) *
      (1 - MathUtils.smoothstep(t, 0.915, 0.945));

    if (groupRef.current) {
      groupRef.current.visible = sec10 > 0.01;
      if (sec10 <= 0.01) return;
      const aspect = state.size.width / Math.max(1, state.size.height);
      const mobileScale = MathUtils.clamp(aspect * 1.15, 0.62, 1.05);
      groupRef.current.scale.setScalar(sec10 * mobileScale);
    }

    if (lightRef.current) {
      lightRef.current.intensity = sec10 * 28;
    }

    lightningMat.uniforms.uTime.value = time;
    lightningMat.uniforms.uIntensity.value = sec10;
    graffitiMat.uniforms.uTime.value = time;
    graffitiMat.uniforms.uIntensity.value = sec10;
    groundMat.uniforms.uTime.value = time;
    groundMat.uniforms.uIntensity.value = sec10;

    // Animate 11 articulated caterpillar segments with peristaltic crawl wave
    segRefs.current.forEach((seg, idx) => {
      if (!seg) return;
      const mat = segMats[idx];
      if (mat) mat.uniforms.uTime.value = time;

      const phase = time * 5.2 - idx * 0.62;
      const arch = Math.max(0, Math.sin(phase)) * 0.24;
      const slither = Math.sin(time * 2.6 - idx * 0.45) * 0.22;
      const taper = 1 - Math.abs(idx - 4.5) * 0.055;

      seg.position.set(
        (4.5 - idx) * 0.23,
        -0.12 + arch,
        slither,
      );
      seg.scale.set(
        taper * (1 + Math.cos(phase) * 0.08),
        taper * 0.95,
        taper * 1.08,
      );
    });

    if (headRef.current) {
      const headPhase = time * 5.2;
      headRef.current.position.set(
        1.25,
        0.02 + Math.max(0, Math.sin(headPhase)) * 0.22,
        Math.sin(time * 2.6) * 0.22,
      );
      headRef.current.rotation.z = Math.sin(time * 3.4) * 0.14;
      headRef.current.rotation.y = Math.cos(time * 2.1) * 0.18;
    }

    if (antLRef.current && antRRef.current) {
      antLRef.current.rotation.z = -0.35 + Math.sin(time * 9.0) * 0.18;
      antRRef.current.rotation.z = 0.35 + Math.cos(time * 9.0) * 0.18;
    }
  });

  return (
    <group ref={groupRef} position={[anchor.x, anchor.y, anchor.z]} visible={false}>
      <pointLight ref={lightRef} color="#a3e635" intensity={0} distance={14} decay={2} />

      {/* Stylized urban halftone crosswalk stage */}
      <mesh
        geometry={groundGeo}
        material={groundMat}
        position={[0, -0.52, 0]}
        rotation={[-Math.PI / 2 + 0.18, 0, 0]}
      />

      {/* Animated 12fps "GIF-like" Unbound graffiti smoke & hazard shapes */}
      <mesh geometry={fxPlaneGeo} material={graffitiMat} position={[0, 0.15, -0.55]} />
      <mesh geometry={fxPlaneGeo} material={lightningMat} position={[0, 0.22, 0.35]} />

      {/* 3D Caterpillar (Ulat) Articulated Rig */}
      <group rotation={[0.12, -0.35, 0]}>
        {Array.from({ length: SEGMENT_COUNT }).map((_, idx) => (
          <group
            key={`cat-seg-${idx}`}
            ref={(el) => {
              segRefs.current[idx] = el;
            }}
          >
            <mesh geometry={segGeo} material={segMats[idx]} />
            {/* Ink-black comic outline shell */}
            <mesh geometry={segGeo} material={inkMat} scale={1.12} />
            {/* Stubby prolegs on alternating segments */}
            {idx % 2 === 1 && (
              <>
                <mesh geometry={legGeo} material={legMat} position={[0, -0.17, 0.08]} />
                <mesh geometry={legGeo} material={legMat} position={[0, -0.17, -0.08]} />
              </>
            )}
          </group>
        ))}

        {/* Fierce/cute Caterpillar Head + glowing eyes + twitching antennae */}
        <group ref={headRef}>
          <mesh geometry={segGeo} material={segMats[0]} scale={1.18} />
          <mesh geometry={segGeo} material={inkMat} scale={1.30} />
          <mesh geometry={eyeGeo} material={eyeMat} position={[0.16, 0.06, 0.1]} />
          <mesh geometry={eyeGeo} material={eyeMat} position={[0.16, 0.06, -0.1]} />
          <mesh
            ref={antLRef}
            geometry={antGeo}
            material={eyeMat}
            position={[0.08, 0.26, 0.08]}
          />
          <mesh
            ref={antRRef}
            geometry={antGeo}
            material={eyeMat}
            position={[0.08, 0.26, -0.08]}
          />
        </group>
      </group>
    </group>
  );
}
