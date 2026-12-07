"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";
export type PaletteName = "cobalt" | "burgundy" | "botanical";

interface ThemeContextValue {
  theme: ThemeMode;
  palette: PaletteName;
  toggleTheme: () => void;
  setPalette: (palette: PaletteName) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  palette: "cobalt",
  toggleTheme: () => undefined,
  setPalette: () => undefined,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [palette, setPaletteState] = useState<PaletteName>("cobalt");

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("edusphere_theme") as ThemeMode | null;
    const savedPalette = window.localStorage.getItem("edusphere_palette") as PaletteName | null;
    const initialTheme: ThemeMode = savedTheme === "dark" ? "dark" : "light";
    const initialPalette: PaletteName =
      savedPalette === "burgundy" || savedPalette === "botanical" ? savedPalette : "cobalt";

    setTheme(initialTheme);
    setPaletteState(initialPalette);
    document.documentElement.setAttribute("data-theme", initialTheme);
    document.documentElement.setAttribute("data-palette", initialPalette);
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === "light" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", next);
      window.localStorage.setItem("edusphere_theme", next);
      return next;
    });
  };

  const setPalette = (next: PaletteName) => {
    setPaletteState(next);
    document.documentElement.setAttribute("data-palette", next);
    window.localStorage.setItem("edusphere_palette", next);
  };

  return (
    <ThemeContext.Provider value={{ theme, palette, toggleTheme, setPalette }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
