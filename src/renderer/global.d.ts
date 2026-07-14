import type { MindMirrorApi } from "../shared/api";

declare global {
  interface Window {
    mindMirror: MindMirrorApi;
  }
}

export {};
