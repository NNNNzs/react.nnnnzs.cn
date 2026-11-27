import { getSiteUrl } from './site-url';

export function getRssBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || getSiteUrl()).replace(/\/$/, '');
}

export function getRssPostUrl(baseUrl: string, path: string): string {
  return `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}
