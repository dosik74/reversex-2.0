import type { LucideIcon } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

type Choice = readonly [value: string | number, label: string, icon?: LucideIcon, disabled?: boolean];
interface Props {
  label: string;
  value: string | number;
  choices: readonly Choice[];
  onChange: (value: string) => void;
  icon?: LucideIcon;
  disabled?: boolean;
  id?: string;
  className?: string;
}

// Radix uses the empty string to clear selection. A prefixed key keeps a
// selectable "default" option distinct from both 0 and an absent value.
export function ChoiceMenu({ label, value, choices, onChange, icon, disabled, id, className }: Props) {
  return (
    <Select disabled={disabled} value={':' + (value ?? '')} onValueChange={(v) => onChange(v.slice(1))}>
      <SelectTrigger
        aria-label={label}
        title={choices.find(([k]) => String(k) === String(value ?? ''))?.[1]}
        id={id}
        className={className}
      >
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent align="end" collisionPadding={10} sideOffset={4}>
        {choices.map(([key, text, Icon = icon, blocked]) => (
          <SelectItem key={key} value={':' + key} disabled={blocked} textValue={text}>
            <span className="rx-option">
              {Icon && <Icon aria-hidden size={17} strokeWidth={1.7} />}
              <span>{text}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
