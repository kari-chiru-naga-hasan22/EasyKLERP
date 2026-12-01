import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

const PRIVACY_KEY = "easyklerp_privacy_blur_v1";

interface PrivacyContextValue {
  privacyBlur: boolean;
  togglePrivacyBlur: () => void;
  setPrivacyBlur: (val: boolean) => void;
}

const PrivacyContext = createContext<PrivacyContextValue>({
  privacyBlur: false,
  togglePrivacyBlur: () => {},
  setPrivacyBlur: () => {},
});

export const PrivacyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [privacyBlur, setPrivacyBlurState] = useState<boolean>(() => {
    try {
      const s = sessionStorage.getItem(PRIVACY_KEY) ?? localStorage.getItem(PRIVACY_KEY);
      return s === "1";
    } catch {
      return false;
    }
  });

  const setPrivacyBlur = useCallback((val: boolean) => {
    setPrivacyBlurState(val);
    try {
      sessionStorage.setItem(PRIVACY_KEY, val ? "1" : "0");
      localStorage.setItem(PRIVACY_KEY, val ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  }, []);

  const togglePrivacyBlur = useCallback(() => {
    setPrivacyBlurState((prev) => {
      const next = !prev;
      try {
        sessionStorage.setItem(PRIVACY_KEY, next ? "1" : "0");
        localStorage.setItem(PRIVACY_KEY, next ? "1" : "0");
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "p") {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (
          tag === "input" ||
          tag === "textarea" ||
          tag === "select" ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        togglePrivacyBlur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePrivacyBlur]);

  return (
    <PrivacyContext.Provider value={{ privacyBlur, togglePrivacyBlur, setPrivacyBlur }}>
      {children}
    </PrivacyContext.Provider>
  );
};

export function usePrivacy(): PrivacyContextValue {
  return useContext(PrivacyContext);
}
