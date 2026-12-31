import type { Metadata } from "next";
import PageHeader from "@/components/PageHeader";
import styles from "@/components/public-paper.module.css";
import { SUPPORT_EMAIL } from "@/lib/product";

export const metadata: Metadata = {
  title: "Feedback",
  description: "Email Mainpot for help with a table, your account or a payment.",
};

export default function FeedbackPage() {
  const [mailbox, domain] = SUPPORT_EMAIL.split("@");

  return (
    <main tabIndex={-1} id="main-content" className="mx-auto w-full max-w-md px-5">
      <PageHeader title="Need a hand?" back="/" backLabel="Back" />
      <p className="mt-2 text-gray-600">Email us about a table, your account or a payment.</p>
      <a href={`mailto:${SUPPORT_EMAIL}`} className={`${styles.primary} mt-4`}>
        <span>{mailbox}@<wbr />{domain}</span>
      </a>
    </main>
  );
}
