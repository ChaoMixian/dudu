import { Renderer } from '@openuidev/react-lang';
import { ThemeProvider, library } from '@openuidev/intelligent-ui-library';

export interface OpenUIAction {
  /** What the user meant: the button label, or the `@ToAssistant(...)` message. */
  text: string;
  /** Hidden context passed as the second argument of `@ToAssistant(...)`. */
  context?: string;
  /** Field values collected by the program's `Form`/inputs, keyed by variable name. */
  fields?: Record<string, string>;
}

interface RendererEvent {
  type: string;
  params?: { url?: string; context?: unknown };
  humanFriendlyMessage?: string;
  formState?: unknown;
}

const bound = (value: unknown) => value !== null && value !== undefined && value !== '';

/** The renderer hands back `{ value, componentType }` wrappers, sometimes nested under a form name. */
const unwrap = (value: unknown) =>
  value && typeof value === 'object' && 'componentType' in value ? (value as { value?: unknown }).value : value;

function flattenFields(state: unknown): Record<string, string> | undefined {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return undefined;
  const fields: Record<string, string> = {};
  for (const [key, raw] of Object.entries(state as Record<string, unknown>)) {
    const nested = raw && typeof raw === 'object' && !Array.isArray(raw) && !('componentType' in raw);
    for (const [name, value] of Object.entries(nested ? (raw as Record<string, unknown>) : { [key]: raw })) {
      const plain = unwrap(value);
      if (bound(plain)) fields[name.replace(/^\$/, '')] = typeof plain === 'string' ? plain : JSON.stringify(plain);
    }
  }
  return Object.keys(fields).length ? fields : undefined;
}

/**
 * Renders one stored OpenUI program. Loaded lazily (see GeneratedUI) so the component
 * library stays out of the main bundle until a message actually carries a program.
 *
 * Button clicks come back through onAction: a plain button or `@ToAssistant(...)` carries
 * the text to send, `@OpenUrl(...)` opens a link, and a Form's fields arrive as `fields`.
 */
export default function OpenUIRenderer({ program, mode, onAction }: { program: string; mode: 'light' | 'dark'; onAction?: (action: OpenUIAction) => void }) {
  return (
    <ThemeProvider mode={mode}>
      <div className="openui-message">
        <Renderer
          response={program}
          library={library}
          onAction={raw => {
            const event = raw as RendererEvent;
            if (event.type === 'open_url') {
              const url = event.params?.url;
              if (url && /^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
              return;
            }
            if (event.type !== 'continue_conversation') return;
            const text = (event.humanFriendlyMessage ?? '').trim();
            if (!text) return;
            const context = typeof event.params?.context === 'string' && event.params.context.trim() ? event.params.context : undefined;
            const fields = flattenFields(event.formState);
            onAction?.({ text, ...(context ? { context } : {}), ...(fields ? { fields } : {}) });
          }}
        />
      </div>
    </ThemeProvider>
  );
}
