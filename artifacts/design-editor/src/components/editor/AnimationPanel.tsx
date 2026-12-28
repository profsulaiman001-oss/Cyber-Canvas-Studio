import { PageTransitionSection } from '@/components/pages/TransitionControls';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Clapperboard, Eraser, Pause, Play } from 'lucide-react';
import type { FabricObject } from 'fabric';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import MobileTimelineWell from '@/components/animation/MobileTimelineWell';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useDock } from '@/components/layout/DockContext';
import DockableTray from '@/components/layout/DockableTray';
import { useAnimation } from '@/components/animation/AnimationContext';
import MobileTimelineTab from '@/components/animation/MobileTimelineTab';
import AnimationErrorBoundary from '@/components/animation/AnimationErrorBoundary';
import { isAnimatableLayer } from '@/lib/animationPlayer';
import {
  ANIM_DELAY_MAX,
  ANIM_DELAY_MIN,
  ANIM_DURATION_MAX,
  ANIM_DURATION_MIN,
  ANIM_INTENSITY_MAX,
  ANIM_INTENSITY_MIN,
  EASINGS,
  PAGE_DURATION_MAX,
  PAGE_DURATION_MIN,
  PRESETS_BY_SECTION,
  SECTION_LABELS,
  STAGGER_STEP,
  TEXT_IN_PRESETS,
  TEXT_UNITS,
  applyPatch,
  defaultSection,
  isTextLayer,
  isTextPreset,
  presetLabel,
  presetPatch,
  readLayerAnimation,
  textUnitsFor,
  writeLayerAnimation,
  type AnimationEasing,
  type SectionPatch,
  type AnimationSection,
  type InAnimation,
  type LayerAnimation,
  type LoopAnimation,
  type OutAnimation,
} from '@/lib/animation';
import {
  ANIMATION_THEMES,
  applyThemeToLayers,
  clearAnimationFromLayers,
  collectThemeLayers,
  pageHasAnimation,
  type ThemeId,
} from '@/lib/animationThemes';
import { usePanelOutsideDismissal } from './usePanelOutsideDismissal';

interface AnimationPanelProps {
  controller: CanvasController;
}

type SectionData = InAnimation | LoopAnimation | OutAnimation;
const SECTIONS: AnimationSection[] = ['in', 'loop', 'out'];
const ACCENT = '#00F5FF';

const round2 = (value: number) => Math.round(value * 100) / 100;

function SliderRow({
  label, value, min, max, step, unit, onChange, disabled = false, testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const shown = unit === 's' ? value.toFixed(1) : String(Math.round(value));
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <div className="flex items-center justify-between">
        <Label className="text-[11px] text-muted-foreground">{label}</Label>
        <span className="font-mono text-[11px] text-primary">{shown}{unit}</span>
      </div>
      <Slider
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
        disabled={disabled}
        aria-label={label}
      />
    </div>
  );
}

function Pill({
  active, disabled, onClick, children, testId, onPreviewStart, onPreviewEnd, title,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: string;
  testId?: string;
  title?: string;
  /** Hover (mouse) or tap (touch / pen) on a preset: play a quick look at it. */
  onPreviewStart?: () => void;
  onPreviewEnd?: () => void;
}) {
  return (
    <button
      type="button"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse' && !disabled) onPreviewStart?.(); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') onPreviewEnd?.(); }}
      onClick={() => {
        onClick();
        // A tap (or a click) also replays the effect with the settings it just got.
        if (!disabled) onPreviewStart?.();
      }}
      disabled={disabled}
      aria-pressed={active}
      data-testid={testId}
      title={title}
      className={`h-7 min-w-0 truncate rounded-full border px-2 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? 'border-[#00F5FF] bg-[#00F5FF]/10 text-[#00F5FF]'
          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-[#00F5FF]/40 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

function ActionButton({
  onClick, disabled, active, children, testId,
}: {
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={`flex h-8 min-w-0 items-center justify-center gap-1.5 truncate rounded-lg border px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? 'border-[#00F5FF] bg-[#00F5FF]/10 text-[#00F5FF]'
          : 'border-white/10 bg-white/[0.04] text-slate-200 hover:border-[#00F5FF]/40 hover:bg-[#00F5FF]/10 hover:text-[#00F5FF]'
      }`}
    >
      {children}
    </button>
  );
}

export default function AnimationPanel({ controller }: AnimationPanelProps) {
  const { state, dispatch } = useEditor();
  const { docked } = useDock();
  const isDesktop = useIsDesktop();
  // Mobile only: the studio lives in a docked well below the canvas.
  const inWell = !isDesktop && !docked;
  const [wellCollapsed, setWellCollapsed] = useState(false);
  const animation = useAnimation();
  const panelRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<AnimationSection>('in');
  // Mobile only: the Animation Studio sheet also holds the simplified keyframe Timeline.
  const [mode, setMode] = useState<'presets' | 'timeline'>('presets');
  const [expandedLocal, setExpanded] = useState(false);
  const [stagger, setStagger] = useState(false);
  // Layer animation lives on the Fabric object, so edits bump this to re-read it.
  const [, setVersion] = useState(0);
  // Phase 5B: the last theme / clear action, shown briefly as a caption (and a flash on its pill).
  const [themeNote, setThemeNote] = useState<{ id: ThemeId | null; text: string } | null>(null);
  const themeTimers = useRef<{ note?: number; preview?: number }>({});
  const expanded = docked || (inWell ? !wellCollapsed : expandedLocal);

  usePanelOutsideDismissal({
    active: state.activePanel === 'animate' && !inWell,
    panelRef,
    triggerSelector: '[data-testid="toolbar-animate"]',
  });

  // A preset preview never outlives the panel.
  const stopPreviewRef = useRef(animation.stopPresetPreview);
  stopPreviewRef.current = animation.stopPresetPreview;
  useEffect(() => () => stopPreviewRef.current(), []);
  useEffect(() => {
    const timers = themeTimers.current;
    return () => {
      window.clearTimeout(timers.note);
      window.clearTimeout(timers.preview);
    };
  }, []);
  useEffect(() => {
    if (state.activePanel !== 'animate') {
      stopPreviewRef.current();
      setWellCollapsed(false);
    }
  }, [state.activePanel]);

  if (state.activePanel !== 'animate') return null;

  const canvas = controller.getCanvas();
  const targets: FabricObject[] = (canvas?.getActiveObjects() ?? []).filter(isAnimatableLayer);
  const hasTargets = targets.length > 0;
  const layerAnimation: LayerAnimation = hasTargets ? readLayerAnimation(targets[0]) : {};
  const cfg: SectionData = layerAnimation[tab] ?? defaultSection(tab);
  const hasDelay = tab !== 'loop';
  const delayValue = 'delay' in cfg ? cfg.delay : 0;
  const easingValue: AnimationEasing = 'easing' in cfg ? cfg.easing : 'easeOut';
  const inactive = !hasTargets || cfg.preset === 'none';
  const canvasObjects = canvas?.getObjects() ?? [];
  const hasThemeLayers = collectThemeLayers(canvasObjects).length > 0;
  const hasAnyAnimation = pageHasAnimation(canvasObjects);
  // The Text preset group is offered when every selected layer is a text layer.
  const textSelected = hasTargets && targets.every(isTextLayer);
  const unitChoices = tab === 'in' ? textUnitsFor(cfg.preset) : null;
  const currentUnit = 'by' in cfg ? cfg.by : undefined;
  const cursorOn = tab === 'in' && cfg.preset === 'typewriter' && !('cursor' in cfg && cfg.cursor === false);

  const commit = () => {
    canvas?.requestRenderAll();
    controller.commitChange();
    setVersion((v) => v + 1);
  };

  const flashThemeNote = (id: ThemeId | null, text: string) => {
    setThemeNote({ id, text });
    window.clearTimeout(themeTimers.current.note);
    themeTimers.current.note = window.setTimeout(() => setThemeNote(null), 3200);
  };

  /**
   * Phase 5B: writes a theme onto every visible, unlocked layer of the page. All the layers are
   * edited first and committed once, so Undo / Redo treats the whole theme as a single step.
   */
  const applyTheme = (id: ThemeId) => {
    if (!canvas) return;
    animation.stop();
    animation.stopPresetPreview();
    const { width, height } = state.canvasSize;
    const result = applyThemeToLayers(id, canvas.getObjects(), width, height);
    if (result.count === 0) {
      flashThemeNote(null, 'No visible, unlocked layers to animate');
      return;
    }
    // The preview below is this edit's own commit, so the history save must not interrupt it.
    animation.markOwnCommit();
    commit();
    // Never shorten a page (an Out animation or keyframes may rely on it); only grow it so no entrance is cut off.
    if (result.neededDuration > animation.pageDuration + 1e-6) animation.setPageDuration(result.neededDuration);
    const label = ANIMATION_THEMES.find((theme) => theme.id === id)?.label ?? 'Theme';
    flashThemeNote(id, `${label} applied to ${result.count} ${result.count === 1 ? 'layer' : 'layers'}`);
    // Quick look at the whole cascade (the page duration needs a moment to reach the player).
    animation.seek(0);
    window.clearTimeout(themeTimers.current.preview);
    themeTimers.current.preview = window.setTimeout(() => animation.playPage(), 90);
  };

  /** Phase 5B: removes every layer's animation on this page as one history step. */
  const clearAllAnimation = () => {
    if (!canvas) return;
    animation.stop();
    animation.stopPresetPreview();
    window.clearTimeout(themeTimers.current.preview);
    const cleared = clearAnimationFromLayers(canvas.getObjects());
    if (cleared === 0) return;
    commit();
    animation.suspendPreview();
    flashThemeNote(null, `Cleared animation on ${cleared} ${cleared === 1 ? 'layer' : 'layers'}`);
  };

  const update = (patch: SectionPatch, section: AnimationSection = tab) => {
    if (!hasTargets) return;
    for (const obj of targets) {
      const existing = readLayerAnimation(obj);
      const base = existing[section] ?? defaultSection(section);
      writeLayerAnimation(obj, { ...existing, [section]: applyPatch(base, patch) } as LayerAnimation);
    }
    commit();
  };

  const choosePreset = (section: AnimationSection, preset: string) => {
    if (!hasTargets) return;
    setTab(section);
    update(presetPatch(section, layerAnimation[section], preset), section);
  };

  /** Hover / tap mini-preview: plays what picking `preset` would give, without storing anything. */
  const previewPreset = (section: AnimationSection, preset: string) => {
    if (!hasTargets || preset === 'none') return;
    const current = layerAnimation[section] ?? defaultSection(section);
    animation.previewPreset(section, applyPatch(current, presetPatch(section, layerAnimation[section], preset)));
  };
  const endPreview = () => animation.stopPresetPreview();

  const resetSection = () => {
    if (!hasTargets) return;
    for (const obj of targets) {
      const existing = readLayerAnimation(obj);
      writeLayerAnimation(obj, { ...existing, [tab]: undefined } as LayerAnimation);
    }
    commit();
  };

  const applyToAll = () => {
    if (!hasTargets || !canvas) return;
    const layers = canvas.getObjects().filter(isAnimatableLayer);
    layers.forEach((obj, index) => {
      // Text presets are only valid on text layers.
      if (isTextPreset(cfg.preset) && !isTextLayer(obj)) return;
      const existing = readLayerAnimation(obj);
      let next: SectionData | undefined = cfg.preset === 'none' ? undefined : { ...cfg };
      if (next && stagger && 'delay' in next) {
        // Entrances cascade bottom to top; exits leave in the same order.
        const rank = tab === 'in' ? index : layers.length - 1 - index;
        next = { ...next, delay: Math.min(ANIM_DELAY_MAX, round2(next.delay + rank * STAGGER_STEP)) };
      }
      writeLayerAnimation(obj, { ...existing, [tab]: next } as LayerAnimation);
    });
    commit();
  };

  const togglePreview = () => {
    if (animation.playing) animation.stop();
    else animation.previewSelection();
  };

  const showTimeline = !docked && expanded && mode === 'timeline';

  const tabHasMotion = (section: AnimationSection) => (layerAnimation[section]?.preset ?? 'none') !== 'none';

  const body = (
    <div className="space-y-3.5 px-3.5 pb-3.5 pt-3">
      <div className="flex items-center gap-2">
        <Clapperboard size={14} className="text-primary" />
        <span className="text-xs font-semibold text-primary">Animation Studio</span>
      </div>

      <div className="space-y-1.5" data-testid="animation-themes">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] text-muted-foreground">Themes</Label>
          <button
            type="button"
            onClick={clearAllAnimation}
            disabled={!hasAnyAnimation}
            data-testid="animation-themes-clear"
            title="Remove every layer's animation on this page"
            className="flex h-6 items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2 text-[11px] text-slate-300 transition-colors hover:border-[#00F5FF]/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Eraser size={11} />
            Clear all
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {ANIMATION_THEMES.map((theme) => (
            <Pill
              key={theme.id}
              active={themeNote?.id === theme.id}
              disabled={!hasThemeLayers}
              onClick={() => applyTheme(theme.id)}
              testId={`animation-theme-${theme.id}`}
              title={theme.hint}
            >
              {theme.label}
            </Pill>
          ))}
        </div>
        <p className="min-h-[14px] text-[10px] text-slate-400" role="status" aria-live="polite" data-testid="animation-themes-note">
          {themeNote?.text ?? ''}
        </p>
      </div>

      {!docked && (
        <div role="tablist" aria-label="Animation Studio view" className="grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-1">
          {(['presets', 'timeline'] as const).map((view) => (
            <button
              key={view}
              type="button"
              role="tab"
              aria-selected={mode === view}
              onClick={() => setMode(view)}
              data-testid={`animation-mode-${view}`}
              className={`h-7 rounded-md text-[11px] font-medium transition-colors ${mode === view ? 'text-[#00F5FF]' : 'text-slate-400 hover:text-white'}`}
              style={mode === view ? { background: 'rgba(0,245,255,0.12)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.35)' } : undefined}
            >
              {view === 'presets' ? 'Presets' : 'Timeline'}
            </button>
          ))}
        </div>
      )}

      {showTimeline && (
        <AnimationErrorBoundary scope="Timeline" onBack={() => setMode('presets')}>
          <MobileTimelineTab controller={controller} />
        </AnimationErrorBoundary>
      )}

      {!showTimeline && (
      <>
      <div role="tablist" aria-label="Animation type" className="grid grid-cols-3 gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-1">
        {SECTIONS.map((section) => (
          <button
            key={section}
            type="button"
            role="tab"
            aria-selected={tab === section}
            onClick={() => setTab(section)}
            data-testid={`animation-tab-${section}`}
            className={`relative h-7 rounded-md text-[11px] font-medium transition-colors ${
              tab === section ? 'bg-[#00F5FF]/12 text-[#00F5FF]' : 'text-slate-400 hover:text-white'
            }`}
            style={tab === section ? { background: 'rgba(0,245,255,0.12)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.35)' } : undefined}
          >
            {SECTION_LABELS[section]}
            {tabHasMotion(section) && (
              <span className="absolute right-1.5 top-1.5 h-1 w-1 rounded-full" style={{ background: ACCENT }} aria-hidden="true" />
            )}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-1.5" onPointerLeave={endPreview}>
        {PRESETS_BY_SECTION[tab].map((preset) => (
          <Pill
            key={preset.id}
            active={hasTargets && cfg.preset === preset.id}
            disabled={!hasTargets}
            onClick={() => choosePreset(tab, preset.id)}
            onPreviewStart={() => previewPreset(tab, preset.id)}
            onPreviewEnd={endPreview}
            testId={`animation-preset-${preset.id}`}
          >
            {preset.label}
          </Pill>
        ))}
      </div>

      {tab === 'in' && textSelected && (
        <div className="space-y-1.5" data-testid="animation-text-group">
          <Label className="text-[11px] text-muted-foreground">Text</Label>
          <div className="grid grid-cols-3 gap-1.5" onPointerLeave={endPreview}>
            {TEXT_IN_PRESETS.map((preset) => (
              <Pill
                key={preset.id}
                active={cfg.preset === preset.id}
                onClick={() => choosePreset('in', preset.id)}
                onPreviewStart={() => previewPreset('in', preset.id)}
                onPreviewEnd={endPreview}
                testId={`animation-preset-${preset.id}`}
              >
                {preset.label}
              </Pill>
            ))}
          </div>
        </div>
      )}

      {unitChoices && (
        <div className="space-y-1.5" data-testid="animation-by">
          <Label className="text-[11px] text-muted-foreground">By</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {TEXT_UNITS.filter((unit) => unitChoices.includes(unit.id)).map((unit) => (
              <Pill
                key={unit.id}
                active={(currentUnit ?? presetPatch('in', undefined, cfg.preset).by) === unit.id}
                onClick={() => update({ by: unit.id })}
                testId={`animation-by-${unit.id}`}
              >
                {unit.label}
              </Pill>
            ))}
          </div>
        </div>
      )}

      {tab === 'in' && cfg.preset === 'typewriter' && (
        <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5">
          <Label className="text-[11px] text-muted-foreground">Blinking cursor</Label>
          <Switch
            checked={cursorOn}
            onCheckedChange={(checked) => update({ cursor: checked })}
            aria-label="Typewriter cursor"
            data-testid="animation-cursor"
          />
        </div>
      )}

      <div className="space-y-3">
        <SliderRow
          label="Duration"
          value={cfg.duration}
          min={ANIM_DURATION_MIN}
          max={ANIM_DURATION_MAX}
          step={0.1}
          unit="s"
          disabled={inactive}
          onChange={(value) => update({ duration: round2(value) })}
          testId="animation-duration"
        />
        {hasDelay && (
          <SliderRow
            label="Delay"
            value={delayValue}
            min={ANIM_DELAY_MIN}
            max={ANIM_DELAY_MAX}
            step={0.1}
            unit="s"
            disabled={inactive}
            onChange={(value) => update({ delay: round2(value) })}
            testId="animation-delay"
          />
        )}
        <SliderRow
          label="Intensity"
          value={cfg.intensity}
          min={ANIM_INTENSITY_MIN}
          max={ANIM_INTENSITY_MAX}
          step={1}
          unit="%"
          disabled={inactive}
          onChange={(value) => update({ intensity: Math.round(value) })}
          testId="animation-intensity"
        />
      </div>

      {hasDelay && (
        <div className="space-y-1.5">
          <Label className="text-[11px] text-muted-foreground">Easing</Label>
          <div className="grid grid-cols-2 gap-1.5">
            {EASINGS.map((easing) => (
              <Pill
                key={easing.id}
                active={!inactive && easingValue === easing.id}
                disabled={inactive}
                onClick={() => update({ easing: easing.id })}
                testId={`animation-easing-${easing.id}`}
              >
                {easing.label}
              </Pill>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5">
        <ActionButton onClick={togglePreview} active={animation.playing} testId="animation-preview">
          {animation.playing ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
          {animation.playing ? 'Stop' : 'Preview'}
        </ActionButton>
        <ActionButton onClick={applyToAll} disabled={!hasTargets} testId="animation-apply-all">Apply to all</ActionButton>
        <ActionButton onClick={resetSection} disabled={!hasTargets} testId="animation-reset">Reset</ActionButton>
      </div>

      {hasDelay && (
        <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5">
          <Label className="text-[11px] text-muted-foreground">Stagger +{STAGGER_STEP.toFixed(2)}s</Label>
          <Switch checked={stagger} onCheckedChange={setStagger} aria-label="Stagger Apply to all" data-testid="animation-stagger" />
        </div>
      )}

      </>
      )}

      <div className="border-t border-border pt-3">
        <SliderRow
          label="Page duration"
          value={animation.pageDuration}
          min={PAGE_DURATION_MIN}
          max={PAGE_DURATION_MAX}
          step={0.5}
          unit="s"
          onChange={animation.setPageDuration}
          testId="animation-page-duration"
        />
      </div>
    </div>
  );

  const card = {
    background: '#11141A',
    border: '1px solid rgba(0,245,255,0.25)',
    boxShadow: docked ? 'none' : '0 -8px 30px rgba(0,0,0,0.45)',
  };

  const quickBar = !docked && (
        <div
          className="flex w-full items-center gap-2 rounded-2xl border px-2.5 py-2.5"
          style={{ background: '#11141A', borderColor: 'rgba(0,245,255,0.3)', boxShadow: '0 4px 24px rgba(0,0,0,0.55), 0 0 18px rgba(0,245,255,0.08)' }}
          data-testid="animation-quick-bar"
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-8 w-[108px] shrink-0 items-center justify-between gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[11px] text-primary hover:bg-primary/10"
                aria-label={`Animation preset: ${presetLabel(tab, cfg.preset)}`}
                data-testid="animation-quick-preset"
              >
                <span className="truncate">{hasTargets ? presetLabel(tab, cfg.preset) : 'Preset'}</span>
                <ChevronDown size={11} className="shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={8} className="max-h-[50vh] w-48 overflow-y-auto border-cyan-400/20 bg-[#11141A] text-foreground">
              {SECTIONS.map((section, index) => (
                <div key={section}>
                  {index > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">{SECTION_LABELS[section]}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={layerAnimation[section]?.preset ?? 'none'}
                    onValueChange={(value) => choosePreset(section, value)}
                  >
                    {PRESETS_BY_SECTION[section].map((preset) => (
                      <DropdownMenuRadioItem
                        key={preset.id}
                        value={preset.id}
                        disabled={!hasTargets}
                        className="text-xs data-[state=checked]:text-primary"
                      >
                        {preset.label}
                      </DropdownMenuRadioItem>
                    ))}
                    {section === 'in' && textSelected && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-cyan-300">Text</DropdownMenuLabel>
                        {TEXT_IN_PRESETS.map((preset) => (
                          <DropdownMenuRadioItem
                            key={preset.id}
                            value={preset.id}
                            className="text-xs data-[state=checked]:text-primary"
                          >
                            {preset.label}
                          </DropdownMenuRadioItem>
                        ))}
                      </>
                    )}
                  </DropdownMenuRadioGroup>
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="min-w-0 w-full flex-1">
            <Slider
              min={ANIM_DURATION_MIN}
              max={ANIM_DURATION_MAX}
              step={0.1}
              value={[cfg.duration]}
              onValueChange={([value]) => update({ duration: round2(value) })}
              disabled={inactive}
              className="w-full"
              aria-label="Animation duration"
            />
          </div>
          <span className="min-w-[34px] shrink-0 text-right font-mono text-[10px] text-primary">{cfg.duration.toFixed(1)}s</span>

          <button
            type="button"
            onClick={togglePreview}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-primary transition-colors hover:bg-primary/10"
            aria-label={animation.playing ? 'Stop animation preview' : 'Play animation preview'}
            data-testid="animation-quick-play"
          >
            {animation.playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
          </button>
          <button
            type="button"
            onClick={() => (inWell ? setWellCollapsed((value) => !value) : setExpanded((open) => !open))}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-primary/10"
            data-dock-toggle="true"
            aria-label={expanded ? 'Collapse Animation Studio' : 'Expand Animation Studio'}
            data-testid="animation-expand"
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
  );

  if (inWell) {
    return (
      <DockableTray ref={panelRef} floatingClassName="relative w-full" data-testid="animation-panel">
        <MobileTimelineWell
          controller={controller}
          collapsed={!expanded}
          onClose={() => dispatch({ type: 'CLOSE_PANEL' })}
          footer={<div className="p-1">{quickBar}</div>}
        >
          <PageTransitionSection />
          {body}
        </MobileTimelineWell>
      </DockableTray>
    );
  }

  return (
    <DockableTray
      ref={panelRef}
      floatingClassName="absolute bottom-full left-1/2 z-[9999] mb-2 w-[min(720px,calc(100vw-20px))] -translate-x-1/2"
      data-testid="animation-panel"
    >
      <PageTransitionSection />
      <div
        className={`overflow-hidden rounded-2xl transition-all duration-300 ${
          expanded ? 'max-h-[min(72vh,650px)] overflow-y-auto opacity-100' : 'pointer-events-none max-h-0 opacity-0'
        } ${docked ? '' : 'mb-2'}`}
        style={expanded ? card : { border: '1px solid transparent' }}
      >
        {body}
      </div>

      {quickBar}
    </DockableTray>
  );
}
