/**
 * اختصارات لوحة المفاتيح (D-209): تعمل فقط حين لا يكتب المستخدم في حقل، وبلا Ctrl/⌘/Alt — فلا تتعارض
 * مع الكتابة ولا مع اختصارات المتصفح. على الجوال لا لوحة مفاتيح فعلياً فلا أثر لها.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function plainKey(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return null;
  // حرف عربي على نفس المفتاح (لوحة عربية): ن=N(ى)، ت=J، ن… نعتمد على e.code للحروف
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  return e.key;
}
