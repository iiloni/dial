import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Field } from '@/components/Field/Field';
import { Suggestions } from '@/components/Suggestions/Suggestions';
import { Input } from '@/components/ui/input';
import { haptics } from '@/lib/haptics';
import { suggestionsFor } from '@/lib/suggestions';

/**
 * A list of short texts, such as tasting notes: each is a plain chip, and a comma, Enter or leaving
 * the field makes one of what is typed. A tap on a chip removes it.
 */
export function ChipsField({
  label,
  values,
  onChange,
  known,
  max,
  maxLength,
  placeholder,
}: {
  label: string;
  values: readonly string[];
  onChange: (values: string[]) => void;
  /** What the bar has in this field already, offered while typing. */
  known: readonly string[];
  max: number;
  /** Of each. */
  maxLength: number;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const has = (value: string) => values.some((each) => each.toLowerCase() === value.toLowerCase());

  function add(typed: string) {
    const added: string[] = [];
    for (const part of typed.split(',')) {
      const value = part.trim().slice(0, maxLength);
      const isNew =
        value && !has(value) && !added.some((each) => each.toLowerCase() === value.toLowerCase());
      if (isNew && values.length + added.length < max) added.push(value);
    }
    if (added.length > 0) onChange([...values, ...added]);
    setText('');
  }

  const suggestions = suggestionsFor(text, known).filter((value) => !has(value));
  return (
    <Field label={label}>
      {(ids) => (
        <>
          {values.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label={label}>
              {values.map((value) => (
                <li key={value} className="min-w-0">
                  <button
                    type="button"
                    aria-label={`Remove ${value}`}
                    onClick={() => {
                      haptics.selection();
                      onChange(values.filter((each) => each !== value));
                      input.current?.focus({ preventScroll: true });
                    }}
                    className="flex min-h-11 max-w-full items-center gap-1.5 rounded-xl bg-foreground/[0.06] py-2 pr-2.5 pl-3.5 text-left text-sm outline-none transition-colors hover:bg-foreground/[0.1] focus-visible:ring-[3px] focus-visible:ring-ring/60"
                  >
                    <span className="wrap-anywhere">{value}</span>
                    <X className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {values.length < max && (
            <Input
              ref={input}
              {...ids}
              autoComplete="off"
              autoCapitalize="words"
              enterKeyHint="done"
              placeholder={placeholder}
              value={text}
              onChange={(event) => {
                const { value } = event.target;
                if (value.includes(',')) add(value);
                else setText(value);
              }}
              onBlur={() => text.trim() && add(text)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter' && text.trim()) {
                  // Makes a chip, and does not send the form.
                  event.preventDefault();
                  add(text);
                } else if (event.key === 'Backspace' && text === '' && values.length > 0) {
                  onChange(values.slice(0, -1));
                }
              }}
            />
          )}
          <Suggestions values={suggestions} onPick={add} />
        </>
      )}
    </Field>
  );
}
