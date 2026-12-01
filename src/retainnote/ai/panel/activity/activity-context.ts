import { createContext, useContext } from 'react';

/**
 * What every row of a timeline reads of the reply it is in (after codeg's activity-context.tsx, Apache-2.0): whether
 * the reply is still being written, the failures a later step redid (not opened by themselves), a path as within the
 * conversation's folder.
 */
export type ActivityRender = { live: boolean; recoveredKeys: ReadonlySet<string>; relative: (path: string) => string };

export const ActivityRenderContext = createContext<ActivityRender>({ live: false, recoveredKeys: new Set(), relative: (path) => path });
export const useActivityRender = () => useContext(ActivityRenderContext);
