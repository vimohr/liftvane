import { describe, expect, it } from 'vitest';
import { countLabel, parseNumberInput, setNumberLabels } from '@/app/format';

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

describe('parseNumberInput', () => {
  it('accepts a decimal comma and reports empty and invalid text', () => {
    expect(parseNumberInput(' 82,5 ')).toBe(82.5);
    expect(parseNumberInput('')).toBeNull();
    expect(parseNumberInput('8x')).toBe('invalid');
    expect(parseNumberInput('-1')).toBe('invalid');
  });
});

describe('setNumberLabels', () => {
  it('counts working sets only', () => {
    const sets = [true, false, true, false].map((isWarmup) => ({ isWarmup }));
    expect(setNumberLabels(sets)).toEqual(['W', '1', 'W', '2']);
  });
});
