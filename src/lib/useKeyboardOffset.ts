import { useEffect, useState } from 'react';

export function useKeyboardOffset(): number {
  const [keyboardOffsetPx, setKeyboardOffsetPx] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    const w = window as Window & { __heImeOffsetPx?: number };
    return typeof w.__heImeOffsetPx === 'number' && Number.isFinite(w.__heImeOffsetPx)
      ? Math.max(0, w.__heImeOffsetPx)
      : 0;
  });

  useEffect(() => {
    const w = window as Window & { __heImeOffsetPx?: number };
    let vvOffset = 0;
    let nativeOffset =
      typeof w.__heImeOffsetPx === 'number' && Number.isFinite(w.__heImeOffsetPx)
        ? Math.max(0, w.__heImeOffsetPx)
        : 0;

    const applyCombined = () => {
      setKeyboardOffsetPx(Math.max(vvOffset, nativeOffset));
    };

    const vv = window.visualViewport;
    const syncVv = () => {
      if (!vv) {
        vvOffset = 0;
      } else {
        vvOffset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      }
      applyCombined();
    };

    const handleNativeKeyboard = (event: Event) => {
      const detail = (event as CustomEvent<{ offsetPx?: number; visible?: boolean }>).detail;
      const raw =
        typeof detail?.offsetPx === 'number' && Number.isFinite(detail.offsetPx)
          ? Math.max(0, detail.offsetPx)
          : 0;
      nativeOffset = detail?.visible === false ? 0 : raw;
      applyCombined();
    };

    syncVv();
    vv?.addEventListener('resize', syncVv);
    vv?.addEventListener('scroll', syncVv);
    window.addEventListener('he:keyboard', handleNativeKeyboard);
    return () => {
      vv?.removeEventListener('resize', syncVv);
      vv?.removeEventListener('scroll', syncVv);
      window.removeEventListener('he:keyboard', handleNativeKeyboard);
    };
  }, []);

  return keyboardOffsetPx;
}
