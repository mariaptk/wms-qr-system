// @vitest-environment happy-dom
import { createElement, useEffect } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useDebounced } from './hooks.js';

function Probe({ text, onSearch }) {
  const search = useDebounced(text, 300);
  useEffect(() => {
    onSearch(search);
  }, [search, onSearch]);
  return null;
}

describe('поиск отгрузок', () => {
  let root;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="root"></div>';
    root = createRoot(document.getElementById('root'));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  test('три символа подряд не дают три запроса, уходит последняя строка после паузы', async () => {
    const calls = [];
    const onSearch = (value) => calls.push(value);

    await act(async () => {
      root.render(createElement(Probe, { text: '', onSearch }));
    });

    for (const text of ['O', 'OR', 'ORD']) {
      await act(async () => {
        root.render(createElement(Probe, { text, onSearch }));
        await vi.advanceTimersByTimeAsync(80);
      });
    }

    expect(calls).toEqual(['']);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(calls).toEqual(['', 'ORD']);
  });
});
