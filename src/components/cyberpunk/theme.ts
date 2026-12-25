'use client';

export type HomepageSceneVariant = 'day' | 'night';

export interface HomepageThemePreset {
  variant: HomepageSceneVariant;
  background: string;
  overlay: 'minimal' | 'hud';
  weather: 'clear' | 'rain';
  scene: {
    fogColor: string;
    fogNear: number;
    fogFar: number;
    wallColor: string;
    floorColor: string;
    floorRoughness: number;
    floorMetalness: number;
  };
  postProcessing: {
    bloomThreshold: number;
    bloomSmoothing: number;
    bloomIntensity: number;
    vignetteDarkness: number;
  };
  camera: {
    position: [number, number, number];
    fov: number;
  };
}

export const HOMEPAGE_THEME_PRESETS: Record<HomepageSceneVariant, HomepageThemePreset> = {
  day: {
    variant: 'day',
    background: '#f8fafc',
    overlay: 'minimal',
    weather: 'clear',
    scene: {
      fogColor: '#f8fafc',
      fogNear: 26,
      fogFar: 68,
      wallColor: '#e4eaf1',
      floorColor: '#b58b5f',
      floorRoughness: 0.82,
      floorMetalness: 0.04,
    },
    postProcessing: {
      bloomThreshold: 0.82,
      bloomSmoothing: 0.85,
      bloomIntensity: 0.04,
      vignetteDarkness: 0.16,
    },
    camera: {
      position: [-2.85, 2.2, 2.9],
      fov: 68,
    },
  },
  night: {
    variant: 'night',
    background: '#050611',
    overlay: 'hud',
    weather: 'rain',
    scene: {
      fogColor: '#050611',
      fogNear: 18,
      fogFar: 48,
      wallColor: '#0d0d1a',
      floorColor: '#121218',
      floorRoughness: 0.65,
      floorMetalness: 0.35,
    },
    postProcessing: {
      bloomThreshold: 0.54,
      bloomSmoothing: 0.65,
      bloomIntensity: 0.56,
      vignetteDarkness: 0.28,
    },
    camera: {
      position: [-2.85, 2.2, 2.9],
      fov: 68,
    },
  },
};
