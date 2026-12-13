import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, BadgeCheck, CircleCheck, CircleX, Info, KeyRound, Megaphone, TriangleAlert, UserRound } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { advisorySchema } from '@shared/schemas';
import type { Advisory, SystemStatus } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { DescriptionList } from '@/components/ui/Layout';
import { ErrorState, LoadingRows } from '@/components/ui/States';
import { ProfileSection, SecuritySection } from '@/features/account/AccountSections';
import { AccessSection } from '@/features/access/RoleAccess';
import { SettingsCard, SettingsShell, type SettingsSection } from '@/features/settings/SettingsShell';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';
import { usePublicConfig } from '@/services/queries';

type Section = 'profile' | 'security' | 'access' | 'advisory' | 'system';

/** Admin Panel → Settings: your own account for every staff member; the travel advisory and system status for administrators. */
export default function SettingsPage() {
  const { user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const isAdmin = can('settings.manage');
  const raw = params.get('section');
  const section: Section = raw === 'security' || raw === 'access' || ((raw === 'advisory' || raw === 'system') && isAdmin) ? raw : 'profile';
  if (!user) return null;
  const sections: SettingsSection<Section>[] = [
    { id: 'profile', label: 'Profile', icon: UserRound },
    { id: 'security', label: 'Password', icon: KeyRound },
    { id: 'access', label: 'Role & access', icon: BadgeCheck },
    ...(isAdmin
      ? ([
          { id: 'advisory', label: 'Travel advisory', icon: Megaphone },
          { id: 'system', label: 'System status', icon: Activity },
        ] satisfies SettingsSection<Section>[])
      : []),
  ];
  return (
    <SettingsShell title="Settings" sections={sections} active={section} onChange={(s) => setParams(s === 'profile' ? {} : { section: s }, { replace: true })}>
      {section === 'profile' && <ProfileSection user={user} />}
      {section === 'security' && <SecuritySection />}
      {section === 'access' && <AccessSection role={user.role} />}
      {section === 'advisory' && <AdvisorySection />}
      {section === 'system' && <SystemSection />}
    </SettingsShell>
  );
}

function AdvisorySection() {
  const config = usePublicConfig();
  if (config.error) return <ErrorState error={config.error} onRetry={() => void config.refetch()} />;
  if (config.isLoading) return <LoadingRows rows={4} />;
  // Keyed by the saved version, so the form starts again from what is live after each save.
  return <AdvisoryForm key={config.data?.advisory?.updatedAt ?? 'none'} current={config.data?.advisory ?? null} />;
}

function AdvisoryForm({ current }: { current: Advisory | null }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [message, setMessage] = useState(current?.message ?? '');
  const [tone, setTone] = useState<'info' | 'warning'>(current?.tone ?? 'warning');
  const [link, setLink] = useState(current?.link ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: { message: string | null; tone: 'info' | 'warning'; link: string | null }) => api.put<{ advisory: Advisory | null }>('/api/settings/advisory', body),
    onSuccess: async ({ advisory }) => {
      await qc.invalidateQueries({ queryKey: ['config'] });
      toast.success(advisory ? 'The advisory is now shown on every public page.' : 'The advisory was removed.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const submit = () => {
    const body = { message: message.trim() || null, tone, link: link.trim() || null };
    const parsed = advisorySchema.safeParse(body);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    if (!body.message) {
      setErrors({ message: 'Write the advisory, or use “Remove” to take it down.' });
      return;
    }
    setErrors({});
    save.mutate(body);
  };
  const remove = async () => {
    if (await confirm({ title: 'Remove the advisory?', message: 'It disappears from every public page.', confirmLabel: 'Remove' })) {
      save.mutate({ message: null, tone, link: null });
    }
  };
  const warning = tone === 'warning';
  const PreviewIcon = warning ? TriangleAlert : Info;

  return (
    <SettingsCard
      title="Travel advisory"
      description="A short notice on top of every public page – a typhoon signal, a closed road, new entry rules. Visitors can close it; a changed advisory appears again."
      footer={
        <>
          {current && (
            <Button variant="ghost" disabled={save.isPending} onClick={() => void remove()}>
              Remove
            </Button>
          )}
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            {current ? 'Update the advisory' : 'Show the advisory'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] text-ink-3">
          {current ? `Live since ${fmt.dateTime(current.updatedAt)}.` : 'No advisory is shown at the moment.'}
        </p>
        <div role="radiogroup" aria-label="Kind of notice" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { value: 'warning', label: 'Travel advisory', hint: 'Weather, closures, safety', icon: TriangleAlert },
              { value: 'info', label: 'Notice', hint: 'General information', icon: Info },
            ] as const
          ).map((o) => (
            <label
              key={o.value}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line p-3 transition-colors hover:border-line-strong has-[:checked]:border-accent has-[:checked]:bg-accent-soft/50"
            >
              <input type="radio" name="advisory-tone" value={o.value} checked={tone === o.value} onChange={() => setTone(o.value)} className="mt-0.5 accent-[var(--accent)]" />
              <span className="text-[13px]">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <o.icon className="size-3.5" aria-hidden /> {o.label}
                </span>
                <span className="block text-ink-3">{o.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <Field label="Message" htmlFor="adv-message" error={errors.message} hint={`${message.trim().length}/280 characters`}>
          <Textarea
            id="adv-message"
            rows={3}
            maxLength={280}
            invalid={!!errors.message}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="e.g. Tropical Cyclone Wind Signal No. 2 over Eastern Visayas – sea trips are suspended."
          />
        </Field>
        <Field label="Link for details" htmlFor="adv-link" optional error={errors.link} hint="e.g. the PAGASA bulletin or the tourism office's announcement">
          <Input id="adv-link" type="url" inputMode="url" invalid={!!errors.link} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        </Field>
        {message.trim() && (
          <div>
            <p className="mb-1.5 text-[12.5px] font-medium text-ink-3">Preview</p>
            <div className={cn('flex items-start gap-3 rounded-lg border px-3 py-2 text-[13.5px]', warning ? 'border-warning-ink/25 bg-warning-soft text-warning-ink' : 'border-info-ink/20 bg-info-soft text-info-ink')}>
              <PreviewIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p className="min-w-0 flex-1">
                <span className="font-semibold">{warning ? 'Travel advisory: ' : 'Notice: '}</span>
                {message.trim()}
                {link.trim() && <span className="ml-2 font-semibold underline underline-offset-2">Details</span>}
              </p>
            </div>
          </div>
        )}
      </div>
    </SettingsCard>
  );
}

function SystemSection() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['system-status'], queryFn: () => api.get<SystemStatus>('/api/system') });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isLoading || !data) return <LoadingRows rows={6} />;
  const pending = data.migrations.filter((m) => !m.applied).length;
  return (
    <>
      <SettingsCard title="Database">
        <DescriptionList
          items={[
            {
              label: 'Status',
              value: data.database.ok ? (
                <Badge tone="success" icon={<CircleCheck />}>
                  Connected · {data.database.latencyMs ?? '–'} ms
                </Badge>
              ) : (
                <Badge tone="danger" icon={<CircleX />}>
                  Unreachable
                </Badge>
              ),
            },
            { label: 'Server', value: data.database.server ?? '–' },
            { label: 'Database', value: data.database.name },
            {
              label: 'Migrations',
              value: pending ? <Badge tone="warning">{fmt.plural(pending, 'migration')} pending – run npm run db:migrate</Badge> : `All ${data.migrations.length} applied`,
            },
            {
              label: 'Records',
              value: `${fmt.plural(data.counts.destinations, 'destination')} · ${fmt.plural(data.counts.facilities, 'facility', 'facilities')} · ${fmt.plural(data.counts.layers, 'layer')} · ${fmt.plural(data.counts.users, 'account')}`,
            },
          ]}
        />
      </SettingsCard>
      <SettingsCard title="Application">
        <DescriptionList
          items={[
            { label: 'Version', value: `${data.version} · ${data.environment} · Node.js ${data.node}` },
            { label: 'Photos', value: `Up to ${data.maxUploadMb} MB each · stored ${data.uploadStorage === 'database' ? 'in the database' : 'on the server disk'}` },
            { label: 'Frontend addresses', value: data.allowedOrigins.join(', ') || '–' },
            { label: 'Session cookie', value: `${data.cookie.secure ? 'HTTPS only' : 'HTTP allowed'} · SameSite=${data.cookie.sameSite}` },
          ]}
        />
      </SettingsCard>
    </>
  );
}
