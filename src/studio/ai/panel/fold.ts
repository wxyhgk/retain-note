/**
 * What is said folded to SHOWN lines, and only when it is at least twice that: opening a fold at least doubles what is
 * seen; one a little longer is shown whole. After t3code (apps/web/src/components/chat/useTallEnoughToFold.ts, MIT;
 * THIRD_PARTY_NOTICES.md).
 */
export const SHOWN = 8;

/** Whether `lines` are many enough to fold to SHOWN (twice as many at least). */
export const tallEnoughToFold = (lines: number): boolean => lines >= SHOWN * 2;
