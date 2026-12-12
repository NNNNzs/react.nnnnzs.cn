export const COLLECTION_HOME_BACKGROUND_KEYS = {
  day: 'collections.home.background.day',
  night: 'collections.home.background.night',
} as const;

/** 判断配置变更是否会影响合集首页视觉。 */
export function isCollectionHomeVisualKey(key: unknown): boolean {
  return typeof key === 'string'
    && Object.values(COLLECTION_HOME_BACKGROUND_KEYS).includes(
      key as typeof COLLECTION_HOME_BACKGROUND_KEYS[keyof typeof COLLECTION_HOME_BACKGROUND_KEYS],
    );
}
