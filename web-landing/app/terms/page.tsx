import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { CONTACT_EMAIL } from "@/lib/constants/site";

export const metadata: Metadata = { title: "Terms — Napsoroq" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms" updated="19 November 2026">
      <p>These terms cover your use of this website. Use of the Napsoroq application is governed by your subscription agreement.</p>
      <h2>Content</h2>
      <p>
        Figures, dashboards and charts shown on this website are illustrative sample data. They describe how the
        product presents information and are not results achieved by any customer.
      </p>
      <h2>Intellectual property</h2>
      <p>The Napsoroq name, wordmark, text, illustrations and software shown here belong to Napsoroq.</p>
      <h2>No warranty</h2>
      <p>
        We work to keep this website accurate, but it is provided as is. Product capabilities are confirmed in your
        agreement, not on this page.
      </p>
      <h2>Contact</h2>
      <p>
        Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}
