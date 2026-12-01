"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Float, OrbitControls, PerformanceMonitor, Preload, Sparkles, Stars, Trail, useAnimations, useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AdditiveBlending,
  AnimationAction,
  Bone,
  Box3,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  NoToneMapping,
  Object3D,
  SRGBColorSpace,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { FXParams } from "./fxParams";
import FpsBackgroundPlane from "./FpsBackgroundPlane";
import PhotoPlanes from "./PhotoPlanes";
import PostFX from "./PostFX";
import Section3DText from "./Section3DText";
import Section1Effects from "./Section1Effects";
import Section6Effects from "./Section6Effects";
import Section9Effects from "./Section9Effects";
import Section10Effects from "./Section10Effects";
import Section11Effects from "./Section11Effects";

export interface TrackPoint {
  id: number;
  screenX: number;
  screenY: number;
  label: string;
}

const MODEL_URL = "/models/fantasy_butterfly_animation.glb";
const LINE_MODEL_URL = "/models/line.glb";

useGLTF.preload(MODEL_URL);
useGLTF.preload(LINE_MODEL_URL);

/**
 * Extracts a smooth 1D CatmullRomCurve3 centerline from the beveled BézierCurve
 * mesh inside line.glb by slicing vertices along its vertical (Y) axis.
 */
function buildCurveFromLineGLB(scene: Object3D): CatmullRomCurve3 {
  const worldVerts: Vector3[] = [];
  const tmp = new Vector3();

  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      tmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      worldVerts.push(tmp.clone());
    }
  });

  if (worldVerts.length < 2) {
    return new CatmullRomCurve3([new Vector3(0, 5, 0), new Vector3(0.6, 2, 0.4), new Vector3(-0.6, -1, -0.4), new Vector3(0.4, -4, 0.2), new Vector3(0, -6, 0)]);
  }

  let minX = Infinity,
    maxX = -Infinity;
  let minY = Infinity,
    maxY = -Infinity;
  let minZ = Infinity,
    maxZ = -Infinity;
  for (const v of worldVerts) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const spanY = Math.max(0.001, maxY - minY);

  // Slice from top (maxY) to bottom (minY) so scroll 0 -> 1 travels downward
  const SLICES = 64;
  const sums = Array.from({ length: SLICES }, () => new Vector3());
  const counts = new Int32Array(SLICES);

  for (const v of worldVerts) {
    const t = MathUtils.clamp((maxY - v.y) / spanY, 0, 0.9999);
    const idx = Math.floor(t * SLICES);
    sums[idx].add(v);
    counts[idx]++;
  }

  const waypoints: Vector3[] = [];
  for (let i = 0; i < SLICES; i++) {
    if (counts[i] === 0) continue;
    const avg = sums[i].divideScalar(counts[i]);
    waypoints.push(new Vector3((avg.x - cx) * 1.8, (avg.y - cy) * 0.85, (avg.z - cz) * 1.1));
  }

  if (waypoints.length < 2) {
    return new CatmullRomCurve3([new Vector3(0, 5, 0), new Vector3(0, -5, 0)]);
  }

  return new CatmullRomCurve3(waypoints, false, "catmullrom", 0.5);
}

const TRACKED_JOINTS = ["upperL", "upperR", "lowerL", "lowerR", "middleTail", "outerTail"] as const;

function cleanBoneName(name: string) {
  return name.replace(/_\d+$/, "").replace(/_/g, " ").trim();
}

function Butterfly({
  onTrackUpdate,
  flap,
  modeRef,
  progressRef,
  controlsRef,
}: {
  onTrackUpdate: (pts: TrackPoint[]) => void;
  flap: number;
  modeRef: RefObject<number>;
  progressRef: RefObject<number>;
  controlsRef: RefObject<OrbitControlsImpl | null>;
}) {
  const gltf = useGLTF(MODEL_URL);
  const lineGltf = useGLTF(LINE_MODEL_URL);
  const model = gltf.scene;
  const rootRef = useRef<Group>(null);
  const actionRef = useRef<AnimationAction | null>(null);
  const smoothProgressRef = useRef(0);
  const prevFollowYRef = useRef<number | null>(null);
  const camTransitionRef = useRef({ azimuth: 0, lift: 0, zoom: 0 });
  const camVecRef = useRef(new Vector3());
  const yAxisRef = useRef(new Vector3(0, 1, 0));
  const butterflyPosRef = useRef(new Vector3());
  const autoFitScaleRef = useRef(1);
  const fxUniformsRef = useRef({
    uTime: { value: 0 },
    uFlap: { value: 1.6 },
    uMode: { value: 0 },
    uSection6: { value: 0 },
    uSection9: { value: 0 },
  });

  const { actions, names } = useAnimations(gltf.animations, model);
  const { camera, size } = useThree();

  // Pick meaningful wing / tail joints for the tracking HUD.
  const bones = useMemo(() => {
    const all: Bone[] = [];
    model.traverse((node) => {
      if ((node as Bone).isBone) all.push(node as Bone);
    });

    const picked: Bone[] = [];
    for (const key of TRACKED_JOINTS) {
      const match = all.find((bone) => bone.name.toLowerCase().includes(key.toLowerCase()) && !picked.includes(bone));
      if (match) picked.push(match);
    }

    if (picked.length < TRACKED_JOINTS.length && all.length > 0) {
      const pool = all.filter((bone) => !picked.includes(bone));
      const need = Math.min(TRACKED_JOINTS.length - picked.length, pool.length);
      const step = Math.max(1, Math.floor(pool.length / Math.max(1, need)));
      for (let i = 0; i < pool.length && picked.length < TRACKED_JOINTS.length; i += step) {
        picked.push(pool[i]);
      }
    }
    return picked;
  }, [model]);

  // Extract 1D centerline curve from line.glb and convert it to a glowing directional guide.
  const curve = useMemo(() => buildCurveFromLineGLB(lineGltf.scene), [lineGltf.scene]);

  const guideUniformsRef = useRef({
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uMode: { value: 0 },
    uScrollBoost: { value: 0 },
    uFade: { value: 1 },
  });

  const { guideCoreGeo, guideAuraGeo, guideCoreMat, guideAuraMat } = useMemo(() => {
    const coreGeo = new TubeGeometry(curve, 260, 0.014, 6, false);
    const auraGeo = new TubeGeometry(curve, 260, 0.052, 6, false);

    const vert = /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    const makeFrag = (isAura: boolean) => /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uMode;
      uniform float uScrollBoost;
      uniform float uFade;
      varying vec2 vUv;

      void main() {
        float p = vUv.x;
        float dist = p - uProgress;

        // Fade-out behind the butterfly & fade-in/fade-out guide window ahead
        float behindFade = smoothstep(-0.24, 0.0, dist);
        float aheadFade  = 1.0 - smoothstep(0.04, 0.34, dist);
        float windowMask = behindFade * aheadFade;

        // Directional traveling guide pulses moving forward (downward along path)
        float flow = fract(p * 26.0 - uTime * (1.8 + uScrollBoost * 2.2));
        float pulse = smoothstep(0.0, 0.25, flow) * (1.0 - smoothstep(0.45, 0.85, flow));

        // Subtle dashed rhythm ahead as a scroll cue ("petunjuk")
        float dash = 0.45 + 0.55 * sin((p * 110.0 - uTime * 6.5));
        float aheadCue = step(0.0, dist) * (0.35 + 0.65 * pulse) * dash;
        float trailBody = (1.0 - step(0.0, dist)) * (0.55 + 0.45 * pulse);

        // Bright core peak right at the butterfly position
        float headGlow = exp(-abs(dist) * 26.0) * 1.6;

        float intensity = (windowMask * (aheadCue + trailBody) + headGlow) * (0.75 + uScrollBoost * 0.65) * uFade;
        float alpha = clamp(intensity * ${isAura ? "0.32" : "0.95"}, 0.0, 1.0);
        if (alpha < 0.01) discard;

        vec3 cyanCol = vec3(0.18, 0.92, 1.0);
        vec3 pinkCol = vec3(1.0, 0.42, 0.85);
        vec3 baseCol = mix(cyanCol, pinkCol, uMode);
        vec3 col = mix(baseCol, vec3(1.0), headGlow * 0.45 + pulse * 0.2);

        gl_FragColor = vec4(col * (1.1 + headGlow * 0.6), alpha);
      }
    `;

    const coreMat = new ShaderMaterial({
      uniforms: guideUniformsRef.current,
      vertexShader: vert,
      fragmentShader: makeFrag(false),
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const auraMat = new ShaderMaterial({
      uniforms: guideUniformsRef.current,
      vertexShader: vert,
      fragmentShader: makeFrag(true),
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    return {
      guideCoreGeo: coreGeo,
      guideAuraGeo: auraGeo,
      guideCoreMat: coreMat,
      guideAuraMat: auraMat,
    };
  }, [curve]);

  useEffect(() => {
    return () => {
      guideCoreGeo.dispose();
      guideAuraGeo.dispose();
      guideCoreMat.dispose();
      guideAuraMat.dispose();
    };
  }, [guideCoreGeo, guideAuraGeo, guideCoreMat, guideAuraMat]);

  // Keep the original GLB look, but make it glow and render from both sides.
  // The texture atlas stores every wing on a solid black background, so the
  // wing quads would otherwise show up as dark cards. A Lambert material has no
  // specular highlights, and we discard fully black texels so those cards vanish.
  useEffect(() => {
    // Auto-fit overall model size if an optimized GLB changed root/armature scale
    model.updateMatrixWorld(true);
    const worldBox = new Box3().setFromObject(model);
    const worldSize = new Vector3();
    worldBox.getSize(worldSize);
    const maxWorld = Math.max(worldSize.x, worldSize.y, worldSize.z);
    autoFitScaleRef.current =
      maxWorld > 0.001 && (maxWorld < 0.6 || maxWorld > 5.0) ? 2.2 / maxWorld : 1;

    const tmpSize = new Vector3();
    model.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;

      // Measure local mesh scale so vertex displacements adapt to any optimized GLB scale
      mesh.geometry.computeBoundingBox();
      mesh.geometry.boundingBox?.getSize(tmpSize);
      const refDim = Math.max(0.001, tmpSize.x, tmpSize.y, tmpSize.z);
      const uUnit = refDim / 300.0;

      const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial;

      const mat = new MeshLambertMaterial({
        map: source.map ?? null,
        emissiveMap: source.emissiveMap ?? null,
        emissive: source.emissive ? source.emissive.clone() : new Color(0xffffff),
        emissiveIntensity: 1.35,
        color: source.color ? source.color.clone() : new Color(0xffffff),
        side: DoubleSide,
      });
      mat.toneMapped = false;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, fxUniformsRef.current);
        shader.uniforms.uUnit = { value: uUnit };
        shader.vertexShader = shader.vertexShader
          .replace(
            "#include <common>",
            /* glsl */ `
              #include <common>
              uniform float uTime;
              uniform float uFlap;
              uniform float uMode;
              uniform float uSection6;
              uniform float uSection9;
              uniform float uUnit;
            `,
          )
          .replace(
            "#include <begin_vertex>",
            /* glsl */ `
              #include <begin_vertex>
              vec3 fxNormal = normalize(normal + vec3(0.0001));
              float fxInv = 1.0 / max(0.0001, uUnit * 150.0);
              float fxWave = sin(length(position.xy) * fxInv * 16.0 - uTime * 6.0 + uMode * 1.5);
              transformed += fxNormal * fxWave * (2.4 * uUnit) * (0.6 + uFlap);
              float fxSeed = fract(sin(dot(position.xy * fxInv * 150.0, vec2(12.9898, 78.233))) * 43758.5453);
              float fxLife = fract(uTime * 0.22 + fxSeed);
              transformed += fxNormal * fxLife * fxLife * (9.0 * uUnit) * uMode;
              float crystalFacet = floor(sin(position.x * fxInv * 12.0 + uTime * 3.0) * 4.0) / 4.0;
              transformed += fxNormal * crystalFacet * (5.5 * uUnit) * uSection6;
              float plasmaPulse = sin(position.y * fxInv * 21.0 - uTime * 8.5);
              transformed += fxNormal * plasmaPulse * (4.2 * uUnit) * uSection9;
            `,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            /* glsl */ `
              #include <common>
              uniform float uSection6;
              uniform float uSection9;
            `,
          )
          .replace(
            "#include <opaque_fragment>",
            /* glsl */ `
              float fxCull = max(
                max(diffuseColor.r, diffuseColor.g),
                max(diffuseColor.b, max(totalEmissiveRadiance.r,
                  max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)))
              );
              if (diffuseColor.a < 0.05 || fxCull < 0.006) discard;
              outgoingLight = mix(
                outgoingLight,
                outgoingLight * vec3(1.45, 0.78, 1.32) + vec3(0.16, 0.04, 0.14),
                uSection6 * 0.6
              );
              outgoingLight = mix(
                outgoingLight,
                outgoingLight * vec3(1.6, 0.48, 0.85) + vec3(0.22, 0.02, 0.08),
                uSection9 * 0.7
              );
              #include <opaque_fragment>
            `,
          );
      };
      mat.customProgramCacheKey = () => `butterfly-lambert-ripple-cull-${uUnit.toFixed(4)}`;
      mesh.material = mat;
    });
  }, [model]);

  // Play the baked wing-flap animation.
  useEffect(() => {
    const clipName = names[0];
    if (!clipName) return;
    const action = actions[clipName];
    if (!action) return;
    action.reset().fadeIn(0.5).play();
    actionRef.current = action;
    return () => {
      action.fadeOut(0.25);
      actionRef.current = null;
    };
  }, [actions, names]);

  const projected = useRef(new Vector3());
  const trackerAcc = useRef(0);
  const onTrackRef = useRef(onTrackUpdate);

  useEffect(() => {
    onTrackRef.current = onTrackUpdate;
  }, [onTrackUpdate]);

  useFrame((state, delta) => {
    // Subtle cursor-driven parallax (orbit controls stay in charge of the camera).
    const root = rootRef.current;
    if (root) {
      // Smoothly interpolate scroll progress — Section 2 uses ultra slow-mo damping
      const targetProgress = MathUtils.clamp(progressRef.current, 0, 1);
      const prevSmooth = smoothProgressRef.current;
      const inSec2Pre = MathUtils.smoothstep(prevSmooth, 0.09, 0.15) * (1 - MathUtils.smoothstep(prevSmooth, 0.31, 0.38));
      const progressLerpSpeed = MathUtils.lerp(9, 2.2, inSec2Pre);
      smoothProgressRef.current += (targetProgress - prevSmooth) * Math.min(1, delta * progressLerpSpeed);
      const t = MathUtils.clamp(smoothProgressRef.current, 0, 1);
      const scrollSpeed = Math.abs(t - prevSmooth) / Math.max(0.001, delta);

      const time = state.clock.elapsedTime;
      const curveTarget = curve.getPointAt(t);
      const endAnchor = curve.getPointAt(1);

      // Section 8 (0.70 - 0.80): butterfly detaches from line.glb;
      // Section 9 (0.78 - 0.88): Event Horizon singularity spiral;
      // Section 10 (0.86 - 0.95): Morphs into cel-shaded 3D Caterpillar;
      // Section 11 (0.935 - 1.00): Morphs into Burning Volcanic Chrysalis Egg
      const freeFlight = MathUtils.smoothstep(t, 0.7, 0.76);
      const sec9Bell = MathUtils.smoothstep(t, 0.78, 0.82) * (1 - MathUtils.smoothstep(t, 0.85, 0.89));
      const sec10Bell = MathUtils.smoothstep(t, 0.86, 0.9);
      const sec11Bell = MathUtils.smoothstep(t, 0.935, 0.975);

      const freeX = Math.sin(time * 1.35) * 1.55 + Math.sin(time * 2.7 + 1.1) * 0.52;
      const freeY = endAnchor.y + Math.cos(time * 1.15) * 1.05 + Math.sin(time * 2.35) * 0.35;
      const freeZ = Math.sin(time * 0.95 + 0.5) * 0.75;

      const singX = Math.cos(time * 1.25) * 0.95;
      const singY = endAnchor.y + 0.25 + Math.sin(time * 1.8) * 0.22;
      const singZ = Math.sin(time * 1.25) * 0.95 + 0.35;

      const roamX = MathUtils.lerp(freeX, singX, sec9Bell);
      const roamY = MathUtils.lerp(freeY, singY, sec9Bell);
      const roamZ = MathUtils.lerp(freeZ, singZ, sec9Bell);

      const targetXPos = MathUtils.lerp(MathUtils.lerp(curveTarget.x, roamX, freeFlight), endAnchor.x, sec10Bell);
      const targetYPos = MathUtils.lerp(MathUtils.lerp(curveTarget.y, roamY, freeFlight), endAnchor.y, sec10Bell);
      const targetZPos = MathUtils.lerp(MathUtils.lerp(curveTarget.z, roamZ, freeFlight), endAnchor.z, sec10Bell);
      root.position.set(targetXPos, targetYPos, targetZPos);
      butterflyPosRef.current.set(targetXPos, targetYPos, targetZPos);

      const sec6Bell = MathUtils.smoothstep(t, 0.54, 0.58) * (1 - MathUtils.smoothstep(t, 0.61, 0.65));
      const morphOut = Math.max(sec10Bell, sec11Bell);
      const targetScale = Math.max(0.001, (0.95 + sec6Bell * 0.42 + sec9Bell * 0.18) * (1 - morphOut) * autoFitScaleRef.current);
      root.scale.setScalar(targetScale);
      root.visible = morphOut < 0.96;

      const guideUniforms = guideUniformsRef.current;
      guideUniforms.uTime.value = time;
      guideUniforms.uProgress.value = t;
      guideUniforms.uMode.value = modeRef.current;
      guideUniforms.uFade.value = 1 - freeFlight;
      guideUniforms.uScrollBoost.value = MathUtils.lerp(guideUniforms.uScrollBoost.value, Math.min(1, scrollSpeed * 1.4), Math.min(1, delta * 10));

      const tangent = curve.getTangentAt(t);

      // Free-flight velocity direction for banking when detached in Section 8
      const freeVx = Math.cos(time * 1.35) * 1.55 * 1.35 + Math.cos(time * 2.7 + 1.1) * 0.52 * 2.7;
      const freeVy = -Math.sin(time * 1.15) * 1.05 * 1.15 + Math.cos(time * 2.35) * 0.35 * 2.35;

      // Dynamic 3D rotation: scroll-driven spin + curve banking + free-flight banking
      const scrollSpinY = t * Math.PI * 2.0 + Math.sin(t * Math.PI * 3.0) * 0.45;
      const scrollTiltX = Math.sin(t * Math.PI * 4.0) * 0.28;
      const bankZ = MathUtils.lerp(Math.atan2(tangent.x, Math.max(0.2, -tangent.y)) * 0.55, -freeVx * 0.28, freeFlight);

      const idleYaw = Math.sin(time * 1.1) * 0.22 + freeFlight * Math.sin(time * 0.85) * 0.85;
      const idlePitch = Math.cos(time * 0.9) * 0.12 + freeFlight * (freeVy * 0.18);
      const idleRoll = Math.sin(time * 0.75) * 0.1;

      const targetX = -state.pointer.y * 0.14 + tangent.z * 0.45 * (1 - freeFlight) + scrollTiltX + idlePitch + sec6Bell * 0.42;
      const targetY = state.pointer.x * 0.24 + scrollSpinY + idleYaw;
      const targetRotZ = bankZ + idleRoll + sec6Bell * Math.PI * 1.15;

      root.rotation.x += (targetX - root.rotation.x) * 0.08;
      root.rotation.y += (targetY - root.rotation.y) * 0.08;
      root.rotation.z += (targetRotZ - root.rotation.z) * 0.08;

      // Section 2 slow-motion wing flap (0.2)
      const sec2Bell = MathUtils.smoothstep(t, 0.09, 0.16) * (1 - MathUtils.smoothstep(t, 0.31, 0.38));
      const dynamicFlap = flap + Math.min(1.8, scrollSpeed * 1.6) + freeFlight * 0.65 + sec9Bell * 0.75;
      const effectiveFlap = MathUtils.lerp(dynamicFlap, 0.2, sec2Bell);

      if (actionRef.current) {
        actionRef.current.setEffectiveTimeScale(effectiveFlap);
      }

      // Smoothly glide camera + OrbitControls target along the vertical line.glb path,
      // then anchor cleanly at endAnchor.y in Section 8 while butterfly roams inside frame
      const camFollowY = MathUtils.lerp(curveTarget.y, endAnchor.y, freeFlight);
      const controls = controlsRef.current;
      if (controls) {
        if (prevFollowYRef.current === null) {
          prevFollowYRef.current = camFollowY;
          controls.target.y = camFollowY;
          camera.position.y = camFollowY + 0.45;
        } else {
          const nextFollowY = MathUtils.lerp(prevFollowYRef.current, camFollowY, Math.min(1, delta * 7));
          const dy = nextFollowY - prevFollowYRef.current;
          controls.target.y += dy;
          camera.position.y += dy;
          prevFollowYRef.current = nextFollowY;
        }

        // Section 4 orbit + Section 6 prism orbit + Section 7 hero + Section 9 singularity + Section 10 street + Section 11 fire egg
        const s4In = MathUtils.smoothstep(t, 0.44, 0.5);
        const s4Out = 1 - MathUtils.smoothstep(t, 0.52, 0.56);
        const s4Bell = s4In * s4Out;
        const s7In = MathUtils.smoothstep(t, 0.62, 0.66);
        const s7Out = 1 - MathUtils.smoothstep(t, 0.69, 0.73);
        const s7Bell = s7In * s7Out;

        const targetAzimuth = s4Bell * 1.35 - sec6Bell * 1.05 - s7Bell * 0.75 + sec9Bell * 0.95 - sec10Bell * (1 - sec11Bell) * 0.45;
        const targetLift = s4Bell * 0.65 - sec6Bell * 0.48 - s7Bell * 0.25 + sec9Bell * 0.55 - sec10Bell * (1 - sec11Bell) * 0.35 + sec11Bell * 0.1;
        const targetZoom = s4Bell * -0.85 - sec6Bell * 0.65 + s7Bell * 0.55 + freeFlight * 0.35 + sec9Bell * 0.85 - sec10Bell * (1 - sec11Bell) * 0.4 + sec11Bell * 0.15;

        const prevCam = camTransitionRef.current;
        const lerpK = Math.min(1, delta * 6);
        const nextAzimuth = MathUtils.lerp(prevCam.azimuth, targetAzimuth, lerpK);
        const nextLift = MathUtils.lerp(prevCam.lift, targetLift, lerpK);
        const nextZoom = MathUtils.lerp(prevCam.zoom, targetZoom, lerpK);

        const dAz = nextAzimuth - prevCam.azimuth;
        const dLift = nextLift - prevCam.lift;
        const dZoom = nextZoom - prevCam.zoom;

        if (Math.abs(dAz) > 1e-6 || Math.abs(dLift) > 1e-6 || Math.abs(dZoom) > 1e-6) {
          const offset = camVecRef.current.copy(camera.position).sub(controls.target);
          if (Math.abs(dAz) > 1e-6) {
            offset.applyAxisAngle(yAxisRef.current, dAz);
          }
          offset.y += dLift;
          const len = offset.length();
          if (len > 0.01) {
            offset.setLength(MathUtils.clamp(len + dZoom, 3.2, 9.0));
          }
          camera.position.copy(controls.target).add(offset);
          prevCam.azimuth = nextAzimuth;
          prevCam.lift = nextLift;
          prevCam.zoom = nextZoom;
        }

        controls.update();
      }
    } else if (actionRef.current) {
      actionRef.current.setEffectiveTimeScale(flap);
    }

    const fxUniforms = fxUniformsRef.current;
    fxUniforms.uTime.value = state.clock.elapsedTime;
    fxUniforms.uFlap.value = flap;
    fxUniforms.uMode.value = modeRef.current;
    fxUniforms.uSection6.value = MathUtils.smoothstep(smoothProgressRef.current, 0.54, 0.58) * (1 - MathUtils.smoothstep(smoothProgressRef.current, 0.61, 0.65));
    fxUniforms.uSection9.value = MathUtils.smoothstep(smoothProgressRef.current, 0.78, 0.82) * (1 - MathUtils.smoothstep(smoothProgressRef.current, 0.85, 0.89));

    // Report projected joint positions to the HTML HUD at ~12fps.
    trackerAcc.current += delta;
    if (trackerAcc.current < 0.08) return;
    trackerAcc.current = 0;

    const points: TrackPoint[] = [];
    const v = projected.current;
    bones.forEach((bone, index) => {
      bone.getWorldPosition(v);
      v.project(camera);
      if (v.z < 1) {
        points.push({
          id: index,
          screenX: (v.x * 0.5 + 0.5) * size.width,
          screenY: (-v.y * 0.5 + 0.5) * size.height,
          label: cleanBoneName(bone.name),
        });
      }
    });
    onTrackRef.current(points);
  });

  return (
    <>
      {/* Animated directional guide path (fades in ahead as a scroll cue, fades out behind) */}
      <mesh geometry={guideAuraGeo} material={guideAuraMat} />
      <mesh geometry={guideCoreGeo} material={guideCoreMat} />

      {/* 3D rolling & parallax photo planes with custom GLSL image shader */}
      <PhotoPlanes curve={curve} progressRef={progressRef} modeRef={modeRef} />

      {/* 3D WebGL typography planes so HTML-style section titles receive PostFX */}
      <Section3DText curve={curve} progressRef={progressRef} />

      {/* Section 1: Multi-layer parallax luminous 3D flowers */}
      <Section1Effects curve={curve} progressRef={progressRef} />

      {/* Section 6: Wind-gust wave ripple plane + in-out transition planes & crystal shards */}
      <Section6Effects curve={curve} progressRef={progressRef} butterflyPosRef={butterflyPosRef} />

      {/* Section 9: Quantum Singularity accretion disk & counter-rotating orbital rings */}
      <Section9Effects curve={curve} progressRef={progressRef} />

      {/* Section 10: Morphs into NFS Unbound cel-shaded 3D Caterpillar + comic lightning & graffiti FX */}
      <Section10Effects curve={curve} progressRef={progressRef} />

      {/* Section 11: Caterpillar morphs into Burning Volcanic Chrysalis Egg + swirling fire & embers */}
      <Section11Effects curve={curve} progressRef={progressRef} />

      <Float speed={1.3} rotationIntensity={0.18} floatIntensity={0.45} floatingRange={[-0.05, 0.05]}>
        <Trail width={0.9} length={10} color='#38e8ff' attenuation={(w) => w * w}>
          <group ref={rootRef} position={[0, 0, 0]} scale={0.95}>
            {/* slight tilt toward the camera */}
            <group rotation={[0.14, 0, 0]}>
              {/* turn the wing plane to face the viewer, head up / tails down */}
              <group rotation={[0, 0, Math.PI]}>
                <group rotation={[Math.PI / 2, 0, 0]}>
                  <primitive object={model} />
                </group>
              </group>
            </group>
          </group>
        </Trail>
      </Float>
    </>
  );
}

function SceneReadyWatcher({ onReady }: { onReady?: () => void }) {
  const { gl, scene, camera } = useThree();
  const firedRef = useRef(false);

  useEffect(() => {
    gl.compile(scene, camera);
  }, [gl, scene, camera]);

  useFrame(() => {
    if (!firedRef.current) {
      firedRef.current = true;
      onReady?.();
    }
  });

  return null;
}

function SceneContents({
  onTrackUpdate,
  params,
  modeRef,
  progressRef,
  orbitEnabled,
  isMobile,
  lowLod,
  onReady,
}: {
  onTrackUpdate: (pts: TrackPoint[]) => void;
  params: FXParams;
  modeRef: RefObject<number>;
  progressRef: RefObject<number>;
  orbitEnabled: boolean;
  isMobile: boolean;
  lowLod: boolean;
  onReady?: () => void;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    gl.domElement.style.touchAction = orbitEnabled ? "none" : "pan-y";
  }, [gl, orbitEnabled]);

  return (
    <>
      <color attach='background' args={["#00030a"]} />
      <fogExp2 attach='fog' args={["#00030a", 0.045]} />

      {/* Giant 3D background plane displaying real-time FPS from stats.js */}
      <FpsBackgroundPlane progressRef={progressRef} />

      <ambientLight intensity={0.5} color='#25406b' />
      <hemisphereLight args={["#5ad7ff", "#120024", 0.65]} />
      <pointLight position={[2.4, 2.2, 3.2]} intensity={30} distance={16} decay={2} color='#38e8ff' />
      <pointLight position={[-2.8, -0.6, 2.4]} intensity={18} distance={14} decay={2} color='#5f6bff' />
      <pointLight position={[0, -2.4, 1.6]} intensity={10} distance={11} decay={2} color='#00ff9c' />

      <Stars radius={60} depth={40} count={lowLod ? 700 : isMobile ? 1100 : 2200} factor={2} saturation={0} fade speed={0.4} />

      <Sparkles count={lowLod ? 18 : isMobile ? 28 : 50} scale={[6.5, 5.5, 4]} size={2.6} speed={0.35} opacity={0.45} color='#8fe8ff' noise={0.5} />
      <Sparkles count={lowLod ? 10 : isMobile ? 15 : 25} scale={[5, 4.5, 3.5]} size={4} speed={0.25} opacity={0.3} color='#ff7bd5' noise={0.7} />

      <Butterfly onTrackUpdate={onTrackUpdate} flap={params.flap} modeRef={modeRef} progressRef={progressRef} controlsRef={controlsRef} />

      <SceneReadyWatcher onReady={onReady} />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={orbitEnabled}
        enablePan={false}
        enableZoom={false}
        enableDamping
        dampingFactor={0.06}
        rotateSpeed={0.5}
        minDistance={3.2}
        maxDistance={9}
        minPolarAngle={0.55}
        maxPolarAngle={Math.PI / 1.85}
        target={[0, 0, 0]}
      />
    </>
  );
}

export default function ButterflyScene({
  onTrackUpdate,
  params,
  modeRef,
  progressRef,
  orbitEnabled,
  onSceneReady,
}: {
  onTrackUpdate: (pts: TrackPoint[]) => void;
  params: FXParams;
  modeRef: RefObject<number>;
  progressRef: RefObject<number>;
  orbitEnabled: boolean;
  onSceneReady?: () => void;
}) {
  const [isMobile] = useState(() => typeof window !== "undefined" && (window.innerWidth < 768 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)));
  const [dpr, setDpr] = useState(() => (isMobile ? 0.5 : 1.35));
  const [lowLod, setLowLod] = useState(false);

  return (
    <Canvas
      dpr={dpr}
      camera={{ position: [0, 0.45, 5.6], fov: 48, near: 0.1, far: 80 }}
      gl={{
        antialias: false,
        alpha: false,
        stencil: false,
        powerPreference: isMobile ? "low-power" : "high-performance",
      }}
      onCreated={({ gl }) => {
        gl.toneMapping = NoToneMapping;
        gl.outputColorSpace = SRGBColorSpace;
        gl.autoClear = true;
        gl.domElement.style.touchAction = "pan-y";
      }}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        touchAction: orbitEnabled ? "none" : "pan-y",
        pointerEvents: orbitEnabled ? "auto" : "none",
      }}
    >
      <PerformanceMonitor
        ms={300}
        iterations={6}
        threshold={0.75}
        onDecline={() => {
          setLowLod(true);
          setDpr(isMobile ? 0.5 : 0.85);
        }}
        onIncline={() => {
          setLowLod(false);
          setDpr(isMobile ? 0.95 : 1.5);
        }}
      />
      <Suspense fallback={null}>
        <SceneContents onTrackUpdate={onTrackUpdate} params={params} modeRef={modeRef} progressRef={progressRef} orbitEnabled={orbitEnabled} isMobile={isMobile} lowLod={lowLod} onReady={onSceneReady} />
        <Preload all />
      </Suspense>
      <PostFX params={params} modeRef={modeRef} progressRef={progressRef} />
    </Canvas>
  );
}
