import type { FabricObject } from 'fabric';

/**
 * A path the Vector Node Editor can open: a real Fabric `path` with at least
 * one drawn segment that is visible, selectable and not movement-locked.
 *
 * Both the Vector Workshop's `Edit Vector` button and the editor's re-entry
 * handler use this single check, so the button is offered exactly when
 * entering node-edit mode would succeed.
 */
export function isEditableVectorPath(obj: FabricObject | null | undefined): obj is FabricObject {
  if (!obj || obj.type !== 'path') return false;
  const path = (obj as FabricObject & { path?: unknown[] }).path;
  if (!Array.isArray(path) || path.length < 2) return false;
  if (obj.visible === false || obj.selectable === false) return false;
  // "Movement" lock mode freezes geometry; node editing would bypass it.
  if (obj.lockMovementX && obj.lockMovementY) return false;
  return true;
}
