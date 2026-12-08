/**
 * Theme preference handling shared by the inline head script and the client store.
 * The preference lives in localStorage so the root layout stays statically prerendered.
 */
export const THEME_STORAGE_KEY = "mo-theme";

export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/**
 * Runs synchronously in <head> before first paint, so the page never flashes the wrong theme.
 * Kept as plain ES5 so it works in every supported browser without transpiling.
 */
export const themeInitScript = `(function(){try{var p=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var d=p==="dark"||((p!=="light")&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"}catch(e){}})()`;
