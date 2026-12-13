// Treat only a single explicit web address as navigation.
export function webAddress(text:string):string | undefined {
  const value = text.trim();
  if (!/^https?:\/\/[^\s/\\?#]/i.test(value) || /[\s\\\u0000-\u001f]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.hostname) return url.href;
  } catch { return; }
}

export function pastedAddress(input:HTMLInputElement, text:string) {
  // Pasting into a partially edited query must not discard the rest of it.
  if (input.value && (input.selectionStart !== 0 || input.selectionEnd !== input.value.length)) return;
  return webAddress(text);
}
