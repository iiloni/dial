import { useState } from 'react';
import { openedDetail } from './detailView';

/**
 * The row an open view is about. When the view closes because its row has just been deleted, it
 * keeps the last one until it has slid away, rather than say on the way out that nothing is there.
 */
export function useOpenRow<T>(id: string, row: T | undefined): T | undefined {
  const [last, setLast] = useState(row);
  if (row !== undefined && row !== last) setLast(row);
  const closing = openedDetail.use()?.id !== id;
  return row ?? (closing ? last : undefined);
}
