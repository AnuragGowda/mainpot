import styles from "./public-paper.module.css";

const faqs = [
  {
    question: "What does an account save?",
    answer: "An account keeps your game history and helps you find friends. Guests can still host and join games.",
  },
  {
    question: "Who can change the ledger?",
    answer: "Players can enter their own buy-ins and final stacks. The host can correct entries or run the whole table from one phone.",
  },
  {
    question: "What if the totals don’t match?",
    answer: "Recheck the buy-ins and final stacks. The host can correct an entry or, if the table agrees, split the difference proportionally, among selected players, or in exact amounts. The adjustment stays in the game record.",
  },
];

export default function LandingFaq() {
  return (
    <section aria-labelledby="home-help" className={styles.homeSection}>
      <h2 id="home-help">Before you deal</h2>
      <div className={styles.questions}>
        {faqs.map((faq) => (
          <details key={faq.question}>
            <summary>{faq.question}</summary>
            <p>{faq.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
