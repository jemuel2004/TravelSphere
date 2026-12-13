import { Card } from '@/components/ui/Card';
import { Page, PageHeader } from '@/components/ui/Layout';

const sections: { title: string; body: React.ReactNode }[] = [
  {
    title: 'What we collect',
    body: (
      <ul>
        <li>
          <strong>Account details</strong> – your name, email address, optional organisation and an encrypted (hashed) password.
        </li>
        <li>
          <strong>What you add</strong> – saved places, trips and their notes, reviews and ratings, and suggestions with the
          locations you pin.
        </li>
        <li>
          <strong>Security information</strong> – the IP address and browser of signed-in sessions and an audit log of changes,
          used to protect accounts and the integrity of the data.
        </li>
      </ul>
    ),
  },
  {
    title: 'How we use it',
    body: (
      <ul>
        <li>To run TravelSphere: destination information, accessibility assessments, trip planning, statistics and reports.</li>
        <li>
          Reviews show your first name and the initial of your last name. Your email address is never shown publicly.
        </li>
        <li>
          Trips are private. If you share one by link, the link shows its stops, their notes and your first name – never the
          trip notes or your account details. Switching sharing off makes the link stop working.
        </li>
        <li>Suggestions are read by tourism officers and assessors, who may answer you in TravelSphere.</li>
      </ul>
    ),
  },
  {
    title: 'Your location and outside services',
    body: (
      <ul>
        <li>
          “Near me” asks your browser for your location only when you press it. The position is used to sort the list and is not
          stored with your account.
        </li>
        <li>
          Place search and weather forecasts are fetched by our server from OpenStreetMap Nominatim and Open-Meteo. They receive
          the search text or the destination’s coordinates – never who you are.
        </li>
        <li>Location data (EXIF/GPS) is removed from every uploaded photo.</li>
        <li>Passwords are stored as salted scrypt hashes; sessions use secure, HTTP-only cookies.</li>
      </ul>
    ),
  },
  {
    title: 'Your rights (Republic Act No. 10173)',
    body: (
      <ul>
        <li>
          <strong>Access & portability</strong> – download a copy of your profile, saved places, trips, reviews and suggestions
          under My account → Privacy &amp; data.
        </li>
        <li>
          <strong>Correction</strong> – update your profile and your reviews at any time.
        </li>
        <li>
          <strong>Erasure</strong> – delete your account under My account → Privacy &amp; data. Your trips and saved places are deleted;
          your reviews and suggestions stay without your name, and the audit log keeps a record of past changes without your
          name, email or IP address.
        </li>
        <li>For any other request or concern, contact the administrator of this TravelSphere installation.</li>
      </ul>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <Page>
      <PageHeader
        title="Privacy notice"
        description="How TravelSphere handles personal information, in line with the Data Privacy Act of 2012 (RA 10173)."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {sections.map((s) => (
          <Card key={s.title} title={s.title}>
            <div className="prose-ts text-[14.5px]">{s.body}</div>
          </Card>
        ))}
      </div>
    </Page>
  );
}
