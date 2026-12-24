import { useEffect } from "react";
export function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? title + " · Mise" : "Mise · A kitchen notebook";
  }, [title]);
}
