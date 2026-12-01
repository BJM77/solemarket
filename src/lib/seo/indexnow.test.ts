import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INDEXNOW_BATCH_SIZE,
  INDEXNOW_ENDPOINT,
  INDEXNOW_HOST,
  INDEXNOW_KEY,
  INDEXNOW_KEY_PATH,
  listingIndexNowUrl,
  notifyIndexNow,
  resetIndexNowQueueForTests,
  scheduleIndexNow,
  scheduleListingIndexNow,
  setIndexNowEnabledForTests,
  shouldNotifyIndexNow,
  uniqueIndexNowUrls,
  wtbIndexNowUrl,
  flushIndexNowQueue,
  indexNowKeyLocation,
} from './indexnow';

describe('IndexNow', () => {
  afterEach(() => {
    setIndexNowEnabledForTests(undefined);
    resetIndexNowQueueForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('uses a public hex key that matches the key file name', () => {
    expect(INDEXNOW_KEY).toMatch(/^[a-f0-9]{8,128}$/i);
    expect(INDEXNOW_KEY_PATH).toBe(`/${INDEXNOW_KEY}.txt`);
    expect(indexNowKeyLocation()).toBe(`https://${INDEXNOW_HOST}/${INDEXNOW_KEY}.txt`);
  });

  it('is off in tests, development, e2e and emulator environments', () => {
    expect(process.env.NODE_ENV).not.toBe('production');
    expect(shouldNotifyIndexNow()).toBe(false);
    setIndexNowEnabledForTests(true);
    expect(shouldNotifyIndexNow()).toBe(true);
    setIndexNowEnabledForTests(false);
    expect(shouldNotifyIndexNow()).toBe(false);
  });

  it('builds listing and WTB URLs on benched.au', () => {
    expect(listingIndexNowUrl({
      id: 'abc123',
      title: 'Chet Holmgren',
      category: 'Collector Cards',
    })).toBe('https://benched.au/cards/chet-holmgren/abc123');
    expect(wtbIndexNowUrl('wtb1')).toBe('https://benched.au/wtb/wtb1');
    expect(listingIndexNowUrl(null)).toBeNull();
    expect(wtbIndexNowUrl('')).toBeNull();
  });

  it('keeps only unique https://benched.au URLs', () => {
    expect(uniqueIndexNowUrls([
      'https://benched.au/cards/a/1',
      '/cards/a/1',
      'https://www.benched.au/cards/b/2',
      'https://evil.example/cards/a/1',
      '',
    ])).toEqual([
      'https://benched.au/cards/a/1',
      'https://benched.au/cards/b/2',
    ]);
  });

  it('POSTs a batch to IndexNow and reports the HTTP status', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);

    const urls = Array.from({ length: 3 }, (_, i) => `https://benched.au/cards/item/${i}`);
    const result = await notifyIndexNow(urls);

    expect(result).toEqual({ ok: true, status: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetchMock.mock.calls[0];
    expect(endpoint).toBe(INDEXNOW_ENDPOINT);
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body);
    expect(body.host).toBe(INDEXNOW_HOST);
    expect(body.key).toBe(INDEXNOW_KEY);
    expect(body.keyLocation).toBe(indexNowKeyLocation());
    expect(body.urlList).toHaveLength(3);
  });

  it('caps a single request at 100 URLs and does not throw on network errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    const urls = Array.from({ length: INDEXNOW_BATCH_SIZE + 5 }, (_, i) => `https://benched.au/cards/x/${i}`);
    await notifyIndexNow(urls);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).urlList).toHaveLength(100);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(notifyIndexNow(['https://benched.au/cards/x/1'])).resolves.toEqual({ ok: false, status: 0 });
  });

  it('does not ping when scheduling is disabled, and is fire-and-forget when enabled', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal('fetch', fetchMock);

    setIndexNowEnabledForTests(false);
    scheduleIndexNow(['https://benched.au/cards/a/1']);
    await flushIndexNowQueue();
    expect(fetchMock).not.toHaveBeenCalled();

    setIndexNowEnabledForTests(true);
    scheduleListingIndexNow({ id: 'abc123', title: 'Chet Holmgren', category: 'Collector Cards' });
    // The caller must not have awaited the network request.
    expect(fetchMock).not.toHaveBeenCalled();
    await flushIndexNowQueue();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).urlList).toEqual([
      'https://benched.au/cards/chet-holmgren/abc123',
    ]);
  });
});
