import { ClipboardCheck, Compass, Landmark, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { Role } from '@shared/constants';
import type { Tone } from '@/components/ui/Badge';

/**
 * How each role is shown everywhere – sidebar tag, profile card, account menu, settings: a short name for tight
 * spots, its own colour and an icon, so an assessor or a tourism officer never looks like an administrator.
 */
export const ROLE_DISPLAY: Record<Role, { short: string; tone: Tone; icon: LucideIcon }> = {
  admin: { short: 'Admin', tone: 'warning', icon: ShieldCheck },
  officer: { short: 'Officer', tone: 'info', icon: Landmark },
  assessor: { short: 'Assessor', tone: 'accent', icon: ClipboardCheck },
  traveler: { short: 'Traveler', tone: 'neutral', icon: Compass },
};
