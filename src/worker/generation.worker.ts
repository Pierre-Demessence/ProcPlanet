// The generation worker: runs the pipeline off the main thread so the globe keeps rendering.
import { handleRequest } from './handler';

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown, transfer: Transferable[]) => void;
};

scope.onmessage = (event) => {
  handleRequest(event.data, {
    now: () => performance.now(),
    post: (response, transfer) => scope.postMessage(response, transfer),
  });
};
