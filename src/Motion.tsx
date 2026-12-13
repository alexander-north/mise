import {
  Children,
  isValidElement,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

// Keep keyed rows in place just long enough to collapse. A departing row
// must immediately leave keyboard navigation and form validation.
type Row = {
  key: string;
  child: ReactNode;
  leaving?: boolean;
  enter?: boolean;
};
function reconcile(children: ReactNode, previous?: Row[]) {
  const existing = new Set(previous?.map((row) => row.key));
  const rows: Row[] = Children.toArray(children).map((child, n) => {
    const key = String(isValidElement(child) ? child.key : n);
    return {
      key,
      child,
      enter: !!previous && !existing.has(key),
    };
  });
  const keys = new Set(rows.map((row) => row.key));
  previous?.forEach((row, n) => {
    if (!keys.has(row.key)) rows.splice(n, 0, { ...row, leaving: true });
  });
  return { children, rows };
}
export function Fold({ children }: { children: ReactNode }) {
  const [state, setState] = useState(() => reconcile(children));
  if (state.children !== children) setState(reconcile(children, state.rows));
  return state.rows.map((row) => (
    <Slot
      key={row.key}
      enter={row.enter}
      leaving={!!row.leaving}
      finish={() => {
        setState((current) => ({
          ...current,
          rows: current.rows.filter(
            (item) => item.key !== row.key || !item.leaving,
          ),
        }));
      }}
    >
      {row.child}
    </Slot>
  ));
}
function Slot({
  children,
  enter,
  leaving,
  finish,
}: {
  children: ReactNode;
  enter?: boolean;
  leaving: boolean;
  finish: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!leaving) return;
    let cancelled = false;
    const transitions = ref.current!.getAnimations();
    Promise.allSettled(transitions.map((t) => t.finished)).then(() => {
      if (!cancelled) finish();
    });
    return () => {
      cancelled = true;
    };
  }, [leaving]);
  return (
    <div className={enter ? "fold enter" : "fold"} ref={ref} inert={leaving}>
      <fieldset className="fold-inner" disabled={leaving}>
        {children}
      </fieldset>
    </div>
  );
}

// Intrinsic content changes (wrapping, conditional fields, etc.) don't
// interpolate between two auto heights. Measure the unrestrained child.
export function AutoHeight({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    const content = box.firstElementChild!;
    const observer = new ResizeObserver(([entry]) => {
      const height =
        entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
      box.style.setProperty("--content-height", height + "px");
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="auto-height">
      <div>{children}</div>
    </div>
  );
}
