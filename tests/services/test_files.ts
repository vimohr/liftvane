import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareTextFile } from '@/services/files';

const share = vi.fn();
const click = vi.fn();
const link = { href: '', download: '', click, remove: vi.fn() };

function stubBrowser(userAgent: string) {
  vi.stubGlobal('navigator', { userAgent, share, canShare: () => true });
}

beforeEach(() => {
  share.mockReset();
  click.mockReset();
  vi.stubGlobal('document', { createElement: () => link, body: { append: vi.fn() } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('shareTextFile in the web app', () => {
  it('opens the share sheet with the file on iOS', async () => {
    stubBrowser('iPhone');
    await shareTextFile('backup.json', '{}');
    const { files } = share.mock.calls[0]![0] as { files: File[] };
    expect(files[0]).toMatchObject({ name: 'backup.json', type: 'application/json' });
    expect(await files[0]!.text()).toBe('{}');
    expect(click).not.toHaveBeenCalled();
  });

  it('treats closing the share sheet as a choice, not an error', async () => {
    stubBrowser('iPhone');
    share.mockRejectedValue(new DOMException('Share canceled', 'AbortError'));
    await expect(shareTextFile('backup.json', '{}')).resolves.toBeUndefined();
    share.mockRejectedValue(new DOMException('Not allowed', 'NotAllowedError'));
    await expect(shareTextFile('backup.json', '{}')).rejects.toThrow('Not allowed');
  });

  it('downloads the file in other browsers', async () => {
    stubBrowser('Android');
    await shareTextFile('backup.json', '{}');
    expect(share).not.toHaveBeenCalled();
    expect(link.download).toBe('backup.json');
    expect(click).toHaveBeenCalledOnce();
  });
});
