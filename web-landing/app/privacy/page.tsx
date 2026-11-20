import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { CONTACT_EMAIL } from "@/lib/constants/site";

export const metadata: Metadata = { title: "Privacy — Napsoroq" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="19 November 2026">
      <p>
        This notice covers this website. Data you keep in the Napsoroq application is governed by your agreement with
        us.
      </p>
      <h2>What we collect</h2>
      <p>
        When you request a demo we receive the details you type into the form: your name, work email, company, role,
        what you manufacture and any message. If the online form is not available, the same details are sent from your
        own email client instead.
      </p>
      <h2>How we use it</h2>
      <p>Only to reply to you and arrange a demonstration. We do not sell it or use it for unrelated marketing.</p>
      <h2>Cookies and tracking</h2>
      <p>
        This website sets no advertising or analytics cookies. Your browser may store small preferences locally to make
        the page work; they never leave your device.
      </p>
      <h2>Your choices</h2>
      <p>
        To see, correct or delete what you sent us, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}
