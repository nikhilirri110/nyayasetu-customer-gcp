declare module 'pdf-parse' {
  interface PdfData {
    numpages: number;
    numrender: number;
    info: Record<string, any>;
    metadata: Record<string, any> | null;
    text: string;
    version: string;
  }

  // v2 named export
  export function PDFParse(dataBuffer: Buffer | Uint8Array): Promise<PdfData>;

  // v1 default export
  function pdfParse(dataBuffer: Buffer | Uint8Array): Promise<PdfData>;
  export default pdfParse;
}
