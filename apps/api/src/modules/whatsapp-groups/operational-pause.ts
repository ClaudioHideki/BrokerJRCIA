import { z } from 'zod';

export function readPausedOrganizations(value: string | undefined): ReadonlySet<string> {
  return new Set(value?.trim() ? value.split(',').map(id => z.uuid().parse(id.trim()).toLowerCase()) : []);
}
