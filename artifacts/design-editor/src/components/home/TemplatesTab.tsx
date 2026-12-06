import { useMemo, useState } from 'react';
import { LayoutTemplate, Search, X } from 'lucide-react';
import { TEMPLATE_CATEGORIES, filterTemplates, type StarterTemplate, type TemplateCategory } from '@/data/templates';
import { EmptyState, HOME_COLORS, TemplateCard } from './shared';

interface TemplatesTabProps {
  isDesktop: boolean;
  busy: boolean;
  onUseTemplate: (template: StarterTemplate) => void;
}

export default function TemplatesTab({ isDesktop, busy, onUseTemplate }: TemplatesTabProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<TemplateCategory | 'all'>('all');
  const results = useMemo(() => filterTemplates(query, category), [query, category]);

  const chips: { id: TemplateCategory | 'all'; label: string }[] = [{ id: 'all', label: 'All' }, ...TEMPLATE_CATEGORIES];

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: HOME_COLORS.muted }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search templates"
          className="h-11 w-full rounded-xl pl-9 pr-9 text-base outline-none focus:ring-1"
          style={{
            background: HOME_COLORS.panel,
            border: `1px solid ${HOME_COLORS.borderSoft}`,
            color: '#fff',
            '--tw-ring-color': HOME_COLORS.accent,
          } as React.CSSProperties}
          data-testid="input-template-search"
          aria-label="Search templates"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md"
            style={{ color: HOME_COLORS.muted }}
            aria-label="Clear search"
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0" style={{ scrollbarWidth: 'none' }} role="tablist" aria-label="Template categories">
        <div className="flex gap-2">
          {chips.map((chip) => {
            const active = category === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(chip.id)}
                className="shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors"
                style={{
                  background: active ? HOME_COLORS.accent : 'transparent',
                  color: active ? HOME_COLORS.bg : '#cbd5e1',
                  border: `1px solid ${active ? HOME_COLORS.accent : HOME_COLORS.borderSoft}`,
                }}
                data-testid={`template-category-${chip.id}`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {results.length === 0 ? (
        <EmptyState
          icon={<LayoutTemplate size={20} />}
          title="No templates found"
          body="Try a different search or category."
          action={
            <button
              type="button"
              onClick={() => { setQuery(''); setCategory('all'); }}
              className="rounded-lg px-4 py-2 text-xs font-medium"
              style={{ border: `1px solid ${HOME_COLORS.accent}`, color: HOME_COLORS.accent }}
            >
              Clear filters
            </button>
          }
        />
      ) : (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: isDesktop ? 'repeat(auto-fill, minmax(200px, 1fr))' : 'repeat(2, minmax(0, 1fr))' }}
        >
          {results.map((template) => (
            <TemplateCard key={template.id} template={template} onUse={() => onUseTemplate(template)} disabled={busy} />
          ))}
        </div>
      )}
    </div>
  );
}
