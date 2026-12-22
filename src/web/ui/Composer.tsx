import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { TextArea, TextField } from '@heroui/react';
import { COMPOSER_MAX_HEIGHT, COMPOSER_MIN_HEIGHT, COMPOSER_START, growComposer } from '../lib/composer-grow';

export type ComposerProps = {
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  ariaLabel: string;
  /** Left control inside the row, usually the "+" or "@" menu. */
  leading?: ReactNode;
  /** Right control inside the row: send button, model picker. */
  actions?: ReactNode;
  /** Content above the row: reply chip, pending attachments, upload errors. */
  before?: ReactNode;
  /** Content below the shell: hints. */
  after?: ReactNode;
  disabled?: boolean;
  describedBy?: string;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  /** Change this when the composer switches conversation so it starts collapsed. */
  resetKey?: string;
  onPasteFiles?: (files: File[]) => void;
  onStackedChange?: (stacked: boolean) => void;
};

/**
 * The single chat input used by bot chats and group chats: it grows with its
 * content, keeps that shape until it is cleared (see growComposer) and sends on
 * Enter unless the IME is still composing.
 */
export default function Composer({
  value,
  onValueChange,
  onSubmit,
  placeholder,
  ariaLabel,
  leading,
  actions,
  before,
  after,
  disabled,
  describedBy,
  textareaRef,
  resetKey = '',
  onPasteFiles,
  onStackedChange,
}: ComposerProps) {
  const [stacked, setStacked] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? fieldRef;
  const lineHeight = useRef(0);
  const grown = useRef({ ...COMPOSER_START, resetKey });
  const flip = useRef<{ shell?: DOMRect; leading?: DOMRect; actions?: DOMRect; field?: DOMRect } | null>(null);
  const composing = useRef(false);

  const setStackedState = (next: boolean) => {
    setStacked(next);
    onStackedChange?.(next);
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (grown.current.resetKey !== resetKey) grown.current = { ...COMPOSER_START, resetKey };
    el.style.height = 'auto';
    const height = el.scrollHeight;
    if (!value) lineHeight.current = height;
    const shell = el.closest('.composer-shell') as HTMLElement | null;
    const row = el.closest('.composer-row') as HTMLElement | null;
    const plus = shell?.querySelector<HTMLElement>('.composer-plus') ?? null;
    const actions = shell?.querySelector<HTMLElement>('.composer-actions') ?? null;
    let inlineHeight = height;
    if (stacked && row) {
      // Measure the same text at the width it will have in the inline layout.
      const inlineWidth = Math.max(60, row.clientWidth - (plus?.offsetWidth ?? 0) - (actions?.offsetWidth ?? 0) - 12);
      const previousWidth = el.style.width;
      el.style.width = `${inlineWidth}px`;
      el.style.height = 'auto';
      inlineHeight = el.scrollHeight;
      el.style.width = previousWidth;
    }
    const baseline = lineHeight.current || COMPOSER_MIN_HEIGHT + 2;
    const next = growComposer(grown.current, value, height, inlineHeight, baseline);
    grown.current = { ...next, resetKey };
    el.style.height = `${next.height}px`;
    el.style.overflowY = height > COMPOSER_MAX_HEIGHT ? 'auto' : 'hidden';
    if (next.stacked === stacked) return;
    flip.current = {
      shell: shell?.getBoundingClientRect(),
      leading: plus?.getBoundingClientRect(),
      actions: actions?.getBoundingClientRect(),
      field: el.getBoundingClientRect(),
    };
    setStackedState(next.stacked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, resetKey, stacked]);

  useLayoutEffect(() => {
    const before = flip.current;
    if (!before) return;
    flip.current = null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = ref.current;
    const shell = el?.closest('.composer-shell') as HTMLElement | null;
    if (!el || !shell) return;
    const leading = shell.querySelector<HTMLElement>('.composer-plus');
    const actions = shell.querySelector<HTMLElement>('.composer-actions');
    const after = {
      shell: shell.getBoundingClientRect(),
      leading: leading?.getBoundingClientRect(),
      actions: actions?.getBoundingClientRect(),
      field: el.getBoundingClientRect(),
    };
    const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    if (before.shell && before.shell.height !== after.shell.height) {
      const previousOverflow = shell.style.overflow;
      shell.style.overflow = 'hidden';
      const animation = shell.animate([
        { height: `${before.shell.height}px` },
        { height: `${after.shell.height}px` },
      ], { duration: 200, easing });
      animation.finished.catch(() => {}).finally(() => { shell.style.overflow = previousOverflow; });
    }
    if (before.field && before.field.width !== after.field.width) {
      el.animate([
        { width: `${before.field.width}px` },
        { width: `${after.field.width}px` },
      ], { duration: 200, easing });
    }
    const slide = (node: HTMLElement | null, last?: DOMRect, next?: DOMRect) => {
      if (!node || !last || !next) return;
      const x = last.left - next.left;
      const y = last.top - next.top;
      if (Math.abs(x) < 1 && Math.abs(y) < 1) return;
      node.animate([
        { transform: `translate(${x}px, ${y}px)` },
        { transform: 'translate(0, 0)' },
      ], { duration: 200, easing });
    };
    slide(leading, before.leading, after.leading);
    slide(actions, before.actions, after.actions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stacked]);

  const keyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || composing.current) return;
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    onSubmit();
  };

  return (
    <>
      <div className="composer-shell" data-stacked={stacked ? 'true' : undefined}>
        {before}
        <div className="composer-row">
          {leading}
          <TextField className="composer-field" value={value} onChange={onValueChange} aria-label={ariaLabel}>
            <TextArea
              ref={ref}
              rows={1}
              className="composer-input max-h-56 w-full resize-none"
              placeholder={placeholder}
              aria-describedby={describedBy}
              disabled={disabled}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={() => { composing.current = false; }}
              onPaste={event => {
                const files = Array.from(event.clipboardData.files ?? []);
                if (!files.length || !onPasteFiles) return;
                event.preventDefault();
                onPasteFiles(files);
              }}
              onKeyDown={keyDown}
            />
          </TextField>
          <div className="composer-actions">{actions}</div>
        </div>
      </div>
      {after}
    </>
  );
}
