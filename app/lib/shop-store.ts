import path from "node:path";
import { readJsonSafe, writeJsonAtomic } from "./json-store";

export interface ShopListing {
  id: string;
  title: string;
  description: string;
  priceCents: number;
  currency: "USD";
  category: string;
  badge: string;
  imageUrl: string;
  inStock: boolean;
  stockQty: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

const getShopFile = () => path.join(process.env.DATA_DIR || "./data", "shop.json");

const SEED_TIME = "2027-01-01T00:00:00.000Z";

export const DEFAULT_SHOP_LISTINGS: ShopListing[] = [
  {
    id: "item-tee-01",
    title: "barron47 Heavyweight Tee",
    description: "280gsm boxy cotton tee with maroon chest mark.",
    priceCents: 3200,
    currency: "USD",
    category: "Apparel",
    badge: "NEW",
    imageUrl: "",
    inStock: true,
    stockQty: 25,
    active: true,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "item-hat-01",
    title: "barron47 Dad Hat",
    description: "Low-profile brushed twill cap, embroidered wordmark.",
    priceCents: 2400,
    currency: "USD",
    category: "Accessories",
    badge: "",
    imageUrl: "",
    inStock: true,
    stockQty: 12,
    active: true,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "item-stickers-01",
    title: "TypeSite Sticker Pack",
    description: "Die-cut matte vinyl pack (5 stickers, weatherproof).",
    priceCents: 800,
    currency: "USD",
    category: "Stickers",
    badge: "DROP",
    imageUrl: "",
    inStock: true,
    stockQty: 50,
    active: true,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: "item-pin-01",
    title: "HIGHCARD Enamel Pin",
    description: "Soft enamel lapel pin with rubber clutch back.",
    priceCents: 1400,
    currency: "USD",
    category: "Accessories",
    badge: "LIMITED",
    imageUrl: "",
    inStock: false,
    stockQty: 0,
    active: true,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
];

function sanitizeImageUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return "";
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function sanitizeListing(raw: unknown, index: number): ShopListing | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const title = typeof item.title === "string" ? item.title.trim().slice(0, 120) : "";
  if (!title) return null;
  const now = new Date().toISOString();
  const id =
    typeof item.id === "string" && item.id.trim()
      ? item.id.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64)
      : `item-${Date.now().toString(36)}-${index}`;
  const rawPrice = typeof item.priceCents === "number" ? item.priceCents : Number(item.priceCents);
  const priceCents = Number.isFinite(rawPrice) ? Math.max(0, Math.min(99_999_900, Math.round(rawPrice))) : 0;
  const rawQty = item.stockQty;
  const parsedQty =
    rawQty === null || rawQty === undefined || rawQty === ""
      ? null
      : Number.isFinite(Number(rawQty))
        ? Math.max(0, Math.min(999_999, Math.round(Number(rawQty))))
        : null;

  return {
    id: id || `item-${Date.now().toString(36)}-${index}`,
    title,
    description: typeof item.description === "string" ? item.description.trim().slice(0, 600) : "",
    priceCents,
    currency: "USD",
    category: typeof item.category === "string" && item.category.trim() ? item.category.trim().slice(0, 48) : "General",
    badge: typeof item.badge === "string" ? item.badge.trim().toUpperCase().slice(0, 16) : "",
    imageUrl: sanitizeImageUrl(item.imageUrl),
    inStock: typeof item.inStock === "boolean" ? item.inStock : parsedQty === null ? true : parsedQty > 0,
    stockQty: parsedQty,
    active: typeof item.active === "boolean" ? item.active : true,
    createdAt: typeof item.createdAt === "string" && item.createdAt ? item.createdAt : now,
    updatedAt: now,
  };
}

export function loadShopListings(): ShopListing[] {
  const filePath = getShopFile();
  const res = readJsonSafe<ShopListing[]>(filePath);
  if (res.status === "missing") {
    return DEFAULT_SHOP_LISTINGS.map((item) => ({ ...item }));
  }
  if (res.status !== "ok" || !Array.isArray(res.value)) {
    return DEFAULT_SHOP_LISTINGS.map((item) => ({ ...item }));
  }
  return res.value
    .map((item, idx) => sanitizeListing(item, idx))
    .filter((item): item is ShopListing => Boolean(item));
}

export function getPublicShopListings(): ShopListing[] {
  return loadShopListings().filter((item) => item.active);
}

export function saveShopListings(input: unknown): ShopListing[] {
  const list = Array.isArray(input) ? input : [];
  const next = list
    .slice(0, 200)
    .map((item, idx) => sanitizeListing(item, idx))
    .filter((item): item is ShopListing => Boolean(item));
  writeJsonAtomic(getShopFile(), next, 2);
  return next;
}

export function formatShopPrice(priceCents: number): string {
  const cents = Number.isFinite(priceCents) ? priceCents : 0;
  return `$${(cents / 100).toFixed(2)}`;
}
