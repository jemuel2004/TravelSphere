import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, LogOut, Trash2 } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { deleteAccountSchema, passwordChangeSchema, profileSchema } from '@shared/schemas';
import type { SessionUser } from '@shared/types';
import { RoleBadge } from '@/components/domain/Badges';
import { PasswordStrength } from '@/components/domain/PasswordStrength';
import { Button } from '@/components/ui/Button';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Input } from '@/components/ui/Form';
import { markLeaving, meQueryKey, useSetSession } from '@/hooks/auth';
import { useSuccessFlash } from '@/hooks/motion';
import { fmt } from '@/lib/format';
import { PasswordInput } from '@/pages/account/PasswordInput';
import { ApiError, api, applyFieldErrors, errorMessage } from '@/services/api';
import { SettingsCard } from '@/features/settings/SettingsShell';

/** Personal details (Admin Panel → Settings, and My account on the Public Portal). */
export function ProfileSection({ user }: { user: SessionUser }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [saved, flash] = useSuccessFlash();
  const { register, handleSubmit, setError, reset, control, formState } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName: user.fullName, organization: user.organization ?? '', email: user.email, currentPassword: '' },
  });
  // The email is the login name: a new one needs the current password.
  const email = useWatch({ control, name: 'email' });
  const emailChanged = (email ?? '').trim().toLowerCase() !== user.email;
  const onSubmit = handleSubmit(async (values) => {
    if (emailChanged && !values.currentPassword) {
      setError('currentPassword', { message: 'Enter your current password to change your email.' });
      return;
    }
    try {
      const body = { fullName: values.fullName, organization: values.organization, ...(emailChanged ? { email: values.email, currentPassword: values.currentPassword } : {}) };
      const res = await api.patch<{ user: SessionUser }>('/api/account', body);
      qc.setQueryData(meQueryKey, res.user);
      reset({ fullName: res.user.fullName, organization: res.user.organization ?? '', email: res.user.email, currentPassword: '' });
      flash();
      if (emailChanged) toast.success(`From now on you log in with ${res.user.email}.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setError('email', { message: err.message });
      else if (!applyFieldErrors(err, setError, ['fullName', 'organization', 'email', 'currentPassword'])) toast.error(errorMessage(err));
    }
  });
  const e = formState.errors;
  return (
    <>
      <form onSubmit={(ev) => void onSubmit(ev)} noValidate>
        <SettingsCard
          title="Personal details"
          footer={
            <>
              <span role="status" className="sr-only">
                {saved ? 'Changes saved' : ''}
              </span>
              <Button type="submit" variant="primary" loading={formState.isSubmitting} success={saved ? 'Saved' : undefined} disabled={!formState.isDirty}>
                Save changes
              </Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="p-name" required error={e.fullName?.message}>
              <Input id="p-name" autoComplete="name" invalid={!!e.fullName} {...register('fullName')} />
            </Field>
            <Field label="Organization" htmlFor="p-org" optional error={e.organization?.message}>
              <Input id="p-org" autoComplete="organization" invalid={!!e.organization} {...register('organization')} />
            </Field>
            <Field label="Email" htmlFor="p-email" hint="You log in with this address." error={e.email?.message}>
              <Input id="p-email" type="email" autoComplete="email" invalid={!!e.email} {...register('email')} />
            </Field>
            {emailChanged && (
              <Field label="Current password" htmlFor="p-current" hint="Needed to change the email you log in with." error={e.currentPassword?.message}>
                <PasswordInput id="p-current" autoComplete="current-password" invalid={!!e.currentPassword} {...register('currentPassword')} />
              </Field>
            )}
            <Field label="Role" htmlFor="p-role">
              <div id="p-role" className="flex h-10 items-center gap-2">
                <RoleBadge role={user.role} />
                <span className="text-[12.5px] text-ink-3">since {fmt.date(user.createdAt)}</span>
              </div>
            </Field>
          </div>
        </SettingsCard>
      </form>
    </>
  );
}

/** Password change and logging out everywhere. */
export function SecuritySection() {
  const toast = useToast();
  const confirm = useConfirm();
  const setSession = useSetSession();
  const navigate = useNavigate();
  const [saved, flash] = useSuccessFlash(2400);
  const { register, handleSubmit, setError, reset, control, formState } = useForm({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const newPassword = useWatch({ control, name: 'newPassword' });
  const onSubmit = handleSubmit(async (values) => {
    try {
      const res = await api.post<{ otherSessionsRevoked: number }>('/api/account/password', values);
      reset();
      flash();
      if (res.otherSessionsRevoked) toast.info(`Logged out of ${fmt.plural(res.otherSessionsRevoked, 'other session')}.`);
    } catch (err) {
      if (!applyFieldErrors(err, setError, ['currentPassword', 'newPassword'])) toast.error(errorMessage(err));
    }
  });
  const logoutAll = useMutation({
    mutationFn: () => api.post('/api/auth/logout-all'),
    onSuccess: async () => {
      await setSession(null);
      toast.info('Logged out on all devices.');
      void navigate('/login');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const e = formState.errors;
  return (
    <>
      <form onSubmit={(ev) => void onSubmit(ev)} noValidate>
        <SettingsCard
          title="Password"
          description="Use at least 10 characters – a short phrase is easy to remember."
          footer={
            <>
              <span role="status" className="sr-only">
                {saved ? 'Password updated' : ''}
              </span>
              <Button type="submit" variant="primary" loading={formState.isSubmitting} success={saved ? 'Password updated' : undefined}>
                Update password
              </Button>
            </>
          }
        >
          <div className="grid max-w-md gap-4">
            <Field label="Current password" htmlFor="s-current" error={e.currentPassword?.message}>
              <PasswordInput id="s-current" autoComplete="current-password" invalid={!!e.currentPassword} {...register('currentPassword')} />
            </Field>
            <Field label="New password" htmlFor="s-new" error={e.newPassword?.message}>
              <PasswordInput id="s-new" autoComplete="new-password" invalid={!!e.newPassword} {...register('newPassword')} />
              <PasswordStrength password={newPassword} />
            </Field>
          </div>
        </SettingsCard>
      </form>
      <SettingsCard
        title="Sessions"
        description="Used TravelSphere on a shared or lost device? Log out everywhere."
        footer={
          <Button
            icon={<LogOut />}
            loading={logoutAll.isPending}
            onClick={async () => {
              if (await confirm({ title: 'Log out of all devices?', message: 'You will need to log in again on every device, including this one.', confirmLabel: 'Log out everywhere' }))
                logoutAll.mutate();
            }}
          >
            Log out of all devices
          </Button>
        }
      />
    </>
  );
}

/** A copy of everything TravelSphere keeps about the person, and closing the account. */
export function PrivacySection() {
  const toast = useToast();
  const confirm = useConfirm();
  const setSession = useSetSession();
  const navigate = useNavigate();
  const exportData = useMutation({
    mutationFn: () => api.get<Record<string, unknown>>('/api/account/export'),
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `travelsphere-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('Your data was downloaded.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const { register, handleSubmit, setError, formState } = useForm({ resolver: zodResolver(deleteAccountSchema), defaultValues: { password: '' } });
  const onDelete = handleSubmit(async (values) => {
    const ok = await confirm({
      title: 'Delete your account?',
      message: 'Your trips and saved places are deleted, and your name is removed from your reviews and suggestions. This cannot be undone.',
      confirmLabel: 'Delete my account',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.del('/api/account', values);
      markLeaving();
      await setSession(null);
      toast.info('Your account was deleted. Thank you for travelling with us.');
      void navigate('/', { replace: true });
    } catch (err) {
      if (!applyFieldErrors(err, setError, ['password'])) toast.error(errorMessage(err));
    }
  });
  return (
    <>
      <SettingsCard
        title="Your data"
        description="Download a copy of your profile, saved places, trips, reviews and suggestions (JSON)."
        footer={
          <Button icon={<Download />} loading={exportData.isPending} onClick={() => exportData.mutate()}>
            Download my data
          </Button>
        }
      />
      <form onSubmit={(ev) => void onDelete(ev)} noValidate>
        <SettingsCard
          title="Delete account"
          danger
          description="Closes your account for good. Staff accounts are better deactivated by an administrator."
          footer={
            <Button type="submit" variant="danger" icon={<Trash2 />} loading={formState.isSubmitting}>
              Delete my account
            </Button>
          }
        >
          <div className="max-w-md">
            <Field label="Your password" htmlFor="del-password" error={formState.errors.password?.message}>
              <PasswordInput id="del-password" autoComplete="current-password" invalid={!!formState.errors.password} {...register('password')} />
            </Field>
          </div>
        </SettingsCard>
      </form>
    </>
  );
}
