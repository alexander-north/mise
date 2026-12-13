import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
export function JumpBar({
  step,
  total,
  active,
  completed,
  change,
}: {
  step: number;
  total: number;
  active: number;
  completed: number[];
  change: (n: number) => void;
}) {
  const viewed = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    viewed.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [step]);
  return (
    <div className="jump" role="group" aria-label="Jump to step">
      {Array.from({ length: total }, (_, n) => {
        const done = completed.includes(n);
        const state = done ? "complete" : n === active ? "active" : "pending";
        return (
          <button
            key={n}
            aria-label={"Go to step " + (n + 1)}
            ref={step === n ? viewed : null}
            aria-description={state + (step === n ? ", viewing" : "")}
            className={state}
            aria-current={n === active ? "step" : undefined}
            aria-pressed={n === step}
            onClick={() => change(n)}
          >
            {done && <Check size={12} />}
            {n + 1}
          </button>
        );
      })}
    </div>
  );
}
