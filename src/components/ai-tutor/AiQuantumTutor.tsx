import {
  Bot,
  LoaderCircle,
  RotateCcw,
  Send,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiClientError } from "../../services/apiClient";
import { askQuantumTutor } from "../../services/tutorService";

type MessageRole = "assistant" | "user";
type ChatMessage = {
  id: number;
  role: MessageRole;
  content: string;
};

const WELCOME_MESSAGE =
  "Hi! I’m your AI Quantum Tutor. Ask me about qubits, superposition, measurement, or quantum algorithms.";
const SUGGESTED_QUESTIONS = [
  "What is a qubit?",
  "Explain superposition simply",
  "How does quantum measurement work?",
];

export function AiQuantumTutor({ onBackToDashboard }: { onBackToDashboard: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 0, role: "assistant", content: WELCOME_MESSAGE },
  ]);
  const [question, setQuestion] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const nextMessageId = useRef(1);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isSending]);

  const sendQuestion = async (value: string) => {
    const trimmedQuestion = value.trim();
    if (!trimmedQuestion || isSending) return;

    const userMessage: ChatMessage = {
      id: nextMessageId.current++,
      role: "user",
      content: trimmedQuestion,
    };
    setMessages((current) => [...current, userMessage]);
    setQuestion("");
    setErrorMessage(null);
    setIsSending(true);

    try {
      const response = await askQuantumTutor(trimmedQuestion);
      setModel(response.model);
      setMessages((current) => [
        ...current,
        {
          id: nextMessageId.current++,
          role: "assistant",
          content: response.answer,
        },
      ]);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof ApiClientError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Unable to get a tutor response. Please try again.",
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendQuestion(question);
  };

  const clearConversation = () => {
    if (isSending) return;
    setMessages([{ id: nextMessageId.current++, role: "assistant", content: WELCOME_MESSAGE }]);
    setErrorMessage(null);
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBackToDashboard}
        className="inline-flex items-center gap-2 rounded-lg border border-outline bg-surface px-3 py-2 text-sm font-medium text-muted transition hover:border-accent/40 hover:bg-surface-raised hover:text-ink"
      >
        <span aria-hidden="true">←</span>
        <span>Back to Dashboard</span>
      </button>

      <section className="mx-auto flex min-h-[min(72vh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-outline bg-surface shadow-xl shadow-black/15">
        <header className="flex items-center justify-between gap-4 border-b border-outline px-5 py-4 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent-text ring-1 ring-accent/25">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-ink">AI Quantum Tutor</h2>
              <p className="mt-0.5 truncate text-xs text-muted">
                {model ? `Gemini · ${model}` : "Ask a question about quantum science"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearConversation}
            disabled={isSending}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-outline px-3 py-2 text-xs font-medium text-muted transition hover:bg-surface-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Start a new conversation"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">New chat</span>
          </button>
        </header>

        <div
          className="flex-1 space-y-5 overflow-y-auto px-4 py-6 sm:px-7"
          aria-live="polite"
          aria-relevant="additions text"
          aria-label="Conversation"
        >
          {messages.map((message) => {
            const isAssistant = message.role === "assistant";
            return (
              <article
                key={message.id}
                className={`flex items-start gap-3 ${isAssistant ? "" : "flex-row-reverse"}`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    isAssistant
                      ? "bg-accent-secondary/10 text-secondary-text"
                      : "bg-accent/10 text-accent-text"
                  }`}
                  aria-hidden="true"
                >
                  {isAssistant ? (
                    <Sparkles className="h-4 w-4" />
                  ) : (
                    <UserRound className="h-4 w-4" />
                  )}
                </span>
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 sm:max-w-[75%] ${
                    isAssistant
                      ? "rounded-tl-sm border border-outline bg-app/70 text-ink"
                      : "rounded-tr-sm bg-accent/15 text-ink"
                  }`}
                >
                  {message.content}
                </div>
              </article>
            );
          })}

          {isSending && (
            <div className="flex items-center gap-3" role="status">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-secondary/10 text-secondary-text">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-outline bg-app/70 px-4 py-3 text-sm text-muted">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                Gemini is thinking…
              </div>
            </div>
          )}

          {errorMessage && (
            <p
              className="ml-11 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm leading-6 text-danger"
              role="alert"
            >
              {errorMessage}
            </p>
          )}

          {messages.length === 1 && !isSending && (
            <div className="ml-11 flex flex-wrap gap-2 pt-1">
              {SUGGESTED_QUESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void sendQuestion(suggestion)}
                  className="rounded-full border border-outline bg-surface px-3 py-2 text-xs text-muted transition hover:border-accent/40 hover:bg-surface-raised hover:text-ink"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSubmit} className="border-t border-outline bg-app/40 p-4 sm:px-7 sm:py-5">
          <label htmlFor="tutor-question" className="sr-only">
            Your question
          </label>
          <div className="flex items-end gap-3 rounded-2xl border border-outline bg-surface px-3 py-2 transition focus-within:border-accent/50">
            <textarea
              id="tutor-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={4000}
              rows={2}
              placeholder="Ask your quantum science question…"
              className="max-h-36 min-h-12 flex-1 resize-y bg-transparent py-2 text-sm leading-6 text-ink outline-none placeholder:text-subtle"
              disabled={isSending}
            />
            <button
              type="submit"
              disabled={isSending || !question.trim()}
              className="mb-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Send question"
            >
              {isSending ? (
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          <p className="mt-2 text-center text-[11px] text-subtle">
            Enter to send · Shift + Enter for a new line · Your questions are sent to the configured Gemini model.
          </p>
        </form>
      </section>
    </div>
  );
}
