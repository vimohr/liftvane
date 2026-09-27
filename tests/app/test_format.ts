import { describe, expect, it } from 'vitest';
import { countLabel } from '@/app/format';

describe('countLabel', () => {
  it('uses the singular only for exactly one', () => {
    expect(countLabel(1, 'set')).toBe('1 set');
    expect(countLabel(0, 'set')).toBe('0 sets');
    expect(countLabel(3, 'set')).toBe('3 sets');
    expect(countLabel(1.5, 'set')).toBe('1.5 sets');
  });

  it('accepts an irregular plural', () => {
    expect(countLabel(2, 'entry', 'entries')).toBe('2 entries');
  });
});
