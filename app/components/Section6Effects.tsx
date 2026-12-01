'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  AdditiveBlending,
  CatmullRomCurve3,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  Vector3,
} from 'three';

const VERT_SIMPLE = /* glsl */ `
  uniform float uTime;
  uniform float uWaveAmp;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float r = length(uv - 0.5);
    pos.z += sin(r * 16.0 - uTime * 5.5) * uWaveAmp * smoothstep(0.5, 0.05, r);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

/**
 * Aerodynamic wingbeat wind-gust wave ripple shader:
 * concentric shockwave rings + directional wind-stream arcs radiating from the butterfly.
 */
const FRAG_WIND_RIPPLE = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uFlap;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);

    // Dual-lobe butterfly wing-gust symmetry (stronger left/right wind wake)
    float wingLobe = 0.55 + 0.45 * abs(cos(ang));

    // Expanding concentric wave ripples
    float speed = 3.6 + uFlap * 1.4;
    float ring1 = sin(r * 24.0 - uTime * speed + sin(ang * 2.0) * 0.8);
    float ring2 = sin(r * 13.0 - uTime * (speed * 0.72) + cos(ang * 4.0) * 0.5);
    float ripple = smoothstep(0.35, 0.98, ring1) * 0.65 + smoothstep(0.45, 0.98, ring2) * 0.55;

    // Fine radial air-stream streaks
    float streams = smoothstep(0.55, 0.98, sin(ang * 14.0 + r * 6.0 - uTime * 2.4)) * 0.35;

    // Soft radial envelope (no hard quad edges)
    float innerHole = smoothstep(0.06, 0.22, r);
    float outerFade = 1.0 - smoothstep(0.35, 0.96, r);
    float mask = innerHole * outerFade * wingLobe;

    vec3 amber = vec3(1.0, 0.52, 0.16);
    vec3 violet = vec3(0.68, 0.32, 0.98);
    vec3 cyan = vec3(0.25, 0.88, 1.0);

    vec3 col = mix(violet, amber, smoothstep(0.2, 0.85, r));
    col = mix(col, cyan, streams * 0.5);

    float alpha = (ripple * 0.65 + streams * 0.35) * mask * uIntensity;
    gl_FragColor = vec4(col * (1.2 + ripple * 0.6), clamp(alpha, 0.0, 0.85));
  }
`;

/**
 * Staggered in-out transition plane shader:
 * diagonal prism iris-wipe, glowing geometric border, and warm amber/violet shimmer.
 */
const FRAG_TRANSITION_PLANE = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uReveal;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv - 0.5;
    float d = max(abs(p.x), abs(p.y));

    // Animated diagonal iris-wipe reveal (0 -> 1 -> 0)
    float diag = (vUv.x * 0.65 + vUv.y * 0.35);
    float wipe = smoothstep(diag - 0.18, diag + 0.18, uReveal * 1.28);

    // Inner prism wave pattern
    float wave = 0.5 + 0.5 * sin(p.x * 16.0 - p.y * 12.0 + uTime * 2.6 + uPhase);
    float rings = 0.5 + 0.5 * cos(length(p) * 22.0 - uTime * 3.2 + uPhase);

    // Crisp glowing frame border
    float border = smoothstep(0.455, 0.475, d) * (1.0 - smoothstep(0.482, 0.498, d));
    float innerGrid = smoothstep(0.92, 0.99, sin(vUv.x * 36.0)) * 0.14 +
                      smoothstep(0.92, 0.99, sin(vUv.y * 36.0)) * 0.14;

    vec3 colA = vec3(1.0, 0.48, 0.18);
    vec3 colB = vec3(0.62, 0.28, 0.96);
    vec3 baseCol = mix(colB, colA, wave * 0.65 + rings * 0.35);
    vec3 finalCol = baseCol * (0.28 + innerGrid + rings * 0.25) + vec3(1.0, 0.78, 0.42) * border * 1.6;

    // Soft outer edge fade
    vec2 edge = smoothstep(0.0, 0.04, vUv) * smoothstep(1.0, 0.96, vUv);
    float alpha = (0.22 + border * 0.78 + rings * 0.14) * wipe * edge.x * edge.y * uReveal;

    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.92));
  }
`;

interface TransitionSlot {
  offset: [number, number, number];
  rot: [number, number, number];
  scale: [number, number];
  delay: number;
  phase: number;
}

const TRANSITION_SLOTS: TransitionSlot[] = [
  { offset: [1.55, 0.75, -0.4], rot: [0.15, -0.45, 0.18], scale: [1.15, 0.72], delay: 0.0, phase: 0.0 },
  { offset: [-1.45, -0.65, -0.35], rot: [-0.12, 0.48, -0.22], scale: [1.05, 0.68], delay: 0.12, phase: 1.4 },
  { offset: [1.25, -0.85, -0.75], rot: [0.22, -0.32, -0.15], scale: [0.95, 0.62], delay: 0.22, phase: 2.7 },
  { offset: [-1.25, 0.92, -0.85], rot: [-0.18, 0.36, 0.24], scale: [1.0, 0.64], delay: 0.30, phase: 3.9 },
  { offset: [0.15, 1.25, -1.1], rot: [0.35, 0.08, 0.08], scale: [1.35, 0.56], delay: 0.18, phase: 5.1 },
  { offset: [-0.25, -1.15, -0.95], rot: [-0.32, -0.1, -0.12], scale: [1.25, 0.54], delay: 0.26, phase: 6.2 },
];

export default function Section6Effects({
  curve,
  progressRef,
  butterflyPosRef,
}: {
  curve: CatmullRomCurve3;
  progressRef: RefObject<number>;
  butterflyPosRef: RefObject<Vector3>;
}) {
  const windRef = useRef<Mesh>(null);
  const windMatRef = useRef<ShaderMaterial | null>(null);
  const groupRef = useRef<Group>(null);
  const lightRef = useRef<PointLight>(null);
  const planeRefs = useRef<(Mesh | null)[]>([]);
  const shardRefs = useRef<(Mesh | null)[]>([]);

  const anchor = useMemo(() => curve.getPointAt(0.58), [curve]);

  const windGeo = useMemo(() => new PlaneGeometry(4.4, 4.4, 32, 32), []);
  const transGeo = useMemo(() => new PlaneGeometry(1, 1, 1, 1), []);
  const shardGeo = useMemo(() => new OctahedronGeometry(0.16, 0), []);

  const windMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_SIMPLE,
        fragmentShader: FRAG_WIND_RIPPLE,
        uniforms: {
          uTime: { value: 0 },
          uWaveAmp: { value: 0.08 },
          uIntensity: { value: 0 },
          uFlap: { value: 1 },
        },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  const transMats = useMemo(
    () =>
      TRANSITION_SLOTS.map(
        (slot) =>
          new ShaderMaterial({
            vertexShader: VERT_SIMPLE,
            fragmentShader: FRAG_TRANSITION_PLANE,
            uniforms: {
              uTime: { value: 0 },
              uWaveAmp: { value: 0.03 },
              uPhase: { value: slot.phase },
              uReveal: { value: 0 },
            },
            transparent: true,
            blending: AdditiveBlending,
            depthWrite: false,
            side: DoubleSide,
            toneMapped: false,
          }),
      ),
    [],
  );

  const shardMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#c084fc',
        emissiveIntensity: 1.4,
        wireframe: true,
        transparent: true,
        opacity: 0,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => {
    windMatRef.current = windMat;
    return () => {
      windGeo.dispose();
      transGeo.dispose();
      shardGeo.dispose();
      windMat.dispose();
      transMats.forEach((m) => m.dispose());
      shardMat.dispose();
    };
  }, [windGeo, transGeo, shardGeo, windMat, transMats, shardMat]);

  useFrame((state) => {
    const t = MathUtils.clamp(progressRef.current ?? 0, 0, 1);
    const time = state.clock.elapsedTime;
    const sec6Bell =
      MathUtils.smoothstep(t, 0.54, 0.58) *
      (1 - MathUtils.smoothstep(t, 0.61, 0.65));

    // 1. Wingbeat wind-gust wave ripple plane follows the butterfly
    const windMesh = windRef.current;
    if (windMesh) {
      windMesh.visible = sec6Bell > 0.01;
      if (windMesh.visible) {
        const bp = butterflyPosRef.current;
        windMesh.position.set(bp.x, bp.y, bp.z - 0.18);
        windMesh.rotation.set(
          0.18 + Math.sin(time * 1.1) * 0.08,
          Math.cos(time * 0.8) * 0.12,
          time * 0.15,
        );
        const s = 0.75 + sec6Bell * 0.65;
        windMesh.scale.setScalar(s);
      }
      windMat.uniforms.uTime.value = time;
      windMat.uniforms.uIntensity.value = sec6Bell * 0.95;
      windMat.uniforms.uWaveAmp.value = 0.08 * sec6Bell;
    }

    // 2. Section 6 in-out transition planes + crystal shards + warm amber light
    if (groupRef.current) {
      groupRef.current.visible = sec6Bell > 0.01;
    }
    if (sec6Bell <= 0.01) return;
    if (lightRef.current) {
      lightRef.current.intensity = sec6Bell * 24;
    }

    const aspect = state.size.width / Math.max(1, state.size.height);
    const mobileXScale = MathUtils.clamp(aspect * 1.15, 0.45, 1);

    TRANSITION_SLOTS.forEach((slot, idx) => {
      const mesh = planeRefs.current[idx];
      const mat = transMats[idx];
      if (!mesh || !mat) return;

      // Staggered in-out reveal curve
      const localReveal = MathUtils.clamp(
        (sec6Bell - slot.delay * 0.55) / Math.max(0.25, 1 - slot.delay * 0.55),
        0,
        1,
      );
      const slide = (1 - localReveal) * 0.65;

      mesh.position.set(
        slot.offset[0] * mobileXScale + Math.sin(time * 0.9 + slot.phase) * 0.08,
        slot.offset[1] - slide * (idx % 2 === 0 ? 1 : -1) + Math.cos(time * 0.75 + slot.phase) * 0.06,
        slot.offset[2] - slide * 0.8,
      );
      mesh.rotation.set(
        slot.rot[0] + Math.sin(time * 0.7 + slot.phase) * 0.06,
        slot.rot[1] + Math.cos(time * 0.6 + slot.phase) * 0.08,
        slot.rot[2],
      );
      mesh.scale.set(
        slot.scale[0] * (0.65 + localReveal * 0.45) * mobileXScale,
        slot.scale[1] * (0.65 + localReveal * 0.45),
        1,
      );

      mat.uniforms.uTime.value = time;
      mat.uniforms.uReveal.value = localReveal;
    });

    // 3. Orbiting crystal shards
    shardMat.opacity = sec6Bell * 0.85;
    shardRefs.current.forEach((shard, idx) => {
      if (!shard) return;
      const a = time * 0.85 + (idx / 8) * Math.PI * 2;
      const radius = (1.65 + Math.sin(time * 1.4 + idx) * 0.18) * mobileXScale;
      shard.position.set(
        Math.cos(a) * radius,
        Math.sin(a * 1.2) * 0.85,
        Math.sin(a) * radius * 0.65 - 0.25,
      );
      shard.rotation.set(time * 1.3 + idx, time * 1.7 + idx, 0);
      shard.scale.setScalar(sec6Bell * (0.75 + 0.35 * Math.sin(time * 2.2 + idx)));
    });
  });

  return (
    <>
      {/* Wind-gust aerodynamic wave ripple plane trailing the butterfly */}
      <mesh ref={windRef} geometry={windGeo} material={windMat} visible={false} />

      {/* Staggered in-out transition planes & orbiting crystal shards at Section 6 */}
      <group ref={groupRef} position={[anchor.x, anchor.y, anchor.z]} visible={false}>
        <pointLight ref={lightRef} color="#ff7a2f" intensity={0} distance={12} decay={2} />

        {TRANSITION_SLOTS.map((_, idx) => (
          <mesh
            key={`s6-plane-${idx}`}
            ref={(el) => {
              planeRefs.current[idx] = el;
            }}
            geometry={transGeo}
            material={transMats[idx]}
          />
        ))}

        {Array.from({ length: 8 }).map((_, idx) => (
          <mesh
            key={`s6-shard-${idx}`}
            ref={(el) => {
              shardRefs.current[idx] = el;
            }}
            geometry={shardGeo}
            material={shardMat}
          />
        ))}
      </group>
    </>
  );
}
