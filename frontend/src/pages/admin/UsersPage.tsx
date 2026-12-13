import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, LogOut, MoreHorizontal, Pencil, ShieldAlert, UserCheck, UserCog, UserPlus, UserRound, Users, UserX } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router';
import { ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from '@shared/constants';
import { ALL_PERMISSIONS, can } from '@shared/permissions';
import { userCreateSchema, userDetailsSchema, userPasswordSchema } from '@shared/schemas';
import { PasswordStrength } from '@/components/domain/PasswordStrength';
import { PasswordInput } from '@/pages/account/PasswordInput';
import type { AdminUser, UserList } from '@shared/types';
import { RoleBadge } from '@/components/domain/Badges';
import { Avatar, Badge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input, SearchInput, Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination, Tabs } from '@/components/ui/Layout';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { RoleChangePreview, RolesMatrix } from '@/features/access/RoleAccess';
import { ApiError, api, applyFieldErrors, errorMessage } from '@/services/api';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { useDebounced } from '@/hooks';

const PAGE_SIZE = 25;
type TabId = 'people' | 'roles';
type Status = '' | 'active' | 'deactivated';

/** Staff first, the way an organisation chart reads. */
const ROLE_ORDER: Role[] = ['admin', 'officer', 'assessor', 'traveler'];
const ROLE_PLURALS: Record<Role, string> = {
  admin: 'Administrators',
  officer: 'Tourism officers',
  assessor: 'Accessibility assessors',
  traveler: 'Travelers',
};

/** Admin Panel → Users & roles: the people who use TravelSphere, and what each role may do. */
export default function UsersPage() {
  const [params, setParams] = useSearchParams();
  const tab: TabId = params.get('tab') === 'roles' ? 'roles' : 'people';
  const [adding, setAdding] = useState(false);
  return (
    <Page wide>
      <PageHeader
        title="Users & roles"
        description="Who can use TravelSphere, and what each role may do. Every change is recorded in the audit log."
        actions={
          <Button variant="primary" icon={<UserPlus />} onClick={() => setAdding(true)}>
            Add staff member
          </Button>
        }
      />
      <Tabs<TabId>
        label="Users and roles"
        value={tab}
        onChange={(t) => setParams(t === 'people' ? {} : { tab: t }, { replace: true })}
        tabs={[
          { value: 'people', label: 'People' },
          { value: 'roles', label: 'Roles & permissions' },
        ]}
        className="mb-5"
      />
      {tab === 'people' ? <PeopleTab /> : <RolesTab />}
      <AddUserDialog open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}

// ── People ───────────────────────────────────────────────────────────────────

function PeopleTab() {
  const { user: me } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [status, setStatus] = useState<Status>('');
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  const [changing, setChanging] = useState<AdminUser | null>(null);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [passwordFor, setPasswordFor] = useState<AdminUser | null>(null);
  const [issued, setIssued] = useState<IssuedPassword | null>(null);
  const debounced = useDebounced(q, 300);
  const query = { q: debounced, role, active: status === '' ? undefined : status === 'active', page, pageSize: PAGE_SIZE };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['users', query],
    queryFn: () => api.get<UserList>('/api/users', query),
    placeholderData: keepPreviousData,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] });

  const setActive = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) => api.patch<{ user: AdminUser }>(`/api/users/${id}`, { isActive }),
    onSuccess: async ({ user }) => {
      await refresh();
      toast.success(user.isActive ? `${user.fullName} can log in again.` : `${user.fullName} was deactivated and logged out.`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const signOut = async (u: AdminUser) => {
    const ok = await confirm({
      title: `Log ${u.fullName} out everywhere?`,
      message: 'Every device where they are logged in is logged out. Their password stays the same.',
      confirmLabel: 'Log out everywhere',
      tone: 'primary',
    });
    if (!ok) return;
    try {
      const res = await api.post<{ revoked: number }>(`/api/users/${u.id}/sign-out`);
      toast.success(res.revoked ? `Logged out of ${fmt.plural(res.revoked, 'session')}.` : `${u.fullName} was not logged in anywhere.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const deactivate = async (u: AdminUser) => {
    const ok = await confirm({
      title: `Deactivate ${u.fullName}?`,
      message: 'They are logged out at once and cannot log in until an administrator reactivates the account. Their records stay.',
      confirmLabel: 'Deactivate',
    });
    if (ok) setActive.mutate({ id: u.id, isActive: false });
  };

  const summary = data?.summary;
  const chips: { key: Role | ''; label: string; n: number | undefined }[] = [
    { key: '', label: 'Everyone', n: summary?.total },
    ...ROLE_ORDER.map((r) => ({ key: r, label: ROLE_PLURALS[r], n: summary?.byRole[r] })),
  ];

  return (
    <>
      <div role="group" aria-label="Show people by role" className="mb-4 flex flex-wrap gap-2">
        {chips.map((c) => (
          <button
            key={c.key || 'all'}
            type="button"
            aria-pressed={role === c.key}
            onClick={() => {
              setRole(c.key);
              setPage(1);
            }}
            className={cn(
              'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors',
              role === c.key ? 'border-accent bg-accent text-on-accent' : 'border-line bg-surface text-ink-2 hover:bg-hover',
            )}
          >
            {c.label}
            <span className={cn('rounded-full px-1.5 text-[12px] tabular-nums', role === c.key ? 'bg-on-accent/20' : 'bg-subtle text-ink-3')}>{c.n ?? '·'}</span>
          </button>
        ))}
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Name, email or organisation"
          label="Search people"
        />
        <Select
          aria-label="Account status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as Status);
            setPage(1);
          }}
        >
          <option value="">All accounts{summary ? ` (${summary.total})` : ''}</option>
          <option value="active">Active{summary ? ` (${summary.active})` : ''}</option>
          <option value="deactivated">Deactivated{summary ? ` (${summary.deactivated})` : ''}</option>
        </Select>
      </div>

      <Card padded={false}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.items.length ? (
          <EmptyState icon={<Users />} title="No one matches" description="Try another role, status or search." />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((u) => {
              const self = u.id === me?.id;
              // Your own details and password are changed in Settings (a new email asks for your password there);
              // your own role and status only another administrator can change.
              const items: (MenuItem | 'divider')[] = self
                ? [
                    { key: 'profile', label: 'Edit my profile and email', icon: <UserRound />, onSelect: () => void navigate('/admin/settings') },
                    { key: 'password', label: 'Change my password', icon: <KeyRound />, onSelect: () => void navigate('/admin/settings?section=security') },
                  ]
                : [
                    { key: 'details', label: 'Edit details…', icon: <Pencil />, onSelect: () => setEditing(u) },
                    { key: 'role', label: 'Change role…', icon: <UserCog />, onSelect: () => setChanging(u) },
                    { key: 'password', label: 'Change password…', icon: <KeyRound />, onSelect: () => setPasswordFor(u) },
                    { key: 'signout', label: 'Log out everywhere', icon: <LogOut />, onSelect: () => void signOut(u) },
                    'divider',
                    u.isActive
                      ? { key: 'deactivate', label: 'Deactivate account', icon: <UserX />, danger: true, onSelect: () => void deactivate(u) }
                      : { key: 'reactivate', label: 'Reactivate account', icon: <UserCheck />, onSelect: () => setActive.mutate({ id: u.id, isActive: true }) },
                  ];
              return (
                <li key={u.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5', !u.isActive && 'bg-subtle/60')}>
                  <Avatar name={u.fullName} className={cn('size-10', !u.isActive && 'opacity-60')} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-ink">
                      {u.fullName}
                      {self && <Badge>You</Badge>}
                      {!u.isActive && <Badge tone="danger">Deactivated</Badge>}
                      {u.isActive && (u.mustChangePassword || u.needsConsent) && (
                        <Badge tone="warning" title="Logs in with a temporary password and must choose their own first">
                          Temporary password
                        </Badge>
                      )}
                    </p>
                    <p className="truncate text-[12.5px] text-ink-3">
                      {u.email}
                      {u.organization && ` · ${u.organization}`}
                    </p>
                    <p className="text-[12.5px] text-ink-3">
                      Last login {u.lastLoginAt ? fmt.relative(u.lastLoginAt) : 'never'} · {fmt.plural(u.reviewCount, 'review')} written
                    </p>
                  </div>
                  <RoleBadge role={u.role} />
                  <Menu
                    items={items}
                    trigger={({ toggle, open, id }) => (
                      <IconButton label={self ? 'Manage my account' : `Manage ${u.fullName}`} icon={<MoreHorizontal />} onClick={toggle} aria-expanded={open} aria-controls={id} />
                    )}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />}

      {changing && <ChangeRoleDialog user={changing} onClose={() => setChanging(null)} />}
      {editing && <EditDetailsDialog user={editing} onClose={() => setEditing(null)} />}
      {passwordFor && <PasswordDialog user={passwordFor} onClose={() => setPasswordFor(null)} onIssued={setIssued} />}
      <TemporaryPasswordDialog issued={issued} onClose={() => setIssued(null)} />
    </>
  );
}

// ── Someone's details ────────────────────────────────────────────────────────

function EditDetailsDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(userDetailsSchema),
    defaultValues: { fullName: user.fullName, email: user.email, organization: user.organization ?? '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      const res = await api.patch<{ user: AdminUser }>(`/api/users/${user.id}`, values);
      await qc.invalidateQueries({ queryKey: ['users'] });
      toast.success(res.user.email !== user.email ? `Saved. ${res.user.fullName} now logs in with ${res.user.email}.` : `Saved ${res.user.fullName}’s details.`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setError('email', { message: err.message });
      else if (!applyFieldErrors(err, setError, ['fullName', 'email', 'organization'])) setError('root', { message: errorMessage(err) });
    }
  });
  const e = formState.errors;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${user.fullName}`}
      description="The email is the address they log in with. If you change it, they are notified and log in with the new one."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!formState.isDirty} loading={formState.isSubmitting} onClick={() => void onSubmit()}>
            Save changes
          </Button>
        </>
      }
    >
      <form onSubmit={(ev) => void onSubmit(ev)} noValidate className="space-y-4">
        {e.root?.message && (
          <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13.5px] text-danger-ink">
            {e.root.message}
          </p>
        )}
        <Field label="Full name" htmlFor="edit-name" error={e.fullName?.message}>
          <Input id="edit-name" autoComplete="off" invalid={!!e.fullName} {...register('fullName')} />
        </Field>
        <Field label="Email (login name)" htmlFor="edit-email" error={e.email?.message}>
          <Input id="edit-email" type="email" autoComplete="off" invalid={!!e.email} {...register('email')} />
        </Field>
        <Field label="Organisation" htmlFor="edit-org" optional error={e.organization?.message}>
          <Input id="edit-org" autoComplete="off" invalid={!!e.organization} {...register('organization')} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

// ── Someone's password ───────────────────────────────────────────────────────

/**
 * Either a temporary password generated by the system (recommended: shown once, replaced by the person at login)
 * or a password the administrator types. Either way the old password stops working and every session ends.
 */
function PasswordDialog({ user, onClose, onIssued }: { user: AdminUser; onClose: () => void; onIssued: (issued: IssuedPassword) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState<'temporary' | 'typed'>('temporary');
  const [generating, setGenerating] = useState(false);
  const { register, handleSubmit, control, setError, formState } = useForm({
    resolver: zodResolver(userPasswordSchema),
    defaultValues: { password: '', mustChange: true },
  });
  const password = useWatch({ control, name: 'password' });

  const generate = async () => {
    setGenerating(true);
    try {
      const res = await api.post<{ temporaryPassword: string; user: AdminUser }>(`/api/users/${user.id}/reset-password`);
      await qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
      onIssued({ user: res.user, password: res.temporaryPassword, created: false });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setGenerating(false);
    }
  };
  const setTyped = handleSubmit(async (values) => {
    try {
      await api.post<{ user: AdminUser }>(`/api/users/${user.id}/password`, values);
      await qc.invalidateQueries({ queryKey: ['users'] });
      toast.success(values.mustChange ? `Password set. ${user.fullName} must choose their own at the next login.` : `Password changed for ${user.fullName}.`);
      onClose();
    } catch (err) {
      if (!applyFieldErrors(err, setError, ['password'])) toast.error(errorMessage(err));
    }
  });
  const option = (value: 'temporary' | 'typed', title: string, text: string) => (
    <label className={cn('flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors', mode === value ? 'border-accent bg-accent-soft/50' : 'border-line hover:bg-hover')}>
      <input type="radio" name={`pw-mode-${user.id}`} value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-4 accent-[var(--color-accent)]" />
      <span>
        <span className="block text-[13.5px] font-medium text-ink">{title}</span>
        <span className="mt-0.5 block text-[13px] text-ink-2">{text}</span>
      </span>
    </label>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Change ${user.fullName}’s password`}
      description="Their current password stops working and they are logged out on every device."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {mode === 'temporary' ? (
            <Button variant="primary" loading={generating} onClick={() => void generate()}>
              Generate password
            </Button>
          ) : (
            <Button variant="primary" loading={formState.isSubmitting} onClick={() => void setTyped()}>
              Set password
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        {option('temporary', 'Generate a temporary password (recommended)', 'Shown to you once. They choose their own password at the next login, so nobody else knows it.')}
        {option('typed', 'Type a new password', 'For when you agreed on a password with them.')}
        {mode === 'typed' && (
          <form onSubmit={(ev) => void setTyped(ev)} noValidate className="space-y-3 pl-1 pt-1">
            <Field label="New password" htmlFor={`pw-new-${user.id}`} hint="At least 10 characters." error={formState.errors.password?.message}>
              <PasswordInput id={`pw-new-${user.id}`} autoComplete="new-password" autoFocus invalid={!!formState.errors.password} {...register('password')} />
              <PasswordStrength password={password} />
            </Field>
            <Checkbox {...register('mustChange')} label="Ask them to choose their own password at the next login" />
            <button type="submit" className="hidden" />
          </form>
        )}
      </div>
    </Modal>
  );
}

// ── Choosing a role ──────────────────────────────────────────────────────────

function RoleChooser({ value, onChange, name }: { value: Role; onChange: (r: Role) => void; name: string }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[13.5px] font-medium text-ink">Role</legend>
      <div className="grid gap-2">
        {ROLE_ORDER.map((r) => {
          const s = { description: ROLE_DESCRIPTIONS[r], count: ALL_PERMISSIONS.filter((p) => can(r, p)).length };
          return (
            <label
              key={r}
              className={cn(
                'flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors',
                value === r ? 'border-accent bg-accent-soft/50' : 'border-line hover:bg-hover',
              )}
            >
              <input type="radio" name={name} value={r} checked={value === r} onChange={() => onChange(r)} className="mt-1 size-4 accent-[var(--color-accent)]" />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <RoleBadge role={r} />
                  <span className="text-[12px] text-ink-3">{s.count} permissions</span>
                </span>
                <span className="mt-1 block text-[13px] text-ink-2">{s.description}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const AdminWarning = () => (
  <div className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning-soft p-3 text-[13px] text-warning-ink">
    <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
    <p>Administrators can do everything – manage users, publish content and read the audit log. Give this role only to people who run TravelSphere.</p>
  </div>
);

function ChangeRoleDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [role, setRole] = useState<Role>(user.role);
  const save = useMutation({
    mutationFn: () => api.patch<{ user: AdminUser }>(`/api/users/${user.id}`, { role }),
    onSuccess: async ({ user: updated }) => {
      await qc.invalidateQueries({ queryKey: ['users'] });
      toast.success(`${updated.fullName} is now ${ROLE_LABELS[updated.role]}.`);
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Change ${user.fullName}’s role`}
      description={
        <>
          Currently <span className="font-medium text-ink">{ROLE_LABELS[user.role]}</span>. They are notified, and the change applies at their next click.
        </>
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={role === user.role} loading={save.isPending} onClick={() => save.mutate()}>
            {role === user.role ? 'Change role' : `Make ${ROLE_LABELS[role]}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <RoleChooser name={`role-${user.id}`} value={role} onChange={setRole} />
        <div className="space-y-4">
          <h3 className="text-[13.5px] font-medium text-ink">What changes</h3>
          <RoleChangePreview from={user.role} to={role} />
          {role === 'admin' && user.role !== 'admin' && <AdminWarning />}
        </div>
      </div>
    </Modal>
  );
}

// ── Adding an account ────────────────────────────────────────────────────────

function AddUserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [issued, setIssued] = useState<IssuedPassword | null>(null);
  const { register, handleSubmit, setValue, control, setError, reset, formState } = useForm({
    resolver: zodResolver(userCreateSchema),
    defaultValues: { fullName: '', email: '', organization: '', role: 'officer' as Role },
  });
  const role = useWatch({ control, name: 'role' });
  useEffect(() => {
    if (open) reset();
  }, [open, reset]);
  const onSubmit = handleSubmit(async (values) => {
    try {
      const res = await api.post<{ user: AdminUser; temporaryPassword: string }>('/api/users', values);
      await qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
      setIssued({ user: res.user, password: res.temporaryPassword, created: true });
    } catch (err) {
      if (!applyFieldErrors(err, setError, ['fullName', 'email', 'organization', 'role'])) setError('root', { message: errorMessage(err) });
    }
  });
  const e = formState.errors;
  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title="Add a staff member"
        description="They receive a temporary password from you. At the first login they choose their own password and accept the privacy notice."
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" icon={<UserPlus />} loading={formState.isSubmitting} onClick={() => void onSubmit()}>
              Add {ROLE_LABELS[role]}
            </Button>
          </>
        }
      >
        <form onSubmit={(ev) => void onSubmit(ev)} noValidate className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            {e.root?.message && (
              <p role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13.5px] text-danger-ink">
                {e.root.message}
              </p>
            )}
            <Field label="Full name" htmlFor="add-name" error={e.fullName?.message}>
              <Input id="add-name" autoComplete="off" invalid={!!e.fullName} {...register('fullName')} />
            </Field>
            <Field label="Email" htmlFor="add-email" hint="They log in with this address." error={e.email?.message}>
              <Input id="add-email" type="email" autoComplete="off" invalid={!!e.email} {...register('email')} />
            </Field>
            <Field label="Organisation" htmlFor="add-org" optional error={e.organization?.message}>
              <Input id="add-org" autoComplete="off" invalid={!!e.organization} {...register('organization')} />
            </Field>
            {role === 'admin' && <AdminWarning />}
            <button type="submit" className="hidden" />
          </div>
          <RoleChooser name="add-role" value={role} onChange={(r) => setValue('role', r, { shouldDirty: true })} />
        </form>
      </Modal>
      <TemporaryPasswordDialog issued={issued} onClose={() => setIssued(null)} />
    </>
  );
}

// ── Temporary password, shown once ───────────────────────────────────────────

interface IssuedPassword {
  user: AdminUser;
  password: string;
  /** A new account (rather than a reset). */
  created: boolean;
}

function TemporaryPasswordDialog({ issued, onClose }: { issued: IssuedPassword | null; onClose: () => void }) {
  const toast = useToast();
  const copy = (text: string, what: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast.success(`${what} copied.`),
      () => toast.error('Could not copy – select the text and copy it instead.'),
    );
  const details = issued
    ? `TravelSphere login\nAddress: ${window.location.origin}/login\nEmail: ${issued.user.email}\nTemporary password: ${issued.password}\n\nAt your first login you will choose your own password.`
    : '';
  return (
    <Modal
      open={!!issued}
      onClose={onClose}
      size="md"
      title={issued?.created ? `${issued.user.fullName} was added` : 'Temporary password issued'}
      description="Give these login details to the person privately – in person or in a direct message. The password is shown only this once."
      footer={
        <>
          <Button icon={<Copy />} onClick={() => copy(details, 'Login details')}>
            Copy login details
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      {issued && (
        <dl className="space-y-3 text-[13.5px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <dt className="text-ink-3">Role</dt>
            <dd>
              <RoleBadge role={issued.user.role} />
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <dt className="text-ink-3">Email</dt>
            <dd className="font-medium text-ink">{issued.user.email}</dd>
          </div>
          <div>
            <dt className="mb-1.5 text-ink-3">Temporary password</dt>
            <dd className="flex items-center gap-2 rounded-md bg-subtle p-3">
              <code className="flex-1 break-all font-mono text-[15px] text-ink">{issued.password}</code>
              <IconButton label="Copy password" icon={<Copy />} onClick={() => copy(issued.password, 'Password')} />
            </dd>
          </div>
        </dl>
      )}
    </Modal>
  );
}

// ── Roles & permissions ──────────────────────────────────────────────────────

function RolesTab() {
  const { data } = useQuery({
    queryKey: ['users', { summary: true }],
    queryFn: () => api.get<UserList>('/api/users', { pageSize: 1 }),
  });
  return (
    <Card
      title="Roles & permissions"
      description="Each person has one role, and each role is a fixed set of permissions. The server enforces exactly this table – hiding a button is never the only protection. To give someone more access, change their role under People."
    >
      <RolesMatrix counts={data?.summary.byRole} />
      <p className="mt-4 text-[12.5px] text-ink-3">
        Roles themselves are part of the system ({ROLES.length} roles); changing what a role may do is a change to TravelSphere made by its developers.
      </p>
    </Card>
  );
}
