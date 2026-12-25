'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { HomepageSceneVariant } from './theme';
import { assembleInOrder } from './roomAssemblyQueue';
import { stageRoomPart, type RoomPartVisibilityGate } from './roomPartVisibility';
import assembly from '../../../public/models/room-pilot/v1/assembly/manifest.json';
import manifest from '../../../public/models/room-pilot/v1/manifest.json';

type Manifest = typeof manifest;
type Asset = Manifest['model'];
type Lighting = {
  light: THREE.Texture | null;
  environment: THREE.Texture | null;
  intensity: number;
  environmentScale: number;
};
export interface AssemblyPart {
  id: string;
  scene: THREE.Group;
  visibilityGate: RoomPartVisibilityGate;
  bounds: { center: [number, number, number]; minY: number; width: number; depth: number; height: number };
}
type Model = { scene: THREE.Group; receivers: THREE.MeshStandardMaterial[]; fixture: THREE.MeshStandardMaterial | null };
export type RoomPilot = Model & Lighting & {
  variant: HomepageSceneVariant; parts: AssemblyPart[]; total: number; failed: string[]; loading: boolean;
};
export interface PilotLightingOverrides {
  directDiffuseMix?: number;
  bakedScale?: number;
  enableLightmap?: boolean;
  themeVariant?: HomepageSceneVariant;
}

// 复用 Three.js 标准材质的法线、高光和环境反射，默认只替换静态漫反射；
// 在太阳光照实验模式下可通过 uDirectDiffuseMix 叠加实时直射漫反射。
// Cycles 输出白色漫反射面的出射亮度，Three.js 的 Lambert 项会再除以 π。
function attachBakedDiffuseShader(material: THREE.MeshStandardMaterial) {
  const uniform = { value: 0 };
  material.userData.directDiffuseMix = uniform;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDirectDiffuseMix = uniform;
    shader.fragmentShader = `uniform float uDirectDiffuseMix;\n${shader.fragmentShader}`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
    #ifdef USE_LIGHTMAP
      reflectedLight.directDiffuse *= uDirectDiffuseMix;
      irradiance = lightMapIrradiance;
      iblIrradiance = vec3(0.0);
    #endif
    #include <lights_fragment_end>
  `);
  };
  material.customProgramCacheKey = () => 'room-pilot-diffuse-v2';
}

function preparePart(scene: THREE.Group): Model {
  const materials = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const receivers: Record<string, string> = manifest.receivers;
  scene.traverse(mesh => {
    const expected = receivers[mesh.name];
    if (!expected) return;
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)
        || mesh.material.name !== expected || !mesh.geometry.getAttribute('uv1')) {
      throw new Error(`分片光照绑定不匹配 ${mesh.name}`);
    }
    const source = mesh.material;
    let copy = materials.get(source);
    if (!copy) {
      copy = source.clone();
      attachBakedDiffuseShader(copy);
      materials.set(source, copy);
    }
    mesh.material = copy;
  });
  const fixture = scene.getObjectByName('work_area_cyan_fixture');
  if (fixture && (!(fixture instanceof THREE.Mesh) || !(fixture.material instanceof THREE.MeshStandardMaterial))) {
    throw new Error('工作区灯槽材质异常');
  }
  return { scene, receivers: [...materials.values()], fixture: fixture instanceof THREE.Mesh ? fixture.material : null };
}

export function applyPilotLighting(pilot: RoomPilot, overrides?: PilotLightingOverrides) {
  const { receivers, fixture, light, environment, intensity } = pilot;
  const activeVariant = overrides?.themeVariant ?? pilot.variant;
  const enableLightmap = overrides?.enableLightmap ?? true;
  const directDiffuseMix = overrides?.directDiffuseMix ?? 0;
  const bakedScale = overrides?.bakedScale ?? 1;
  for (const material of receivers) {
    material.lightMap = enableLightmap ? light : null;
    material.lightMapIntensity = enableLightmap ? intensity * bakedScale : 0;
    material.envMap = environment;
    material.envMapIntensity = pilot.environmentScale;
    const uniform = material.userData.directDiffuseMix as { value: number } | undefined;
    if (uniform) uniform.value = enableLightmap ? directDiffuseMix : 1;
    material.needsUpdate = true;
  }
  if (!fixture) return;
  fixture.emissive.set('#20dfff');
  fixture.emissiveIntensity = activeVariant === 'night' ? 2.4 : 0;
}

type PartSpec = (typeof assembly.parts)[number];
const sharedImages: Record<string, Asset> = assembly.images;

function createPilotLoader(publish: (snapshot: RoomPilot) => void) {
  const abort = new AbortController();
  const { signal } = abort;
  const scene = new THREE.Group();
  const parts: AssemblyPart[] = [];
  const resources = new Set<THREE.Material | THREE.Texture | THREE.BufferGeometry>();
  const bitmaps = new Set<ImageBitmap>();
  const urls = new Set<string>();
  const images = new Map<string, Promise<string>>();
  const textures = new Map<string, Promise<THREE.Texture>>();
  const failed = new Set<string>();
  const receivers: THREE.MeshStandardMaterial[] = [];
  let fixture: THREE.MeshStandardMaterial | null = null;
  let requested: HomepageSceneVariant = 'night';
  let applied: HomepageSceneVariant | undefined;
  let lighting: Lighting = { light: null, environment: null, intensity: 0, environmentScale: 0 };
  let loading = false;
  let geometryFinished = false;
  let generation = 0;
  let lightingBusy = false;
  function emit() {
    if (!signal.aborted) publish({ scene, receivers, fixture, ...lighting, variant: applied ?? requested,
      parts: [...parts], total: assembly.parts.length, failed: [...failed], loading: loading || lightingBusy });
  }
  function own<T extends THREE.Material | THREE.Texture | THREE.BufferGeometry>(resource: T): T {
    if (signal.aborted) resource.dispose();
    else resources.add(resource);
    return resource;
  }

  async function fetchAsset(asset: Asset, subdir = '') {
    // 拼接内容哈希作为版本查询参数，避免 CDN / 浏览器旧缓存与新 manifest 的 SRI 校验冲突。
    const version = encodeURIComponent(asset.integrity.replace(/^sha256-/, '').slice(0, 12));
    const url = `/models/room-pilot/v1/${subdir}${asset.file}?v=${version}`;
    const retryDelays = [400, 1000, 2000];
    let lastError: unknown;

    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      signal.throwIfAborted();
      try {
        const response = await fetch(url, {
          signal,
          integrity: asset.integrity,
        });
        if (!response.ok) throw new Error(`${asset.file} HTTP ${response.status}`);
        return response;
      } catch (error: unknown) {
        if (signal.aborted) throw error;
        lastError = error;
        const delay = retryDelays[attempt];
        if (delay === undefined) break;
        await new Promise<void>((resolve, reject) => {
          const stop = () => { window.clearTimeout(timer); reject(signal.reason); };
          const timer = window.setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, delay);
          signal.addEventListener('abort', stop, { once: true });
        });
      }
    }
    throw lastError;
  }

  async function loadTexture(asset: Manifest['day']['light']) {
    const blob = await (await fetchAsset(asset)).blob();
    const url = URL.createObjectURL(blob);
    try {
      const texture = await new THREE.TextureLoader().loadAsync(url);
      const image = texture.image as HTMLImageElement;
      if (image.width !== asset.size[0] || image.height !== asset.size[1]) {
        texture.dispose();
        throw new Error(asset.file);
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      return own(texture);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function cachedTexture(asset: Manifest['day']['light']) {
    const cached = textures.get(asset.file);
    if (cached) return cached;
    const pending = loadTexture(asset).catch((error: unknown) => {
      textures.delete(asset.file);
      throw error;
    });
    textures.set(asset.file, pending);
    return pending;
  }

  function sharedImage(name: string) {
    let pending = images.get(name);
    if (!pending) {
      const asset = sharedImages[name];
      if (!asset) throw new Error(`未知分片贴图 ${name}`);
      pending = fetchAsset(asset, 'assembly/').then(r => r.blob()).then(blob => {
        signal.throwIfAborted();
        const url = URL.createObjectURL(blob);
        urls.add(url);
        return url;
      }).catch((error: unknown) => { images.delete(name); throw error; });
      images.set(name, pending);
    }
    return pending;
  }

  async function loadPart(spec: PartSpec) {
    const [{ GLTFLoader }, buffer, mappings] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      fetchAsset(spec, 'assembly/').then(r => r.arrayBuffer()),
      Promise.all(spec.images.map(async name => [name, await sharedImage(name)] as const)),
    ]);
    signal.throwIfAborted();
    const lookup = new Map(mappings);
    const manager = new THREE.LoadingManager().setURLModifier(url => {
      const local = lookup.get(url);
      if (!local) throw new Error(`分片引用未声明的资源 ${url}`);
      return local;
    });
    const { scene: part } = await new GLTFLoader(manager).parseAsync(buffer, '');
    part.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return;
      own(mesh.geometry);
      for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) {
            own(value);
            if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) {
              if (signal.aborted) value.image.close(); else bitmaps.add(value.image);
            }
          }
        }
        own(material);
      }
    });
    signal.throwIfAborted();
    const prepared = preparePart(part);
    prepared.receivers.forEach(own);
    return prepared;
  }

  async function updateLighting() {
    const gen = ++generation;
    const variant = requested;
    const files = manifest[variant];
    if (!geometryFinished || signal.aborted) return;
    if (applied === variant) { lightingBusy = false; failed.delete('lighting'); emit(); return; }
    lightingBusy = true;
    emit();
    try {
      const [light, environment] = await Promise.all([cachedTexture(files.light), cachedTexture(files.environment)]);
      if (signal.aborted || gen !== generation) return;
      light.channel = manifest.uvChannel;
      light.flipY = manifest.flipY;
      light.generateMipmaps = false;
      light.minFilter = THREE.LinearFilter;
      environment.mapping = THREE.EquirectangularReflectionMapping;
      applied = variant;
      lighting = { light, environment, intensity: Math.PI * files.lightScale, environmentScale: manifest.environmentScale };
      failed.delete('lighting');
    } catch {
      if (gen === generation && !signal.aborted) failed.add('lighting');
    } finally {
      if (gen === generation) { lightingBusy = false; emit(); }
    }
  }

  async function run() {
    if (loading || signal.aborted) return;
    loading = true;
    emit();
    const pending = assembly.parts.filter(spec => !parts.some(p => p.id === spec.id));
    await assembleInOrder(pending, loadPart, (spec, part) => {
      part.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(part.scene);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const bounds = { center: center.toArray() as [number, number, number], minY: box.min.y,
        width: Math.max(.15, size.x), depth: Math.max(.15, size.z), height: Math.max(.03, size.y) };
      const visibilityGate = stageRoomPart(scene, part.scene);
      receivers.push(...part.receivers);
      fixture = part.fixture ?? fixture;
      parts.push({ id: spec.id, scene: part.scene, visibilityGate, bounds });
      failed.delete(spec.id);
      emit();
    }, (spec, reason) => {
      console.error('[room-assembly]', spec.id, reason);
      failed.add(spec.id); emit();
    }, signal);
    if (signal.aborted) return;
    loading = false;
    geometryFinished = true;
    await updateLighting();
  }
  return {
    run,
    theme(variant: HomepageSceneVariant) { requested = variant; void updateLighting(); },
    dispose() {
      abort.abort();
      resources.forEach(resource => resource.dispose());
      bitmaps.forEach(bitmap => bitmap.close());
      urls.forEach(url => URL.revokeObjectURL(url));
      scene.clear();
    },
  };
}

export function useRoomPilot(requested: HomepageSceneVariant) {
  const loader = useRef<ReturnType<typeof createPilotLoader> | null>(null);
  const [pilot, setPilot] = useState<RoomPilot>();
  useEffect(() => {
    const current = createPilotLoader(setPilot);
    loader.current = current;
    void current.run();
    return () => { loader.current = null; current.dispose(); };
  }, []);
  useEffect(() => { loader.current?.theme(requested); }, [requested]);
  const retry = useCallback(() => { void loader.current?.run(); }, []);
  return { pilot, retry };
}
