import { useQuery } from '@tanstack/react-query';
import type { ImportStatus } from '@shared/imports';
import type { ImportJobDTO } from '@shared/types';
import { api } from '@/services/api';

const ACTIVE: ImportStatus[] = ['analyzing', 'committing'];

/** One import, polled while the server works on it (and while its photos download). */
export function useImportJob(id: number | null) {
  return useQuery({
    queryKey: ['import-job', id],
    enabled: id != null,
    queryFn: async () => (await api.get<{ job: ImportJobDTO }>(`/api/imports/${id}`)).job,
    refetchInterval: (query) => {
      const job = query.state.data;
      if (!job) return false;
      if (ACTIVE.includes(job.status)) return 600;
      if (job.status === 'completed' && job.phase) return 1500;
      return false;
    },
  });
}
