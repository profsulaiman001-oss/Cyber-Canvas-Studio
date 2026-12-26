import type { ComponentType } from 'react';
import {
  AlignCenter,
  Box,
  CaseSensitive,
  Contrast,
  Crop,
  Download,
  Eraser,
  FileArchive,
  Files,
  FolderOpen,
  GitBranch,
  Grip,
  Hand,
  Image as ImageIcon,
  Layers,
  Layers2,
  Maximize2,
  MousePointer2,
  PaintBucket,
  Paintbrush,
  Palette,
  PenLine,
  PenTool,
  Pipette,
  Plus,
  Ruler,
  Scissors,
  SlidersHorizontal,
  SlidersVertical,
  Sparkles,
  Type,
  Zap,
  ZoomIn,
} from 'lucide-react';
import BlurIcon from '@/components/icons/BlurIcon';
import ColorEraserIcon from '@/components/icons/ColorEraserIcon';
import PerspectiveIcon from '@/components/icons/PerspectiveIcon';
import ShadowIcon from '@/components/icons/ShadowIcon';

/**
 * Content for Help → Quick Guides. Every entry maps to a tool that exists in the
 * desktop tool rail, the right dock, the menu bar or the page strip. Plain data
 * only: no links, no images, nothing loaded from the network.
 */
export type GuideIcon = ComponentType<{ size?: number; className?: string }>;

export interface ToolGuide {
  id: string;
  name: string;
  icon: GuideIcon;
  /** One plain-English sentence. */
  summary: string;
  /** 3–4 short steps. */
  steps: string[];
  tip: string;
  /** Only set when the app really has a shortcut for the tool. */
  shortcut?: string;
  /** Extra words that should find this guide in search. */
  keywords?: string;
}

export interface GuideCategory {
  id: string;
  title: string;
  tools: ToolGuide[];
}

export const GUIDE_CATEGORIES: GuideCategory[] = [
  {
    id: 'navigation',
    title: 'Navigation & Canvas',
    tools: [
      {
        id: 'select',
        name: 'Select',
        icon: MousePointer2,
        summary: 'Pick, move, resize and rotate anything on your canvas.',
        steps: [
          'Click an object on the canvas to select it.',
          'Drag it to move it, or drag the corner handles to resize and rotate.',
          'Click the Select tool again to switch between Single and Multi selection.',
          'Press Esc to deselect everything.',
        ],
        tip: 'Multi mode lets you add objects to a selection with plain clicks, no Shift key needed.',
        shortcut: 'V',
        keywords: 'move resize rotate multi selection deselect',
      },
      {
        id: 'pan',
        name: 'Pan (Hand)',
        icon: Hand,
        summary: 'Slide the canvas around so you can reach any part of your design.',
        steps: [
          'Choose the Hand tool in the left tool rail.',
          'Drag on the canvas to move the view.',
          'Choose Back to Select in the dock when you are done.',
        ],
        tip: 'Hold Space at any time to pan temporarily, then let go to return to your tool.',
        shortcut: 'H / Space',
        keywords: 'hand scroll move view',
      },
      {
        id: 'zoom',
        name: 'Zoom',
        icon: ZoomIn,
        summary: 'Get closer to fine detail or step back to see the whole design.',
        steps: [
          'Open Zoom in the tool rail.',
          'Use the slider, the + and − buttons or a preset such as 50% or 200%.',
          'Choose Fit Canvas to see the whole artboard again.',
        ],
        tip: 'Hold Ctrl (or ⌘) and scroll the mouse wheel to zoom without opening the panel.',
        shortcut: 'Ctrl + / − / 0',
        keywords: 'magnify fit percent scale',
      },
      {
        id: 'canvas-size',
        name: 'Canvas Size',
        icon: Maximize2,
        summary: 'Set the width, height and resolution of your artboard.',
        steps: [
          'Open Image → Canvas Size….',
          'Pick a preset such as Instagram Post, A4 or YouTube Thumbnail, or choose Custom.',
          'Type your own width and height, and set the units and resolution if needed.',
          'Confirm to apply the new size.',
        ],
        tip: 'Use the swap button to flip between portrait and landscape in one tap.',
        keywords: 'artboard dimensions resolution dpi preset size document',
      },
      {
        id: 'canvas-background',
        name: 'Canvas Background',
        icon: PaintBucket,
        summary: 'Choose what sits behind your design: a color, gradient, transparency or artwork.',
        steps: [
          'Open Image → Canvas Background….',
          'Pick Solid, Gradient, Transparent or Image.',
          'Adjust the colors or choose a ready-made background.',
        ],
        tip: 'Turn on a transparent background when you plan to export a PNG with no backdrop.',
        keywords: 'backdrop background color gradient transparent',
      },
      {
        id: 'rulers-guides',
        name: 'Rulers & Guides',
        icon: Ruler,
        summary: 'Show rulers, guides and a grid so everything lines up neatly.',
        steps: [
          'Open the View menu and switch on Rulers, Guides or Grid.',
          'Turn on Smart Snapping so objects click into place.',
          'Choose Grid Settings… to change rows, columns, color and line weight.',
        ],
        tip: 'Press G to show or hide the grid quickly.',
        shortcut: 'G (Grid)',
        keywords: 'grid snap snapping align ruler guide layout',
      },
    ],
  },
  {
    id: 'create',
    title: 'Create & Draw',
    tools: [
      {
        id: 'add',
        name: 'Add (Shapes & Images)',
        icon: Plus,
        summary: 'Drop shapes, icons, mockups and your own images onto the canvas.',
        steps: [
          'Open Add in the tool rail.',
          'Search or browse the categories, then click an element to place it.',
          'Use File → Import Images… to bring in your own pictures.',
          'You can also drag image files straight onto the canvas.',
        ],
        tip: 'Press R for a rectangle or C for a circle without opening the panel.',
        shortcut: 'R / C',
        keywords: 'shape rectangle circle icon image import photo mockup element',
      },
      {
        id: 'text',
        name: 'Text',
        icon: Type,
        summary: 'Add and edit text, then choose its font, size and color.',
        steps: [
          'Open Text from the Window menu or the dock, or press T.',
          'Click Add Text, type your words, then press Add to Canvas.',
          'Choose a font, size and color in the toolbar above the canvas.',
          'Double-click the text on the canvas to edit it again.',
        ],
        tip: 'Upload your own font from the ⋮ menu at the top of the Text panel.',
        shortcut: 'T',
        keywords: 'font type typography write words heading',
      },
      {
        id: 'vectors',
        name: 'Vectors & Pen',
        icon: GitBranch,
        summary: 'Draw lines, curves and custom shapes that stay sharp at any size.',
        steps: [
          'Open Vector Shapes in the tool rail.',
          'Choose Pen, Line, Bézier Curve or Spline Path.',
          'Click to place points; drag to pull curve handles.',
          'Click the first point to close the shape, or press Done.',
        ],
        tip: 'Use Clipping Mask in the same panel to hide parts of one object inside another.',
        keywords: 'pen path bezier spline line curve draw shape clipping mask',
      },
      {
        id: 'vector-node-editor',
        name: 'Vector Node Editor',
        icon: PenTool,
        summary: 'Reshape a vector path point by point.',
        steps: [
          'Select a vector path on the canvas.',
          'Choose Edit Vector in the Vectors panel.',
          'Drag points and handles, or use Add Node and Delete Node.',
          'Switch a point between straight and curved, then finish editing.',
        ],
        tip: 'Fill and Stroke are one tap away inside the editor, and they bring you back to it afterwards.',
        keywords: 'node anchor point handle edit path smooth mirror',
      },
      {
        id: 'brush',
        name: 'Brush',
        icon: Paintbrush,
        summary: 'Paint freehand strokes with adjustable size, softness and style.',
        steps: [
          'Choose Brush in the tool rail.',
          'Pick a brush type such as Paint, Airbrush or Neon.',
          'Set the size, opacity and color in the toolbar.',
          'Drag on the canvas to paint, then switch back to Select.',
        ],
        tip: 'Raise Smoothing for steadier, cleaner lines.',
        keywords: 'paint draw airbrush neon freehand stroke',
      },
      {
        id: 'eraser',
        name: 'Eraser',
        icon: Eraser,
        summary: 'Rub away parts of an image or layer with a soft brush.',
        steps: [
          'Select one layer, then open Eraser in the tool rail.',
          'Set the brush size, hardness and feather.',
          'Drag over the areas to erase.',
          'Press Apply to keep the result, or Reset to start over.',
        ],
        tip: 'Lower the hardness for soft, natural-looking edges.',
        keywords: 'erase remove rub delete pixels cutout',
      },
      {
        id: 'slice',
        name: 'Slice',
        icon: Scissors,
        summary: 'Cut an object along a straight, curved, freehand or polygon line to split or mask it.',
        steps: [
          'Select one object, then open Slice in the tool rail.',
          'Pick a curve shape, or choose Freehand, Knife or Polygon and draw the cut on the canvas.',
          'Choose Split, Mask In or Mask Out, and press Invert to flip the cut region.',
          'Press Apply to finish.',
        ],
        tip: 'Use Split Offset to pull the two halves apart for a torn-paper look.',
        keywords: 'cut split curved mask divide freehand lasso knife polygon invert',
      },
      {
        id: 'eyedropper',
        name: 'Eyedropper',
        icon: Pipette,
        summary: 'Pick up any color you see on the canvas and reuse it.',
        steps: [
          'Press I, or choose Eyedropper in the tool rail.',
          'Click any color on the canvas to sample it.',
          'The picked color is sent to the color panel you were using.',
        ],
        tip: 'Open a fill or stroke color first so the picked color goes where you expect.',
        shortcut: 'I',
        keywords: 'color picker sample pick',
      },
    ],
  },
  {
    id: 'transform',
    title: 'Transform & Layout',
    tools: [
      {
        id: 'crop',
        name: 'Crop',
        icon: Crop,
        summary: 'Trim an image down to the part you want to keep.',
        steps: [
          'Select an image, then choose Crop in the tool rail or Image → Crop….',
          'Drag the edges or corners of the crop frame.',
          'Confirm to apply the crop.',
        ],
        tip: 'You can also use Fill Shape with Image… in the Image menu to place a photo inside a shape.',
        keywords: 'trim cut image frame fill shape',
      },
      {
        id: 'perspective',
        name: 'Perspective',
        icon: PerspectiveIcon,
        summary: 'Skew or tilt an object so it looks like it sits in 3D space.',
        steps: [
          'Select an object and open Perspective from the dock.',
          'Choose a mode such as Perspective, Skew or Free Distort.',
          'Drag the corner points or use the sliders.',
          'Press Apply, or Reset corners to start over.',
        ],
        tip: 'Turn on the perspective grid overlay to line things up with a surface.',
        keywords: 'skew distort tilt warp corners 3d',
      },
      {
        id: 'transform',
        name: 'Transform',
        icon: Maximize2,
        summary: 'Set exact size, position and rotation with numbers.',
        steps: [
          'Select an object and open Transform from the dock.',
          'Type a width, height, X, Y or rotation.',
          'Turn on Lock ratio to keep proportions.',
          'Use the flip and rotate 90° buttons for quick turns.',
        ],
        tip: 'Shift + H and Shift + V flip the selection horizontally and vertically.',
        shortcut: 'Shift + H / V',
        keywords: 'resize rotate flip scale position size',
      },
      {
        id: 'align',
        name: 'Align & Nudge',
        icon: AlignCenter,
        summary: 'Line objects up precisely and move them one small step at a time.',
        steps: [
          'Select one or more objects.',
          'Use the Align & Position controls on the toolbar to center or align them.',
          'Open Nudge in the dock to move by a set step.',
        ],
        tip: 'Arrow keys nudge 1px; hold Shift to nudge 20px.',
        shortcut: 'Arrows / Shift + Arrows',
        keywords: 'align center distribute position nudge move precise',
      },
      {
        id: 'layers',
        name: 'Layers & Masks',
        icon: Layers,
        summary: 'Organize everything in your design and control what sits on top.',
        steps: [
          'Open Layers in the dock.',
          'Click a layer to select it; use the controls to lock, hide or reorder it.',
          'Select layers and press Ctrl+G to group them.',
          'Use Layer → Create Mask from Selection to mask a layer, or Release Mask to undo it.',
        ],
        tip: 'Use Bring Forward and Send Backward with Ctrl + ] and Ctrl + [.',
        shortcut: 'Ctrl+G / Ctrl+] / Ctrl+[',
        keywords: 'order stack group ungroup lock hide visibility mask opacity',
      },
      {
        id: 'shape-modifiers',
        name: 'Shape Modifiers & Boolean',
        icon: Layers2,
        summary: 'Combine, cut and intersect shapes to build new ones.',
        steps: [
          'Select two or more shapes.',
          'Open Shape Modifiers in the dock.',
          'Choose Union, Subtract, Intersect, Exclude, Divide, Trim, Weld or Compound.',
        ],
        tip: 'Shape order matters for Subtract: the top shape cuts out of the one below.',
        keywords: 'boolean union subtract intersect exclude divide trim weld compound pathfinder',
      },
    ],
  },
  {
    id: 'style',
    title: 'Style & Effects',
    tools: [
      {
        id: 'style-fill',
        name: 'Style & Fill',
        icon: SlidersHorizontal,
        summary: 'Change an object’s color, gradient, opacity and corner radius.',
        steps: [
          'Select an object and open Style & Fill in the dock.',
          'Change the Fill color, or use Color Studio for gradients.',
          'Adjust opacity and corner radius.',
        ],
        tip: 'Use Copy Style and Paste Style in the Edit menu to reuse a look on other objects.',
        keywords: 'fill color gradient opacity radius corner appearance',
      },
      {
        id: 'color-studio',
        name: 'Color Studio',
        icon: Palette,
        summary: 'Mix precise colors and keep a history of the ones you used.',
        steps: [
          'Open Color Studio in the dock.',
          'Pick a color with the picker or type a value.',
          'Choose solid or gradient mode and set the stops.',
        ],
        tip: 'Your recent colors are remembered so you can reuse them quickly.',
        keywords: 'palette hex gradient swatch history picker',
      },
      {
        id: 'stroke',
        name: 'Stroke',
        icon: PenLine,
        summary: 'Add and style an outline around any object.',
        steps: [
          'Select an object and open Stroke in the dock.',
          'Turn the stroke on and choose a color.',
          'Set the width, pattern (solid, dash or dot), caps and joins.',
        ],
        tip: 'Type an exact pixel width when you need a precise outline.',
        keywords: 'outline border line width dash dot cap join',
      },
      {
        id: 'shadow-glow',
        name: 'Shadow & Glow',
        icon: ShadowIcon,
        summary: 'Give objects depth with soft shadows, ground shadows or a neon glow.',
        steps: [
          'Select an object and open Shadows in the dock.',
          'Pick a shadow type and adjust blur, offset and opacity.',
          'For a neon glow, open Style & Fill and turn on Glow.',
        ],
        tip: 'Keep opacity low for realistic shadows; raise intensity for a bold glow.',
        keywords: 'drop shadow neon glow ground floor hover depth',
      },
      {
        id: 'typography',
        name: 'Typography & Text Effects',
        icon: CaseSensitive,
        summary: 'Fine-tune spacing and add effects to selected text.',
        steps: [
          'Select a text object.',
          'Open Typography & Text Effects in the dock.',
          'Adjust spacing and style, or apply a text effect.',
        ],
        tip: 'This panel is only available when a text object is selected.',
        keywords: 'font letter spacing line height effect text style',
      },
      {
        id: 'texture',
        name: 'Texture Studio',
        icon: Grip,
        summary: 'Overlay paper, grain and other textures on an object.',
        steps: [
          'Select an object and open Texture Studio in the dock.',
          'Choose a preset or upload your own texture.',
          'Set the blend strength, scale and blend mode.',
        ],
        tip: 'Lower the blend strength first, then raise it until the texture feels right.',
        keywords: 'grain paper overlay pattern blend',
      },
      {
        id: 'three-d',
        name: '3D Extrusion Studio',
        icon: Box,
        summary: 'Turn flat shapes and text into chunky 3D objects.',
        steps: [
          'Select an object and open 3D Extrusion Studio in the dock.',
          'Switch the extrusion effect on.',
          'Set the depth, direction and depth color.',
          'Choose a lighting preset such as Studio, Matte or Chrome.',
        ],
        tip: 'Bevel Taper smooths the far layers into the face for a cleaner edge.',
        keywords: 'extrude depth bevel lighting chrome matte',
      },
      {
        id: 'adjust',
        name: 'Adjustments',
        icon: SlidersVertical,
        summary: 'Correct brightness, contrast and color on an image.',
        steps: [
          'Select an image and choose Image → Adjustments….',
          'Drag the sliders to change the look.',
          'Choose Reset to return to the original look.',
        ],
        tip: 'Small changes usually look best; nudge a slider, then compare.',
        keywords: 'brightness contrast saturation exposure color correction',
      },
      {
        id: 'filters',
        name: 'Filter Gallery',
        icon: Sparkles,
        summary: 'Apply one-tap looks to your images.',
        steps: [
          'Select an image and choose Image → Filter Gallery….',
          'Click a filter to preview it.',
          'Press Apply to keep it, or Cancel to discard it.',
        ],
        tip: 'Convert to image if you want to bake the filter into the layer.',
        keywords: 'filter effect preset look instagram',
      },
      {
        id: 'duotone',
        name: 'Duotone',
        icon: Contrast,
        summary: 'Recolor an image using two colors for a bold poster look.',
        steps: [
          'Select an image and choose Image → Duotone….',
          'Pick a preset or choose your own two colors.',
          'Adjust the intensity, tone balance and tonal contrast, then Apply.',
        ],
        tip: 'Pick one dark and one bright color for the strongest contrast.',
        keywords: 'gradient map two color tint',
      },
      {
        id: 'blur',
        name: 'Blur & Lens Blur',
        icon: BlurIcon,
        summary: 'Soften an image, or blur the background around a sharp focus point.',
        steps: [
          'Select an image and open Blur in the tool rail.',
          'Choose Blur Brush, or a Radial or Tilt-Shift focus blur.',
          'Set the radius or strength and the feather.',
          'Press Apply.',
        ],
        tip: 'Use Invert focus to blur the center and keep the edges sharp instead.',
        keywords: 'lens focus tilt shift radial soften depth of field',
      },
      {
        id: 'color-eraser',
        name: 'Color Eraser & Replacer',
        icon: ColorEraserIcon,
        summary: 'Remove or swap one color on an image, shape, vector or text layer.',
        steps: [
          'Select a layer and open Color Eraser / Replacer.',
          'Tap a color on the layer to target it.',
          'Choose Erase Color or Replace Color, then set tolerance and softness.',
          'Press Apply.',
        ],
        tip: 'Contiguous only changes touching pixels; Global changes the color everywhere.',
        keywords: 'remove recolor swap chroma key tolerance',
      },
      {
        id: 'background-remover',
        name: 'Background Remover',
        icon: ImageIcon,
        summary: 'Cut the background out of a photo so only the subject remains.',
        steps: [
          'Select an image and choose Image → Background Remover….',
          'Choose a removal mode and tap a color sample if needed.',
          'Adjust sensitivity, edge refine and edge feather.',
          'Press Apply.',
        ],
        tip: 'Works best on photos with a clear, plain background.',
        keywords: 'cutout transparent remove bg subject',
      },
    ],
  },
  {
    id: 'projects',
    title: 'Projects & Output',
    tools: [
      {
        id: 'open-projects',
        name: 'Open Projects',
        icon: FolderOpen,
        summary: 'Save your work and jump back into any project on this device.',
        steps: [
          'Press Ctrl+S to save the current project.',
          'Choose File → Open Projects… (Ctrl+O) to see all saved projects.',
          'Click a project to open it, or File → New Project (Ctrl+N) to start fresh.',
        ],
        tip: 'Click the project name in the top bar to rename it.',
        shortcut: 'Ctrl+O / Ctrl+S / Ctrl+N',
        keywords: 'save new load recent project manager tabs',
      },
      {
        id: 'pages',
        name: 'Pages & Carousels',
        icon: Files,
        summary: 'Build several pages in one project, perfect for carousels and multi-page documents.',
        steps: [
          'Use the Pages strip at the bottom of the studio.',
          'Add a blank page, or duplicate the current one.',
          'Move pages left or right, or delete the ones you do not need.',
          'Double-click a page to rename it.',
        ],
        tip: 'Export all pages at once as a ZIP or a single multi-page PDF.',
        keywords: 'carousel slides multi page filmstrip duplicate reorder',
      },
      {
        id: 'import-export-project',
        name: 'Import & Export Project',
        icon: FileArchive,
        summary: 'Back up or move a whole project as one .spx file.',
        steps: [
          'Choose File → Export Project to save a .spx file.',
          'Choose File → Import Project… to open a .spx file.',
          'Keep the .spx file somewhere safe as a backup.',
        ],
        tip: 'A .spx file holds all your pages and layers, so it is the best way to share editable work.',
        keywords: 'spx archive backup share transfer file',
      },
      {
        id: 'export',
        name: 'Export',
        icon: Download,
        summary: 'Save your design as an image or PDF.',
        steps: [
          'Click Export in the top bar, or choose File → Export….',
          'Pick a format: PNG, JPEG, WEBP, SVG or PDF.',
          'Set quality, resolution and transparent background if needed.',
          'Choose the current page or all pages, then export.',
        ],
        tip: 'Use File → Export Selection as PNG to save just the selected object.',
        keywords: 'save image png jpeg jpg webp svg pdf zip download',
      },
      {
        id: 'quick-export',
        name: 'Quick Export PNG',
        icon: Zap,
        summary: 'Save the current page as a PNG in one step.',
        steps: [
          'Choose File → Quick Export as PNG.',
          'Spiexel saves the whole canvas as a PNG named after your project.',
        ],
        tip: 'Need another format, resolution or page range? Use Export… instead.',
        shortcut: 'Ctrl+Shift+E',
        keywords: 'fast png save image one click',
      },
    ],
  },
];


export const ALL_GUIDES: ToolGuide[] = GUIDE_CATEGORIES.flatMap((category) => category.tools);
