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
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  TorusGeometry,
} from 'three';

const VERT_DISK = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float r = length(uv - 0.5);
    pos.z += sin(r * 18.0 - uTime * 4.2) * 0.06 * uIntensity * smoothstep(0.5, 0.1, r);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FRAG_ACCRETION_DISK = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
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
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);

    // Relativistic swirl shear (inner spins faster than outer)
    float swirl = ang + 3.2 / (r + 0.18) - uTime * 1.8;
    float plasma1 = noise(vec2(r * 7.5 - uTime * 1.4, swirl * 2.0));
    float plasma2 = noise(vec2(r * 14.0 + uTime * 0.9, swirl * 4.0));
    float bands = 0.55 * plasma1 + 0.45 * plasma2;

    // Photon ring around event horizon
    float photonRing = exp(-abs(r - 0.28) * 28.0);
    float diskBody = smoothstep(0.22, 0.34, r) * (1.0 - smoothstep(0.45, 0.96, r));

    vec3 crimson = vec3(0.96, 0.18, 0.36);
    vec3 gold = vec3(1.0, 0.72, 0.28);
    vec3 magenta = vec3(0.68, 0.12, 0.85);

    vec3 col = mix(magenta, crimson, smoothstep(0.25, 0.7, bands));
    col = mix(col, gold, photonRing * 0.85 + smoothstep(0.62, 0.92, bands) * 0.45);

    // Dark event horizon shadow core
    float coreDark = smoothstep(0.16, 0.27, r);
    float alpha = (diskBody * (0.35 + bands * 0.75) + photonRing * 0.9) * coreDark * uIntensity;

    gl_FragColor = vec4(col * (1.1 + photonRing * 1.4), clamp(alpha, 0.0, 0.92));
  }
`;

export default function Section9Effects({
  curve,
  progressRef,
}: {
  curve: CatmullRomCurve3;
  progressRef: RefObject<number>;
}) {
  const groupRef = useRef<Group>(null);
  const ringARef = useRef<Mesh>(null);
  const ringBRef = useRef<Mesh>(null);
  const lightRef = useRef<PointLight>(null);

  const anchor = useMemo(() => curve.getPointAt(1), [curve]);

  const diskGeo = useMemo(() => new PlaneGeometry(5.6, 5.6, 32, 32), []);
  const ringAGeo = useMemo(() => new TorusGeometry(1.85, 0.018, 12, 72), []);
  const ringBGeo = useMemo(() => new TorusGeometry(2.35, 0.014, 12, 72), []);

  const diskMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_DISK,
        fragmentShader: FRAG_ACCRETION_DISK,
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

  const ringMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#f43f5e',
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      diskGeo.dispose();
      ringAGeo.dispose();
      ringBGeo.dispose();
      diskMat.dispose();
      ringMat.dispose();
    };
  }, [diskGeo, ringAGeo, ringBGeo, diskMat, ringMat]);

  useFrame((state) => {
    const t = MathUtils.clamp(progressRef.current ?? 0, 0, 1);
    const time = state.clock.elapsedTime;
    const sec9 =
      MathUtils.smoothstep(t, 0.78, 0.82) *
      (1 - MathUtils.smoothstep(t, 0.85, 0.89));

    if (groupRef.current) {
      groupRef.current.visible = sec9 > 0.01;
      if (sec9 <= 0.01) return;
      const aspect = state.size.width / Math.max(1, state.size.height);
      const mobileScale = MathUtils.clamp(aspect * 1.15, 0.58, 1);
      groupRef.current.scale.setScalar((0.65 + sec9 * 0.45) * mobileScale);
    }

    diskMat.uniforms.uTime.value = time;
    diskMat.uniforms.uIntensity.value = sec9;
    ringMat.opacity = sec9 * 0.55;

    if (lightRef.current) {
      lightRef.current.intensity = sec9 * 26;
    }

    if (ringARef.current) {
      ringARef.current.rotation.set(Math.PI * 0.38 + Math.sin(time * 0.6) * 0.15, time * 0.55, 0.25);
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.set(-Math.PI * 0.32, -time * 0.42, Math.cos(time * 0.5) * 0.2);
    }
  });

  return (
    <group
      ref={groupRef}
      position={[anchor.x, anchor.y - 0.15, anchor.z - 0.4]}
      visible={false}
    >
      <pointLight ref={lightRef} color="#f43f5e" intensity={0} distance={14} decay={2} />

      <mesh geometry={diskGeo} material={diskMat} rotation={[-0.38, 0, 0]} />
      <mesh ref={ringARef} geometry={ringAGeo} material={ringMat} />
      <mesh ref={ringBRef} geometry={ringBGeo} material={ringMat} />
    </group>
  );
}
