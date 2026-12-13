import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import type { AssetRegistry } from '@forgeax/engine/assets-runtime';
import { audioContribution } from '@forgeax/engine/audio';
import { uiAssetContribution, type UiAsset } from '@forgeax/engine/ui';
import type { Plugin } from '@forgeax/engine/plugin';
import { ok } from '@forgeax/engine/types';

import type {} from '@forgeax/engine/app';
import { BGM, type BgmId } from '../../src/data/sounds.ts';
import { createGuideUi } from './guide-controller.ts';
import { preferRawMouseLock } from './raw-mouse-lock.ts';
import { LOADING_PATTERNS } from './registry.ts';
import { STAGE } from './tokens.ts';

function fitGameViewport(uiRoot: HTMLElement | undefined): () => void {
  const shell = uiRoot?.parentElement;
  if (uiRoot?.id !== 'game-ui' || shell?.id !== 'app-shell' || !shell.querySelector(':scope > canvas#app')) {
    return () => {};
  }

  // The generated shell contains both the engine canvas and the UI overlay.
  const doc = uiRoot.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = `
    body:has(> #app-shell[data-salvage-viewport]) { background: #000; }
    #app-shell[data-salvage-viewport] {
      position: absolute;
      inset: 0;
      margin: auto;
      width: min(100dvw, calc(100dvh * ${STAGE.width} / ${STAGE.height}));
      height: min(100dvh, calc(100dvw * ${STAGE.height} / ${STAGE.width}));
    }
  `;
  shell.dataset.salvageViewport = '';
  doc.head.append(style);
  return () => {
    style.remove();
    delete shell.dataset.salvageViewport;
  };
}

function installGameCursor(host: HTMLElement): () => void {
  const doc = host.ownerDocument;
  const url = new URL('./pointer.svg', import.meta.url);
  const cursor = `cursor: url("${url.href}") 4 3, auto !important;`;
  const shellStyle = doc.createElement('style');
  shellStyle.textContent = `#app-shell, #app-shell * { ${cursor} }`;
  const uiStyle = doc.createElement('style');
  uiStyle.textContent = `:host, * { ${cursor} }`;
  doc.head.append(shellStyle);
  host.shadowRoot!.append(uiStyle);
  return () => {
    shellStyle.remove();
    uiStyle.remove();
  };
}

async function loadBarlowCondensed(fonts: FontFaceSet): Promise<() => void> {
  const extraBold = new URL('./fonts/BarlowCondensed-ExtraBold.woff2', import.meta.url);
  const black = new URL('./fonts/BarlowCondensed-Black.woff2', import.meta.url);
  const faces = await Promise.all([
    new FontFace('Barlow Condensed', `url("${extraBold.href}")`, { weight: '800' }).load(),
    new FontFace('Barlow Condensed', `url("${black.href}")`, { weight: '900' }).load(),
  ]);
  for (const face of faces) fonts.add(face);
  return () => {
    for (const face of faces) fonts.delete(face);
  };
}

/**
 * 引擎 UI 导入器将所有伴随文件标记为 stream（打包为 *.svg.bin 并以 application/octet-stream 提供服务），
 * 导致浏览器拒绝解码 <img> 中的 SVG。此处仅将 image/svg+xml 的流式地址水合为原始字节，
 * 以便 mountUi / createUiResourceResolver 按官方 data:image/svg+xml;base64 通道解析。
 */
async function hydrateSvgResources(resources: Record<string, NonNullable<UiAsset['resources']>[string]>, keys: readonly string[]): Promise<void> {
  const svgEntries = keys.filter(
    key => resources[key]?.mediaType === 'image/svg+xml' && 'url' in resources[key],
  );
  await Promise.all(
    svgEntries.map(async key => {
      const res = resources[key];
      if (!('url' in res)) return;
      const response = await fetch(res.url);
      if (!response.ok) {
        throw new Error(`Failed to load UI SVG companion ${key}: ${response.status} ${response.statusText}`);
      }
      resources[key] = { mediaType: res.mediaType, bytes: new Uint8Array(await response.arrayBuffer()) };
    }),
  );
}

export const ui: Plugin.Object<{ readonly guide: string; readonly music: Record<BgmId, string> }> = {
  name: 'game-3d/ui',
  inject: ['assets', 'gameHost'],
  async apply(ctx, config) {
    const assets = ctx.get('assets') as unknown as AssetRegistry;
    await ctx.effect(async function* () {
      const host = ctx.gameHost!;
      yield fitGameViewport(host.uiRoot);
      const lease = assets.installDecoder(uiAssetContribution.kind, uiAssetContribution.decoder);
      yield () => lease.dispose();
      const audioLease = assets.installDecoder(audioContribution.kind, audioContribution.decoder);
      yield () => audioLease.dispose();
      const music = new Map<BgmId, string>();
      let musicDisposed = false;
      yield () => {
        musicDisposed = true;
        for (const url of music.values()) URL.revokeObjectURL(url);
      };
      const preloadMusic = async () => {
        await Promise.all((Object.keys(BGM) as BgmId[]).map(async id => {
          const result = await assets.load(config.music[id], audioContribution.kind);
          if (!result.ok) {
            ctx.logger.error('Salvage BGM asset load failed', id, result.error);
            return;
          }
          try {
            if (musicDisposed) return;
            const { bytes, mediaType } = assets.read(result.value).unwrap();
            if (!bytes) throw new Error('Expected buffered OGG bytes: ' + id);
            music.set(id, URL.createObjectURL(new Blob([bytes.slice()], { type: mediaType })));
          } finally {
            assets.release(result.value).unwrap();
          }
        }));
      };
      const loaded = await assets.load(config.guide, uiAssetContribution.kind);
      if (!loaded.ok) throw loaded.error;
      yield () => assets.release(loaded.value).unwrap();
      const asset = assets.read(loaded.value).unwrap();
      const resources = { ...asset.resources };
      const loadingKeys = Object.values(LOADING_PATTERNS);
      const deferredKeys = Object.keys(resources).filter(key => !loadingKeys.some(pattern => pattern === key));
      const [releaseFonts] = await Promise.all([
        loadBarlowCondensed(document.fonts),
        hydrateSvgResources(resources, loadingKeys),
      ]);
      yield releaseFonts;
      const ui = await createGuideUi({ ...asset, resources }, host, undefined,
        () => hydrateSvgResources(resources, deferredKeys),
        { preload: preloadMusic, urlFor: id => music.get(id) });
      yield () => ui.dispose();
      yield installGameCursor(ui.host);
      yield preferRawMouseLock(ui.host.ownerDocument);
    });
  },
};

export default definePack({
  schemaVersion: '2.0.0', plugins: true,
  packageId: definePackageId('019fb7ce-3d00-7000-8000-000000000000'),
  build: () => ok({
    'plugin/host': {
      kind: 'plugin',
      module: { specifier: './ui.pack.ts', export: 'ui' },
      config: {
        guide: { $asset: '019fb7ce-3600-7000-8000-000000000002' },
        music: Object.fromEntries(Object.entries(BGM).map(([id, clip]) => [id, { $asset: clip.guid }])),
      },
    },
  }),
});
