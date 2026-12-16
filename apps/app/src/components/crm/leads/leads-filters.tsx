'use client';

import type { CrmStage } from '@kodem/contracts';
import { Input } from '@kodem/design-system/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kodem/design-system/components/ui/select';
import type { MemberListItem } from '../../../lib/api';
import { leadSourceLabel } from '../../../lib/crm';

/** "all" means no filter (Radix Select needs a non-empty value). */
export interface LeadFilters {
  q: string;
  stage: string;
  source: string;
  assignee: string;
  sort: 'created' | 'updated';
}

export const EMPTY_LEAD_FILTERS: LeadFilters = {
  q: '',
  stage: 'all',
  source: 'all',
  assignee: 'all',
  sort: 'created',
};

export function hasLeadFilters(filters: LeadFilters): boolean {
  return Boolean(filters.q.trim()) || filters.stage !== 'all' || filters.source !== 'all' || filters.assignee !== 'all';
}

export function LeadsFilters({
  filters,
  onChange,
  stages,
  sources,
  members,
  showStage,
}: {
  filters: LeadFilters;
  onChange: (next: LeadFilters) => void;
  stages: readonly CrmStage[];
  sources: string[];
  members: MemberListItem[];
  showStage: boolean;
}) {
  const set = <K extends keyof LeadFilters>(key: K, value: LeadFilters[K]) => onChange({ ...filters, [key]: value });

  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
      <Input
        type="search"
        className="lg:max-w-xs"
        placeholder="חיפוש לפי שם, טלפון או אימייל"
        aria-label="חיפוש לידים"
        value={filters.q}
        onChange={(event) => set('q', event.target.value)}
      />
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {showStage ? (
          <FilterSelect label="שלב" value={filters.stage} onChange={(v) => set('stage', v)}>
            <SelectItem value="all">כל השלבים</SelectItem>
            {stages.map((stage) => (
              <SelectItem key={stage.id} value={stage.id}>
                {stage.label}
              </SelectItem>
            ))}
          </FilterSelect>
        ) : null}
        <FilterSelect label="מקור" value={filters.source} onChange={(v) => set('source', v)}>
          <SelectItem value="all">כל המקורות</SelectItem>
          {sources.map((source) => (
            <SelectItem key={source} value={source}>
              {leadSourceLabel(source)}
            </SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect label="אחראי" value={filters.assignee} onChange={(v) => set('assignee', v)}>
          <SelectItem value="all">כל האחראים</SelectItem>
          <SelectItem value="me">הלידים שלי</SelectItem>
          <SelectItem value="none">ללא אחראי</SelectItem>
          {members.map((member) => (
            <SelectItem key={member.userId} value={member.userId}>
              {member.name || member.email}
            </SelectItem>
          ))}
        </FilterSelect>
        <FilterSelect
          label="מיון"
          value={filters.sort}
          onChange={(v) => set('sort', v === 'updated' ? 'updated' : 'created')}
        >
          <SelectItem value="created">החדשים קודם</SelectItem>
          <SelectItem value="updated">עודכנו לאחרונה</SelectItem>
        </FilterSelect>
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="sm:w-40" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}
