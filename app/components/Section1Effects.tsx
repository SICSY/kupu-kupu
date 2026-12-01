'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  MathUtils,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
} from 'three';

const VERT_PETAL = /* glsl */ `
  uniform float uTime;
  uniform float uWind;
  uniform float uPhase;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec3 pos = position;

    // uv.y goes 0 (base) -> 1 (tip), uv.x goes 0..1 across width
    float len = clamp(uv.y, 0.0, 1.0);
    float edge = abs(uv.x - 0.5) * 2.0;

    // Organic wind-gust flutter & breathing cup motion
    float breathe = sin(uTime * 2.2 + uPhase) * 0.06 + uWind * 0.11;
    pos.z += pow(len, 1.6) * breathe * 1.4;
    pos.y += pow(len, 1.4) * breathe * 0.35;

    // Delicate silk ruffle along petal edges
    float ruffle = sin(len * 10.0 - uTime * 3.4 + uPhase + edge * 3.0) * 0.028 * edge * len;
    pos.z += ruffle;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FRAG_PETAL = /* glsl */ `
  uniform float uTime;
  uniform float uWind;
  uniform float uPhase;
  uniform float uOpacity;
  uniform vec3 uColorBase;
  uniform vec3 uColorTip;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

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
    float len = clamp(vUv.y, 0.0, 1.0);
    float cx = (vUv.x - 0.5) * 2.0;

    // Procedural botanical veins fanning from base to tip
    float n = vnoise(vec2(cx * 5.0, len * 6.0 - uTime * 0.35 + uPhase));
    float veinCoord = cx * (6.0 + len * 4.0) + n * 0.7;
    float veins = pow(0.5 + 0.5 * cos(veinCoord * 3.14159), 6.0) * (1.0 - len * 0.45);
    float centerRib = exp(-abs(cx) * 14.0) * (1.0 - len * 0.35);

    // Dynamic iridescent color shift + subsurface translucency
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);
    vec3 irid = 0.5 + 0.5 * cos(len * 3.5 - uTime * 1.4 + uPhase + vec3(0.0, 1.8, 3.6));

    vec3 col = mix(uColorBase * 0.45, uColorTip, smoothstep(0.08, 0.85, len));
    col = mix(col, irid, 0.28 + fresnel * 0.35);
    col += (veins * 0.24 + centerRib * 0.35) * mix(uColorTip, vec3(1.0), 0.45);
    col += uColorTip * fresnel * (0.45 + uWind * 0.55);

    // Silky translucent edge fade
    float edgeAlpha = smoothstep(1.0, 0.72, abs(cx)) * smoothstep(0.0, 0.08, len) * smoothstep(1.0, 0.90, len);
    float alpha = clamp((0.68 + veins * 0.25 + fresnel * 0.2) * edgeAlpha * uOpacity, 0.0, 0.95);

    gl_FragColor = vec4(col, alpha);
  }
`;

interface FlowerSlot {
  x: number;
  y: number;
  z: number;
  scale: number;
  parallax: number;
  rotZ: number;
  phase: number;
  baseColor: string;
  tipColor: string;
  coreColor: string;
}

const FLOWER_SLOTS: FlowerSlot[] = [
  { x: -2.15, y: 0.95, z: -1.65, scale: 0.94, parallax: 0.75, rotZ: 0.25, phase: 0.0, baseColor: '#1e1b4b', tipColor: '#22d3ee', coreColor: '#a5f3fc' },
  { x: 2.25, y: 1.1, z: -2.1, scale: 1.06, parallax: 0.55, rotZ: -0.32, phase: 1.1, baseColor: '#312e81', tipColor: '#38bdf8', coreColor: '#fde047' },
  { x: -1.85, y: -1.15, z: -0.85, scale: 0.80, parallax: 1.25, rotZ: 0.18, phase: 2.3, baseColor: '#4c1d95', tipColor: '#818cf8', coreColor: '#38bdf8' },
  { x: 1.95, y: -0.95, z: -0.65, scale: 0.86, parallax: 1.35, rotZ: -0.22, phase: 3.5, baseColor: '#164e63', tipColor: '#06b6d4', coreColor: '#f0abfc' },
  { x: -2.65, y: -0.15, z: 0.55, scale: 0.68, parallax: 1.85, rotZ: 0.42, phase: 4.4, baseColor: '#0f172a', tipColor: '#67e8f9', coreColor: '#ffffff' },
  { x: 2.55, y: 0.15, z: 0.45, scale: 0.70, parallax: 1.75, rotZ: -0.38, phase: 5.2, baseColor: '#3b0764', tipColor: '#c084fc', coreColor: '#22d3ee' },
  { x: 0.25, y: -1.55, z: -1.9, scale: 1.14, parallax: 0.65, rotZ: 0.08, phase: 1.8, baseColor: '#0c4a6e', tipColor: '#38bdf8', coreColor: '#67e8f9' },
];

const OUTER_PETALS = 7;
const INNER_PETALS = 5;

/** Builds a high-res curved botanical petal geometry with normalized 0..1 UVs. */
function buildRealisticPetalGeometry(): BufferGeometry {
  const segW = 10;
  const segH = 16;
  const geo = new PlaneGeometry(0.42, 0.88, segW, segH);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i); // 0..1 width
    const v = uv.getY(i); // 0..1 length (bottom to top)
    const cx = (u - 0.5) * 2.0; // -1..1

    // Organic teardrop silhouette: narrow base, wide belly at v=0.55, pointed tip
    const widthProfile = Math.sin(Math.pow(v, 0.75) * Math.PI) * 1.15 + 0.08 * (1 - v);
    const x = cx * 0.24 * widthProfile;
    const y = v * 0.88;

    // Natural cup + graceful outward arch
    const cupZ = (1 - cx * cx) * 0.06 * Math.sin(v * Math.PI);
    const archZ = Math.sin(v * Math.PI) * 0.16 - Math.pow(v, 2.2) * 0.22;

    pos.setXYZ(i, x, y, cupZ + archZ);
  }
  geo.computeVertexNormals();
  return geo;
}

export default function Section1Effects({
  curve,
  progressRef,
}: {
  curve: CatmullRomCurve3;
  progressRef: RefObject<number>;
}) {
  const groupRef = useRef<Group>(null);
  const flowerRefs = useRef<(Group | null)[]>([]);
  const lightRef = useRef<PointLight>(null);

  const anchor = useMemo(() => curve.getPointAt(0.05), [curve]);
  const petalGeo = useMemo(() => buildRealisticPetalGeometry(), []);
  const coreGeo = useMemo(() => new SphereGeometry(0.10, 14, 14), []);
  const stamenGeo = useMemo(() => new CylinderGeometry(0.008, 0.014, 0.18, 6), []);

  const flowerMats = useMemo(
    () =>
      FLOWER_SLOTS.map((slot) => ({
        petal: new ShaderMaterial({
          vertexShader: VERT_PETAL,
          fragmentShader: FRAG_PETAL,
          uniforms: {
            uTime: { value: 0 },
            uWind: { value: 0 },
            uPhase: { value: slot.phase },
            uOpacity: { value: 0 },
            uColorBase: { value: new Color(slot.baseColor) },
            uColorTip: { value: new Color(slot.tipColor) },
          },
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
          toneMapped: false,
        }),
        core: new MeshBasicMaterial({
          color: slot.coreColor,
          transparent: true,
          opacity: 0,
          toneMapped: false,
        }),
      })),
    [],
  );

  useEffect(() => {
    return () => {
      petalGeo.dispose();
      coreGeo.dispose();
      stamenGeo.dispose();
      flowerMats.forEach((m) => {
        m.petal.dispose();
        m.core.dispose();
      });
    };
  }, [petalGeo, coreGeo, stamenGeo, flowerMats]);

  useFrame((state) => {
    const t = MathUtils.clamp(progressRef.current ?? 0, 0, 1);
    const time = state.clock.elapsedTime;
    const sec1 = 1 - MathUtils.smoothstep(t, 0.08, 0.16);

    if (groupRef.current) {
      groupRef.current.visible = sec1 > 0.01;
    }
    if (sec1 <= 0.01) return;
    if (lightRef.current) {
      lightRef.current.intensity = sec1 * 20;
    }

    const aspect = state.size.width / Math.max(1, state.size.height);
    const mobileXScale = MathUtils.clamp(aspect * 1.15, 0.48, 1);
    const windPulse = Math.pow(Math.max(0, Math.sin(time * 5.2)), 3);

    FLOWER_SLOTS.forEach((slot, idx) => {
      const flower = flowerRefs.current[idx];
      const mat = flowerMats[idx];
      if (!flower || !mat) return;

      const px = state.pointer.x * 0.45 * slot.parallax;
      const py = state.pointer.y * 0.35 * slot.parallax;
      const scrollParallaxY = t * 5.5 * slot.parallax;
      const swayX = Math.sin(time * 1.6 + slot.phase) * (0.06 + windPulse * 0.05);
      const swayY = Math.cos(time * 1.3 + slot.phase) * 0.05;

      flower.position.set(
        slot.x * mobileXScale + px + swayX,
        slot.y + py + scrollParallaxY + swayY,
        slot.z,
      );
      flower.rotation.set(
        0.38 + Math.sin(time * 1.4 + slot.phase) * 0.12 + windPulse * 0.08,
        Math.cos(time * 1.1 + slot.phase) * 0.18,
        slot.rotZ + time * 0.12 * (idx % 2 === 0 ? 1 : -1),
      );
      const bloomScale = slot.scale * (0.75 + sec1 * 0.3 + windPulse * 0.06) * mobileXScale;
      flower.scale.setScalar(bloomScale);

      mat.petal.uniforms.uTime.value = time;
      mat.petal.uniforms.uWind.value = windPulse;
      mat.petal.uniforms.uOpacity.value = sec1;
      mat.core.opacity = sec1 * 0.95;
    });
  });

  return (
    <group ref={groupRef} position={[anchor.x, anchor.y, anchor.z]} visible={false}>
      <pointLight ref={lightRef} color="#22d3ee" intensity={0} distance={14} decay={2} />

      {FLOWER_SLOTS.map((_, idx) => (
        <group
          key={`s1-flower-${idx}`}
          ref={(el) => {
            flowerRefs.current[idx] = el;
          }}
        >
          <mesh geometry={coreGeo} material={flowerMats[idx].core} />

          {/* Glowing stamen ring */}
          {Array.from({ length: 6 }).map((__, sIdx) => {
            const sa = (sIdx / 6) * Math.PI * 2;
            return (
              <group key={`stamen-${sIdx}`} rotation={[0, 0, sa]}>
                <mesh
                  geometry={stamenGeo}
                  material={flowerMats[idx].core}
                  position={[0, 0.11, 0.05]}
                  rotation={[0.35, 0, 0]}
                />
              </group>
            );
          })}

          {/* Outer petal ring */}
          {Array.from({ length: OUTER_PETALS }).map((__, pIdx) => {
            const angle = (pIdx / OUTER_PETALS) * Math.PI * 2;
            return (
              <group key={`outer-${pIdx}`} rotation={[0, 0, angle]}>
                <mesh
                  geometry={petalGeo}
                  material={flowerMats[idx].petal}
                  rotation={[0.52, 0, 0]}
                  position={[0, 0.05, 0]}
                />
              </group>
            );
          })}

          {/* Inner petal ring (staggered) */}
          {Array.from({ length: INNER_PETALS }).map((__, pIdx) => {
            const angle = (pIdx / INNER_PETALS) * Math.PI * 2 + 0.35;
            return (
              <group key={`inner-${pIdx}`} rotation={[0, 0, angle]}>
                <mesh
                  geometry={petalGeo}
                  material={flowerMats[idx].petal}
                  rotation={[0.32, 0, 0]}
                  position={[0, 0.03, 0.03]}
                  scale={0.72}
                />
              </group>
            );
          })}
        </group>
      ))}
    </group>
  );
}
