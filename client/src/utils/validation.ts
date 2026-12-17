// Pure schema shared with socket validation; it has no server runtime imports.
import { elementSchema } from '../../../server/src/socket/operationSchema';
import type { BoardElement } from '../types';
export function validateElements(value: unknown): BoardElement[] {
  if (!Array.isArray(value) || value.length > 10000)
    throw new Error('В файле должно быть не более 10 000 объектов');
  const ids = new Set<string>();
  return value.map((item) => {
    const result = elementSchema.safeParse(item);
    if (!result.success || ids.has(result.data.id))
      throw new Error('Некорректный объект или повторяющийся идентификатор');
    ids.add(result.data.id);
    return { ...result.data, zIndex: result.data.zIndex ?? 5 };
  });
}
