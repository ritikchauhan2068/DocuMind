import { API_BASE } from './api';
import type { ExecutionEvent } from '../types/execution';

export interface StreamExecutionOptions {
  sessionId: string;
  question: string;
  documentIds?: string[];
  knowledgeBaseId?: string;
  signal?: AbortSignal;
  onEvent: (event: ExecutionEvent) => void;
  onError?: (err: Error) => void;
  onClose?: () => void;
}

/**
 * Connects to FastAPI POST /chat/stream SSE endpoint and parses real-time
 * execution events without buffering or fabricating any events.
 */
export async function streamSelfRAGExecution(opts: StreamExecutionOptions): Promise<void> {
  const { sessionId, question, documentIds, knowledgeBaseId, signal, onEvent, onError, onClose } =
    opts;

  try {
    const response = await fetch(`${API_BASE}/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        session_id: sessionId,
        question,
        document_ids: documentIds && documentIds.length > 0 ? documentIds : undefined,
        knowledge_base_id: knowledgeBaseId || undefined,
      }),
      signal,
    });

    if (!response.ok || !response.body) {
      const errText = await response.text().catch(() => '');
      let message = `Stream request failed (${response.status})`;
      try {
        const parsed = JSON.parse(errText) as { detail?: string };
        if (parsed.detail) message = parsed.detail;
      } catch {
        if (errText) message = errText;
      }
      throw new Error(message);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() || '';

      for (const chunk of chunks) {
        const lines = chunk.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const event = JSON.parse(jsonStr) as ExecutionEvent;
            onEvent(event);
          } catch {
            // Skip malformed heartbeat/comment lines
          }
        }
      }
    }

    // Flush trailing buffered line
    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      try {
        const event = JSON.parse(tail.slice(5).trim()) as ExecutionEvent;
        onEvent(event);
      } catch {
        // ignore
      }
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return;
    }
    onError?.(err instanceof Error ? err : new Error(String(err)));
  } finally {
    onClose?.();
  }
}
