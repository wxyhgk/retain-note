export type PdfView = { height: number | null; width: number | null };
export const PDF_HEIGHT: number;
export const PDF_LEAST: number;
export const PDF_MOST: number;
export const PDF_MOST_BYTES: number;
export const PDF_READER: string;
export function pdfView(title: string | null | undefined): PdfView | null;
export function withPdfView(title: string | null | undefined, view: PdfView | null): string | null;
export function webPdf(address: string | null | undefined): boolean;
