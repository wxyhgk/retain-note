import * as actions from './actions.ts';
import * as objects from './objects.ts';
import { component } from './draw.ts';

// Every icon of the interface comes from here, never from 'lucide-react' itself: those drawn here by name (they win over
// the star's of the same name), any other lucide's.
export * from 'lucide-react';

// actions.ts
export const Plus = /* @__PURE__ */ component(actions.plus);
export const X = /* @__PURE__ */ component(actions.x);
export const Ellipsis = /* @__PURE__ */ component(actions.ellipsis);
export const GripVertical = /* @__PURE__ */ component(actions.gripVertical);
export const ChevronDown = /* @__PURE__ */ component(actions.chevronDown);
export const Copy = /* @__PURE__ */ component(actions.copy);

// objects.ts
export const FileText = /* @__PURE__ */ component(objects.fileText);
