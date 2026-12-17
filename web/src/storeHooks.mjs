import { useRef, useSyncExternalStore } from 'react';
import { subscribe, getState } from './state.mjs';

/**
 * Shallow equality check for primitive values and plain objects returned by store selectors.
 */
export function shallowEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, k) || !Object.is(a[k], b[k])) return false;
  }
  return true;
}

const UNSET = Symbol('unset');

/**
 * Subscribe to a derived slice of the global store while preserving object reference identity
 * across unrelated updates so React 19 useSyncExternalStore skips unnecessary re-renders.
 */
export function useSelector(selector, isEqual = Object.is) {
  const selectorRef = useRef(selector);
  const equalRef = useRef(isEqual);
  const cachedRef = useRef(UNSET);
  selectorRef.current = selector;
  equalRef.current = isEqual;

  return useSyncExternalStore(subscribe, () => {
    const next = selectorRef.current(getState());
    if (cachedRef.current !== UNSET && equalRef.current(cachedRef.current, next)) {
      return cachedRef.current;
    }
    cachedRef.current = next;
    return next;
  });
}

/**
 * Convenience selector using shallow object equality.
 */
export function useShallowSelector(selector) {
  return useSelector(selector, shallowEqual);
}
