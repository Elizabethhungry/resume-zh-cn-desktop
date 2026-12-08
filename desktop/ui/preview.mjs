import { getDocument, GlobalWorkerOptions } from '/vendor/build/pdf.mjs';

GlobalWorkerOptions.workerSrc = new URL('/vendor/build/pdf.worker.mjs', location.href).href;

export function createPreview(scroll, pages, onChange) {
  const state = { page: 1, count: 0, zoom: 1 };
  let document;
  let loadingTask;
  let pending;
  let paintId = 0;

  async function paint() {
    if (!document) return;
    const id = ++paintId;
    pending?.cancel();
    const page = await document.getPage(state.page);
    if (id !== paintId) return;
    const base = page.getViewport({ scale: 1 });
    const width = Math.min(900, Math.max(200, scroll.clientWidth - 64)) * state.zoom;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: width * scale / base.width });
    const canvas = window.document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    // A canvas has an intrinsic CSS size. Its container scales the preview without inline styles.
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `简历第 ${state.page} 页，共 ${state.count} 页`);
    const render = page.render({ canvas, viewport });
    pending = render;
    try {
      await render.promise;
      if (id !== paintId) return;
      pages.dataset.zoom = String(state.zoom);
      pages.replaceChildren(canvas);
      onChange(state);
    } catch (error) {
      if (error.name !== 'RenderingCancelledException') throw error;
    } finally {
      if (pending === render) pending = undefined;
    }
  }

  let width;
  new ResizeObserver(([entry]) => {
    if (width === entry.contentRect.width) return;
    width = entry.contentRect.width;
    void paint().catch(() => {});
  }).observe(scroll);

  return {
    async show(bytes) {
      const task = getDocument({
        data: bytes, enableXfa: false,
        cMapUrl: new URL('/vendor/cmaps/', location.href).href, cMapPacked: true,
        standardFontDataUrl: new URL('/vendor/standard_fonts/', location.href).href,
        wasmUrl: new URL('/vendor/wasm/', location.href).href,
      });
      const previous = document;
      const previousTask = loadingTask;
      const previousState = { ...state };
      try {
        document = await task.promise;
        state.count = document.numPages;
        state.page = Math.min(state.page, state.count);
        await paint();
        loadingTask = task;
      } catch (error) {
        document = previous;
        Object.assign(state, previousState);
        void task.destroy().catch(() => {});
        throw error;
      }
      void previousTask?.destroy().catch(() => {});
    },
    async move(delta) {
      if (!document) return;
      state.page = Math.min(state.count, Math.max(1, state.page + delta));
      await paint();
      scroll.scrollTop = 0;
    },
    async zoom(delta) {
      if (!document) return;
      state.zoom = delta === 0 ? 1 : Math.min(1.5, Math.max(0.75, state.zoom + delta));
      await paint();
    },
  };
}
