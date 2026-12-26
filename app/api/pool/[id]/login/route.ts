import { NextResponse } from "next/server";
import { poolMintFreshToken, poolGetWorking } from "@/lib/pool";
import { deviceLoginUrl, isLoginDevice } from "@/lib/devices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET /api/pool/[id]/login?device=hp|pc|tv
 * Dynamically generates a fresh live Netflix session token for this account
 * and redirects the user into Netflix on the device they chose first
 * (HP, PC/Laptop, or TV). Without a device, redirects to the pool so the
 * user picks one instead of getting a generic one-tap link.
 * Never expires because a new token is minted on every click.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const device = new URL(request.url).searchParams.get("device");
  if (!isLoginDevice(device)) {
    const url = new URL("/", request.url);
    url.searchParams.set("error", "choose_device");
    return NextResponse.redirect(url, { status: 302 });
  }

  // 1. Try minting a fresh token for this specific account
  const fresh = await poolMintFreshToken(id);
  if (fresh && fresh.loginUrl) {
    const target = deviceLoginUrl(fresh.loginUrl, device);
    if (target) return NextResponse.redirect(target, { status: 302 });
  }

  // 2. If this account is dead, pick any other working account from the pool
  const working = await poolGetWorking();
  for (const alt of working) {
    if (alt.id === id) continue;
    const altFresh = await poolMintFreshToken(alt.id);
    if (altFresh && altFresh.loginUrl) {
      const target = deviceLoginUrl(altFresh.loginUrl, device);
      if (target) return NextResponse.redirect(target, { status: 302 });
    }
  }

  // 3. Fallback: return to pool with notice
  const url = new URL("/", request.url);
  url.searchParams.set("error", "account_expired");
  return NextResponse.redirect(url, { status: 302 });
}

/**
 * POST /api/pool/[id]/login?device=hp|pc|tv
 * Returns a JSON object with a freshly minted login URL for the chosen
 * device (used by the per-device "copy" buttons).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const device = new URL(request.url).searchParams.get("device");
  if (!isLoginDevice(device)) {
    return NextResponse.json(
      { error: "Choose a device first: hp, pc, or tv." },
      { status: 400 },
    );
  }
  const fresh = await poolMintFreshToken(id);
  if (fresh && fresh.loginUrl) {
    const target = deviceLoginUrl(fresh.loginUrl, device);
    if (target) {
      return NextResponse.json({ ...fresh, loginUrl: target, device });
    }
  }

  return NextResponse.json(
    { error: "Account session could not be refreshed. It may have expired." },
    { status: 410 },
  );
}
