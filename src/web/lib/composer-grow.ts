export const COMPOSER_MIN_HEIGHT = 36;
export const COMPOSER_MAX_HEIGHT = 224;

/** Height and layout the composer currently occupies. */
export type ComposerGrow = { height: number; stacked: boolean };

export const COMPOSER_START: ComposerGrow = { height: COMPOSER_MIN_HEIGHT, stacked: false };

/**
 * Grow the composer and never shrink it back while it holds text.
 *
 * An IME candidate is usually shorter than the pinyin that produced it, so a
 * field that collapses as soon as the text fits on one line flips between the
 * one-line and stacked layouts on every character picked. Clearing the field is
 * the only thing that resets it.
 */
export function growComposer(
  previous: ComposerGrow,
  text: string,
  measured: number,
  inlineMeasured: number,
  baseline: number,
): ComposerGrow {
  if (!text) return COMPOSER_START;
  const height = Math.min(COMPOSER_MAX_HEIGHT, Math.max(COMPOSER_MIN_HEIGHT, previous.height, measured));
  const stacked = previous.stacked || text.includes('\n') || inlineMeasured > baseline + 2;
  if (height === previous.height && stacked === previous.stacked) return previous;
  return { height, stacked };
}
