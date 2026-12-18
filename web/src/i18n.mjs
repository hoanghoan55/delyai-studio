import { useShallowSelector } from './storeHooks.mjs';
import { setUiLang } from './state.mjs';

export function useI18n() {
  const { uiLang } = useShallowSelector((st) => ({ uiLang: st.uiLang === 'vi' ? 'vi' : 'en' }));
  const isEn = uiLang === 'en';
  const tx = (vi, en) => (isEn ? en : vi);
  return { uiLang, isEn, tx, setUiLang };
}

export function txFor(uiLang, vi, en) {
  return uiLang === 'vi' ? vi : en;
}
