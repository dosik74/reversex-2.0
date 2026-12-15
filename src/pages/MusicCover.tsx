import { useState } from "react";
import { Disc3 } from "lucide-react";

export function MusicCover({ src }: { src?: string }) {
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src) return <Disc3 aria-hidden="true" />;
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(src)} />;
}
