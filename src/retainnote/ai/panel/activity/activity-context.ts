import { createContext, useContext } from 'react';
import type { DelegationShown } from './model';

/**
 * What every row of a timeline reads of the reply it is in (after codeg's activity-context.tsx, Apache-2.0): whether
 * the reply is still being written, the failures a later step redid (not opened by themselves), a path as within the
 * conversation's folder.
 */
export type ActivityRender = { live: boolean; recoveredKeys: ReadonlySet<string>; relative: (path: string) => string };

export const ActivityRenderContext = createContext<ActivityRender>({ live: false, recoveredKeys: new Set(), relative: (path) => path });
export const useActivityRender = () => useContext(ActivityRenderContext);

/**
 * Where the tasks the AI gave to other AIs are on the timelines (team.ts `delegationPlaces`, the latest try of each):
 * by the delegate_to_agent call that gave each, and by turn those no call was found for (at the end of its timeline).
 */
export type DelegationPlaces = { byCall: ReadonlyMap<string, DelegationShown>; leftover: ReadonlyMap<string, readonly DelegationShown[]> };
export const DelegationPlacesContext = createContext<DelegationPlaces>({ byCall: new Map(), leftover: new Map() });
