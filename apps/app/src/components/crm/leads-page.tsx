'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Columns3, FileUp, Link2, Plus, Rows3 } from 'lucide-react';
import { CRM_LIST_MAX_PAGE_SIZE } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@kodem/design-system/components/ui/toggle-group';
import { api, isApiError, type MemberListItem } from '../../lib/api';
import type { Lead } from '../../lib/crm';
import { useCrmStages } from '../../lib/use-crm-stages';
import { CrmShell } from './crm-shell';
import { CrmEmpty, CrmError, CrmLoading } from './crm-ui';
import { DeleteLeadDialog } from './leads/delete-lead-dialog';
import { LeadFormSheet } from './leads/lead-form-sheet';
import { LeadSheet } from './leads/lead-sheet';
import { EMPTY_LEAD_FILTERS, hasLeadFilters, LeadsFilters, type LeadFilters } from './leads/leads-filters';
import { LeadsPipeline } from './leads/leads-pipeline';
import { LeadsTable } from './leads/leads-table';

type LeadsView = 'table' | 'pipeline';
const VIEW_KEY = 'kodem.crm.leadsView';

export function LeadsPage() {
  const stages = useCrmStages();
  const [view, setView] = useState<LeadsView>('table');
  const [filters, setFilters] = useState<LeadFilters>(EMPTY_LEAD_FILTERS);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [sources, setSources] = useState<string[]>([]);
  const [members, setMembers] = useState<MemberListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [toDelete, setToDelete] = useState<Lead | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  /** Ignores responses from searches that were replaced by newer ones. */
  const requestId = useRef(0);

  useEffect(() => {
    const saved = window.localStorage.getItem(VIEW_KEY);
    if (saved === 'pipeline' || saved === 'table') setView(saved);
    api
      .listMembers()
      .then((res) => setMembers(res.members))
      .catch(() => setMembers([]));
  }, []);

  const load = useCallback(
    async (more = false) => {
      const id = ++requestId.current;
      const nextPage = more ? page + 1 : 1;
      if (more) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await api.listCrmLeads({
          q: filters.q.trim() || undefined,
          stage: view === 'table' && filters.stage !== 'all' ? filters.stage : undefined,
          source: filters.source !== 'all' ? filters.source : undefined,
          assignee: filters.assignee !== 'all' ? filters.assignee : undefined,
          sort: filters.sort,
          page: nextPage,
          limit: view === 'pipeline' ? CRM_LIST_MAX_PAGE_SIZE : undefined,
        });
        if (id !== requestId.current) return;
        setLeads((current) => (more ? [...current, ...res.leads] : res.leads));
        setTotal(res.total);
        setPage(nextPage);
        setSources(res.sources);
        setError(null);
      } catch (err) {
        if (id !== requestId.current) return;
        setError(isApiError(err) ? err.message : 'שגיאה בטעינת לידים');
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [filters, view, page],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(), filters.q ? 300 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when filters or view change, not on page
  }, [filters, view]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  function changeView(next: string) {
    if (next !== 'table' && next !== 'pipeline') return;
    setView(next);
    window.localStorage.setItem(VIEW_KEY, next);
  }

  async function moveLead(lead: Lead, stageId: string) {
    const previous = lead.status;
    if (previous === stageId) return;
    setLeads((current) => current.map((l) => (l.id === lead.id ? { ...l, status: stageId } : l)));
    try {
      const res = await api.changeCrmLeadStatus(lead.id, stageId);
      setLeads((current) => current.map((l) => (l.id === lead.id ? res.lead : l)));
      const target = stages.find((s) => s.id === stageId);
      setNotice(target ? `${lead.name} הועבר לשלב "${target.label}"` : null);
    } catch (err) {
      setLeads((current) => current.map((l) => (l.id === lead.id ? { ...l, status: previous } : l)));
      setNotice(isApiError(err) ? err.message : 'העברת הליד נכשלה');
    }
  }

  function onSaved(saved: Lead) {
    if (editing) {
      setLeads((current) => current.map((l) => (l.id === saved.id ? saved : l)));
      setNotice(`הליד ${saved.name} נשמר`);
    } else {
      setNotice(`הליד ${saved.name} נוצר`);
      void load();
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api.deleteCrmLead(toDelete.id);
      setLeads((current) => current.filter((l) => l.id !== toDelete.id));
      setTotal((t) => Math.max(0, t - 1));
      setNotice(`הליד ${toDelete.name} נמחק`);
      setToDelete(null);
    } catch (err) {
      setNotice(isApiError(err) ? err.message : 'מחיקת הליד נכשלה');
    } finally {
      setDeleting(false);
    }
  }

  const filtered = hasLeadFilters({ ...filters, stage: view === 'table' ? filters.stage : 'all' });

  return (
    <CrmShell
      title="לידים"
      description="כל הפניות מכל הערוצים, לפי השלבים של העסק"
      actions={
        <>
          <Button variant="outline" onClick={() => setFormOpen(true)}>
            <Link2 className="size-4" />
            טופס לידים
          </Button>
          <Button asChild variant="outline">
            <Link href="/crm/import?kind=leads">
              <FileUp className="size-4" />
              ייבוא מקובץ
            </Link>
          </Button>
          <Button
            onClick={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
          >
            <Plus className="size-4" />
            ליד חדש
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <LeadsFilters
          filters={filters}
          onChange={setFilters}
          stages={stages}
          sources={sources}
          members={members}
          showStage={view === 'table'}
        />
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={changeView}
          variant="outline"
          aria-label="תצוגה"
          className="self-start"
        >
          <ToggleGroupItem value="table" aria-label="טבלה">
            <Rows3 className="size-4" />
            <span className="ms-1.5 text-sm">טבלה</span>
          </ToggleGroupItem>
          <ToggleGroupItem value="pipeline" aria-label="צינור">
            <Columns3 className="size-4" />
            <span className="ms-1.5 text-sm">צינור</span>
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {loading ? '' : notice ?? `${total} לידים${filtered ? ' תואמים' : ''}`}
      </p>

      {loading ? (
        <CrmLoading label="טוען לידים..." />
      ) : error ? (
        <CrmError message={error} onRetry={() => void load()} />
      ) : leads.length === 0 && filtered ? (
        <CrmEmpty title="לא נמצאו לידים" description="נסו חיפוש אחר או נקו את הסינון." />
      ) : leads.length === 0 ? (
        <CrmEmpty
          title="אין לידים עדיין"
          description="לידים נוצרים אוטומטית מהשיחות בערוצים ומהטופס. אפשר גם להוסיף ליד ידנית."
        />
      ) : view === 'pipeline' ? (
        <>
          {total > leads.length ? (
            <p className="text-sm text-muted-foreground">
              מוצגים {leads.length} הלידים האחרונים מתוך {total}. אפשר לצמצם בעזרת חיפוש או סינון.
            </p>
          ) : null}
          <LeadsPipeline leads={leads} stages={stages} members={members} onMove={(l, s) => void moveLead(l, s)} />
        </>
      ) : (
        <>
          <LeadsTable
            leads={leads}
            stages={stages}
            members={members}
            sort={filters.sort}
            onEdit={(lead) => {
              setEditing(lead);
              setSheetOpen(true);
            }}
            onDelete={setToDelete}
          />
          {leads.length < total ? (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={loadingMore}
              onClick={() => void load(true)}
            >
              {loadingMore ? 'טוען...' : `הצג עוד (${total - leads.length})`}
            </Button>
          ) : null}
        </>
      )}

      <LeadSheet
        open={sheetOpen}
        lead={editing}
        stages={stages}
        members={members}
        onOpenChange={setSheetOpen}
        onSaved={onSaved}
      />
      <LeadFormSheet open={formOpen} onOpenChange={setFormOpen} />
      <DeleteLeadDialog
        lead={toDelete}
        deleting={deleting}
        onCancel={() => setToDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
    </CrmShell>
  );
}
