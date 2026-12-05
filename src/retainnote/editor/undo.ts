// ⌘Z in the editor: ProseMirror's own undo (prosemirror-history, as Crepe had it), or, on a page of 实时协同 (its body
// bound to a shared document, collab-binding.ts), Yjs's (y-prosemirror's yUndoPlugin), which takes back only this page's
// own edits, not what the others typed. Crepe is made without its own (`history: false`, the Milkdown fork's option).
import { history, redo as proseRedo, undo as proseUndo } from '@milkdown/prose/history';
import { keymap } from '@milkdown/prose/keymap';
import type { Command } from '@milkdown/prose/state';
import { $prose } from '@milkdown/utils';
import { redo as sharedRedo, undo as sharedUndo, yUndoPluginKey } from 'y-prosemirror';

const shared = (state: Parameters<Command>[0]) => yUndoPluginKey.getState(state) != null;

const undo: Command = (state, dispatch) => (shared(state) ? (dispatch ? sharedUndo(state) : true) : proseUndo(state, dispatch));
const redo: Command = (state, dispatch) => (shared(state) ? (dispatch ? sharedRedo(state) : true) : proseRedo(state, dispatch));

/** The editor's undo: ProseMirror's history, and the keys (Milkdown's: ⌘Z; ⌘Y, ⇧⌘Z) that go to whichever is in use. */
export const undoPlugins = [$prose(() => history()), $prose(() => keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo }))];
