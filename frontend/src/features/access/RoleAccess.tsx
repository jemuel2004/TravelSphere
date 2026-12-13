/**
 * What each role may do, drawn from shared/permissions.ts – the same table the API enforces. Used by
 * Users & roles (the full table, and the preview before a role changes) and by My account → Role & access.
 */
import { Check, Minus, Plus } from 'lucide-react';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLES, type Role } from '@shared/constants';
import { ALL_PERMISSIONS, PERMISSIONS, PERMISSION_GROUPS, can, roleChange, type Permission, type PermissionGroup } from '@shared/permissions';
import { RoleBadge } from '@/components/domain/Badges';
import { LinkButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { SettingsCard } from '@/features/settings/SettingsShell';

/** My account → Role & access (and Admin Panel → Settings): your role and everything it lets you do. */
export function AccessSection({ role }: { role: Role }) {
  const manager = can(role, 'users.manage');
  return (
    <SettingsCard
      title="Your role and access"
      description={
        <span className="flex flex-wrap items-center gap-2">
          <RoleBadge role={role} />
          <span>{ROLE_DESCRIPTIONS[role]}</span>
        </span>
      }
      footer={
        manager ? (
          <LinkButton to="/admin/users?tab=roles" size="sm">
            See every role
          </LinkButton>
        ) : (
          <p className="text-[12.5px] text-ink-3">Need to do more? An administrator can change your role.</p>
        )
      }
    >
      <PermissionChecklist role={role} />
    </SettingsCard>
  );
}

const GROUPS = Object.keys(PERMISSION_GROUPS) as PermissionGroup[];
const inGroup = (group: PermissionGroup, list: readonly Permission[] = ALL_PERMISSIONS) => list.filter((p) => PERMISSIONS[p].group === group);

/** The permissions a role has, grouped – "what you can do". */
export function PermissionChecklist({ role, className }: { role: Role; className?: string }) {
  const granted = ALL_PERMISSIONS.filter((p) => can(role, p));
  return (
    <div className={cn('grid gap-5 sm:grid-cols-2', className)}>
      {GROUPS.map((group) => {
        const items = inGroup(group, granted);
        if (!items.length) return null;
        return (
          <section key={group}>
            <h3 className="mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-ink-3">{PERMISSION_GROUPS[group]}</h3>
            <ul className="space-y-1.5">
              {items.map((p) => (
                <li key={p} className="flex gap-2 text-[13.5px] text-ink-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-success-ink" aria-hidden />
                  {PERMISSIONS[p].label}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** What someone gains and loses when their role changes – shown before an administrator confirms. */
export function RoleChangePreview({ from, to }: { from: Role; to: Role }) {
  const { gains, loses } = roleChange(from, to);
  if (from === to) return <p className="text-[13.5px] text-ink-3">Choose a different role to see what changes.</p>;
  const list = (items: Permission[], kind: 'gain' | 'lose') => (
    <ul className="space-y-1.5">
      {items.map((p) => (
        <li key={p} className="flex gap-2 text-[13.5px] text-ink-2">
          {kind === 'gain' ? (
            <Plus className="mt-0.5 size-4 shrink-0 text-success-ink" aria-label="Gains" />
          ) : (
            <Minus className="mt-0.5 size-4 shrink-0 text-danger-ink" aria-label="Loses" />
          )}
          {PERMISSIONS[p].label}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="grid gap-4">
      <div>
        <h3 className="mb-2 text-[13px] font-semibold text-success-ink">Can now ({gains.length})</h3>
        {gains.length ? list(gains, 'gain') : <p className="text-[13.5px] text-ink-3">Nothing new.</p>}
      </div>
      <div>
        <h3 className="mb-2 text-[13px] font-semibold text-danger-ink">No longer ({loses.length})</h3>
        {loses.length ? list(loses, 'lose') : <p className="text-[13.5px] text-ink-3">Nothing is taken away.</p>}
      </div>
    </div>
  );
}

const Yes = ({ label }: { label: string }) => (
  <span className="inline-grid size-6 place-items-center rounded-full bg-success-soft text-success-ink">
    <Check className="size-3.5" strokeWidth={3} aria-hidden />
    <span className="sr-only">{label}: yes</span>
  </span>
);
const No = ({ label }: { label: string }) => (
  <span className="inline-grid size-6 place-items-center text-ink-3/60">
    <Minus className="size-3.5" aria-hidden />
    <span className="sr-only">{label}: no</span>
  </span>
);

/** Every permission against every role (plus visitors without an account). */
export function RolesMatrix({ counts }: { counts?: Record<Role, number> }) {
  const columns: { key: Role | 'visitor'; label: string }[] = [{ key: 'visitor', label: 'Visitor' }, ...ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r] }))];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] border-collapse text-left text-[13.5px]">
        <caption className="sr-only">What each role may do in TravelSphere</caption>
        <thead>
          <tr className="border-b border-line align-bottom">
            <th scope="col" className="w-[38%] py-3 pr-4 font-medium text-ink-3">
              Permission
            </th>
            {columns.map((c) => (
              <th key={c.key} scope="col" className="px-2 py-3 text-center font-medium">
                <div className="flex flex-col items-center gap-1">
                  {c.key === 'visitor' ? (
                    <span className="text-ink-2">Visitor</span>
                  ) : (
                    <RoleBadge role={c.key} />
                  )}
                  <span className="text-[12px] font-normal text-ink-3">
                    {c.key === 'visitor' ? 'no account' : counts ? `${counts[c.key]} ${counts[c.key] === 1 ? 'person' : 'people'}` : ''}
                  </span>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-line">
            <td className="py-2.5 pr-4 text-ink-2">Browse the map, destinations, guides, events and statistics</td>
            {columns.map((c) => (
              <td key={c.key} className="px-2 py-2.5 text-center">
                <Yes label={c.label} />
              </td>
            ))}
          </tr>
          {GROUPS.map((group) => (
            <GroupRows key={group} group={group} columns={columns} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GroupRows({ group, columns }: { group: PermissionGroup; columns: { key: Role | 'visitor'; label: string }[] }) {
  return (
    <>
      <tr>
        <th scope="rowgroup" colSpan={columns.length + 1} className="bg-subtle px-3 py-2 text-[12px] font-semibold uppercase tracking-wide text-ink-3">
          {PERMISSION_GROUPS[group]}
        </th>
      </tr>
      {inGroup(group).map((p) => (
        <tr key={p} className="border-b border-line last:border-0">
          <th scope="row" className="py-2.5 pr-4 font-normal text-ink-2">
            {PERMISSIONS[p].label}
          </th>
          {columns.map((c) => (
            <td key={c.key} className="px-2 py-2.5 text-center">
              {c.key !== 'visitor' && can(c.key, p) ? <Yes label={c.label} /> : <No label={c.label} />}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
