'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
} from 'three';

const VERT_EGG = /* glsl */ `
  uniform float uTime;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 pos = position;
    // Taper into an organic ovoid egg/chrysalis silhouette
    float yNorm = clamp((pos.y + 0.75) / 1.5, 0.0, 1.0);
    float taper = mix(1.12, 0.68, pow(yNorm, 1.35));
    pos.x *= taper * 0.85;
    pos.z *= taper * 0.85;
    pos.y *= 1.32;

    // Subtle volcanic heartbeat pulse
    float pulse = sin(uTime * 3.6 - yNorm * 4.0) * 0.022;
    pos += normalize(normal + 0.0001) * pulse;

    vPos = pos;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FRAG_EGG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float ang = atan(vPos.z, vPos.x);
    vec2 uv = vec2(ang * 1.6, vPos.y * 2.4);

    // Ridge noise creates sharp branching magma cracks on dark obsidian shell
    float n1 = fbm(uv * 2.4 + vec2(0.0, -uTime * 0.12));
    float n2 = fbm(uv * 4.8 + vec2(n1 * 1.4, uTime * 0.08));
    float ridge = 1.0 - abs(n2 * 2.0 - 1.0);
    float crack = smoothstep(0.76, 0.95, ridge);

    float heartbeat = 0.72 + 0.28 * sin(uTime * 3.8 + vPos.y * 2.0);
    float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormal), normalize(vViewDir))), 3.2);

    // Charred obsidian shell + sharp molten lava veins
    vec3 obsidian = vec3(0.018, 0.008, 0.006);
    vec3 magma = mix(vec3(0.95, 0.18, 0.02), vec3(1.0, 0.78, 0.22), crack);
    vec3 rimFire = vec3(1.0, 0.32, 0.04) * fresnel * 0.48;

    vec3 col = mix(obsidian, magma * 1.35 * heartbeat, crack) + rimFire;
    gl_FragColor = vec4(col, uIntensity);
  }
`;

const VERT_FIRE = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG_FIRE = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p *= 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vUv - vec2(0.5, 0.44);
    // Ultra-soft elliptical boundary fade so quad edges never appear
    float edgeFade = smoothstep(0.44, 0.06, length(vec2(p.x * 1.25, p.y * 1.05)));
    float width = mix(0.42, 0.14, vUv.y);
    float radial = 1.0 - smoothstep(0.0, width, abs(p.x));

    vec2 fp = vec2(p.x * 4.5 + uSeed, vUv.y * 4.0 - uTime * 2.6);
    float n = fbm(fp + vec2(sin(vUv.y * 5.0 - uTime * 3.8) * 0.3, 0.0));
    float flame = smoothstep(0.22, 0.78, n * radial * 2.0) * edgeFade;

    vec3 core = vec3(1.0, 0.94, 0.65);
    vec3 mid = vec3(1.0, 0.42, 0.05);
    vec3 tip = vec3(0.75, 0.08, 0.02);

    vec3 col = mix(tip, mid, smoothstep(0.15, 0.55, flame));
    col = mix(col, core, smoothstep(0.58, 0.92, flame));

    gl_FragColor = vec4(col * 1.35, clamp(flame * 0.92 * uIntensity, 0.0, 0.92));
  }
`;

const VERT_EMBERS = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uIntensity;
  varying float vAlpha;

  void main() {
    float life = fract(uTime * 0.38 + aPhase);
    float ang = aPhase * 6.2831 + uTime * (0.9 + aPhase * 0.6);
    float rad = 0.65 + sin(life * 3.14159) * 0.85;
    vec3 pos = vec3(
      cos(ang) * rad,
      -1.15 + life * 3.1,
      sin(ang) * rad
    );
    vAlpha = sin(life * 3.14159) * uIntensity;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = (22.0 / max(1.0, -mvPos.z)) * (0.6 + 0.6 * sin(aPhase * 12.0));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FRAG_EMBERS = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.08, d);
    vec3 col = mix(vec3(1.0, 0.35, 0.04), vec3(1.0, 0.92, 0.55), soft);
    gl_FragColor = vec4(col * 1.4, soft * vAlpha);
  }
`;

export default function Section11Effects({
  curve,
  progressRef,
}: {
  curve: CatmullRomCurve3;
  progressRef: RefObject<number>;
}) {
  const groupRef = useRef<Group>(null);
  const eggRef = useRef<Mesh>(null);
  const lightRef = useRef<PointLight>(null);

  const anchor = useMemo(() => curve.getPointAt(1), [curve]);

  const eggGeo = useMemo(() => new SphereGeometry(0.75, 48, 36), []);
  const emberGeo = useMemo(() => {
    const count = 48;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      phases[i] = i / count;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setAttribute('aPhase', new BufferAttribute(phases, 1));
    return g;
  }, []);

  const eggMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_EGG,
        fragmentShader: FRAG_EGG,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
        },
        transparent: true,
        toneMapped: false,
      }),
    [],
  );

  const fireMatA = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_FIRE,
        fragmentShader: FRAG_FIRE,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uSeed: { value: 0 },
        },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  const fireMatB = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_FIRE,
        fragmentShader: FRAG_FIRE,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uSeed: { value: 4.7 },
        },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [],
  );

  const emberMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERT_EMBERS,
        fragmentShader: FRAG_EMBERS,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
        },
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      eggGeo.dispose();
      emberGeo.dispose();
      eggMat.dispose();
      emberMat.dispose();
    };
  }, [eggGeo, emberGeo, eggMat, emberMat]);

  useFrame((state) => {
    const t = MathUtils.clamp(progressRef.current ?? 0, 0, 1);
    const time = state.clock.elapsedTime;
    const sec11 = MathUtils.smoothstep(t, 0.935, 0.975);

    if (groupRef.current) {
      groupRef.current.visible = sec11 > 0.01;
      if (sec11 <= 0.01) return;
      const aspect = state.size.width / Math.max(1, state.size.height);
      const mobileScale = MathUtils.clamp(aspect * 1.15, 0.65, 1.05);
      groupRef.current.scale.setScalar(sec11 * mobileScale);
    }

    if (eggRef.current) {
      eggRef.current.rotation.y = time * 0.42;
      eggRef.current.rotation.z = Math.sin(time * 1.4) * 0.08;
      eggRef.current.position.y = Math.sin(time * 2.1) * 0.08;
    }

    if (lightRef.current) {
      const flicker = 0.85 + 0.15 * Math.sin(time * 15.0) * Math.cos(time * 9.3);
      lightRef.current.intensity = sec11 * 32 * flicker;
    }

    eggMat.uniforms.uTime.value = time;
    eggMat.uniforms.uIntensity.value = sec11;
    emberMat.uniforms.uTime.value = time;
    emberMat.uniforms.uIntensity.value = sec11;
  });

  return (
    <group ref={groupRef} position={[anchor.x, anchor.y, anchor.z]} visible={false}>
      <pointLight ref={lightRef} color="#ff5500" intensity={0} distance={16} decay={2} />

      {/* Cracked volcanic obsidian & molten magma chrysalis egg */}
      <mesh ref={eggRef} geometry={eggGeo} material={eggMat} />

      {/* Rising helical ember sparks */}
      <points geometry={emberGeo} material={emberMat} />
    </group>
  );
}
