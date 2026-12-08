/** Runs the background-removal engine off the main thread. */
import { createBackgroundRemover, type BgRemoveParams, type BgSample } from './backgroundRemoval';

export type BgWorkerRequest =
  | { type: 'load'; data: Uint8ClampedArray; width: number; height: number }
  | { type: 'run'; params: BgRemoveParams; samples: BgSample[] };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<BgWorkerRequest>) => void) | null;
  postMessage: (message: unknown, transfer: Transferable[]) => void;
};

let run: ReturnType<typeof createBackgroundRemover> | null = null;

scope.onmessage = ({ data: message }) => {
  if (message.type === 'load') {
    run = createBackgroundRemover(message.data, message.width, message.height);
  } else if (run) {
    const result = run(message.params, message.samples);
    scope.postMessage(result, [result.mask.buffer, result.edge.buffer]);
  }
};
