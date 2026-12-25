'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AdminPricingPlan } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import { Status } from '@kodem/design-system/components/ui/status';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@kodem/design-system/components/ui/table';
import { formatAgorot, formatNumber } from '../../../../components/admin/format';
import { PlanDialog } from '../../../../components/admin/pricing/plan-dialog';
import { api, isApiError } from '../../../../lib/api';

const limitText = (limit: number | null) => (limit === null ? 'ללא הגבלה' : formatNumber(limit));

export default function AdminPricingPage() {
  const [plans, setPlans] = useState<AdminPricingPlan[]>([]);
  const [editing, setEditing] = useState<AdminPricingPlan | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      setPlans((await api.adminListPricing()).plans);
    } catch (err) {
      setError(isApiError(err) ? err.message : 'טעינת החבילות נכשלה');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          שינוי כאן מתעדכן גם באתר השיווק וברשימות הבחירה, בדרך כלל תוך כשתי דקות
        </p>
        <Button type="button" onClick={() => setEditing('new')}>
          חבילה חדשה
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">טוען…</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-start">חבילה</TableHead>
              <TableHead className="text-start">מחיר לחודש</TableHead>
              <TableHead className="text-start">דמי הקמה</TableHead>
              <TableHead className="text-start">חברי צוות</TableHead>
              <TableHead className="text-start">בקשות AI</TableHead>
              <TableHead className="text-start">סביבות מנויות</TableHead>
              <TableHead className="text-start">מצב</TableHead>
              <TableHead className="text-start">פעולות</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((plan) => (
              <TableRow key={plan.id}>
                <TableCell>
                  <div className="font-medium">{plan.name}</div>
                  <bdi className="text-xs text-muted-foreground">{plan.id}</bdi>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {plan.priceMonthly === 0 ? 'חינם' : formatAgorot(plan.priceMonthly)}
                  {plan.priceMonthly > 0 ? (
                    <div className="text-xs text-muted-foreground">
                      {plan.vatIncluded ? 'כולל מע״מ' : 'לפני מע״מ'}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {plan.setupFee === 0 ? 'ללא' : formatAgorot(plan.setupFee)}
                </TableCell>
                <TableCell>{limitText(plan.limits.members)}</TableCell>
                <TableCell>{limitText(plan.limits.ai_requests)}</TableCell>
                <TableCell>{formatNumber(plan.subscribers)}</TableCell>
                <TableCell>
                  {!plan.active ? (
                    <Status status="offline" label="לא פעילה" />
                  ) : plan.public ? (
                    <Status status="online" label="מוצגת באתר" />
                  ) : (
                    <Status status="maintenance" label="פעילה, לא באתר" />
                  )}
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`עריכת ${plan.name}`}
                    onClick={() => setEditing(plan)}
                  >
                    עריכה
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing ? (
        <PlanDialog
          plan={editing === 'new' ? null : editing}
          nextPosition={Math.max(-1, ...plans.map((plan) => plan.position)) + 1}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
