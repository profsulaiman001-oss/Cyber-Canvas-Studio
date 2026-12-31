import { createContext, useContext, useMemo, useReducer, ReactNode } from 'react';
import type { BrushPreset } from '@/hooks/useFabricCanvas';
import { getBrushTip, type BrushBlend, type BrushSymmetry, type BrushTip } from '@/lib/brushTips';
import { colorToHexInput, isValidColorInput, parseColor } from '@/components/editor/colorUtils';
import { DEFAULT_DPI, DEFAULT_UNIT, normalizeDpi, type CanvasUnit } from '@/lib/units';

export type ActivePanel =
  | 'layers' | 'properties' | 'add' | 'export' | 'project'
  | 'canvasSize' | 'alignment' | 'canvasBg' | 'colorStudio'
  | 'text' | 'typography' | 'shapeModifiers' | 'adjust' | 'filterGallery' | 'duotone' | 'nudge'
  | 'stroke' | 'shadows' | 'threeD' | 'animate' | 'effects' | 'grid'
  | 'transform' | 'perspective' | 'colorEraser' | 'retouch' | 'fill' | 'eraser' | 'slice'
  | 'backgroundRemover' | 'blur'
  | 'vectors' | 'zoom' | 'qrCode'
  | 'opacity-tool' | 'radius-tool' | 'texture-tool'
  | null;

const MODAL_PANELS: ReadonlySet<Exclude<ActivePanel, null>> = new Set([
  'layers',
  'properties',
  'add',
  'qrCode',
  'export',
  'project',
  'canvasSize',
  'alignment',
  'canvasBg',
  'colorStudio',
  'text',
  'shapeModifiers',
  'vectors',
  'grid',
]);

export function isModalPanel(panel: ActivePanel): boolean {
  return panel !== null && MODAL_PANELS.has(panel);
}

export type ActiveTool = 'select' | 'pan' | 'pen' | 'brush' | 'zoom' | '3d';

/**
 * How the Select tool treats taps on canvas objects.
 * - `single`: a tap selects only the tapped object (classic behaviour).
 * - `multi`: a tap adds / removes the object to / from the current selection,
 *   so touch users can build a multi-selection without a Shift key.
 */
export type SelectionMode = 'single' | 'multi';

export interface CanvasBgConfig {
  /** `image` paints a photo / textured artwork as the artboard background. */
  type: 'solid' | 'transparent' | 'gradient' | 'image';
  /** Solid colour. For `image` it is the fill shown behind a letterboxed ("Fit") image. */
  color: string;
  gradientType: 'linear' | 'radial' | 'angular';
  gradientStops: { offset: number; color: string }[];
  gradientAngle: number;
  gradientOrigin: { x: number; y: number };
  radialRadius: number;
  /**
   * Image backgrounds only (all optional, so older projects and `.spx` files
   * load unchanged). The pixels themselves live on the Fabric canvas as its
   * `backgroundImage`; the config only records which artwork it is and how it fits.
   */
  /** A preset id from the artwork library, or `upload` for a photo picked from the device. */
  imageId?: string;
  /** Display name of an uploaded photo. */
  imageName?: string;
  /** `cover` fills the artboard (cropped); `contain` shows the whole image. */
  imageFit?: 'cover' | 'contain';
}

/** Lightweight page descriptor kept in editor state (canvas data lives in usePageManager). */
export interface PageMeta {
  id: string;
  name: string;
  thumbnailUrl?: string;
  /** Playback length in seconds; the 3.0s default when absent. */
  duration?: number;
  transition?: import('@/lib/transitions').PageTransition;
}

export interface EditorState {
  /** Ordered pages of the open design. Always at least one. */
  pages: PageMeta[];
  activePageIndex: number;
  activeTool: ActiveTool;
  activePanel: ActivePanel;
  selectedObjectIds: string[];
  selectionMode: SelectionMode;
  /** Whether the Single / Multi selection quick-strip popover is showing. */
  selectionStripOpen: boolean;
  canvasSize: { width: number; height: number };
  /** Display unit of the open document (layer geometry always stays in px). */
  canvasUnit: CanvasUnit;
  /** Resolution used to convert px <-> in / mm / cm for the open document. */
  canvasDpi: number;
  /**
   * Desktop Canvas Size modal. Kept apart from `activePanel` so opening or
   * closing the modal never changes what the right dock is showing.
   */
  canvasSizeOpen: boolean;
  projectName: string;
  customFonts: string[];
  recentFonts: string[];
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  gridEnabled: boolean;
  showGuides: boolean;
  showRulers: boolean;
  snapToGrid: boolean;
  gridSize: number;
  gridLocked: boolean;
  /** Desktop View > Lock Guides: blocks dragging user guide lines (independent of the grid divider lock). */
  guidesLocked: boolean;
  guides: { h: number[]; v: number[] };
  gridColumns: number;
  gridRows: number;
  gridColumnGap: number;
  gridRowGap: number;
  gridGapUnit: 'px' | 'percent';
  gridColor: string;
  gridOpacity: number;
  gridLineWeight: number;
  gridSlanted: boolean;
  gridSlantAngle: number;
  gridColumnPositions: number[];
  gridRowPositions: number[];
  canvasBg: CanvasBgConfig;
  brushPreset: BrushPreset;
  brushColor: string;
  brushSize: number;
  brushOpacity: number;
  neonIntensity: number;
  brushFeather: number;
  brushFlow: number;
  brushSpacing: number;
  brushSmoothing: number;
  brushTip: BrushTip;
  /** 0–360° */
  brushAngle: number;
  /** 10–100 % */
  brushRoundness: number;
  brushBlend: BrushBlend;
  brushSizeJitter: number;
  brushAngleJitter: number;
  brushScatter: number;
  brushFollowStroke: boolean;
  brushSymmetry: BrushSymmetry;
}

type EditorAction =
  | { type: 'SET_PAGES'; payload: { pages: PageMeta[]; activePageIndex: number } }
  | { type: 'SET_TOOL'; payload: ActiveTool }
  | { type: 'TOGGLE_PANEL'; payload: ActivePanel }
  | { type: 'CLOSE_PANEL' }
  | { type: 'DISMISS_OVERLAYS' }
  | { type: 'SET_SELECTED'; payload: string[] }
  | { type: 'SET_SELECTION_MODE'; payload: SelectionMode }
  | { type: 'SET_SELECTION_STRIP'; payload: boolean }
  | { type: 'SET_CANVAS_SIZE'; payload: { width: number; height: number } }
  | { type: 'SET_CANVAS_UNITS'; payload: { unit: CanvasUnit; dpi: number } }
  | { type: 'OPEN_CANVAS_SIZE' }
  | { type: 'CLOSE_CANVAS_SIZE' }
  | { type: 'SET_PROJECT_NAME'; payload: string }
  | { type: 'ADD_CUSTOM_FONT'; payload: string }
  | { type: 'REMOVE_CUSTOM_FONT'; payload: string }
  | { type: 'SET_RECENT_FONTS'; payload: string[] }
  | { type: 'SET_DIRTY'; payload: boolean }
  | { type: 'SET_UNDO_REDO'; payload: { canUndo: boolean; canRedo: boolean } }
  | { type: 'TOGGLE_GRID' }
  | { type: 'TOGGLE_GUIDES' }
  | { type: 'TOGGLE_RULERS' }
  | { type: 'TOGGLE_SNAP' }
  | { type: 'SET_GRID_SIZE'; payload: number }
  | { type: 'TOGGLE_GRID_LOCKED' }
  | { type: 'TOGGLE_GUIDES_LOCKED' }
  | { type: 'SET_GRID_COLUMNS'; payload: number }
  | { type: 'SET_GRID_ROWS'; payload: number }
  | { type: 'SET_GRID_GAP'; payload: { axis: 'x' | 'y'; value: number } }
  | { type: 'SET_GRID_GAP_UNIT'; payload: 'px' | 'percent' }
  | { type: 'SET_GRID_COLOR'; payload: string }
  | { type: 'SET_GRID_OPACITY'; payload: number }
  | { type: 'SET_GRID_LINE_WEIGHT'; payload: number }
  | { type: 'TOGGLE_GRID_SLANT' }
  | { type: 'SET_GRID_SLANT_ANGLE'; payload: number }
  | { type: 'SET_GRID_POSITIONS'; payload: { axis: 'h' | 'v'; positions: number[] } }
  | { type: 'RESET_GRID_POSITIONS' }
  | { type: 'SET_GUIDES'; payload: { h: number[]; v: number[] } }
  | { type: 'ADD_GUIDE'; payload: { axis: 'h' | 'v'; pos: number } }
  | { type: 'REMOVE_GUIDE'; payload: { axis: 'h' | 'v'; idx: number } }
  | { type: 'SET_CANVAS_BG'; payload: CanvasBgConfig }
  | { type: 'SET_BRUSH_PRESET'; payload: BrushPreset }
  | { type: 'SET_BRUSH_COLOR'; payload: string }
  | { type: 'SET_BRUSH_SIZE'; payload: number }
  | { type: 'SET_BRUSH_OPACITY'; payload: number }
  | { type: 'SET_NEON_INTENSITY'; payload: number }
  | { type: 'SET_BRUSH_FEATHER'; payload: number }
  | { type: 'SET_BRUSH_FLOW'; payload: number }
  | { type: 'SET_BRUSH_SPACING'; payload: number }
  | { type: 'SET_BRUSH_SMOOTHING'; payload: number }
  | { type: 'SET_BRUSH_TIP'; payload: BrushTip }
  | { type: 'SET_BRUSH_ANGLE'; payload: number }
  | { type: 'SET_BRUSH_ROUNDNESS'; payload: number }
  | { type: 'SET_BRUSH_BLEND'; payload: BrushBlend }
  | { type: 'SET_BRUSH_SIZE_JITTER'; payload: number }
  | { type: 'SET_BRUSH_ANGLE_JITTER'; payload: number }
  | { type: 'SET_BRUSH_SCATTER'; payload: number }
  | { type: 'SET_BRUSH_FOLLOW_STROKE'; payload: boolean }
  | { type: 'SET_BRUSH_SYMMETRY'; payload: BrushSymmetry };

const defaultBg: CanvasBgConfig = {
  type: 'solid',
  color: '#ffffff',
  gradientType: 'linear',
  gradientStops: [
    { offset: 0, color: '#00F5FF' },
    { offset: 1, color: '#0066FF' },
  ],
  gradientAngle: 0,
  gradientOrigin: { x: 0.5, y: 0.5 },
  radialRadius: 540,
};

function loadRecentFonts(): string[] {
  try { return JSON.parse(localStorage.getItem('cs_recent_fonts') || '[]'); } catch { return []; }
}

const initialState: EditorState = {
  pages: [{ id: 'page_initial', name: 'Page 1' }],
  activePageIndex: 0,
  activeTool: 'select',
  activePanel: null,
  selectedObjectIds: [],
  selectionMode: 'single',
  selectionStripOpen: false,
  canvasSize: { width: 1080, height: 1080 },
  canvasUnit: DEFAULT_UNIT,
  canvasDpi: DEFAULT_DPI,
  canvasSizeOpen: false,
  projectName: 'Untitled Design',
  customFonts: [],
  recentFonts: loadRecentFonts(),
  isDirty: false,
  canUndo: false,
  canRedo: false,
  gridEnabled: false,
  showGuides: true,
  showRulers: false,
  snapToGrid: false,
  gridSize: 20,
  gridLocked: true,
  guidesLocked: true,
  guides: { h: [], v: [] },
  gridColumns: 12,
  gridRows: 12,
  gridColumnGap: 24,
  gridRowGap: 24,
  gridGapUnit: 'px',
  gridColor: '#00F5FF',
  gridOpacity: 0.3,
  gridLineWeight: 1,
  gridSlanted: false,
  gridSlantAngle: 30,
  gridColumnPositions: [],
  gridRowPositions: [],
  canvasBg: defaultBg,
  brushPreset: 'standard',
  brushColor: '#00F5FF',
  brushSize: 8,
  brushOpacity: 100,
  neonIntensity: 60,
  brushFeather: 0,
  brushFlow: 100,
  brushSpacing: 10,
  brushSmoothing: 20,
  brushTip: 'hard-round',
  brushAngle: 0,
  brushRoundness: 100,
  brushBlend: 'normal',
  brushSizeJitter: 0,
  brushAngleJitter: 0,
  brushScatter: 0,
  brushFollowStroke: false,
  brushSymmetry: 'off',
};

function reducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'SET_PAGES': {
      const pages = action.payload.pages.length > 0 ? action.payload.pages : state.pages;
      const activePageIndex = Math.max(0, Math.min(pages.length - 1, action.payload.activePageIndex));
      return { ...state, pages, activePageIndex };
    }
    case 'SET_TOOL':
      // Switching tools always dismisses the selection-mode popover.
      return { ...state, activeTool: action.payload, selectionStripOpen: false };
    case 'TOGGLE_PANEL': {
      const nextPanel = state.activePanel === action.payload ? null : action.payload;
      return {
        ...state,
        activePanel: nextPanel,
        activeTool: isModalPanel(nextPanel) ? 'select' : state.activeTool,
        selectionStripOpen: false,
      };
    }
    case 'CLOSE_PANEL':
      return { ...state, activePanel: null };
    case 'DISMISS_OVERLAYS':
      return { ...state, activePanel: null, activeTool: 'select', selectionStripOpen: false, canvasSizeOpen: false };
    case 'SET_SELECTED':
      return { ...state, selectedObjectIds: action.payload };
    case 'SET_SELECTION_MODE':
      return state.selectionMode === action.payload
        ? state
        : { ...state, selectionMode: action.payload };
    case 'SET_SELECTION_STRIP':
      return state.selectionStripOpen === action.payload
        ? state
        : { ...state, selectionStripOpen: action.payload };
    case 'SET_CANVAS_SIZE':
      return { ...state, canvasSize: action.payload };
    case 'SET_CANVAS_UNITS': {
      const dpi = normalizeDpi(action.payload.dpi);
      return state.canvasUnit === action.payload.unit && state.canvasDpi === dpi
        ? state
        : { ...state, canvasUnit: action.payload.unit, canvasDpi: dpi };
    }
    case 'OPEN_CANVAS_SIZE':
      return state.canvasSizeOpen ? state : { ...state, canvasSizeOpen: true, selectionStripOpen: false };
    case 'CLOSE_CANVAS_SIZE':
      return state.canvasSizeOpen ? { ...state, canvasSizeOpen: false } : state;
    case 'SET_PROJECT_NAME':
      return { ...state, projectName: action.payload };
    case 'ADD_CUSTOM_FONT':
      return state.customFonts.includes(action.payload)
        ? state
        : { ...state, customFonts: [...state.customFonts, action.payload] };
    case 'REMOVE_CUSTOM_FONT':
      return { ...state, customFonts: state.customFonts.filter((f) => f !== action.payload) };
    case 'SET_RECENT_FONTS': {
      try { localStorage.setItem('cs_recent_fonts', JSON.stringify(action.payload)); } catch { /* ignore */ }
      return { ...state, recentFonts: action.payload };
    }
    case 'SET_DIRTY':
      return state.isDirty === action.payload ? state : { ...state, isDirty: action.payload };
    case 'SET_UNDO_REDO':
      return state.canUndo === action.payload.canUndo && state.canRedo === action.payload.canRedo
        ? state
        : { ...state, canUndo: action.payload.canUndo, canRedo: action.payload.canRedo };
    case 'TOGGLE_GRID':
      return { ...state, gridEnabled: !state.gridEnabled };
    case 'TOGGLE_GUIDES':
      return { ...state, showGuides: !state.showGuides };
    case 'TOGGLE_RULERS':
      return { ...state, showRulers: !state.showRulers };
    case 'TOGGLE_SNAP':
      return { ...state, snapToGrid: !state.snapToGrid };
    case 'SET_GRID_SIZE':
      return { ...state, gridSize: action.payload };
    case 'TOGGLE_GRID_LOCKED':
      return { ...state, gridLocked: !state.gridLocked };
    case 'TOGGLE_GUIDES_LOCKED':
      return { ...state, guidesLocked: !state.guidesLocked };
    case 'SET_GRID_COLUMNS':
      return { ...state, gridColumns: Math.max(1, Math.min(200, Math.round(action.payload))), gridColumnPositions: [] };
    case 'SET_GRID_ROWS':
      return { ...state, gridRows: Math.max(1, Math.min(200, Math.round(action.payload))), gridRowPositions: [] };
    case 'SET_GRID_GAP':
      return action.payload.axis === 'x'
        ? { ...state, gridColumnGap: Math.max(0, Math.min(99, action.payload.value)), gridColumnPositions: [] }
        : { ...state, gridRowGap: Math.max(0, Math.min(99, action.payload.value)), gridRowPositions: [] };
    case 'SET_GRID_GAP_UNIT':
      return { ...state, gridGapUnit: action.payload, gridColumnPositions: [], gridRowPositions: [] };
    case 'SET_GRID_COLOR':
      // Canonical form is opaque #RRGGBB (the picker emits rgba()). Line alpha is gridOpacity.
      if (!isValidColorInput(action.payload)) return state;
      return { ...state, gridColor: colorToHexInput({ ...parseColor(action.payload), alpha: 1 }) };
    case 'SET_GRID_OPACITY':
      return { ...state, gridOpacity: Math.max(0.05, Math.min(1, action.payload)) };
    case 'SET_GRID_LINE_WEIGHT':
      return { ...state, gridLineWeight: Math.max(0.5, Math.min(6, action.payload)) };
    case 'TOGGLE_GRID_SLANT':
      return { ...state, gridSlanted: !state.gridSlanted };
    case 'SET_GRID_SLANT_ANGLE':
      return { ...state, gridSlantAngle: Math.max(-60, Math.min(60, action.payload)) };
    case 'SET_GRID_POSITIONS':
      return action.payload.axis === 'v'
        ? { ...state, gridColumnPositions: action.payload.positions }
        : { ...state, gridRowPositions: action.payload.positions };
    case 'RESET_GRID_POSITIONS':
      return { ...state, gridColumnPositions: [], gridRowPositions: [] };
    case 'SET_GUIDES':
      return { ...state, guides: action.payload };
    case 'ADD_GUIDE': {
      const axis = action.payload.axis;
      return { ...state, guides: { ...state.guides, [axis]: [...state.guides[axis], action.payload.pos] } };
    }
    case 'REMOVE_GUIDE': {
      const axis = action.payload.axis;
      const idx = action.payload.idx;
      return { ...state, guides: { ...state.guides, [axis]: state.guides[axis].filter((_v, i) => i !== idx) } };
    }
    case 'SET_CANVAS_BG':
      return { ...state, canvasBg: action.payload };
    case 'SET_BRUSH_PRESET':
      return { ...state, brushPreset: action.payload };
    case 'SET_BRUSH_COLOR':
      return { ...state, brushColor: action.payload };
    case 'SET_BRUSH_SIZE':
      return { ...state, brushSize: Math.max(1, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_OPACITY':
      return { ...state, brushOpacity: Math.max(0, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_FEATHER':
      return { ...state, brushFeather: Math.max(0, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_FLOW':
      return { ...state, brushFlow: Math.max(1, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_SPACING':
      return { ...state, brushSpacing: Math.max(1, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_SMOOTHING':
      return { ...state, brushSmoothing: Math.max(0, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_TIP': {
      // A tip preset seeds feather, spacing, roundness and angle; each stays
      // freely editable afterwards.
      const { defaults } = getBrushTip(action.payload);
      return {
        ...state,
        brushTip: action.payload,
        brushFeather: defaults.feather,
        brushSpacing: defaults.spacing,
        brushRoundness: defaults.roundness,
        brushAngle: defaults.angle,
      };
    }
    case 'SET_BRUSH_ANGLE':
      return { ...state, brushAngle: ((Math.round(action.payload) % 360) + 360) % 360 };
    case 'SET_BRUSH_ROUNDNESS':
      return { ...state, brushRoundness: Math.max(10, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_BLEND':
      return { ...state, brushBlend: action.payload };
    case 'SET_BRUSH_SIZE_JITTER':
      return { ...state, brushSizeJitter: Math.max(0, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_ANGLE_JITTER':
      return { ...state, brushAngleJitter: Math.max(0, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_SCATTER':
      return { ...state, brushScatter: Math.max(0, Math.min(100, Math.round(action.payload))) };
    case 'SET_BRUSH_FOLLOW_STROKE':
      return { ...state, brushFollowStroke: action.payload };
    case 'SET_BRUSH_SYMMETRY':
      return { ...state, brushSymmetry: action.payload };
    case 'SET_NEON_INTENSITY':
      return { ...state, neonIntensity: Math.max(0, Math.min(100, Math.round(action.payload))) };
    default:
      return state;
  }
}

interface EditorContextType {
  state: EditorState;
  dispatch: React.Dispatch<EditorAction>;
}

const EditorContext = createContext<EditorContextType | null>(null);

export function EditorProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used within EditorProvider');
  return ctx;
}
