export const COMPOSER_MIN_HEIGHT = 36;
export const COMPOSER_MAX_HEIGHT = 224;

/** Height and layout the composer currently occupies. */
export type ComposerGrow = { height: number; stacked: boolean; floor: number };

export const COMPOSER_START: ComposerGrow = { height: COMPOSER_MIN_HEIGHT, stacked: false, floor: COMPOSER_MIN_HEIGHT };

const clamp = (value: number) => Math.min(COMPOSER_MAX_HEIGHT, Math.max(COMPOSER_MIN_HEIGHT, value));

/**
 * Grow the composer with its text, but never fall back to the one-line layout
 * while it still holds text.
 *
 * An IME candidate is usually shorter than the pinyin that produced it, so a
 * field that collapses as soon as the text fits on one line flips between the
 * one-line and stacked layouts on every character picked. The first multi-line
 * height becomes a floor, so the earliest multi-line shape is kept; above that
 * the height still follows the content, and a later smaller multi-line reading
 * lowers the floor, so three lines become two and back to two without a lock.
 * Clearing the field is the only thing that resets it.
 */
export function growComposer(
  previous: ComposerGrow,
  text: string,
  measured: number,
  inlineMeasured: number,
  baseline: number,
): ComposerGrow {
  if (!text) return COMPOSER_START;
  const stacked = previous.stacked || text.includes('\n') || inlineMeasured > baseline + 2;
  const wrapped = measured > baseline + 2;
  const observed = clamp(measured);
  const floor = previous.stacked ? (wrapped ? Math.min(previous.floor, observed) : previous.floor) : observed;
  const height = clamp(Math.max(floor, measured));
  if (height === previous.height && stacked === previous.stacked && floor === previous.floor) return previous;
  return { height, stacked, floor };
}
