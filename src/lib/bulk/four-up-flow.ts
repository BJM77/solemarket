/**
 * Pure helpers for the 4-Up / 6-Up Bulk page (no React, no browser APIs), so the flow can be unit tested:
 * step order, camera error wording, front/back slot pairing, package + price rules and the
 * payload handed to createCardDraft.
 */
import { mirrorGridSlots, type BulkGridLayout } from './grid-4up';
import type { BulkDefaults } from './process-card';

export type CaptureSide = 'front' | 'back';
export type PackageTier = 'bronze' | 'silver';

export const MAX_BATCH_PRICE = 100000;

export function slotCountFor(layout: BulkGridLayout): 4 | 6 {
  return layout === '6up' ? 6 : 4;
}

/** After a successful capture/upload: fronts lead to backs, backs finish capture. */
export function nextCaptureSide(done: CaptureSide): CaptureSide | null {
  return done === 'front' ? 'back' : null;
}

// ---------- Camera ----------

export interface CameraEnv {
  hasMediaDevices: boolean;
  isSecureContext: boolean;
}

/** Plain-words reason shown inline when the camera can't start. Upload stays available. */
export function describeCameraError(err: unknown, env: CameraEnv): string {
  if (!env.isSecureContext) {
    return 'The camera only works on a secure (https) page. Use Upload to pick photos instead.';
  }
  if (!env.hasMediaDevices) {
    return 'This browser or device has no camera access. Use Upload to pick photos instead.';
  }
  const name = String((err as { name?: string } | null)?.name || '');
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'Camera permission is blocked. Allow the camera for benched.au in your browser settings, then tap Retry Camera. You can also use Upload.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device. Use Upload to pick photos instead.';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'The camera is busy in another app or tab. Close it, then tap Retry Camera. You can also use Upload.';
    default:
      return 'Could not start the camera. Tap Retry Camera, or use Upload to pick photos instead.';
  }
}

/** Errors where asking again with looser constraints can't help. */
export function isCameraPermissionError(err: unknown): boolean {
  const name = String((err as { name?: string } | null)?.name || '');
  return ['NotAllowedError', 'SecurityError', 'PermissionDeniedError', 'NotFoundError', 'DevicesNotFoundError'].includes(name);
}

// ---------- Front / back pairing (never reorders photos) ----------

export interface SlotItem { slot: number }

/** Where each slot's back photo sits after mirroring the sheet left to right. */
export function mirroredSlotMap(layout: BulkGridLayout): number[] {
  const n = slotCountFor(layout);
  return mirrorGridSlots(Array.from({ length: n }, (_, i) => i), layout);
}

export interface PairedSlot<F extends SlotItem, B extends SlotItem> {
  slot: number;
  front: F;
  back: B | null;
}

/**
 * Pair each front with its back by slot number (not array position), so a slot that failed to
 * slice in one shot can never shift the others onto the wrong photo. `mirror` is for a sheet that was
 * flipped left-to-right. Front order is always the slot order.
 */
export function pairFrontsAndBacks<F extends SlotItem, B extends SlotItem>(
  fronts: readonly F[],
  backs: readonly B[] | null,
  layout: BulkGridLayout,
  mirror: boolean,
): PairedSlot<F, B>[] {
  const backBySlot = new Map<number, B>();
  (backs ?? []).forEach((b) => backBySlot.set(b.slot, b));
  const map = mirror ? mirroredSlotMap(layout) : null;
  return [...fronts]
    .sort((a, b) => a.slot - b.slot)
    .map((front) => ({
      slot: front.slot,
      front,
      back: backBySlot.get(map ? map[front.slot] : front.slot) ?? null,
    }));
}

// ---------- Package + price ----------

export const PACKAGE_DEFAULT_PRICE: Record<PackageTier, number> = { bronze: 5, silver: 10 };

/** Switching package moves the price only if it still sits on the other package's default. */
export function priceAfterPackageChange(next: PackageTier, currentPrice: string): string {
  const other: PackageTier = next === 'bronze' ? 'silver' : 'bronze';
  return currentPrice.trim() === String(PACKAGE_DEFAULT_PRICE[other]) ? String(PACKAGE_DEFAULT_PRICE[next]) : currentPrice;
}

export type PriceResult = { ok: true; price: number } | { ok: false; error: string };

export function parseBatchPrice(raw: string): PriceResult {
  const text = String(raw ?? '').trim().replace(/^\$/, '');
  if (!text) return { ok: false, error: 'Enter a price per card.' };
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: 'Enter a price above $0.' };
  if (n > MAX_BATCH_PRICE) return { ok: false, error: 'That price looks too high. Check it and try again.' };
  return { ok: true, price: Math.round(n * 100) / 100 };
}

/** What createCardDraft gets for every card in the batch. */
export function buildBatchDefaults(tier: PackageTier, price: number): BulkDefaults {
  return { price, multiCardTier: tier };
}

// ---------- Review & Live ----------

export interface GoLiveInput {
  hasFronts: boolean;
  includedCount: number;
  priceRaw: string;
  signedIn: boolean;
}

export type GoLiveCheck = { ok: true; price: number } | { ok: false; reason: 'no-photos' | 'none-included' | 'bad-price' | 'signed-out'; message: string };

/** Everything that must be true before drafts are saved and the review screen opens. */
export function checkReadyForReview(i: GoLiveInput): GoLiveCheck {
  if (!i.hasFronts) return { ok: false, reason: 'no-photos', message: 'Take or upload the fronts first.' };
  if (i.includedCount <= 0) return { ok: false, reason: 'none-included', message: 'Include at least one card.' };
  const p = parseBatchPrice(i.priceRaw);
  if (!p.ok) return { ok: false, reason: 'bad-price', message: p.error };
  if (!i.signedIn) return { ok: false, reason: 'signed-out', message: 'Sign in to save and publish these cards.' };
  return { ok: true, price: p.price };
}

export interface SlotSaveOutcome { slot: number; draftId?: string; error?: string }

export interface SaveSummary {
  savedIds: string[];
  failedSlots: number[];
  firstError: string | null;
  allSaved: boolean;
}

/** Roll per-slot save results into what the UI needs (ids in slot order, failures never silent). */
export function summarizeSaveOutcomes(outcomes: readonly SlotSaveOutcome[]): SaveSummary {
  const sorted = [...outcomes].sort((a, b) => a.slot - b.slot);
  const savedIds = sorted.filter((o) => o.draftId).map((o) => o.draftId as string);
  const failed = sorted.filter((o) => !o.draftId);
  return {
    savedIds,
    failedSlots: failed.map((o) => o.slot),
    firstError: failed.find((o) => o.error)?.error ?? (failed.length ? 'Save failed.' : null),
    allSaved: failed.length === 0 && sorted.length > 0,
  };
}

/** Slots that still need saving: included, and not already saved by an earlier try. */
export function slotsToSave(slots: readonly number[], enabled: readonly boolean[], alreadySaved: Readonly<Record<number, string>>): number[] {
  return slots.filter((s) => enabled[s] && !alreadySaved[s]);
}
