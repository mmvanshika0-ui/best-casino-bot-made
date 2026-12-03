declare module 'gif-encoder-2' {
  export default class GIFEncoder {
    constructor(width: number, height: number, algorithm?: 'neuquant' | 'octree', useOptimizer?: boolean, totalFrames?: number);
    setRepeat(repeat: number): void;
    setDelay(delay: number): void;
    setQuality(quality: number): void;
    start(): void;
    addFrame(data: Uint8Array | Uint8ClampedArray): void;
    finish(): void;
    out: {
      getData(): Buffer;
    };
  }
}
