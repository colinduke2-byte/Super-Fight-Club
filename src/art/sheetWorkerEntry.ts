/** The art worker's entry on the dev server and in tests (a production build starts it from the art core script instead). */
import { workerMain } from './sheetWorker';

workerMain(self);
