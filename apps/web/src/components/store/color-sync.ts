/**
 * ربط اختيار اللون بالصور في صفحة المنتج (D-176): VariantPicker وGallery مكوّنان منفصلان في الصفحة،
 * فاختيار لون يُعلن بحدث على window، والمعرض ينتقل لأول صورة بذلك اللون.
 */
const EVENT = "ghusn:color";

export function announceColor(colorId: string | null): void {
  if (colorId) window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: colorId }));
}

export function onColor(handler: (colorId: string) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
