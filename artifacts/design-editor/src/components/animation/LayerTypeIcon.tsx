import { Circle, Image as ImageIcon, Layers, PenTool, Shapes, Square, Type } from 'lucide-react';

/** Small type icon for a Fabric layer type, used by the timeline track names. */
export function LayerTypeIcon({ type, size = 12 }: { type: string; size?: number }) {
  const t = (typeof type === 'string' ? type : '').toLowerCase();
  if (t.includes('text')) return <Type size={size} className="shrink-0" />;
  if (t === 'image') return <ImageIcon size={size} className="shrink-0" />;
  if (t === 'group') return <Layers size={size} className="shrink-0" />;
  if (t === 'path' || t === 'line' || t === 'polyline') return <PenTool size={size} className="shrink-0" />;
  if (t === 'rect') return <Square size={size} className="shrink-0" />;
  if (t === 'circle' || t === 'ellipse') return <Circle size={size} className="shrink-0" />;
  return <Shapes size={size} className="shrink-0" />;
}
