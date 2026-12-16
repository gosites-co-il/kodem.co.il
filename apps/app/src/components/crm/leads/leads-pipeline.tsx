'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeftRight } from 'lucide-react';
import { groupLeadsByStage, type CrmStage } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@kodem/design-system/components/ui/dropdown-menu';
import type { MemberListItem } from '../../../lib/api';
import { leadSourceLabel, type Lead } from '../../../lib/crm';
import { assigneeName } from './lead-format';

/**
 * Leads as columns per stage. Move a lead by dragging its card to another
 * column, or with the card's "העבר" menu (keyboard and touch).
 */
export function LeadsPipeline({
  leads,
  stages,
  members,
  onMove,
}: {
  leads: Lead[];
  stages: readonly CrmStage[];
  members: MemberListItem[];
  onMove: (lead: Lead, stageId: string) => void;
}) {
  const groups = useMemo(() => groupLeadsByStage(leads, stages), [leads, stages]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);

  function drop(stageId: string) {
    const lead = leads.find((l) => l.id === dragId);
    setDragId(null);
    setOverStage(null);
    if (lead) onMove(lead, stageId);
  }

  return (
    <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
      {stages.map((stage) => {
        const items = groups.get(stage.id) ?? [];
        return (
          <section
            key={stage.id}
            aria-label={`${stage.label}, ${items.length} לידים`}
            className={`flex w-72 shrink-0 snap-start flex-col rounded-lg border bg-muted/30 ${
              overStage === stage.id ? 'border-primary ring-2 ring-primary/30' : 'border-border'
            }`}
            onDragOver={(event) => {
              if (!dragId) return;
              event.preventDefault();
              setOverStage(stage.id);
            }}
            onDragLeave={() => setOverStage((current) => (current === stage.id ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              drop(stage.id);
            }}
          >
            <header className="flex items-center gap-2 border-b border-border px-3 py-2">
              <span className="size-2.5 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden />
              <h3 className="text-sm font-semibold">{stage.label}</h3>
              <span className="ms-auto text-xs text-muted-foreground">{items.length}</span>
            </header>
            <div className="flex min-h-24 flex-col gap-2 p-2">
              {items.length === 0 ? (
                <p className="px-1 py-4 text-center text-xs text-muted-foreground">אין לידים בשלב הזה</p>
              ) : (
                items.map((lead) => (
                  <article
                    key={lead.id}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', lead.id);
                      setDragId(lead.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverStage(null);
                    }}
                    className={`cursor-grab rounded-md border border-border bg-background p-3 shadow-sm active:cursor-grabbing ${
                      dragId === lead.id ? 'opacity-50' : ''
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <Link href={`/crm/leads/${lead.id}`} className="min-w-0 flex-1 font-medium hover:underline">
                        <span className="block truncate">{lead.name}</span>
                      </Link>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 shrink-0"
                            aria-label={`העבר את ${lead.name} לשלב אחר`}
                          >
                            <ArrowLeftRight className="size-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>העבר לשלב</DropdownMenuLabel>
                          {stages
                            .filter((s) => s.id !== stage.id)
                            .map((target) => (
                              <DropdownMenuItem key={target.id} onSelect={() => onMove(lead, target.id)}>
                                <span
                                  className="size-2 rounded-full"
                                  style={{ backgroundColor: target.color }}
                                  aria-hidden
                                />
                                {target.label}
                              </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground" dir="ltr">
                      {lead.phone || lead.email || ''}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{leadSourceLabel(lead.source)}</span>
                      <span className="truncate">{assigneeName(lead.assigneeId, members) ?? ''}</span>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
