import { useEffect, useId, useRef, type ComponentProps } from "react";
import { usesFractions } from "./amounts";

export function AmountInput({
  text,
  set,
  unit = "",
  problem,
  ...rest
}: {
  text: string;
  set: (text: string) => void;
  unit?: string;
  problem: string;
} & Omit<ComponentProps<"input">, "value" | "onChange">) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current!.setCustomValidity(problem), [problem]);
  return (
    <>
      <input
        {...rest}
        ref={ref}
        required
        type="text"
        // Number pads on phones have no slash for fractions.
        inputMode={usesFractions(unit) ? "text" : "decimal"}
        autoComplete="off"
        value={text}
        aria-invalid={!!problem}
        aria-describedby={problem ? id : undefined}
        onChange={(e) => set(e.target.value)}
      />
      {problem && (
        <small id={id} className="field-error" role="alert">
          {problem}
        </small>
      )}
    </>
  );
}
