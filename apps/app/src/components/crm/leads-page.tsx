'use client';

import { FormEvent, useEffect, useState } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@kodem/design-system/components/ui/card';
import { Button } from '@kodem/design-system/components/ui/button';
import { Input } from '@kodem/design-system/components/ui/input';
import { Label } from '@kodem/design-system/components/ui/label';
import { api, isApiError } from '../../lib/api';
import { useCrmStages } from '../../lib/use-crm-stages';
import type { Lead } from '../../lib/crm';
import { CrmShell } from './crm-shell';
import {
  CrmEmpty,
  CrmError,
  CrmListRow,
  CrmLoading,
  CrmSubmitButton,
  LeadStageBadge,
} from './crm-ui';

export function LeadsPage() {
  const stages = useCrmStages();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState('');

  /** First page for the current search; `more` appends the next page. */
  async function load(more = false) {
    const nextPage = more ? page + 1 : 1;
    if (more) setLoadingMore(true);
    else setLoading(true);
    try {
      const res = await api.listCrmLeads({ q: query.trim() || undefined, page: nextPage });
      setLeads((current) => (more ? [...current, ...res.leads] : res.leads));
      setPage(nextPage);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'שגיאה בטעינת לידים');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => void load(), query ? 300 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on search only
  }, [query]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await api.createCrmLead({
        name: name.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        source: source.trim() || undefined,
      });
      setName('');
      setEmail('');
      setPhone('');
      setSource('');
      await load();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'יצירת ליד נכשלה');
    } finally {
      setSaving(false);
    }
  }

  return (
    <CrmShell title="לידים" description="קליטה, מעקב והמרה לאנשי קשר">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,20rem)_1fr]">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">ליד חדש</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={onCreate}>
              <Field
                id="lead-name"
                label="שם"
                value={name}
                onChange={setName}
                required
              />
              <Field
                id="lead-email"
                label="אימייל"
                value={email}
                onChange={setEmail}
                type="email"
              />
              <Field
                id="lead-phone"
                label="טלפון"
                value={phone}
                onChange={setPhone}
              />
              <Field
                id="lead-source"
                label="מקור"
                value={source}
                onChange={setSource}
              />
              <CrmSubmitButton
                saving={saving}
                idleLabel="צור ליד"
                disabled={!name.trim()}
                className="w-full"
              />
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              כל הלידים
              {total > 0 ? <span className="ms-2 text-sm font-normal text-muted-foreground">({total})</span> : null}
            </CardTitle>
            <Input
              type="search"
              placeholder="חיפוש לפי שם, טלפון או אימייל"
              aria-label="חיפוש"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </CardHeader>
          <CardContent className="space-y-2">
            {loading ? (
              <CrmLoading label="טוען לידים..." />
            ) : error ? (
              <CrmError message={error} onRetry={() => void load()} />
            ) : leads.length === 0 && query.trim() ? (
              <CrmEmpty title="לא נמצאו תוצאות" description="נסו חיפוש אחר." />
            ) : leads.length === 0 ? (
              <CrmEmpty
                title="אין לידים עדיין"
                description="מלאו את הטופס משמאל כדי לקלוט ליד ראשון."
              />
            ) : (
              leads.map((lead) => (
                <CrmListRow
                  key={lead.id}
                  href={`/crm/leads/${lead.id}`}
                  title={lead.name}
                  subtitle={lead.email || lead.phone || lead.source || undefined}
                  meta={
                    <LeadStageBadge status={lead.status} stages={stages} />
                  }
                />
              ))
            )}
            {!loading && !error && leads.length < total ? (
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
          </CardContent>
        </Card>
      </div>
    </CrmShell>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = 'text',
  required,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        required={required}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
