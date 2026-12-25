"use client";

import { Fragment, useState } from "react";
import { copyText } from "@/lib/clipboard";
import styles from "./self-host.module.css";

export default function QuickStartCommands({ commands }: { commands: string }) {
  const [message, setMessage] = useState("");

  async function copyCommands() {
    try {
      await copyText(commands);
      setMessage("Commands copied.");
    } catch {
      setMessage("Select the commands to copy them.");
    }
  }

  return (
    <div className="mt-5">
      <pre tabIndex={0} role="region" aria-label="Local quick start commands" className={styles.commands}>
        <code>{commands.split("\n").map((line, index) => {
          const repositoryStart = line.startsWith("git clone ") ? line.lastIndexOf("/") + 1 : 0;
          return (
            <Fragment key={index}>
              {index > 0 ? "\n" : null}
              <span className={styles.command}>
                {repositoryStart > 0 ? (
                  <>
                    {line.slice(0, repositoryStart)}<wbr />
                    <span className={styles.repository}>{line.slice(repositoryStart)}</span>
                  </>
                ) : line}
              </span>
            </Fragment>
          );
        })}</code>
      </pre>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <button type="button" className={styles.copy} onClick={copyCommands}>Copy commands</button>
        <span role="status" className="text-sm text-gray-700">{message}</span>
      </div>
    </div>
  );
}
