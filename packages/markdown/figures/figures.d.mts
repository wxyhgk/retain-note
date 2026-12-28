export declare function leadingAttributes(text: string): { attributes: string; length: number } | null;
export declare function onlyAttributes(text: string): string | null;
export declare function figureWidth(attributes: string | null | undefined): string | null;
export declare function withWidth(attributes: string | null | undefined, width: string | null): string;
export declare function figureAlign(attributes: string | null | undefined): 'left' | 'right' | null;
export declare function withAlign(attributes: string | null | undefined, align: 'left' | 'right' | null): string;
export declare function figureAlt(attributes: string | null | undefined): string | null;
export declare function withAlt(attributes: string | null | undefined, alt: string | null): string;
/** A part of a picture, in its pixels. */
export type CropBox = { x: number; y: number; width: number; height: number };
export type FigureOriginal = { src: string; crop: CropBox };
export declare function figureOriginal(attributes: string | null | undefined): FigureOriginal | null;
export declare function withOriginal(attributes: string | null | undefined, original: FigureOriginal | null): string;
export declare function figureCaption(alt: string | null | undefined, src: string | null | undefined): string;
export declare function figureLabel(number: number): string;

type MdastImage = { type: 'image'; url: string; alt?: string | null; title?: string | null };
export declare function standaloneImage<Image extends MdastImage = MdastImage>(paragraph: {
	children?: readonly { type: string; value?: string }[];
}): { image: Image; attributes: string } | null;
