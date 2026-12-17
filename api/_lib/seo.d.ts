export const INDEXNOW_KEY: string;
export interface SeoRefreshResult {
  ok: boolean;
  changed?: number;
  rebuild?: string;
  indexnow?: { status: number; sent: number; skipped?: string; error?: string };
  error?: string;
}
export function seoRefresh(): Promise<SeoRefreshResult>;
export function loadSitemapData(): Promise<{
  collections: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  posts: Array<Record<string, unknown>>;
  pages: Array<{ slug: string }>;
  lastmods: Map<string, string>;
  supabaseUrl: string;
}>;
