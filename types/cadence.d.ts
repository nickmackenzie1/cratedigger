// The plugin API, as public/core.js makeApi() builds it (user, 2026-11-17: type checking without a build step).
// `npm run typecheck` (scripts/typecheck.mjs) runs tsc over public/plugins/*.js with these types and fails on a plugin
// using a part of the API that doesn't exist (a typo, a renamed call, a removed one). Nothing is compiled: the app runs
// the same JavaScript as before. When you add to makeApi(), add it here too (the check reminds you: a plugin using
// the new call fails until it's declared).

type CadenceHtml = string;
interface CadenceSearchHit { title: string; k?: string; run(): any }

interface CadenceIslandHandle { update(...a: any[]): void; done(p?: any): void; dismiss(): void; [k: string]: any }
interface CadenceApiIsland {
  available(): boolean;
  notify(n: any): any;
  show(n: any): CadenceIslandHandle;
  celebrate(n: any): CadenceIslandHandle;
  progress(key: string, title: string, o?: any): CadenceIslandHandle;
  live(key: string, l: any): any;
  clear(key: string): any;
}
interface CadenceApiUi {
  /** placeholder outlines (a title line and `cards` cards) while a page or section is on its way */
  skeleton(cards?: number, label?: string): string;
  icon(name: string, ...a: any[]): CadenceHtml;
  reducedMotion(): boolean;
  toast(msg: string, actions?: any[], opts?: any): any;
  ask(...a: any[]): any;
  refreshSide(): void;
  colorMode(): 'dark' | 'light';
  setColorMode(m: string): void;
  /** Settings, on a tab: 'general' | 'plugins' | 'connections' | 'dev' | 'data' */
  openSettings(tab?: string): void;
  pointer(): { x: number; y: number; [k: string]: any };
  faviconUrl(domain: string, v?: any): string;
  logo(site: string, opts?: { img?: string; size?: number; cls?: string }): CadenceHtml;
  navigate(route: string): void;
  refresh(): void;
  copy(text: string, ...a: any[]): any;
  esc(s: any): string;
  modal(...a: any[]): any;
  close(): void;
  currentRoute(): string;
  empty(title: string, sub?: string, icon?: string, small?: boolean): CadenceHtml;
}
interface CadenceApiSystem {
  space: string; mode: 'nas' | 'claude' | 'local'; status: any; lastSyncAt: number | null; latency: number | null;
  health: any; version: string; plugins: number;
}
interface CadenceApiUtil {
  ymd(d: Date): string; fmtDate(...a: any[]): string; addDays(...a: any[]): any;
  todayKey(): string; fromYmd(s: string): Date; fmtTime(...a: any[]): string;
}
interface CadenceApi {
  readonly pluginId: string;
  on(ev: string, fn: (...a: any[]) => any): void;
  commands: { add(c: { title: string; hint?: string; /** a Lucide icon name, shown before the title */ icon?: string; run: (api?: CadenceApi) => any; [k: string]: any }): void };
  search: { add(fn: (q: string) => CadenceSearchHit[] | Promise<CadenceSearchHit[]>): void };
  views: { add(v: { id: string; title: string; render: (el: HTMLElement, ...a: any[]) => any; [k: string]: any }): void };
  db: { snapshot(): any };
  island: CadenceApiIsland;
  notify(n: { title: string; [k: string]: any }): any;
  onSettings(fn: () => any): void;
  plugins: { enabled(id: string): boolean; list(): { id: string; name: string; enabled: boolean }[] };
  space(): string;
  system(): CadenceApiSystem;
  ui: CadenceApiUi;
  storage: { get(key: string): any; set(key: string, value: any): void };
  /** GET a NAS address, showing this device's last copy first: onData(copy, {stale:true}) right away (synchronously),
   *  then onData(fresh, {stale:false}) when it arrives and differs. Resolves with the fresh answer (or the copy on error). */
  cached(url: string, onData: (v: any, info: { stale: boolean }) => any, o?: { max?: number }): Promise<any>;
  settings(): any;
  util: CadenceApiUtil;
}
interface CadencePluginDef {
  id: string;
  name?: string;
  setup(api: CadenceApi): any;
  settings?(api: CadenceApi): any;
  [k: string]: any;
}
interface CadenceGlobal {
  readonly version: string;
  registerPlugin(def: CadencePluginDef): void;
  notify(n: { title: string; [k: string]: any }): any;
}
declare var Cadence: CadenceGlobal;
interface Window { Cadence: CadenceGlobal; [k: string]: any }
// shared helpers other scripts put on window (each plugin checks they exist before using them)
declare var CadenceKit: any;
declare var LifeKit: any;
// the app's name (THING, or CRATE DIGGER from window.CADENCE_APP), set by core.js for plugins' plain words
declare var CadenceAppName: string;
declare var LZString: any;
// Chrome's Document Picture-in-Picture (the visualizer's "Pop out"); not in TypeScript's DOM types yet
declare var documentPictureInPicture: any;
// the Claude artifact runtime (core.js uses it only when window.claude exists)
declare var claude: any;

// idiomorph (vendor/idiomorph.min.js): redraws that change only what changed
declare const Idiomorph: { morph(el: Element, html: string | Element, opts?: any): any };
