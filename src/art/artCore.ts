/**
 * The art core: every module the art workers run (fighter sheets, stage structures, the sheet cache), as one unit. A
 * production build makes it a classic script of its own that defines `__sfcArt` (see vite.config.ts, artCorePlugin): the page
 * runs it before the game and the game's imports of these modules read from it, and each art worker is started from the same
 * script (workerFactory.prod.ts), so this code ships once instead of once in the page and again inside the worker.
 *
 * Keep this list closed: a module the workers reach must be listed here (tests/artCore.test.ts checks it), and nothing here
 * may run browser-page code (document, Phaser) when it is loaded.
 */
import * as canvasTexture from './canvasTexture';
import * as hero_agni from './hero/agni';
import * as hero_brick from './hero/brick';
import * as hero_face from './hero/face';
import * as hero_gizmo from './hero/gizmo';
import * as hero_halcyon from './hero/halcyon';
import * as hero_havoc from './hero/havoc';
import * as hero_index from './hero/index';
import * as hero_meridian from './hero/meridian';
import * as hero_nova from './hero/nova';
import * as hero_obelisk from './hero/obelisk';
import * as hero_overseer from './hero/overseer';
import * as hero_raster from './hero/raster';
import * as hero_rime from './hero/rime';
import * as hero_riptide from './hero/riptide';
import * as hero_skeleton from './hero/skeleton';
import * as hero_vex from './hero/vex';
import * as poseTemplates from './poseTemplates';
import * as poses from './poses';
import * as rng from './rng';
import * as sheetCache from './sheetCache';
import * as sheetLayout from './sheetLayout';
import * as sheetPixels from './sheetPixels';
import * as sheetWorker from './sheetWorker';
import * as spriteDetail from './spriteDetail';
import * as stageMass from './stageMass';

/** Each module by its path under src/art, without the extension. */
export const modules = {
  'canvasTexture': canvasTexture,
  'hero/agni': hero_agni,
  'hero/brick': hero_brick,
  'hero/face': hero_face,
  'hero/gizmo': hero_gizmo,
  'hero/halcyon': hero_halcyon,
  'hero/havoc': hero_havoc,
  'hero/index': hero_index,
  'hero/meridian': hero_meridian,
  'hero/nova': hero_nova,
  'hero/obelisk': hero_obelisk,
  'hero/overseer': hero_overseer,
  'hero/raster': hero_raster,
  'hero/rime': hero_rime,
  'hero/riptide': hero_riptide,
  'hero/skeleton': hero_skeleton,
  'hero/vex': hero_vex,
  'poseTemplates': poseTemplates,
  'poses': poses,
  'rng': rng,
  'sheetCache': sheetCache,
  'sheetLayout': sheetLayout,
  'sheetPixels': sheetPixels,
  'sheetWorker': sheetWorker,
  'spriteDetail': spriteDetail,
  'stageMass': stageMass,
};
