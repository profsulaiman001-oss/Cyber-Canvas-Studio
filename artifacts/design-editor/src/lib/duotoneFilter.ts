/**
 * Duotone / Tritone as a serializable Fabric image filter.
 *
 * Like the Filter Gallery, the filter is stored on the image (and therefore in
 * project JSON and Undo/Redo snapshots) while the original pixels are never
 * overwritten, so removing the filter restores the image exactly.
 */
import { Canvas2dFilterBackend, FabricImage, classRegistry, filters, getFilterBackend, setFilterBackend } from 'fabric';
import { DUOTONE_DEFAULTS, runDuotone, type DuotoneParams } from './duotoneEngine';

export class SpiexelDuotone extends filters.BaseFilter<'SpiexelDuotone'> {
  static type = 'SpiexelDuotone';
  static defaults = { ...DUOTONE_DEFAULTS };
  declare shadow: string;
  declare mid: string;
  declare highlight: string;
  declare useMid: boolean;
  declare intensity: number;
  declare contrast: number;
  declare balance: number;

  applyTo2d({ imageData }: { imageData: ImageData }) {
    runDuotone(imageData, this.getParams());
  }
  isNeutralState() { return !(this.intensity > 0); }
  getParams(): DuotoneParams {
    return {
      shadow: this.shadow, mid: this.mid, highlight: this.highlight, useMid: !!this.useMid,
      intensity: this.intensity, contrast: this.contrast, balance: this.balance,
    };
  }
}
classRegistry.setClass(SpiexelDuotone);

// Like the Filter Gallery kernels this one is CPU-only, so an image carrying it runs its whole
// filter chain on the 2D backend. This wraps whatever applyFilters is currently installed, so it
// composes with the Filter Gallery patch regardless of import order. Other images keep WebGL.
const applyChain = FabricImage.prototype.applyFilters;
const cpu = new Canvas2dFilterBackend();
FabricImage.prototype.applyFilters = function (this: FabricImage, list = this.filters || []) {
  if (!list.some((f) => f instanceof SpiexelDuotone)) return applyChain.call(this, list);
  const previous = getFilterBackend();
  setFilterBackend(cpu);
  try { return applyChain.call(this, list); } finally { setFilterBackend(previous); }
};

export const findDuotone = (image: FabricImage) =>
  image.filters.find((f) => f instanceof SpiexelDuotone) as SpiexelDuotone | undefined;

/**
 * Returns a filter list with exactly one duotone filter (or none when `params` is null).
 * Order: Filter Gallery effect first, then duotone, then the colour adjustments, so Adjust
 * sliders keep working on top of the gradient map.
 */
export function withDuotone(list: FabricImage['filters'], params: DuotoneParams | null): FabricImage['filters'] {
  const rest = list.filter((f) => !(f instanceof SpiexelDuotone));
  if (!params) return rest;
  const gallery = rest.findIndex((f) => (f as { type?: string })?.type === 'SpiexelGallery');
  const at = gallery === -1 ? 0 : gallery + 1;
  return [...rest.slice(0, at), new SpiexelDuotone({ ...params }), ...rest.slice(at)];
}
