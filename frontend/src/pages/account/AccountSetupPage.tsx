import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { ROLE_LABELS } from '@shared/constants';
import { passwordChangeSchema } from '@shared/schemas';
import type { SessionUser } from '@shared/types';
import { PasswordStrength } from '@/components/domain/PasswordStrength';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field } from '@/components/ui/Form';
import { api, applyFieldErrors, errorMessage } from '@/services/api';
import { landingFor, needsSetup, useAuth, useSetSession, useSignOut } from '@/hooks/auth';
import { useTitle } from '@/hooks';
import { AuthCard } from './AuthCard';
import { PasswordInput } from './PasswordInput';

/**
 * First sign-in with a temporary password from an administrator (a new staff account, or a password reset): the
 * person chooses a password only they know – and, for an account an administrator added, accepts the privacy notice
 * themselves. Until then the API refuses everything else (accountSetupGate).
 */
export default function AccountSetupPage() {
  useTitle('Set up your account');
  const { user } = useAuth();
  const [params] = useSearchParams();
  const setSession = useSetSession();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const { register, handleSubmit, setError, control, formState } = useForm({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { currentPassword: '', newPassword: '', consent: false },
  });
  const newPassword = useWatch({ control, name: 'newPassword' });

  if (!user) return null;
  if (!needsSetup(user)) return <Navigate to={landingFor(user, params.get('next'))} replace />;

  const onSubmit = handleSubmit(
    async (values) => {
      setFormError(null);
      if (user.needsConsent && !values.consent) {
        setError('consent', { message: 'Please accept the privacy notice to continue' });
        setShake((s) => s + 1);
        return;
      }
      try {
        const res = await api.post<{ user: SessionUser }>('/api/account/password', values);
        await setSession(res.user);
        toast.success('Your account is ready.');
        void navigate(landingFor(res.user, params.get('next')), { replace: true });
      } catch (err) {
        if (!applyFieldErrors(err, setError, ['currentPassword', 'newPassword', 'consent'])) setFormError(errorMessage(err));
        setShake((s) => s + 1);
      }
    },
    () => setShake((s) => s + 1),
  );

  const e = formState.errors;
  return (
    <AuthCard
      title={`Welcome, ${user.fullName.split(' ')[0]}`}
      description={user.needsConsent ? 'Finish setting up your TravelSphere account.' : 'Choose a new password to continue.'}
      shake={shake}
      footer={
        <button type="button" onClick={() => void signOut()} className="font-semibold text-accent-ink hover:underline">
          Logout
        </button>
      }
    >
      <form onSubmit={(ev) => void onSubmit(ev)} noValidate className="space-y-4">
        <div className="flex gap-3 rounded-lg border border-line bg-subtle p-3 text-[13.5px] text-ink-2">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent-ink" aria-hidden />
          <p>
            You are logged in as <span className="font-medium text-ink">{user.email}</span> ({ROLE_LABELS[user.role]}) with a temporary password from an
            administrator. Replace it with a password only you know.
          </p>
        </div>
        {formError && (
          <div role="alert" className="animate-enter rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13.5px] text-danger-ink">
            {formError}
          </div>
        )}
        <Field label="Temporary password" htmlFor="setup-current" error={e.currentPassword?.message}>
          <PasswordInput id="setup-current" autoComplete="current-password" autoFocus invalid={!!e.currentPassword} {...register('currentPassword')} />
        </Field>
        <Field label="Your new password" htmlFor="setup-new" hint="At least 10 characters – a short phrase is easy to remember." error={e.newPassword?.message}>
          <PasswordInput id="setup-new" autoComplete="new-password" invalid={!!e.newPassword} {...register('newPassword')} />
          <PasswordStrength password={newPassword} />
        </Field>
        {user.needsConsent && (
          <div>
            <Checkbox
              {...register('consent')}
              label={
                <>
                  I have read the{' '}
                  <Link to="/privacy" target="_blank" rel="noopener" className="font-medium text-accent-ink underline underline-offset-2">
                    privacy notice
                  </Link>{' '}
                  and agree to how TravelSphere uses my personal data.
                </>
              }
            />
            {e.consent?.message && (
              <p role="alert" className="mt-1 text-[12.5px] text-danger-ink">
                {e.consent.message}
              </p>
            )}
          </div>
        )}
        <Button type="submit" variant="primary" block size="lg" loading={formState.isSubmitting} className="!mt-6">
          Save and continue
        </Button>
      </form>
    </AuthCard>
  );
}
