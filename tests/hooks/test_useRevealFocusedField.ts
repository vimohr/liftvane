import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealFocusedField } from '@/hooks/useRevealFocusedField';

class FakeElement {
  scrollIntoView = vi.fn();
  constructor(
    private readonly rect: { top: number; bottom: number },
    private readonly area: { top: number; bottom: number } | null,
  ) {}
  getBoundingClientRect() {
    return this.rect;
  }
  closest() {
    return this.area && { getBoundingClientRect: () => this.area };
  }
}
class FakeInput extends FakeElement {}
class FakeTextArea extends FakeElement {}

function focus(element: FakeElement) {
  vi.stubGlobal('document', { activeElement: element });
}

beforeEach(() => {
  vi.stubGlobal('HTMLInputElement', FakeInput);
  vi.stubGlobal('HTMLTextAreaElement', FakeTextArea);
  // The keyboard has shrunk the web view to 572 px; the page content ends above a footer at 497 px.
  vi.stubGlobal('window', { innerHeight: 572, visualViewport: { height: 572 } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('revealFocusedField', () => {
  it('leaves a visible field alone', () => {
    const field = new FakeInput({ top: 300, bottom: 336 }, { top: 100, bottom: 497 });
    focus(field);
    revealFocusedField();
    expect(field.scrollIntoView).not.toHaveBeenCalled();
  });

  it('scrolls a field hidden behind the footer or the keyboard to the middle', () => {
    const behindFooter = new FakeInput({ top: 543, bottom: 579 }, { top: 100, bottom: 497 });
    focus(behindFooter);
    revealFocusedField();
    expect(behindFooter.scrollIntoView).toHaveBeenCalledWith({
      block: 'center',
      behavior: 'smooth',
    });

    const behindKeyboard = new FakeTextArea({ top: 761, bottom: 797 }, null);
    focus(behindKeyboard);
    revealFocusedField();
    expect(behindKeyboard.scrollIntoView).toHaveBeenCalledOnce();
  });

  it('ignores focus on anything but a text field', () => {
    const button = new FakeElement({ top: 761, bottom: 797 }, null);
    focus(button);
    revealFocusedField();
    expect(button.scrollIntoView).not.toHaveBeenCalled();
  });
});
