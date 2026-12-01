import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { LocalAvatarId } from '../types';

export function supportsWebGL2(): boolean {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2');
  if (!context) return false;
  context.getExtension('WEBGL_lose_context')?.loseContext();
  return true;
}

/** Fit arbitrary imported GLBs to a predictable, head-safe studio framing. */
function fitModelToPreview(model: THREE.Object3D) {
  // Updating the cloned skeleton before measuring avoids stale pose/world matrices.
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const largest = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(largest) || largest <= 0.0001) return;

  // A full body occupies ~70% of the preview height; wide models also fit.
  const scale = Math.min(2.5 / Math.max(size.y, 0.0001), 2.4 / largest);
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  model.updateMatrixWorld(true);
}

function RealHuman({ talking, mouthOpen, url }: { talking: boolean; mouthOpen: number; url: string }) {
  const group = useRef<THREE.Group>(null);
  const { scene } = useGLTF(url);
  const { model, headBones } = useMemo(() => {
    const modelClone = clone(scene);
    const bones: THREE.Bone[] = [];
    modelClone.traverse(object => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
      if (object instanceof THREE.Bone) {
        const name = object.name.toLowerCase();
        if (name.includes('head') && !name.includes('headtop')) bones.push(object);
      }
    });
    fitModelToPreview(modelClone);
    return { model: modelClone, headBones: bones };
  }, [scene]);

  useFrame(({ clock }, delta) => {
    if (!group.current) return;
    const time = clock.elapsedTime;
    group.current.rotation.y = THREE.MathUtils.lerp(group.current.rotation.y, Math.sin(time * 0.32) * 0.08, Math.min(1, delta * 1.5));
    group.current.position.y = Math.sin(time * 1.1) * 0.01;
    for (const bone of headBones) {
      bone.rotation.z = THREE.MathUtils.lerp(bone.rotation.z, talking ? Math.sin(time * 0.9) * 0.025 : 0, Math.min(1, delta * 2));
      bone.rotation.x = THREE.MathUtils.lerp(bone.rotation.x, talking ? -0.025 - mouthOpen * 0.012 : 0, Math.min(1, delta * 2));
    }
  });

  return <group ref={group} rotation={[0, Math.PI, 0]}><primitive object={model} /></group>;
}

const STARTER_PALETTES: Record<LocalAvatarId, { skin: string; hair: string; shirt: string }> = {
  daniel: { skin: '#d8ad8e', hair: '#263347', shirt: '#346da3' },
  emily: { skin: '#e8b99f', hair: '#573747', shirt: '#a95279' },
  alex: { skin: '#d5b29d', hair: '#414b56', shirt: '#398d88' },
};

function StarterHuman({
  talking,
  mouthOpen,
  localAvatarId,
}: {
  talking: boolean;
  mouthOpen: number;
  localAvatarId: LocalAvatarId;
}) {
  const group = useRef<THREE.Group>(null);
  const mouth = useRef<THREE.Mesh>(null);
  const palette = STARTER_PALETTES[localAvatarId];

  useFrame(({ clock }, delta) => {
    if (group.current) {
      group.current.rotation.y = THREE.MathUtils.lerp(
        group.current.rotation.y,
        Math.sin(clock.elapsedTime * 0.32) * 0.07,
        Math.min(1, delta * 1.5),
      );
      group.current.position.y = Math.sin(clock.elapsedTime * 1.1) * 0.012;
    }
    if (mouth.current) {
      mouth.current.scale.y = THREE.MathUtils.lerp(
        mouth.current.scale.y,
        talking ? 0.035 + Math.min(1, mouthOpen) * 0.13 : 0.035,
        Math.min(1, delta * 10),
      );
    }
  });

  return (
    <group ref={group}>
      <mesh position={[0, -1.02, 0]} castShadow>
        <capsuleGeometry args={[0.53, 0.72, 8, 18]} />
        <meshStandardMaterial color={palette.shirt} roughness={0.78} />
      </mesh>
      <mesh position={[0, -0.22, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.22, 0.48, 24]} />
        <meshStandardMaterial color={palette.skin} roughness={0.82} />
      </mesh>
      <mesh position={[0, 0.55, 0]} castShadow>
        <sphereGeometry args={[0.72, 32, 24]} />
        <meshStandardMaterial color={palette.skin} roughness={0.82} />
      </mesh>
      <mesh position={[0, 1.02, -0.04]} castShadow>
        <sphereGeometry args={[0.73, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.43]} />
        <meshStandardMaterial color={palette.hair} roughness={0.9} />
      </mesh>
      {localAvatarId === 'emily' ? <>
        <mesh position={[-0.58, 0.45, -0.02]} scale={[0.2, 0.62, 0.53]} castShadow>
          <sphereGeometry args={[1, 24, 20]} />
          <meshStandardMaterial color={palette.hair} roughness={0.9} />
        </mesh>
        <mesh position={[0.58, 0.45, -0.02]} scale={[0.2, 0.62, 0.53]} castShadow>
          <sphereGeometry args={[1, 24, 20]} />
          <meshStandardMaterial color={palette.hair} roughness={0.9} />
        </mesh>
      </> : null}
      {[-0.25, 0.25].map(x => (
        <group key={x} position={[x, 0.66, 0.61]}>
          <mesh>
            <sphereGeometry args={[0.075, 16, 12]} />
            <meshStandardMaterial color="#f8f6f1" roughness={0.55} />
          </mesh>
          <mesh position={[0, 0, 0.055]}>
            <sphereGeometry args={[0.035, 12, 10]} />
            <meshStandardMaterial color="#27333d" roughness={0.45} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.49, 0.69]} scale={[0.075, 0.12, 0.09]}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshStandardMaterial color="#c59377" roughness={0.85} />
      </mesh>
      <mesh ref={mouth} position={[0, 0.28, 0.655]} scale={[1, 0.035, 1]}>
        <sphereGeometry args={[0.16, 20, 12]} />
        <meshStandardMaterial color="#6e3540" roughness={0.65} />
      </mesh>
    </group>
  );
}

function AvatarScene({
  talking,
  mouthOpen,
  modelUrl,
  localAvatarId,
}: {
  talking: boolean;
  mouthOpen: number;
  modelUrl?: string;
  localAvatarId: LocalAvatarId;
}) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      camera={{ position: [0, 0.05, 5], fov: 35, near: 0.1, far: 100 }}
    >
      <color attach="background" args={['#101321']} />
      <ambientLight intensity={1.1} />
      <hemisphereLight args={['#e6efff', '#2b213d', 1.25]} />
      <directionalLight position={[3, 5, 4]} intensity={2.1} castShadow shadow-mapSize={[1024, 1024]} />
      <directionalLight position={[-3, 2, -1]} intensity={1.0} color="#b8a4ff" />
      <Suspense fallback={null}>
        {modelUrl
          ? <RealHuman talking={talking} mouthOpen={mouthOpen} url={modelUrl} />
          : <StarterHuman talking={talking} mouthOpen={mouthOpen} localAvatarId={localAvatarId} />}
      </Suspense>
      <OrbitControls
        makeDefault
        target={[0, 0, 0]}
        enablePan={false}
        enableDamping
        minDistance={2.7}
        maxDistance={8}
        minPolarAngle={Math.PI * 0.2}
        maxPolarAngle={Math.PI * 0.8}
      />
    </Canvas>
  );
}

class AvatarSceneBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <div className="human-avatar human-avatar-error" role="alert">Could not load this 3D avatar model. Check the GLB and try again.</div>;
    }
    return this.props.children;
  }
}

export default function Human3D({
  talking = false,
  mouthOpen = 0,
  color = '#4dd9ec',
  modelUrl,
  localAvatarId = 'alex',
}: {
  talking?: boolean;
  mouthOpen?: number;
  color?: string;
  modelUrl?: string;
  localAvatarId?: LocalAvatarId;
}) {
  const [webglAvailable, setWebglAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    setWebglAvailable(supportsWebGL2());
  }, []);

  if (webglAvailable === null) {
    return <div className="human-avatar human-avatar-error" role="status">Loading 3D avatar…</div>;
  }

  if (!webglAvailable) {
    // Keep speech-driven feedback usable even when WebGL 2 is blocked by
    // GPU settings, remote desktop environments or browser restrictions.
    const open = Math.min(1, Math.max(0, mouthOpen));
    return (
      <div className="human-avatar human-avatar-fallback" role="img"
        aria-label={`2D ECHO avatar preview${talking ? ', reacting to speech' : ''}`}
        style={{ '--avatar-accent': color } as React.CSSProperties}>
        <div className="human-avatar-fallback-face" aria-hidden="true">
          <span className="human-avatar-fallback-eye left" />
          <span className="human-avatar-fallback-eye right" />
          <span className="human-avatar-fallback-mouth"
            style={{ height: `${Math.round(5 + open * 26)}px`, width: `${Math.round(32 + open * 5)}px` }} />
        </div>
        <div className="human-avatar-fallback-caption">
          <strong>2D preview active</strong>
          <span>The preview reacts to ECHO's generated speech. For an imported 3D GLB, enable hardware graphics acceleration and WebGL 2.</span>
          <span className="human-avatar-fallback-details">3D rendering is unavailable in this browser session. Photorealistic video avatars require a separate provider connection.</span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={talking ? 'human-avatar talking' : 'human-avatar'}
      aria-label={`Interactive 3D human avatar${talking ? ', speaking' : ''}`}
      style={{ '--avatar-accent': color } as React.CSSProperties}
    >
      <AvatarSceneBoundary key={modelUrl || 'starter'}>
        <AvatarScene
          talking={talking}
          mouthOpen={mouthOpen}
          modelUrl={modelUrl}
          localAvatarId={localAvatarId}
        />
      </AvatarSceneBoundary>
    </div>
  );
}
