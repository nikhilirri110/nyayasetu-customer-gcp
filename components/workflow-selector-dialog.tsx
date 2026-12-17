'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, WorkflowIcon, Loader2 } from 'lucide-react';
import { dataHelpers } from '@/lib/pocketbase';

export interface WorkflowTemplateItem {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  practiceAreas: string[];
  steps: number;
  workflowDefinition: Record<string, any>;
}

interface WorkflowSelectorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (template: WorkflowTemplateItem) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  general: 'General',
  transactional: 'Transactional',
  litigation: 'Litigation',
  financial: 'Financial Services',
};

export function WorkflowSelectorDialog({
  open,
  onOpenChange,
  onSelect,
}: WorkflowSelectorDialogProps) {
  const [templates, setTemplates] = useState<WorkflowTemplateItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    dataHelpers
      .fetchCollectionData<any>('workflowTemplates', {
        filter: 'status="published"',
        sort: '-updated',
      })
      .then((result) => {
        if (result.success && result.records) {
          const mapped: WorkflowTemplateItem[] = result.records.map((r: any) => {
            let tags: string[] = [];
            if (Array.isArray(r.tags)) tags = r.tags;
            else if (typeof r.tags === 'string') {
              try { tags = JSON.parse(r.tags); } catch { tags = []; }
            }

            let practiceAreas: string[] = [];
            if (Array.isArray(r.practiceAreas)) practiceAreas = r.practiceAreas;
            else if (typeof r.practiceAreas === 'string') {
              try { practiceAreas = JSON.parse(r.practiceAreas); } catch { practiceAreas = []; }
            }

            const def = typeof r.workflowDefinition === 'string'
              ? (() => { try { return JSON.parse(r.workflowDefinition); } catch { return {}; } })()
              : r.workflowDefinition || {};

            return {
              id: r.id,
              name: r.name,
              description: r.description || '',
              category: r.category || 'general',
              tags,
              practiceAreas,
              steps: Array.isArray(def.steps) ? def.steps.length : 0,
              workflowDefinition: def,
            };
          });
          setTemplates(mapped);
        }
      })
      .finally(() => setLoading(false));
  }, [open]);

  const categories = useMemo(() => {
    const cats = new Set(templates.map((t) => t.category));
    return Array.from(cats).sort();
  }, [templates]);

  const filtered = useMemo(() => {
    let list = templates;
    if (selectedCategory) {
      list = list.filter((t) => t.category === selectedCategory);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    }
    return list;
  }, [templates, search, selectedCategory]);

  const grouped = useMemo(() => {
    const map: Record<string, WorkflowTemplateItem[]> = {};
    for (const t of filtered) {
      const cat = t.category || 'general';
      if (!map[cat]) map[cat] = [];
      map[cat].push(t);
    }
    return map;
  }, [filtered]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <WorkflowIcon className="size-5" />
            Attach Workflow
          </DialogTitle>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Search workflows..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        {categories.length > 1 && (
          <div className="flex gap-1.5 flex-wrap">
            <Badge
              variant={selectedCategory === null ? 'default' : 'outline'}
              className="cursor-pointer text-xs"
              onClick={() => setSelectedCategory(null)}
            >
              All
            </Badge>
            {categories.map((cat) => (
              <Badge
                key={cat}
                variant={selectedCategory === cat ? 'default' : 'outline'}
                className="cursor-pointer text-xs"
                onClick={() => setSelectedCategory(cat === selectedCategory ? null : cat)}
              >
                {CATEGORY_LABELS[cat] || cat}
              </Badge>
            ))}
          </div>
        )}

        <ScrollArea className="flex-1 min-h-0 max-h-[50vh]">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">
              No workflows found
            </div>
          ) : (
            <div className="space-y-4 pr-2">
              {Object.entries(grouped).map(([cat, items]) => (
                <div key={cat}>
                  <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">
                    {CATEGORY_LABELS[cat] || cat}
                  </h4>
                  <div className="space-y-1.5">
                    {items.map((tmpl) => (
                      <button
                        key={tmpl.id}
                        className="w-full text-left px-3 py-2.5 rounded-lg border border-transparent hover:border-border hover:bg-muted/50 transition-colors group"
                        onClick={() => {
                          onSelect(tmpl);
                          onOpenChange(false);
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-sm truncate">
                              {tmpl.name}
                            </p>
                            {tmpl.description && (
                              <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                                {tmpl.description}
                              </p>
                            )}
                          </div>
                          <span className="text-[10px] text-muted-foreground whitespace-nowrap mt-0.5">
                            {tmpl.steps} {tmpl.steps === 1 ? 'step' : 'steps'}
                          </span>
                        </div>
                        {tmpl.tags.length > 0 && (
                          <div className="flex gap-1 mt-1.5 flex-wrap">
                            {tmpl.tags.slice(0, 3).map((tag) => (
                              <Badge key={tag} variant="secondary" className="text-[10px] px-1.5 py-0">
                                {tag}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
