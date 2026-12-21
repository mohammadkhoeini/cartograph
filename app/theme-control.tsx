"use client";

import { useSyncExternalStore } from "react";

type Theme = "system" | "light" | "dark";
const options: Theme[] = ["system", "light", "dark"];

export function ThemeControl() {
  const theme = useSyncExternalStore<Theme>(subscribe, getTheme, () => "system");

  function cycleTheme() {
    const next = options[(options.indexOf(theme) + 1) % options.length];
    if (next === "system") {
      localStorage.removeItem("cartograph-theme");
      document.documentElement.removeAttribute("data-theme");
    } else {
      localStorage.setItem("cartograph-theme", next);
      document.documentElement.dataset.theme = next;
    }
    window.dispatchEvent(new Event("cartograph-theme-change"));
  }

  return <button className="theme-control" type="button" onClick={cycleTheme} aria-label={`Theme: ${theme}. Click to change.`}>◐ {theme}</button>;
}

function getTheme(): Theme {
  const stored = localStorage.getItem("cartograph-theme");
  return stored === "light" || stored === "dark" ? stored : "system";
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener("cartograph-theme-change", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("cartograph-theme-change", onChange);
  };
}
