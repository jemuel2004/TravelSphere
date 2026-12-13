import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { LAYER_CATEGORIES, LAYER_CATEGORY_LABELS, MAX_LAYER_FEATURES, MAX_LAYER_UPLOAD_MB, type LayerCategory } from '@shared/constants';
import { layerMetaSchema, layerUpdateSchema } from '@shared/schemas';
import type { LayerDTO } from '@shared/types';
import { PublishStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { PublishButtons } from '@/features/publishing/PublishControls';
import { StatusTabs } from '@/features/publishing/StatusTabs';
import { useStatusParam } from '@/features/publishing/usePublish';
import { useManage } from '@/hooks/auth';
import { useRemoval } from '@/hooks/motion';
import { fmt } from '@/lib/format';
import { zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';

/** Query keys that show layers – the public map, its choropleths and this list. */
const LAYER_KEYS = ['layers', 'admin-layers', 'layer-features', 'choropleth', 'admin-summary'];

/**
 * Admin Panel → Map layers: GeoJSON imported from QGIS or open-data portals – protected areas, hazard zones, tourism
 * development areas, roads. New layers start as drafts and appear on the public map once published. Area layers can
 * also colour the map by the destinations inside each area (choropleth).
 */
export default function LayersPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const { can } = useManage();
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<LayerDTO | null>(null);
  const [status, setStatus] = useStatusParam();
  const refresh = () => qc.invalidateQueries({ predicate: (q) => LAYER_KEYS.includes(String(q.queryKey[0])) });
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-layers', status],
    queryFn: async () => (await api.get<{ items: LayerDTO[] }>('/api/layers', { status })).items,
    placeholderData: keepPreviousData,
  });
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Partial<Pick<LayerDTO, 'color' | 'showByDefault'>> }) => api.patch(`/api/layers/${id}`, body),
    onSuccess: async () => {
      await refresh();
      toast.success('Layer updated.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const removal = useRemoval();
  const remove = async (l: LayerDTO) => {
    if (!(await confirm({ title: `Delete “${l.name}”?`, message: `Its ${fmt.plural(l.featureCount, 'feature')} are removed from the map.`, confirmLabel: 'Delete layer', tone: 'danger' }))) return;
    try {
      await removal.run(l.id, () => api.del(`/api/layers/${l.id}`), refresh);
      toast.success('Layer deleted.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Page wide>
      <PageHeader
        title="Map layers"
        description="Areas and lines shown on the map – protected areas, hazard zones, tourism development areas, roads. Publish a layer to show it to travellers."
        actions={
          <Button variant="primary" icon={<Plus />} onClick={() => setImporting(true)}>
            Import layer
          </Button>
        }
      />
      <StatusTabs type="layers" value={status} onChange={setStatus} className="mb-4" />
      <Card padded={false} className={isFetching && !isLoading ? 'opacity-70 transition-opacity' : undefined}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.length ? (
          status === 'all' ? (
            <EmptyState
              icon={<Layers />}
              title="No layers yet"
              description="Export protected areas, hazard zones or tourism areas from QGIS as GeoJSON (EPSG:4326) and import them here."
              action={
                <Button variant="primary" icon={<FileUp />} onClick={() => setImporting(true)}>
                  Import a layer
                </Button>
              }
            />
          ) : (
            <EmptyState icon={<Layers />} title="No layers with this status" />
          )
        ) : (
          <ul className="divide-y divide-line">
            {data.map((l, i) => (
              <li
                key={l.id}
                data-exiting={removal.isExiting(l.id) || undefined}
                style={{ animationDelay: removal.isExiting(l.id) ? undefined : `${Math.min(i, 10) * 35}ms` }}
                className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4', removal.isExiting(l.id) ? 'animate-exit' : 'animate-enter')}
              >
                <ColorSwatch key={l.color} layer={l} onCommit={(color) => patch.mutate({ id: l.id, body: { color } })} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                    {l.name}
                    <PublishStatusBadge status={l.status} />
                    <Badge>{LAYER_CATEGORY_LABELS[l.category]}</Badge>
                  </p>
                  <p className="text-[12.5px] text-ink-3">
                    {fmt.plural(l.featureCount, 'feature')}
                    {l.source && ` · ${l.source}`} · added {fmt.date(l.createdAt)}
                  </p>
                  {l.description && <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">{l.description}</p>}
                </div>
                <Checkbox label="Shown by default" checked={l.showByDefault} onChange={(e) => patch.mutate({ id: l.id, body: { showByDefault: e.target.checked } })} />
                <div className="flex items-center gap-2">
                  <Button size="sm" icon={<Pencil />} onClick={() => setEditing(l)}>
                    Edit
                  </Button>
                  <PublishButtons type="layers" id={l.id} title={l.name} status={l.status} />
                  {can('content.delete') && <IconButton label={`Delete ${l.name}`} icon={<Trash2 />} onClick={() => void remove(l)} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {importing && <ImportLayerModal onClose={() => setImporting(false)} onImported={refresh} />}
      {editing && <EditLayerModal layer={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </Page>
  );
}

/** The layer colour; saved when the colour picker closes (not on every step while dragging through colours). */
function ColorSwatch({ layer, onCommit }: { layer: LayerDTO; onCommit: (color: string) => void }) {
  const [value, setValue] = useState(layer.color);
  const commit = useRef(onCommit);
  useEffect(() => {
    commit.current = onCommit;
  }, [onCommit]);
  return (
    <label className="relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-md border border-line" title="Change the colour">
      <span className="absolute inset-0" style={{ background: value }} />
      <input
        type="color"
        aria-label={`Colour of ${layer.name}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        ref={(el) => {
          if (!el) return;
          // The native "change" event fires once, when the choice is made.
          const done = () => {
            if (el.value.toLowerCase() !== layer.color.toLowerCase()) commit.current(el.value);
          };
          el.addEventListener('change', done);
          return () => el.removeEventListener('change', done);
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}

function CategorySelect({ id, value, onChange }: { id: string; value: LayerCategory; onChange: (v: LayerCategory) => void }) {
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value as LayerCategory)}>
      {LAYER_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {LAYER_CATEGORY_LABELS[c]}
        </option>
      ))}
    </Select>
  );
}

function ImportLayerModal({ onClose, onImported }: { onClose: () => void; onImported: () => Promise<void> }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<LayerCategory>('protected_area');
  const [color, setColor] = useState('#2a78d6');
  const [nameProperty, setNameProperty] = useState('');
  const [source, setSource] = useState('');
  const [description, setDescription] = useState('');
  const [showByDefault, setShowByDefault] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const upload = useMutation({
    mutationFn: (meta: unknown) => {
      const form = new FormData();
      form.append('file', file!);
      form.append('data', JSON.stringify(meta));
      return api.upload<{ layer: LayerDTO }>('/api/layers', form);
    },
    onSuccess: async ({ layer }) => {
      await onImported();
      toast.success(`Imported ${fmt.plural(layer.featureCount, 'feature')} as a draft. Publish the layer to show it on the public map.`);
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const submit = () => {
    const meta = {
      name,
      category,
      color,
      nameProperty: nameProperty.trim() || null,
      source: source.trim() || null,
      description: description.trim() || null,
      showByDefault,
    };
    const parsed = layerMetaSchema.safeParse(meta);
    const found = parsed.success ? {} : zodErrors(parsed.error);
    if (!file) found.file = 'Choose a GeoJSON file';
    else if (file.size > MAX_LAYER_UPLOAD_MB * 1024 * 1024) found.file = `The file must be smaller than ${MAX_LAYER_UPLOAD_MB} MB`;
    setErrors(found);
    if (Object.keys(found).length === 0) upload.mutate(meta);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Import a GeoJSON layer"
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={upload.isPending} onClick={submit}>
            Import as draft
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed border-line px-4 py-5 hover:border-accent hover:bg-accent-soft/40">
          <FileUp className="size-6 text-accent-ink" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium text-ink">{file ? file.name : 'Choose a .geojson file'}</span>
            <span className="text-[12.5px] text-ink-3">
              WGS84 longitude/latitude · up to {MAX_LAYER_UPLOAD_MB} MB and {fmt.number(MAX_LAYER_FEATURES)} features
            </span>
          </span>
          <input
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !name) setName(f.name.replace(/\.(geo)?json$/i, '').replace(/[_-]+/g, ' '));
            }}
          />
        </label>
        {errors.file && <p className="text-[12.5px] text-danger-ink">{errors.file}</p>}
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem_5rem]">
          <Field label="Layer name" htmlFor="layer-name" required error={errors.name}>
            <Input id="layer-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Category" htmlFor="layer-cat">
            <CategorySelect id="layer-cat" value={category} onChange={setCategory} />
          </Field>
          <Field label="Colour" htmlFor="layer-color">
            <input id="layer-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-full cursor-pointer rounded-md border border-line bg-surface p-1" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name attribute" htmlFor="layer-prop" optional hint="The property holding feature names, e.g. NAME or ADM3_EN" error={errors.nameProperty}>
            <Input id="layer-prop" value={nameProperty} onChange={(e) => setNameProperty(e.target.value)} maxLength={60} />
          </Field>
          <Field label="Source / attribution" htmlFor="layer-src" optional error={errors.source}>
            <Input id="layer-src" value={source} onChange={(e) => setSource(e.target.value)} maxLength={300} placeholder="e.g. DENR-BMB, PHIVOLCS, NAMRIA" />
          </Field>
        </div>
        <Field label="Description" htmlFor="layer-desc" optional>
          <Textarea id="layer-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </Field>
        <Checkbox label="Shown by default" description="Turned on when the map opens" checked={showByDefault} onChange={(e) => setShowByDefault(e.target.checked)} />
      </div>
    </Modal>
  );
}

function EditLayerModal({ layer, onClose, onSaved }: { layer: LayerDTO; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState(layer.name);
  const [category, setCategory] = useState<LayerCategory>(layer.category);
  const [source, setSource] = useState(layer.source ?? '');
  const [description, setDescription] = useState(layer.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) => api.patch(`/api/layers/${layer.id}`, body),
    onSuccess: async () => {
      await onSaved();
      toast.success('Layer saved.');
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const submit = () => {
    const body = { name, category, source: source.trim() || null, description: description.trim() || null };
    const parsed = layerUpdateSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(body);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Edit the layer"
      description="To change the shapes, import the corrected file as a new layer and delete this one."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field label="Layer name" htmlFor="edit-layer-name" required error={errors.name}>
            <Input id="edit-layer-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Category" htmlFor="edit-layer-cat">
            <CategorySelect id="edit-layer-cat" value={category} onChange={setCategory} />
          </Field>
        </div>
        <Field label="Source / attribution" htmlFor="edit-layer-src" optional error={errors.source}>
          <Input id="edit-layer-src" value={source} onChange={(e) => setSource(e.target.value)} maxLength={300} />
        </Field>
        <Field label="Description" htmlFor="edit-layer-desc" optional error={errors.description}>
          <Textarea id="edit-layer-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </Field>
      </div>
    </Modal>
  );
}
