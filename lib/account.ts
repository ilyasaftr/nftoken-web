/**
 * Full account extraction from Netflix's /youraccount page.
 *
 * Ported from sumitvoid/netflix-tools (step2_extract_info): the page embeds
 * `netflix.reactContext` models and a GraphQL payload with plan, billing,
 * extra-member and profile data. Everything here is best-effort: any parse
 * failure returns null instead of breaking token generation.
 *
 * Privacy: AccountInfo contains email, phone and payment last-4. It is
 * stored on pool entries for the admin view only. Public surfaces must use
 * toPublicAccountInfo(), which strips personal fields.
 */

import { extractCookieDict } from "./cookies";

export interface AccountProfile {
  name: string;
  isOwner: boolean;
  isKids: boolean;
  isLocked: boolean;
  maturity: string;
}

export interface AccountInfo {
  name?: string;
  email?: string;
  phone?: string;
  countryCode?: string;
  memberSince?: string;
  membershipStatus?: string;
  onHold?: boolean;
  planName?: string;
  quality?: string;
  maxStreams?: number;
  nextBillingDate?: string;
  paymentMethods?: { brand: string; last4: string }[];
  extraMembersUsed?: number;
  extraMembersMax?: number;
  extraSlots?: { name: string; email: string; state: string }[];
  profiles?: AccountProfile[];
  fetchedAt: number;
}

/** Personal fields stripped; safe for the public pool. */
export interface PublicAccountInfo {
  planName?: string;
  quality?: string;
  maxStreams?: number;
  membershipStatus?: string;
  onHold?: boolean;
  memberSince?: string;
  nextBillingDate?: string;
  extraMembersUsed?: number;
  extraMembersMax?: number;
  profileCount?: number;
}

export function toPublicAccountInfo(
  account?: AccountInfo | null,
): PublicAccountInfo | undefined {
  if (!account) return undefined;
  const pub: PublicAccountInfo = {
    planName: account.planName,
    quality: account.quality,
    maxStreams: account.maxStreams,
    membershipStatus: account.membershipStatus,
    onHold: account.onHold,
    memberSince: account.memberSince,
    nextBillingDate: account.nextBillingDate,
    extraMembersUsed: account.extraMembersUsed,
    extraMembersMax: account.extraMembersMax,
    profileCount: account.profiles?.length,
  };
  return Object.values(pub).some((v) => v !== undefined) ? pub : undefined;
}

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Rec)
    : {};
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function dig(obj: unknown, ...keys: string[]): unknown {
  let cur: unknown = obj;
  for (const key of keys) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Rec)[key];
  }
  return cur;
}

function dateOnly(value: unknown): string | undefined {
  const s = str(value);
  return s ? s.split("T")[0] : undefined;
}

function qualityForStreams(maxStreams?: number): string | undefined {
  if (maxStreams === 4) return "Ultra HD (4K) + HDR, Spatial Audio";
  if (maxStreams === 2) return "Full HD (1080p)";
  if (maxStreams === 1) return "Standard HD (720p)";
  return undefined;
}

/** Undo the escaping Netflix applies inside JSON.parse('...') literals. */
function unescapeJsString(raw: string): string {
  return raw
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, "\\");
}

function parseModels(html: string): Rec {
  const match = html.match(
    /netflix\.reactContext\s*=\s*([\s\S]*?);\s*(?:<\/script>|\n)/,
  );
  if (!match) return {};
  try {
    const cleaned = match[1].replace(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
    return rec(rec(JSON.parse(cleaned)).models);
  } catch {
    return {};
  }
}

function parseGraphql(html: string): Rec {
  const match = html.match(
    /netflix\.reactContext\.models\.graphql\s*=\s*JSON\.parse\('([\s\S]*?)'\);/,
  );
  if (!match) return {};
  for (const candidate of [match[1], unescapeJsString(match[1])]) {
    try {
      return rec(rec(JSON.parse(candidate)).data);
    } catch {
      // try next unescaping strategy
    }
  }
  return {};
}

/** Parse account details out of a /youraccount HTML page. Pure; testable. */
export function parseAccountInfo(html: string): AccountInfo | null {
  if (!html || !html.includes("netflix.reactContext")) return null;

  const models = parseModels(html);
  const gql = parseGraphql(html);
  const rootQuery = rec(gql.ROOT_QUERY);
  const growth = rec(
    Object.entries(rootQuery).find(
      ([key, value]) => key.includes("growthAccount") && value && typeof value === "object",
    )?.[1],
  );
  const userInfo = rec(dig(models, "userInfo", "data"));
  const accountInfo = rec(dig(models, "accountInfo", "data"));

  const plan = rec(dig(growth, "currentPlan", "plan"));
  const maxStreams = num(accountInfo.maxStreams);
  const holdMeta = rec(growth.growthHoldMetadata);
  const billing = rec(growth.nextBillingDate);

  const paymentMethods = Array.isArray(growth.growthPaymentMethods)
    ? growth.growthPaymentMethods.flatMap((pm) => {
        const item = rec(pm);
        const brand =
          str(dig(item, "paymentOptionLogo", "paymentOptionLogo")) ?? "Card";
        const last4 = str(item.displayText) ?? "";
        return [{ brand, last4 }];
      })
    : undefined;

  let extraMembersMax: number | undefined;
  if (Array.isArray(plan.availableFeatures)) {
    for (const feature of plan.availableFeatures) {
      const item = rec(feature);
      if (item.type === "EXTRA_MEMBER") {
        extraMembersMax = num(item.maxCount);
      }
    }
  }

  const extraSlots = Array.isArray(growth.extraMemberSlots)
    ? growth.extraMemberSlots.map((slot) => {
        const slotAcc = rec(rec(slot).extraMemberAccountInfo);
        const profiles = Array.isArray(slotAcc.profiles) ? slotAcc.profiles : [];
        return {
          name: str(rec(profiles[0]).profileName) ?? "Unknown",
          email: str(dig(slotAcc, "growthEmail", "email", "value")) ?? "",
          state: str(rec(slot).state) ?? "OCCUPIED",
        };
      })
    : undefined;

  const ownerGuid = str(growth.ownerGuid) ?? str(userInfo.guid);
  const profiles: AccountProfile[] = Object.entries(gql)
    .filter(([key, value]) => key.startsWith("Profile:") && value && typeof value === "object")
    .map(([, value]) => {
      const profile = rec(value);
      const labels = dig(profile, "maturityRating", "labels");
      return {
        name: str(profile.name) ?? "Unknown",
        isOwner: Boolean(ownerGuid && profile.guid === ownerGuid),
        isKids: profile.isKids === true,
        isLocked: profile.isProfileCreationLocked === true,
        maturity:
          (Array.isArray(labels) && str(labels[0])) || "Standard",
      };
    })
    .sort(
      (a, b) =>
        Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name),
    );

  const info: AccountInfo = {
    name: str(userInfo.name) ?? str(accountInfo.displayName),
    email:
      str(userInfo.emailAddress) ??
      str(accountInfo.emailAddress) ??
      str(accountInfo.profileEmailAddress),
    phone:
      str(
        dig(
          growth,
          "growthLocalizablePhoneNumber",
          "rawPhoneNumber",
          "phoneNumberDigits",
          "value",
        ),
      ) ?? str(accountInfo.phoneNumber),
    countryCode:
      str(dig(growth, "countryOfSignUp", "code")) ??
      str(userInfo.countryOfSignup) ??
      str(accountInfo.country),
    memberSince: dateOnly(growth.memberSince ?? userInfo.memberSince),
    membershipStatus:
      str(growth.membershipStatus) ?? str(userInfo.membershipStatus),
    onHold: holdMeta.isUserOnHold === true ? true : undefined,
    planName: str(plan.name),
    quality: qualityForStreams(maxStreams),
    maxStreams,
    nextBillingDate: dateOnly(billing.localDate ?? billing.date),
    paymentMethods: paymentMethods?.length ? paymentMethods : undefined,
    extraMembersUsed: extraSlots?.length,
    extraMembersMax,
    extraSlots: extraSlots?.length ? extraSlots : undefined,
    profiles: profiles.length ? profiles : undefined,
    fetchedAt: Date.now(),
  };

  const hasAnything = Object.entries(info).some(
    ([key, value]) => key !== "fetchedAt" && value !== undefined,
  );
  return hasAnything ? info : null;
}

/**
 * Live-fetch account details for a cookie. Best-effort: returns null on
 * dead sessions, network errors, or unparseable pages.
 */
export async function fetchAccountInfo(
  cookieRaw: string,
): Promise<AccountInfo | null> {
  try {
    const dict = extractCookieDict(cookieRaw);
    if (!dict.NetflixId && !dict.SecureNetflixId) return null;
    const cookieHeader = Object.entries(dict)
      .map(([key, value]) => `${key}=${value}`)
      .join("; ");

    const res = await fetch("https://www.netflix.com/youraccount", {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: cookieHeader,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok || res.url.toLowerCase().includes("/login")) return null;
    return parseAccountInfo(await res.text());
  } catch {
    return null;
  }
}
