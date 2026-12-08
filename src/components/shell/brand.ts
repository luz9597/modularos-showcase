import type { CSSProperties } from "react";

const HEX = /^#([0-9a-f]{6})$/i;

function channel(value: number) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

const LIGHT_TEXT = "#ffffff";
const DARK_TEXT = "#111418";

/** Picks the text colour with the higher WCAG contrast against a brand colour. */
export function readableTextOn(hex: string): string {
  const l = luminance(hex);
  const onLight = 1.05 / (l + 0.05);
  const onDark = (l + 0.05) / (luminance(DARK_TEXT) + 0.05);
  return onLight >= onDark ? LIGHT_TEXT : DARK_TEXT;
}

/**
 * CSS variables for a tenant brand colour. An invalid value leaves the neutral
 * default from globals.css in place rather than guessing.
 */
export function tenantBrandStyle(brandColor: string): CSSProperties {
  if (!HEX.test(brandColor)) return {};
  return {
    "--tenant": brandColor,
    "--tenant-foreground": readableTextOn(brandColor),
  } as CSSProperties;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? words[0][0] + words[1][0]
      : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}
