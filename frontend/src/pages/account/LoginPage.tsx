import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { loginSchema } from '@shared/schemas';
import type { SessionUser } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input } from '@/components/ui/Form';
import { api, applyFieldErrors, errorMessage } from '@/services/api';
import { landingFor, needsSetup, useAuth, useSetSession } from '@/hooks/auth';
import { useTitle } from '@/hooks';
import { safeNext } from '@/lib/navigation';
import { AuthCard } from './AuthCard';
import { PasswordInput } from './PasswordInput';

export default function LoginPage() {
  useTitle('Login');
  const [params] = useSearchParams();
  const rawNext = params.get('next');
  const next = safeNext(rawNext);
  const { user } = useAuth();
  const setSession = useSetSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const form = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const { register, handleSubmit, setError, formState } = form;

  // Staff land on the Admin Dashboard; travelers go back to the page they came from.
  if (user) return <Navigate to={landingFor(user, rawNext)} replace />;

  const onSubmit = handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        const { user: signedIn } = await api.post<{ user: SessionUser }>('/api/auth/login', values);
        await setSession(signedIn);
        // A first sign-in with a temporary password goes to the setup step, which greets the person itself.
        if (!needsSetup(signedIn)) toast.success(`Welcome back, ${signedIn.fullName.split(' ')[0]}!`);
        void navigate(landingFor(signedIn, rawNext), { replace: true });
      } catch (err) {
        if (!applyFieldErrors(err, setError, ['email', 'password'])) setFormError(errorMessage(err));
        setShake((s) => s + 1);
      }
    },
    () => setShake((s) => s + 1),
  );

  return (
    <AuthCard
      title="Welcome back"
      description="Log in to continue to TravelSphere."
      shake={shake}
      footer={
        <>
          New to TravelSphere?{' '}
          <Link to={`/register${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-accent-ink hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
        {formError && (
          <div role="alert" className="animate-enter rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13.5px] text-danger-ink">
            {formError}
          </div>
        )}
        <Field label="Email" htmlFor="email" error={formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" autoFocus invalid={!!formState.errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
          <PasswordInput id="password" autoComplete="current-password" invalid={!!formState.errors.password} {...register('password')} />
        </Field>
        <Button type="submit" variant="primary" block size="lg" loading={formState.isSubmitting} className="!mt-6">
          Login
        </Button>
        <p className="text-center text-[12.5px] text-ink-3">Forgot your password? Ask an administrator for a new one.</p>
      </form>
    </AuthCard>
  );
}
