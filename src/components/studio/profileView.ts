import { replaceEqualDeep } from "@tanstack/react-query";
import type { StudioVariantConfig } from "./types";

export type ProfileView = "poster" | "studio";

// Old editors autosaved the stock canvas even when nobody designed a layout.
// Compare hydrated variants so the account name, bio and counters have defaults.
export function profileView(
  saved: StudioVariantConfig,
  template: StudioVariantConfig,
  selected?: ProfileView,
): ProfileView {
  if (selected === "studio" || selected === "poster") return selected;
  if (saved.trash.length || Object.keys(saved.parts).length ||
      saved.globalFont !== template.globalFont || saved.blocks.length !== template.blocks.length ||
      replaceEqualDeep(template.pageBg, saved.pageBg) !== template.pageBg) return "studio";

  for (const [index, block] of saved.blocks.entries()) {
    const original = template.blocks[index];
    // A few pixels of pointer drift on a click should not pin the old theme.
    if (Math.abs(block.x - original.x) > 5 || Math.abs(block.y - original.y) > 5) return "studio";
    const aligned = { ...block, x: original.x, y: original.y };
    if (replaceEqualDeep(original, aligned) !== original) return "studio";
  }
  for (const [key, text] of Object.entries(saved.texts)) {
    if (template.texts[key] === text) continue;
    if (/^blk_(stat_[1-4]_val|friends_count)$/.test(key) && /^\d+$/.test(text)) continue;
    return "studio";
  }
  return "poster";
}
