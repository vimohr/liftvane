import { describe, expect, it } from 'vitest';
import { AGENT_TOOLS, findTool, toolSchemas } from '@/agent/toolRegistry';

describe('tool registry', () => {
  it('exposes uniquely named tools with object parameter schemas', () => {
    const schemas = toolSchemas();
    expect(new Set(schemas.map((schema) => schema.name)).size).toBe(schemas.length);
    for (const schema of schemas) {
      expect(schema.name).toMatch(/^[a-z_]+$/);
      expect(schema.description.length).toBeGreaterThan(20);
      expect(schema.parameters.type).toBe('object');
      expect(JSON.stringify(schema.parameters)).not.toContain('$schema');
    }
  });

  it('marks write tools with a permission level', () => {
    expect(findTool('propose_program_change')?.permission).toBe('confirm');
    expect(findTool('propose_exercise_swap')?.permission).toBe('confirm');
    expect(findTool('add_coach_note')?.permission).toBe('auto');
    expect(AGENT_TOOLS.filter((tool) => tool.permission === 'read').length).toBeGreaterThanOrEqual(
      10,
    );
  });

  it('documents defaults and required arguments', () => {
    const history = toolSchemas().find((schema) => schema.name === 'get_exercise_history')!;
    expect(history.parameters.required).toEqual(['exercise']);
    expect(
      (history.parameters.properties as Record<string, { default?: unknown }>).sessions?.default,
    ).toBe(6);
  });
});
