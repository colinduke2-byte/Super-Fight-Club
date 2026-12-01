/**
 * Starts one art worker. This is the dev server / test version: Vite bundles the worker on its own (sheetWorkerEntry.ts).
 * A production build swaps in workerFactory.prod.ts (see vite.config.ts), which starts it from the art core script the page
 * already runs, so the art code ships once instead of twice (page and worker).
 */
import SheetWorker from './sheetWorkerEntry?worker&inline';

export function createArtWorker(): Worker {
  return new SheetWorker();
}
