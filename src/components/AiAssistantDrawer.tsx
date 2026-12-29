import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Send,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  Activity,
  RotateCcw,
  Terminal,
  Loader2,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { runOfflineLocalAssistant } from '../lib/offlineStore';
import type {
  AiChatHistoryTurn,
  AiConnectionTestReport,
  AiStructuredResponse,
  AppPage,
  AuthUser,
} from '../types';

interface MessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  structured?: AiStructuredResponse;
  error?: string;
}

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  contextPage: AppPage;
}

const STARTER_PROMPTS = [
  'Summarize our current business status from live records',
  'Which leads or follow-ups need attention first?',
  'Check product pricing and margin readiness for the Handheld Inkjet Batch Printer',
  'Draft a short intro follow-up approach for a Kampala packaging factory',
];

const MODE_LABELS: Record<AiStructuredResponse['mode'], string> = {
  general: 'Business Guidance',
  data_read: 'Record Read',
  summary: 'Live Summary',
  action_blocked: 'Read-Only Guard',
};

export function AiAssistantDrawer({ open, onClose, user, contextPage }: AiAssistantDrawerProps) {
  const [tab, setTab] = useState<'chat' | 'diagnostics'>('chat');
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMeta, setStatusMeta] = useState<{
    geminiConfigured: boolean;
    supabaseConfigured: boolean;
    storageMode: 'supabase_rls' | 'local_workspace';
    model: string;
    readOnly: boolean;
  } | null>(null);
  const [testing, setTesting] = useState(false);
  const [testReport, setTestReport] = useState<AiConnectionTestReport | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    api
      .aiStatus()
      .then(setStatusMeta)
      .catch(() => setStatusMeta(null));
    const timer = window.setTimeout(() => inputRef.current?.focus(), 180);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const sendMessage = async (promptText?: string) => {
    const trimmed = (promptText ?? input).trim();
    if (!trimmed || sending) return;

    const userMsg: MessageItem = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const history: AiChatHistoryTurn[] = messages
      .filter((m) => !m.error)
      .slice(-8)
      .map((m) => ({
        role: m.role,
        text: m.structured ? m.structured.answer : m.text,
      }));

    setMessages((prev) => [...prev, userMsg]);
    if (!promptText) setInput('');
    setSending(true);

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const localRes = await runOfflineLocalAssistant(trimmed);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: localRes.answer,
            structured: localRes,
          },
        ]);
        return;
      }
      const response = await api.aiChat({
        message: trimmed,
        contextPage,
        history,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: response.answer,
          structured: response,
        },
      ]);
    } catch (err) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const localRes = await runOfflineLocalAssistant(trimmed);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: localRes.answer,
            structured: localRes,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: '',
            error: err instanceof Error ? err.message : 'Unable to reach GAVALTER AI right now.',
          },
        ]);
      }
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const runLiveDiagnostics = async () => {
    setTesting(true);
    setTestError(null);
    try {
      const report = await api.aiTestConnection();
      setTestReport(report);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Diagnostics request failed.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex justify-end bg-[#04060A]/75 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="GAVALTER AI Assistant"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[480px] flex-col border-l border-[#1E283A] bg-[#0D1119] text-[#F3EDE0] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#1E283A] px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-[#2E8BFF]" />
                  <h2 className="font-display text-base font-bold tracking-tight text-[#F3EDE0]">
                    GAVALTER AI
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#9AA5B8]">
                  Read-only · {statusMeta?.storageMode === 'supabase_rls' ? 'Supabase RLS' : 'Local workspace'} · Context: {contextPage}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && tab === 'chat' && (
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] transition-colors hover:bg-[#161D2B] hover:text-[#F3EDE0]"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close AI Assistant"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] transition-colors hover:bg-[#161D2B] hover:text-[#F3EDE0]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Tab switcher (only show Diagnostics tab for admins/super admins) */}
            {(user.role === 'admin' || user.role === 'super_admin') && (
              <div className="flex items-center gap-6 border-b border-[#1E283A] px-5">
                <button
                  type="button"
                  onClick={() => setTab('chat')}
                  className={`relative py-2.5 text-xs font-semibold transition-colors ${
                    tab === 'chat' ? 'text-[#2E8BFF]' : 'text-[#9AA5B8] hover:text-[#F3EDE0]'
                  }`}
                >
                  Assistant
                  {tab === 'chat' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#2E8BFF]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('diagnostics')}
                  className={`relative flex items-center gap-1.5 py-2.5 text-xs font-semibold transition-colors ${
                    tab === 'diagnostics' ? 'text-[#2E8BFF]' : 'text-[#9AA5B8] hover:text-[#F3EDE0]'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Live Checks</span>
                  {tab === 'diagnostics' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#2E8BFF]" />
                  )}
                </button>
              </div>
            )}

            {tab === 'chat' ? (
              <>
                {/* Message feed */}
                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
                  {messages.length === 0 ? (
                    <div className="space-y-5 pt-2">
                      <div className="space-y-2">
                        <p className="text-sm font-medium text-[#F3EDE0]">
                          Grounded in your authorized GAVALTER records.
                        </p>
                        <p className="text-xs leading-relaxed text-[#9AA5B8]">
                          Ask about leads, follow-ups, product pricing, sales strategy, or operations. This assistant never invents revenue or edits records automatically.
                        </p>
                      </div>

                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B88B58]">
                          Suggested Prompts
                        </p>
                        <div className="grid gap-2">
                          {STARTER_PROMPTS.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => void sendMessage(prompt)}
                              className="rounded-xl border border-[#1E283A] bg-[#111620] px-3.5 py-2.5 text-left text-xs text-[#F3EDE0] transition-colors hover:border-[#2E8BFF]/50 hover:bg-[#161D2B]"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={msg.role === 'user' ? 'flex justify-end' : 'space-y-2'}
                      >
                        {msg.role === 'user' ? (
                          <div className="max-w-[88%] rounded-2xl rounded-br-sm bg-[#2E8BFF] px-4 py-2.5 text-sm text-[#07101E] font-medium">
                            {msg.text}
                          </div>
                        ) : msg.error ? (
                          <div className="rounded-2xl border border-[#B88B58]/40 bg-[#1B1712] p-4 text-xs text-[#E7C9A4]">
                            <div className="flex items-start gap-2">
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B88B58]" />
                              <span>{msg.error}</span>
                            </div>
                          </div>
                        ) : msg.structured ? (
                          <div className="rounded-2xl border border-[#1E283A] bg-[#111620] p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2 text-[11px] text-[#9AA5B8]">
                              <span className="font-mono uppercase tracking-wider text-[#B88B58]">
                                {MODE_LABELS[msg.structured.mode]}
                              </span>
                              <div className="flex items-center gap-3">
                                <span className="tabular-nums">{msg.structured.meta.latencyMs}ms</span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(msg.id, msg.structured!.answer)}
                                  className="inline-flex items-center gap-1 text-[#9AA5B8] hover:text-[#F3EDE0]"
                                  aria-label="Copy response"
                                >
                                  {copiedId === msg.id ? (
                                    <Check className="h-3.5 w-3.5 text-[#2E8BFF]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#F3EDE0]">
                              {msg.structured.answer}
                            </p>

                            {msg.structured.keyPoints.length > 0 && (
                              <ul className="space-y-1.5 border-t border-[#1E283A] pt-3 text-xs text-[#C7D0DE]">
                                {msg.structured.keyPoints.map((pt, idx) => (
                                  <li key={idx} className="flex gap-2">
                                    <span className="text-[#2E8BFF]">·</span>
                                    <span>{pt}</span>
                                  </li>
                                ))}
                              </ul>
                            )}

                            {msg.structured.warnings.length > 0 && (
                              <div className="space-y-1 border-t border-[#1E283A] pt-3 text-[11px] text-[#D7B284]">
                                {msg.structured.warnings.map((w, idx) => (
                                  <p key={idx} className="flex items-start gap-1.5">
                                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B88B58]" />
                                    <span>{w}</span>
                                  </p>
                                ))}
                              </div>
                            )}

                            {msg.structured.readOnlyNotice && (
                              <p className="flex items-center gap-1.5 text-[11px] text-[#9AA5B8]">
                                <ShieldCheck className="h-3.5 w-3.5 text-[#2E8BFF]" />
                                <span>Read-only mode active: no records were modified or messages sent.</span>
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6D7A90]">
                              <span>Sources: {msg.structured.sourcesUsed.join(', ')}</span>
                            </div>

                            {msg.structured.suggestedFollowUps.length > 0 && (
                              <div className="flex flex-col gap-1.5 border-t border-[#1E283A] pt-3">
                                {msg.structured.suggestedFollowUps.map((fq, idx) => (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() => void sendMessage(fq)}
                                    disabled={sending}
                                    className="rounded-lg bg-[#161D2B] px-3 py-2 text-left text-xs text-[#C7D0DE] transition-colors hover:bg-[#1D273B] hover:text-[#F3EDE0] disabled:opacity-50"
                                  >
                                    {fq}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}

                  {sending && (
                    <div className="flex items-center gap-2.5 rounded-2xl border border-[#1E283A] bg-[#111620] px-4 py-3 text-xs text-[#9AA5B8]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#2E8BFF]" />
                      <span>Querying authorized records with Gemini...</span>
                    </div>
                  )}
                  <div ref={endRef} />
                </div>

                {/* Input bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage();
                  }}
                  className="border-t border-[#1E283A] bg-[#0A0D12] p-4"
                >
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={inputRef}
                      rows={2}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void sendMessage();
                        }
                      }}
                      placeholder="Ask about leads, pricing, follow-ups, or operations..."
                      className="flex-1 resize-none rounded-xl border border-[#1E283A] bg-[#111620] px-3.5 py-2.5 text-sm text-[#F3EDE0] placeholder:text-[#6D7A90] focus:border-[#2E8BFF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={sending || !input.trim()}
                      aria-label="Send message"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2E8BFF] text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              </>
            ) : (
              /* Admin-only Live Diagnostics Tab */
              <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
                <div className="space-y-1.5">
                  <h3 className="font-display text-sm font-bold text-[#F3EDE0]">
                    Server Integration Diagnostics
                  </h3>
                  <p className="text-xs leading-relaxed text-[#9AA5B8]">
                    Runs real live probes against authenticated session verification, Supabase reachability, RLS-scoped data reads, and Gemini API availability.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void runLiveDiagnostics()}
                  disabled={testing}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#2E8BFF] px-4 py-2 text-xs font-bold text-[#07101E] transition-colors hover:bg-[#4C9DFF] disabled:opacity-60"
                >
                  {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}
                  <span>{testing ? 'Running live checks...' : 'Run live connection test'}</span>
                </button>

                {testError && (
                  <div className="rounded-xl border border-[#B88B58]/40 bg-[#1B1712] p-3.5 text-xs text-[#E7C9A4]">
                    {testError}
                  </div>
                )}

                {testReport && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs border-b border-[#1E283A] pb-2.5">
                      <span className="font-semibold text-[#F3EDE0]">
                        {testReport.overallOk ? 'All checks passed' : 'Action required on one or more checks'}
                      </span>
                      <span className="font-mono text-[11px] text-[#9AA5B8]">
                        {new Date(testReport.testedAt).toLocaleTimeString()}
                      </span>
                    </div>

                    {Object.values(testReport.checks).map((check) => (
                      <div
                        key={check.name}
                        className="rounded-xl border border-[#1E283A] bg-[#111620] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {check.ok ? (
                              <CheckCircle2 className="h-4 w-4 text-[#2E8BFF]" />
                            ) : (
                              <XCircle className="h-4 w-4 text-[#B88B58]" />
                            )}
                            <span className="text-xs font-semibold uppercase tracking-wider text-[#F3EDE0]">
                              {check.name === 'authorizedData' ? 'Authorized Data' : check.name}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-[#9AA5B8] tabular-nums">
                            {check.latencyMs}ms
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[#9AA5B8]">{check.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
