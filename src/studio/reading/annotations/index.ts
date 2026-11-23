import { annotationLayer } from './annotation-layer.ts';
import { annotationRemark, annotationSchema } from './annotation-mark.ts';
import { annotationPads } from './annotation-pads.ts';

/** 手绘标注 in an editor: read and written as their spans, drawn over the text. */
export const annotationPlugins = [annotationRemark, annotationSchema, annotationPads, annotationLayer].flat();
export { buildToolbarAnnotate } from './annotation-menu.ts';
