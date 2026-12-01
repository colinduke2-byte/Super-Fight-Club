/**
 * Starts one art worker in a production build: from the art core (artCore.ts, built as a classic script that defines
 * `__sfcArt`), which the page already runs in `<script id="sfc-art">` before the game. The single-file page has its text
 * inline; a served build (`vite preview`) has it at a URL, which the worker loads with importScripts. Either way the worker
 * runs the same code as the page, shipped once. The Blob made here is what sheetPool hashes to version the sheet cache.
 */
export function createArtWorker(): Worker {
  const el = typeof document !== 'undefined' ? (document.getElementById('sfc-art') as HTMLScriptElement | null) : null;
  if (!el) throw new Error('art core script #sfc-art not found');
  const art = el.src ? `importScripts(${JSON.stringify(el.src)});` : (el.textContent ?? '');
  const src = ['(self.URL || self.webkitURL).revokeObjectURL(self.location.href);', art, ';__sfcArt.modules.sheetWorker.workerMain(self);'];
  return new Worker(URL.createObjectURL(new Blob(src, { type: 'text/javascript' })));
}
