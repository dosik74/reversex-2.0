// Keep provider HTML out of the document and render translations as text.
export function descriptionText(html: string) {
  const node = document.createElement("template");
  node.innerHTML = html.replace(/<br\s*\/?>|<\/p>/gi, "\n");
  return node.content.textContent?.trim() || "";
}

export async function getGameDescriptionRu(text: string) {
  const { translateGoogleFree } = await import("./translate");
  return translateGoogleFree(text, "ru", "en");
}
