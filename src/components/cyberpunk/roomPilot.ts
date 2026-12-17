'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { HomepageSceneVariant } from './theme';
import type manifest from '../../../public/models/room-pilot/v1/manifest.json';

type Manifest = typeof manifest;
type Asset = Manifest['model'];
type Lighting = {
  light: THREE.Texture;
  environment: THREE.Texture;
  intensity: number;
  environmentScale: number;
};
type Model = { scene: THREE.Group; receivers: THREE.MeshStandardMaterial[]; fixture: THREE.MeshStandardMaterial };
export type RoomPilot = Model & Lighting & { variant: HomepageSceneVariant };

export interface PilotLightingOverrides {
  directDiffuseMix?: number;
  bakedScale?: number;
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

function prepareModel(scene: THREE.Group, config: Manifest): Model {
  const materials = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const bindings = Object.entries(config.receivers).map(([name, material]) => {
    const mesh = scene.getObjectByName(name);
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)
        || mesh.material.name !== material || !mesh.geometry.getAttribute('uv1')) {
      throw new Error(`样板光照绑定不匹配 ${name}`);
    }
    return mesh;
  });
  const fixture = scene.getObjectByName('work_area_cyan_fixture');
  if (!(fixture instanceof THREE.Mesh) || !(fixture.material instanceof THREE.MeshStandardMaterial)) {
    throw new Error('缺少工作区灯槽');
  }

  // 动态托盘与静态柜架共享原材质，只给静态节点使用带图集的副本。
  for (const mesh of bindings) {
    const source: THREE.MeshStandardMaterial = mesh.material;
    let material = materials.get(source);
    if (!material) {
      material = source.clone();
      attachBakedDiffuseShader(material);
      materials.set(source, material);
    }
    mesh.material = material;
  }
  return { scene, receivers: [...materials.values()], fixture: fixture.material };
}

export function applyPilotLighting(pilot: RoomPilot, overrides?: PilotLightingOverrides) {
  const { receivers, fixture, light, environment, intensity } = pilot;
  const activeVariant = overrides?.themeVariant ?? pilot.variant;
  const directDiffuseMix = overrides?.directDiffuseMix ?? 0;
  const bakedScale = overrides?.bakedScale ?? 1;
  for (const material of receivers) {
    material.lightMap = light;
    material.lightMapIntensity = intensity * bakedScale;
    material.envMap = environment;
    material.envMapIntensity = pilot.environmentScale;
    const uniform = material.userData.directDiffuseMix as { value: number } | undefined;
    if (uniform) uniform.value = directDiffuseMix;
    material.needsUpdate = true;
  }
  fixture.emissive.set('#20dfff');
  fixture.emissiveIntensity = activeVariant === 'night' ? 2.4 : 0;
}

// 一个 Canvas 生命周期内最多缓存一份模型和两套光照，卸载时释放全部资源。
function createPilotLoader() {
  const abort = new AbortController();
  const { signal } = abort;
  const resources = new Set<THREE.Material | THREE.Texture | THREE.BufferGeometry>();
  const textures = new Map<string, Promise<THREE.Texture>>();
  const config = import('../../../public/models/room-pilot/v1/manifest.json').then(module => module.default);

  function own<T extends THREE.Material | THREE.Texture | THREE.BufferGeometry>(resource: T): T {
    if (signal.aborted) resource.dispose();
    else resources.add(resource);
    return resource;
  }

  async function fetchAsset(asset: Asset) {
    // 拼接内容哈希作为版本查询参数，避免 CDN / 浏览器旧缓存与新 manifest 的 SRI 校验冲突。
    const version = encodeURIComponent(asset.integrity.replace(/^sha256-/, '').slice(0, 12));
    const url = `/models/room-pilot/v1/${asset.file}?v=${version}`;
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
          const timer = window.setTimeout(resolve, delay);
          signal.addEventListener('abort', () => {
            window.clearTimeout(timer);
            reject(signal.reason);
          }, { once: true });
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

  const model = config.then(async (data) => {
    const [{ GLTFLoader }, buffer] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      fetchAsset(data.model).then(response => response.arrayBuffer()),
    ]);
    signal.throwIfAborted();
    const { scene } = await new GLTFLoader().parseAsync(buffer, '');
    scene.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      own(mesh.geometry);
      const materials: THREE.Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        own(material);
        if (material instanceof THREE.MeshStandardMaterial && material.map) own(material.map);
      }
    });
    signal.throwIfAborted();
    const prepared = prepareModel(scene, data);
    prepared.receivers.forEach(own);
    return prepared;
  });

  async function loadLighting(variant: HomepageSceneVariant) {
    const data = await config;
    const files = data[variant];
    const [light, environment] = await Promise.all([cachedTexture(files.light), cachedTexture(files.environment)]);
    signal.throwIfAborted();
    light.channel = data.uvChannel;
    light.flipY = data.flipY;
    light.generateMipmaps = false;
    light.minFilter = THREE.LinearFilter;
    environment.mapping = THREE.EquirectangularReflectionMapping;
    return { light, environment, intensity: Math.PI * files.lightScale, environmentScale: data.environmentScale };
  }

  return {
    async load(variant: HomepageSceneVariant): Promise<RoomPilot> {
      const [room, theme] = await Promise.all([model, loadLighting(variant)]);
      return { ...room, ...theme, variant };
    },
    dispose() {
      abort.abort();
      textures.clear();
      resources.forEach(resource => resource.dispose());
      resources.clear();
    },
  };
}

export function useRoomPilot(requested: HomepageSceneVariant) {
  const loader = useRef<ReturnType<typeof createPilotLoader> | null>(null);
  const loaded = useRef(false);
  const failedInitial = useRef(false);
  // undefined 等待首次载入，null 表示首次载入失败。切换主题失败时保留上次成功的完整主题。
  const [pilot, setPilot] = useState<RoomPilot | null | undefined>(undefined);
  useEffect(() => {
    const current = createPilotLoader();
    loader.current = current;
    return () => {
      loader.current = null;
      current.dispose();
    };
  }, []);

  useEffect(() => {
    const current = loader.current;
    if (!current || failedInitial.current) return;
    let cancelled = false;
    current.load(requested).then((room) => {
      if (cancelled) return;
      loaded.current = true;
      setPilot(room);
    }).catch((error: unknown) => {
      if (cancelled) return;
      console.error('[room-pilot] 场景资源加载失败', error);
      if (loaded.current) return;
      failedInitial.current = true;
      setPilot(null);
    });
    return () => { cancelled = true; };
  }, [requested]);
  return pilot;
}
