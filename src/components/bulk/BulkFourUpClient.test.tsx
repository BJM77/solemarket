import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const createCardDraft = vi.fn();
const splitFourUpPhoto = vi.fn();
let mockUser: { uid: string } | null = { uid: 'u1' };

vi.mock('@/firebase', () => ({ useUser: () => ({ user: mockUser, isUserLoading: false }) }));
vi.mock('@/lib/bulk/process-card', () => ({ createCardDraft: (...a: unknown[]) => createCardDraft(...a) }));
vi.mock('@/app/actions/marketplace/tier-actions', () => ({
  getTierSettings: async () => ({ cards: { bronze: { quantity: 3, price: 10 }, silver: { quantity: 3, price: 20 } } }),
}));
vi.mock('@/lib/autocard/mat-calibration', () => ({ loadCalibratedMat: () => null }));
vi.mock('@/lib/bulk/grid-4up', async (orig) => {
  const actual = await orig<typeof import('@/lib/bulk/grid-4up')>();
  return { ...actual, splitFourUpPhoto: (...a: unknown[]) => splitFourUpPhoto(...a), createAutocardQuadrantDetector: () => ({ findQuad: async () => null }) };
});
vi.mock('./DraftReviewGrid', () => ({
  default: (p: { ids?: string[]; exclusive?: boolean; goLive?: boolean }) => (
    <div data-testid="review-grid" data-exclusive={String(!!p.exclusive)} data-golive={String(!!p.goLive)}>{(p.ids ?? []).join(',')}</div>
  ),
}));

import BulkFourUpClient from './BulkFourUpClient';

function makeStream() {
  const track = { stop: vi.fn() };
  return { stream: { getTracks: () => [track] } as unknown as MediaStream, track };
}

function slices(prefix: string, n: number) {
  return Array.from({ length: n }, (_, i) => ({
    slot: i, label: 'Card ' + (i + 1), blob: new Blob([prefix + i]), previewUrl: 'blob:' + prefix + i,
    confidence: 1, source: 'fallback', needsReview: false, outWidth: 10, outHeight: 14,
  }));
}

let getUserMedia: ReturnType<typeof vi.fn>;
let revoke: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockUser = { uid: 'u1' };
  createCardDraft.mockReset();
  splitFourUpPhoto.mockReset();
  getUserMedia = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1920 });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 1080 });
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() }) as never;
  HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue('data:image/jpeg;base64,AAAA');
  revoke = vi.fn();
  URL.revokeObjectURL = revoke as never;
  URL.createObjectURL = vi.fn().mockReturnValue('blob:upload') as never;
});

afterEach(() => cleanup());

async function ready() {
  const video = await screen.findByTestId('bulk-camera-video');
  await act(async () => { fireEvent.loadedMetadata(video); });
}

describe('BulkFourUpClient camera', () => {
  it('opens the rear camera by itself and offers a small Upload button', async () => {
    const { stream } = makeStream();
    getUserMedia.mockResolvedValue(stream);
    render(<BulkFourUpClient />);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    expect(getUserMedia.mock.calls[0][0].video.facingMode).toEqual({ ideal: 'environment' });
    expect(getUserMedia.mock.calls[0][0].audio).toBe(false);
    const video = await screen.findByTestId('bulk-camera-video');
    expect(video).toHaveAttribute('playsinline');
    expect((video as HTMLVideoElement).muted).toBe(true);
    expect(screen.getByTestId('bulk-upload-btn')).toBeInTheDocument();
  });

  it('shows a plain message with Retry Camera when permission is denied, and Upload still works', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    render(<BulkFourUpClient />);
    expect(await screen.findByTestId('bulk-camera-error')).toHaveTextContent(/permission/i);
    expect(screen.getByTestId('bulk-upload-btn')).toBeEnabled();

    const { stream } = makeStream();
    getUserMedia.mockResolvedValueOnce(stream);
    fireEvent.click(screen.getByRole('button', { name: /Retry Camera/i }));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('bulk-camera-error')).toBeNull());
  });

  it('explains a missing camera API without crashing', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    render(<BulkFourUpClient />);
    expect(await screen.findByTestId('bulk-camera-error')).toHaveTextContent(/Upload/);
  });

  it('stops the camera tracks when the page is left', async () => {
    const { stream, track } = makeStream();
    getUserMedia.mockResolvedValue(stream);
    const { unmount } = render(<BulkFourUpClient />);
    await screen.findByTestId('bulk-camera-video');
    await waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    unmount();
    expect(track.stop).toHaveBeenCalled();
  });

  it('stops a camera that only starts after the page was already left', async () => {
    const { stream, track } = makeStream();
    let resolve!: (s: MediaStream) => void;
    getUserMedia.mockReturnValue(new Promise<MediaStream>((r) => { resolve = r; }));
    const { unmount } = render(<BulkFourUpClient />);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    unmount();
    await act(async () => { resolve(stream); });
    expect(track.stop).toHaveBeenCalled();
  });
});

describe('BulkFourUpClient capture to Review & Live', () => {
  async function captureBothSides() {
    const { stream } = makeStream();
    getUserMedia.mockResolvedValue(stream);
    splitFourUpPhoto.mockResolvedValueOnce(slices('front', 6)).mockResolvedValueOnce(slices('back', 6));
    render(<BulkFourUpClient />);
    await ready();
    await act(async () => { fireEvent.click(screen.getByTestId('bulk-capture-btn')); });
    // Fronts lead straight on to the backs: the camera restarts by itself.
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    await ready();
    expect(screen.getByRole('button', { name: /Skip backs/i })).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByTestId('bulk-capture-btn')); });
    await waitFor(() => expect(screen.queryByTestId('bulk-camera-panel')).toBeNull());
  }

  it('keeps the front previews alive after the backs are captured (they used to be revoked)', async () => {
    await captureBothSides();
    const revoked = revoke.mock.calls.map((c) => c[0]);
    expect(revoked.filter((u) => String(u).startsWith('blob:front'))).toEqual([]);
    expect(screen.getAllByAltText(/^Front /)).toHaveLength(6);
    expect(screen.getAllByAltText(/^Back /)).toHaveLength(6);
  });

  it('saves every included card with the package and price, in slot order, then opens the Go Live review', async () => {
    await captureBothSides();
    createCardDraft.mockImplementation(async (_uid: string, front: Blob) => {
      const text = await front.text();
      return { draftId: 'd-' + text.replace('front', ''), identified: true, title: 't' };
    });
    fireEvent.click(screen.getByRole('button', { name: /Silver Pack/i }));
    expect((screen.getByLabelText(/Price per Card/i) as HTMLInputElement).value).toBe('10');
    fireEvent.change(screen.getByLabelText(/Price per Card/i), { target: { value: '12.5' } });
    fireEvent.click(screen.getByTestId('bulk-review-live-btn'));
    const grid = await screen.findByTestId('review-grid');
    expect(grid).toHaveTextContent('d-0,d-1,d-2,d-3,d-4,d-5');
    expect(grid.dataset.exclusive).toBe('true');
    expect(grid.dataset.golive).toBe('true');
    expect(createCardDraft).toHaveBeenCalledTimes(6);
    for (const call of createCardDraft.mock.calls) {
      expect(call[0]).toBe('u1');
      expect(call[3]).toEqual({ price: 12.5, multiCardTier: 'silver' });
      expect(call[2]).toBeInstanceOf(Blob); // back photo paired
    }
  });

  it('never saves a skipped card', async () => {
    await captureBothSides();
    createCardDraft.mockResolvedValue({ draftId: 'x', identified: true, title: 't' });
    fireEvent.click(screen.getAllByRole('button', { name: /Include/ })[0]);
    expect(screen.getByTestId('bulk-review-live-btn')).toHaveTextContent('(5)');
    fireEvent.click(screen.getByTestId('bulk-review-live-btn'));
    await screen.findByTestId('review-grid');
    expect(createCardDraft).toHaveBeenCalledTimes(5);
  });

  it('shows the real error when saving fails and retries only the failed card', async () => {
    await captureBothSides();
    let failOnce = true;
    createCardDraft.mockImplementation(async (_u: string, front: Blob) => {
      const text = await front.text();
      if (text === 'front2' && failOnce) { failOnce = false; throw new Error('Unauthorized: bad token'); }
      return { draftId: 'd-' + text, identified: true, title: 't' };
    });
    fireEvent.click(screen.getByTestId('bulk-review-live-btn'));
    const err = await screen.findByTestId('bulk-save-error');
    expect(err).toHaveTextContent(/1 of 6 could not be saved/);
    expect(err).toHaveTextContent(/Unauthorized: bad token/);
    expect(screen.queryByTestId('review-grid')).toBeNull();

    createCardDraft.mockClear();
    fireEvent.click(screen.getByTestId('bulk-review-live-btn'));
    await screen.findByTestId('review-grid');
    expect(createCardDraft).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('review-grid')).toHaveTextContent('d-front0,d-front1,d-front2,d-front3,d-front4,d-front5');
  });

  it('does not save with a bad price', async () => {
    await captureBothSides();
    fireEvent.change(screen.getByLabelText(/Price per Card/i), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('bulk-review-live-btn'));
    await waitFor(() => expect(createCardDraft).not.toHaveBeenCalled());
    expect(screen.queryByTestId('review-grid')).toBeNull();
  });
});

describe('BulkFourUpClient upload', () => {
  it('slices an uploaded photo and moves on to the backs', async () => {
    const { stream } = makeStream();
    getUserMedia.mockResolvedValue(stream);
    splitFourUpPhoto.mockResolvedValueOnce(slices('front', 6));
    const { container } = render(<BulkFourUpClient />);
    await ready();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['x'], 'cards.jpg', { type: 'image/jpeg' });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
    await waitFor(() => expect(splitFourUpPhoto).toHaveBeenCalledTimes(1));
    expect(splitFourUpPhoto.mock.calls[0][0]).toBe('blob:upload');
    await waitFor(() => expect(screen.getAllByAltText(/^Front /)).toHaveLength(6));
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
  });
});
