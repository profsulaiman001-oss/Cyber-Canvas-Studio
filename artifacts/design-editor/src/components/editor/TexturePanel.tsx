import { useCallback, useRef, useState } from 'react';
import type { FabricObject } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useEditor } from '@/store/editorStore';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import {
  DEFAULT_TEXTURE_BLEND,
  DEFAULT_TEXTURE_SCALE,
  DEFAULT_TEXTURE_STRENGTH,
  fileToTextureDataUrl,
  type TextureBlendMode,
} from '@/lib/textureLibrary';
import { usePanelOutsideDismissal } from './usePanelOutsideDismissal';
import TextureQuickStrip from './TextureQuickStrip';
import type { CustomTextureEntry } from './TextureStudio';

interface TexturePanelProps {
  controller: CanvasController;
}

const MAX_RECENT_CUSTOM = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}

/**
 * Standalone Texture tool (bottom toolbar → Texture, or the Texture tab in the
 * desktop right dock). Owns selection sync, live preview, history commits and
 * the offline custom-image picker; the strip/studio components are presentational.
 *
 * Texture lives on the object as `_texture` (see useFabricCanvas), so it is
 * non-destructive, follows undo/redo, and works for shapes, text, images and groups.
 */
export default function TexturePanel({ controller }: TexturePanelProps) {
  const { state } = useEditor();
  const isDesktop = useIsDesktop();
  const panelRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [customTextures, setCustomTextures] = useState<CustomTextureEntry[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Live slider values while a drag is in flight (no undo entry until release).
  const [draftStrength, setDraftStrength] = useState<number | null>(null);
  const [draftScale, setDraftScale] = useState<number | null>(null);

  const active = state.activePanel === 'texture-tool';

  usePanelOutsideDismissal({
    active,
    panelRef,
    triggerSelector: '[data-testid="toolbar-texture-tool"]',
  });

  const getTargets = useCallback((): FabricObject[] => {
    const activeObjects = controller.getCanvas()?.getActiveObjects() ?? [];
    if (activeObjects.length) return activeObjects;
    return controller.selectedObject ? [controller.selectedObject] : [];
  }, [controller]);

  const targets = active ? getTargets() : [];
  const primary = targets[0] ?? null;
  const texture = primary ? controller.getObjectTexture(primary) : null;

  const strength = draftStrength ?? texture?.strength ?? 0;
  const scale = draftScale ?? texture?.scale ?? DEFAULT_TEXTURE_SCALE;
  const blend: TextureBlendMode = texture?.blend ?? DEFAULT_TEXTURE_BLEND;

  const handleSelectPreset = useCallback((key: string) => {
    const objs = getTargets();
    if (!objs.length) return;
    setDraftStrength(null);
    setDraftScale(null);
    controller.setObjectTexture(objs, { key, source: undefined });
  }, [controller, getTargets]);

  const handleSelectCustom = useCallback((entry: CustomTextureEntry) => {
    const objs = getTargets();
    if (!objs.length) return;
    setDraftStrength(null);
    setDraftScale(null);
    controller.setObjectTexture(objs, { key: 'custom', source: entry.dataUrl });
  }, [controller, getTargets]);

  const handleClear = useCallback(() => {
    const objs = getTargets();
    if (!objs.length) return;
    setDraftStrength(null);
    setDraftScale(null);
    controller.setObjectTexture(objs, null);
  }, [controller, getTargets]);

  const handleStrengthChange = useCallback((value: number) => {
    const next = clamp(value, 0, 100);
    setDraftStrength(next);
    controller.setObjectTexture(getTargets(), { strength: next }, { commit: false });
  }, [controller, getTargets]);

  const handleScaleChange = useCallback((value: number) => {
    const next = clamp(value, 10, 400);
    setDraftScale(next);
    controller.setObjectTexture(getTargets(), { scale: next }, { commit: false });
  }, [controller, getTargets]);

  const commitDrag = useCallback(() => {
    setDraftStrength(null);
    setDraftScale(null);
    controller.pushUndoNow();
  }, [controller]);

  const handleBlendChange = useCallback((mode: TextureBlendMode) => {
    controller.setObjectTexture(getTargets(), { blend: mode });
  }, [controller, getTargets]);

  const handleUploadRequest = useCallback(() => {
    setUploadError(null);
    fileInputRef.current?.click();
  }, []);

  const handleFileChosen = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset so picking the same file twice still fires `change`.
    event.target.value = '';
    if (!file) return;

    setUploading(true);
    setUploadError(null);
    try {
      const { dataUrl, width, height } = await fileToTextureDataUrl(file);
      const objs = getTargets();
      const entry: CustomTextureEntry = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: (file.name || 'Custom').replace(/\.[^.]+$/, '').slice(0, 16) || 'Custom',
        dataUrl,
      };
      setCustomTextures((prev) => [entry, ...prev.filter((item) => item.dataUrl !== dataUrl)].slice(0, MAX_RECENT_CUSTOM));
      if (!objs.length) return;

      // Start at "cover" scale so the picture spans the object once instead of
      // tiling a huge image into a tiny shape.
      const first = objs[0];
      const localW = Math.max(1, first.width ?? 100);
      const localH = Math.max(1, first.height ?? 100);
      const cover = Math.round(Math.max(localW / width, localH / height) * 100);
      setDraftStrength(null);
      setDraftScale(null);
      controller.setObjectTexture(objs, {
        key: 'custom',
        source: dataUrl,
        scale: clamp(cover, 10, 400),
        strength: texture?.strength ?? DEFAULT_TEXTURE_STRENGTH,
      });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'That image could not be loaded.');
    } finally {
      setUploading(false);
    }
  }, [controller, getTargets, texture?.strength]);

  if (!active) return null;

  // An object loaded from a saved project may carry a custom texture that is not in this
  // session's recent list; surface it as a selectable tile.
  const activeCustomSource = texture?.key === 'custom' ? texture.source ?? null : null;
  const listedCustom = activeCustomSource && !customTextures.some((entry) => entry.dataUrl === activeCustomSource)
    ? [{ id: 'current', name: 'Current', dataUrl: activeCustomSource }, ...customTextures]
    : customTextures;

  return (
    <div ref={panelRef}>
      <TextureQuickStrip
        alwaysExpanded={isDesktop}
        hasSelection={targets.length > 0}
        textureKey={texture?.key ?? null}
        activeCustomSource={activeCustomSource}
        strength={strength}
        scale={scale}
        blend={blend}
        customTextures={listedCustom}
        uploading={uploading}
        uploadError={uploadError}
        onSelectPreset={handleSelectPreset}
        onSelectCustom={handleSelectCustom}
        onClear={handleClear}
        onUploadRequest={handleUploadRequest}
        onStrengthChange={handleStrengthChange}
        onStrengthCommit={commitDrag}
        onScaleChange={handleScaleChange}
        onScaleCommit={commitDrag}
        onBlendChange={handleBlendChange}
      />
      {/* Plain hidden <input type=file>: the same picker mechanism the Photos / Fill Img
          tools use, which opens the system picker in browsers and the Capacitor WebView. */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => { void handleFileChosen(event); }}
        data-testid="texture-file-input"
      />
    </div>
  );
}
