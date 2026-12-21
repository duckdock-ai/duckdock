declare module 'pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs' {
  export class JpegImage {
    constructor(options: Record<string, never>);
    width: number;
    height: number;
    parse(data: Uint8Array): void;
    getData(size: { width: number; height: number; forceRGB: boolean; isSourcePDF: boolean }): Uint8ClampedArray;
  }
}
