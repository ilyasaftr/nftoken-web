/**
 * Device-specific Netflix login links.
 *
 * One nftoken works on every device, but the landing path differs:
 * phone (HP) goes through /unsupported, PC/laptop through /login,
 * and TV through /tv8. Users pick their device first instead of
 * getting a single one-tap link.
 */

export type LoginDevice = "hp" | "pc" | "tv";

export interface DeviceLoginLink {
  device: LoginDevice;
  label: string;
  url: string;
}

const DEVICE_PATHS: Record<LoginDevice, { label: string; path: string }> = {
  hp: { label: "HP", path: "/unsupported" },
  pc: { label: "PC/Laptop", path: "/login" },
  tv: { label: "TV", path: "/tv8" },
};

export const LOGIN_DEVICES = Object.keys(DEVICE_PATHS) as LoginDevice[];

export function isLoginDevice(value: string | null): value is LoginDevice {
  return value === "hp" || value === "pc" || value === "tv";
}

/** Extract the raw nftoken from any login URL shape we mint or store. */
export function extractNftoken(loginUrl: string): string | null {
  try {
    const token = new URL(loginUrl).searchParams.get("nftoken");
    return token && token.trim() ? token : null;
  } catch {
    return null;
  }
}

export function deviceLoginUrl(
  loginUrl: string,
  device: LoginDevice,
): string | null {
  const token = extractNftoken(loginUrl);
  if (!token) return null;
  const { path } = DEVICE_PATHS[device];
  return `https://www.netflix.com${path}?nftoken=${encodeURIComponent(token)}`;
}

export function deviceLoginLinks(loginUrl: string): DeviceLoginLink[] {
  return LOGIN_DEVICES.flatMap((device) => {
    const url = deviceLoginUrl(loginUrl, device);
    return url ? [{ device, label: DEVICE_PATHS[device].label, url }] : [];
  });
}

/** Labeled block, ready to paste into a chat. */
export function formatDeviceLoginLinks(loginUrl: string): string {
  return deviceLoginLinks(loginUrl)
    .map((link) => `Link Login ${link.label}\n${link.url}`)
    .join("\n\n");
}
