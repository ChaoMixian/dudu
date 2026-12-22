import { Renderer } from '@openuidev/react-lang';
import { ThemeProvider, library } from '@openuidev/intelligent-ui-library';

export interface OpenUIAction { text: string; context?: string }

interface RendererEvent { type: string; params?: { url?: string; context?: unknown }; humanFriendlyMessage?: string }

/**
 * Renders one stored OpenUI program. Loaded lazily (see GeneratedUI) so the component
 * library stays out of the main bundle until a message actually carries a program.
 *
 * Button clicks come back through onAction: a plain button or `@ToAssistant(...)` carries
 * the text to send, `@OpenUrl(...)` opens a link.
 */
export default function OpenUIRenderer({ program, mode, onAction }: { program: string; mode: 'light' | 'dark'; onAction?: (action: OpenUIAction) => void }) {
  return (
    <ThemeProvider mode={mode}>
      <div className="openui-message">
        <Renderer
          response={program}
          library={library}
          onAction={event => {
            const { type, params, humanFriendlyMessage } = event as RendererEvent;
            if (type === 'open_url') {
              const url = params?.url;
              if (url && /^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
              return;
            }
            if (type !== 'continue_conversation') return;
            const text = (humanFriendlyMessage ?? '').trim();
            if (!text) return;
            const context = typeof params?.context === 'string' && params.context.trim() ? params.context : undefined;
            onAction?.({ text, ...(context ? { context } : {}) });
          }}
        />
      </div>
    </ThemeProvider>
  );
}
