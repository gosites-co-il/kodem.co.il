'use client';

import { SystemRole, type AdminBusinessProfile, type RoleName } from '@kodem/contracts';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@kodem/design-system/components/ui/table';
import { ROLE_OPTIONS, roleLabel } from '../labels';
import { Section } from './section';

export function MembersSection({
  profile,
  busy,
  onRoleChange,
}: {
  profile: AdminBusinessProfile;
  busy: boolean;
  onRoleChange: (userId: string, role: RoleName) => void;
}) {
  return (
    <Section title={`חברים (${profile.members.length})`}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-start">שם</TableHead>
            <TableHead className="text-start">אימייל</TableHead>
            <TableHead className="text-start">תפקיד</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {profile.members.map((member) => (
            <TableRow key={member.userId}>
              <TableCell className="font-medium">{member.name}</TableCell>
              <TableCell>
                <bdi>{member.email}</bdi>
              </TableCell>
              <TableCell>
                {member.role === SystemRole.Owner ? (
                  roleLabel(member.role)
                ) : (
                  <select
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    value={member.role}
                    disabled={busy}
                    aria-label={`תפקיד ${member.name}`}
                    onChange={(event) => onRoleChange(member.userId, event.target.value as RoleName)}
                  >
                    {ROLE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                )}
              </TableCell>
            </TableRow>
          ))}
          {profile.invites.map((invite) => (
            <TableRow key={invite.id}>
              <TableCell className="text-muted-foreground">הזמנה ממתינה</TableCell>
              <TableCell>
                <bdi>{invite.email}</bdi>
              </TableCell>
              <TableCell>{roleLabel(invite.role)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}
