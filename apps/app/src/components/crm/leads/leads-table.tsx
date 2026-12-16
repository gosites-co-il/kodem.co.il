'use client';

import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import type { CrmStage } from '@kodem/contracts';
import { Button } from '@kodem/design-system/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@kodem/design-system/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@kodem/design-system/components/ui/table';
import type { MemberListItem } from '../../../lib/api';
import { leadSourceLabel, type Lead } from '../../../lib/crm';
import { LeadStageBadge } from '../crm-ui';
import { assigneeName, formatLeadDate } from './lead-format';

export function LeadsTable({
  leads,
  stages,
  members,
  sort,
  onEdit,
  onDelete,
}: {
  leads: Lead[];
  stages: readonly CrmStage[];
  members: MemberListItem[];
  sort: 'created' | 'updated';
  onEdit: (lead: Lead) => void;
  onDelete: (lead: Lead) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-start">שם</TableHead>
            <TableHead className="text-start">טלפון / אימייל</TableHead>
            <TableHead className="text-start">שלב</TableHead>
            <TableHead className="hidden text-start md:table-cell">מקור</TableHead>
            <TableHead className="hidden text-start md:table-cell">אחראי</TableHead>
            <TableHead className="hidden text-start sm:table-cell">
              {sort === 'updated' ? 'עודכן' : 'נוצר'}
            </TableHead>
            <TableHead className="w-10">
              <span className="sr-only">פעולות</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {leads.map((lead) => {
            const owner = assigneeName(lead.assigneeId, members);
            return (
              <TableRow key={lead.id}>
                <TableCell className="font-medium">
                  <Link href={`/crm/leads/${lead.id}`} className="hover:underline">
                    {lead.name}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  <span dir="ltr">{lead.phone || lead.email || '—'}</span>
                </TableCell>
                <TableCell>
                  <LeadStageBadge status={lead.status} stages={stages} />
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  {leadSourceLabel(lead.source)}
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {owner ?? <span className="text-muted-foreground">ללא</span>}
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  {formatLeadDate(sort === 'updated' ? lead.updatedAt : lead.createdAt)}
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`פעולות עבור ${lead.name}`}>
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link href={`/crm/leads/${lead.id}`}>פתח כרטיס</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => onEdit(lead)}>עריכה מהירה</DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive" onSelect={() => onDelete(lead)}>
                        מחיקה
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
