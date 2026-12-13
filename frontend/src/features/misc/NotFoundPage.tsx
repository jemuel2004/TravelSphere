import { MapPinOff } from 'lucide-react';
import { LinkButton } from '@/components/ui/Button';
import { Page } from '@/components/ui/Layout';
import { EmptyState } from '@/components/ui/States';
import { useTitle } from '@/hooks';

export default function NotFoundPage() {
  useTitle('Page not found');
  return (
    <Page>
      <EmptyState
        className="py-24"
        heading="h1"
        icon={<MapPinOff />}
        title="We couldn’t find that page"
        description="The link may be broken, or the page may have been moved."
        action={
          <>
            <LinkButton to="/" variant="primary">
              Go to overview
            </LinkButton>
            <LinkButton to="/map">Open the map</LinkButton>
          </>
        }
      />
    </Page>
  );
}
