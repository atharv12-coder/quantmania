import { useLayoutEffect, useState } from "react";

export type ColorTheme = "dark" | "light";

const THEME_STORAGE_KEY = "quantumlearn-color-theme";

export function useColorTheme() {
  const [theme, setTheme] = useState<ColorTheme>(() => {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  });

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((currentTheme) => (currentTheme === "dark" ? "light" : "dark"));
  };

  return { theme, toggleTheme };
}
