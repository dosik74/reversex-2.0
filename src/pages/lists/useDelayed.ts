import { useState, useEffect } from 'react';
export function useDelayed(value: string) {
  const [text, set] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => set(value), 260);
    return () => clearTimeout(id);
  }, [value]);
  return text;
}
