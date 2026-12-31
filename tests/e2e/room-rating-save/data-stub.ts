declare global {
  interface Window {
    finishRating: (saved: boolean) => void;
    ratingSaves: Array<{ score: number; id: string }>;
  }
}

window.ratingSaves = [];

/** Holds each save open until the test settles it. */
export function submitGameFeedback(_gameId: string, score: number, id: string): Promise<void> {
  window.ratingSaves.push({ score, id });
  return new Promise((resolve, reject) => {
    window.finishRating = (saved) => (saved ? resolve() : reject(new Error("Synthetic failed write")));
  });
}

export async function submitFeedbackComment(): Promise<void> {}
