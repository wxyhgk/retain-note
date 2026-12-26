import * as actions from './actions.ts';
import * as objects from './objects.ts';
import * as properties from './properties.ts';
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

// properties.ts
export const PropertyTitle = /* @__PURE__ */ component(properties.propertyTitle);
export const PropertyText = /* @__PURE__ */ component(properties.propertyText);
export const PropertyNumber = /* @__PURE__ */ component(properties.propertyNumber);
export const PropertySelect = /* @__PURE__ */ component(properties.propertySelect);
export const PropertyMulti = /* @__PURE__ */ component(properties.propertyMulti);
export const PropertyDate = /* @__PURE__ */ component(properties.propertyDate);
export const PropertyCheckbox = /* @__PURE__ */ component(properties.propertyCheckbox);
export const PropertyUrl = /* @__PURE__ */ component(properties.propertyUrl);
export const PropertyAi = /* @__PURE__ */ component(properties.propertyAi);
export const ViewTable = /* @__PURE__ */ component(properties.viewTable);
export const ViewBoard = /* @__PURE__ */ component(properties.viewBoard);
export const ViewGallery = /* @__PURE__ */ component(properties.viewGallery);
