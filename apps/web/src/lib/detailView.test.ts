import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeDetail,
  connectDetailView,
  detailAt,
  detailIn,
  detailOpener,
  followDetail,
  openDetail,
  openedDetail,
  validateDetail,
} from './detailView';

const A = '0199f2aa-0000-7000-8000-000000000001';
const B = '0199f2aa-0000-7000-8000-000000000002';

describe('what an address opens', () => {
  it('is one thing at most, and only a real id', () => {
    expect(detailIn({ bag: A })).toEqual({ kind: 'bag', id: A });
    expect(detailIn({ brew: B, coffee: A })).toEqual({ kind: 'coffee', id: A });
    expect(detailIn({ bag: 'nonsense', brew: B })).toEqual({ kind: 'brew', id: B });
    expect(detailIn({ bag: 3, view: 'gear' })).toBeNull();
    expect(validateDetail({ bag: A, brew: B, other: 1 })).toEqual({ bag: A });
  });

  it('belongs to a main page: the brew page’s `bag` is what to brew', () => {
    expect(detailAt({ pathname: '/cellar', search: { bag: A } })).toEqual({ kind: 'bag', id: A });
    expect(detailAt({ pathname: '/brew', search: { bag: A } })).toBeNull();
  });
});

describe('opening and closing', () => {
  const navigation = { show: vi.fn(), back: vi.fn(), pushed: vi.fn(() => true) };
  beforeEach(() => {
    vi.clearAllMocks();
    followDetail(null);
    return connectDetailView(navigation);
  });

  it('adds one step to history, however many views follow each other', () => {
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    openDetail({ kind: 'bag', id: A });
    expect(navigation.show).toHaveBeenLastCalledWith({ kind: 'bag', id: A }, { push: true });
    openDetail({ kind: 'bag', id: A });
    expect(navigation.show).toHaveBeenCalledOnce();
    document.body.focus();
    openDetail({ kind: 'coffee', id: B });
    expect(navigation.show).toHaveBeenLastCalledWith({ kind: 'coffee', id: B }, { push: false });
    // What opened the first takes the focus back.
    expect(detailOpener()).toBe(button);
    button.remove();
  });

  it('goes back when opening it made the entry, once however often it is asked', () => {
    openDetail({ kind: 'bag', id: A });
    closeDetail();
    closeDetail();
    expect(navigation.back).toHaveBeenCalledOnce();
    expect(openedDetail.get()).toBeNull();
  });

  it('leaves a view opened by a link in place, rather than leaving the app', () => {
    navigation.pushed.mockReturnValueOnce(false);
    followDetail({ kind: 'bag', id: A });
    closeDetail();
    expect(navigation.back).not.toHaveBeenCalled();
    expect(navigation.show).toHaveBeenCalledExactlyOnceWith(null, { push: false });
  });
});
