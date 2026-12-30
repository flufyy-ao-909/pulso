import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  BrainCircuit,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { AiSource, PortfolioContext, PulseContext, PulseMessage, PulseSignal, Timeframe } from '../types';
import { AI_SOURCE_LABELS } from '../types';
import type { MarketAnalysis } from '../lib/analysis';
import { buildBriefMessage } from '../lib/analysis';
import { registerSignal } from '../lib/signals';
import { cn, formatPercent, formatPrice, formatSigned, shortSymbol, uid } from '../lib/format';
import RichText from './RichText';
import SignalCard from './SignalCard';

export interface PulseRequest {
  question: string;
  symbol: string;
  nonce: number;
}

interface PulsePanelProps {
  context: PulseContext | null;
  analysis: MarketAnalysis | null;
  symbol: string;
  timeframe: Timeframe;
  loading: boolean;
  aiMode: AiSource | null;
  /** Cartera simulada para que Pulse AI pueda revisarla. */
  portfolio?: PortfolioContext | null;
  request: PulseRequest | null;
  onRequestHandled: () => void;
  /** Avisa a la app de la señal vigente para dibujar la estimación en el gráfico. */
  onSignal: (signal: PulseSignal | null) => void;
}

const THINKING_STEPS = [
  'Leyendo velas e indicadores…',
  'Contrastando soportes y resistencias…',
  'Evaluando el escenario y el riesgo…',
  'Redactando la respuesta…',
];

const QUICK_PROMPTS: Array<{ label: string; make: (symbol: string, timeframe: string) => string }> = [
  { label: 'Análisis técnico', make: (s, tf) => `Haz un análisis técnico completo de ${s} en ${tf}` },
  { label: 'Niveles clave', make: (s) => `¿Cuáles son los niveles clave de ${s}?` },
  { label: '¿Comprar o vender?', make: (s, tf) => `¿Qué señala la regla de Pulso AI para ${s} en ${tf}: compra, venta o esperar?` },
  { label: 'Riesgo y volatilidad', make: (s) => `Analiza el riesgo y la volatilidad de ${s}` },
  { label: 'Noticias del activo', make: (s) => `Resume las noticias más recientes de ${s}` },
  { label: '¿Qué compro y cuándo?', make: () => '¿Qué compro y cuándo? Dime los mejores activos para comprar ahora, el momento de entrada, el stop y el acierto estimado.' },
  { label: '¿Cómo va mi cartera?', make: () => '¿Cómo va mi portafolio? Revisa mis posiciones, el P/L y la concentración.' },
];

const VALID_SOURCES: AiSource[] = ['local', 'byteplus', 'gemini', 'groq', 'openrouter'];

function parseSource(value: unknown): AiSource {
  return typeof value === 'string' && (VALID_SOURCES as string[]).includes(value) ? (value as AiSource) : 'local';
}

function makeBrief(context: PulseContext, analysis: MarketAnalysis): PulseMessage {
  return {
    id: uid('msg'),
    role: 'assistant',
    content: buildBriefMessage(
      context.name,
      context.symbol,
      context.timeframe,
      context.price,
      context.changePercent,
      analysis,
    ),
    source: 'local',
  };
}

export default function PulsePanel({
  context,
  analysis,
  symbol,
  timeframe,
  loading,
  aiMode,
  portfolio = null,
  request,
  onRequestHandled,
  onSignal,
}: PulsePanelProps) {
  const [messages, setMessages] = useState<PulseMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [thinkingStep, setThinkingStep] = useState(0);
  const [signal, setSignal] = useState<PulseSignal | null>(null);
  const [signalLoading, setSignalLoading] = useState(false);
  const [signalError, setSignalError] = useState<string | null>(null);
  const [signalNonce, setSignalNonce] = useState(0);
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const animRef = useRef<number | null>(null);
  const sessionRef = useRef(0);
  const sendingRef = useRef(false);
  const turnsRef = useRef(0);
  const messagesRef = useRef<PulseMessage[]>(messages);
  messagesRef.current = messages;
  const sendQuestionRef = useRef<(question: string) => void>(() => undefined);
  const contextRef = useRef<PulseContext | null>(context);
  contextRef.current = context;
  const signalRef = useRef<PulseSignal | null>(signal);
  signalRef.current = signal;
  const portfolioRef = useRef<PortfolioContext | null>(portfolio);
  portfolioRef.current = portfolio;

  const stopAnimation = useCallback(() => {
    if (animRef.current !== null) {
      window.clearInterval(animRef.current);
      animRef.current = null;
    }
  }, []);

  /* Reset conversation when active symbol or timeframe changes */
  const contextKey = context ? `${context.symbol}|${context.timeframe}` : '';
  useEffect(() => {
    if (!context || !analysis) return;
    sessionRef.current += 1;
    stopAnimation();
    sendingRef.current = false;
    turnsRef.current = 0;
    setSending(false);
    setInput('');
    setThinkingStep(0);
    setMessages([makeBrief(context, analysis)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextKey]);

  /* Señal estructurada de Pulso AI (regla técnica de pulso-ai + plan) */
  useEffect(() => {
    const sym = context?.symbol;
    const tf = context?.timeframe;
    if (!sym || !tf) {
      setSignal(null);
      onSignal(null);
      setSignalLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setSignalLoading(true);
    setSignalError(null);
    fetch('/api/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: sym, timeframe: tf }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || 'No se pudo calcular la señal de Pulso AI');
        return data as PulseSignal;
      })
      .then((data) => {
        if (cancelled) return;
        setSignal(data);
        onSignal(data);
        setSignalLoading(false);
        registerSignal(data);
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setSignalError(err instanceof Error ? err.message : 'No se pudo calcular la señal de Pulso AI');
        setSignalLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [contextKey, signalNonce, onSignal]);

  useEffect(() => {
    return () => stopAnimation();
  }, [stopAnimation]);

  /* Thinking step ticker while waiting for the answer */
  useEffect(() => {
    if (!sending) return;
    const hasPending = messages.some((m) => m.pending);
    if (!hasPending) return;
    setThinkingStep(0);
    const id = window.setInterval(() => {
      setThinkingStep((step) => (step + 1) % THINKING_STEPS.length);
    }, 1100);
    return () => window.clearInterval(id);
  }, [sending, messages]);

  /* Auto-scroll chat */
  useEffect(() => {
    const node = chatRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages]);

  const animateAnswer = useCallback(
    (id: string, full: string, source: AiSource, notice: string | null, model: string | null, session: number) => {
      stopAnimation();
      const finish = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === id
              ? { ...m, pending: false, animating: false, content: full, source, notice: notice ?? null, model: model ?? null }
              : m,
          ),
        );
        sendingRef.current = false;
        setSending(false);
      };
      // Do not animate in a hidden tab (browsers throttle timers there).
      if (document.hidden) {
        finish();
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id
            ? { ...m, pending: false, animating: true, content: '', source, notice: notice ?? null, model: model ?? null }
            : m,
        ),
      );
      const tokens = full.split(/(\s+)/).filter((t) => t.length > 0);
      // Adaptive batch: every answer finishes in about 2 seconds at most.
      const batch = Math.max(3, Math.ceil(tokens.length / 90));
      const startedAt = performance.now();
      let index = 0;
      let current = '';
      animRef.current = window.setInterval(() => {
        if (session !== sessionRef.current) {
          stopAnimation();
          return;
        }
        if (document.hidden || performance.now() - startedAt > 4500) {
          stopAnimation();
          finish();
          return;
        }
        let chunk = '';
        for (let k = 0; k < batch && index < tokens.length; k += 1) {
          chunk += tokens[index];
          index += 1;
        }
        current += chunk;
        const done = index >= tokens.length;
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, content: done ? full : current, animating: !done } : m)),
        );
        if (done) {
          stopAnimation();
          sendingRef.current = false;
          setSending(false);
        }
      }, 22);
    },
    [stopAnimation],
  );

  const sendQuestion = useCallback(
    async (raw: string) => {
      const question = raw.trim();
      const ctx = contextRef.current;
      if (!question || sendingRef.current || !ctx) return;
      sendingRef.current = true;
      setSending(true);
      setInput('');
      const session = sessionRef.current;
      const assistantId = uid('msg');
      const ruleSignal = signalRef.current;
      const requestContext: PulseContext = ruleSignal
        ? {
            ...ctx,
            signal: {
              signal: ruleSignal.signal,
              confidence: ruleSignal.confidence,
              summary: ruleSignal.summary,
              plan: ruleSignal.plan,
              horizon: ruleSignal.horizon,
              reasons: ruleSignal.reasons.slice(0, 3),
            },
          }
        : ctx;
      const history =
        turnsRef.current === 0
          ? []
          : messagesRef.current
              .filter((m) => !m.pending && !m.animating && m.content)
              .slice(-6)
              .map((m) => ({ role: m.role, content: m.content }));
      turnsRef.current += 1;
      setMessages((prev) => [
        ...prev,
        { id: uid('msg'), role: 'user', content: question },
        { id: assistantId, role: 'assistant', content: '', pending: true },
      ]);
      try {
        const response = await fetch('/api/pulse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            context: requestContext,
            history,
            symbol: ctx.symbol,
            portfolio: portfolioRef.current,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (session !== sessionRef.current) return;
        if (!response.ok) throw new Error(data?.error || 'Pulse AI no pudo responder');
        const answer = typeof data.answer === 'string' && data.answer.trim() ? data.answer : 'No obtuve una respuesta válida.';
        animateAnswer(assistantId, answer, parseSource(data.source), data.notice ?? null, data.model ?? null, session);
      } catch (error) {
        if (session !== sessionRef.current) return;
        sendingRef.current = false;
        setSending(false);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  pending: false,
                  content: `No pude completar el análisis. ${error instanceof Error ? error.message : 'Revisa la conexión e inténtalo de nuevo.'}`,
                }
              : m,
          ),
        );
      }
    },
    [animateAnswer],
  );
  sendQuestionRef.current = sendQuestion;

  /* Handle questions sent from other panels (screener, ideas, watchlist) */
  useEffect(() => {
    if (!request) return;
    if (!context || context.symbol !== request.symbol) return;
    sendQuestionRef.current(request.question);
    onRequestHandled();
  }, [request, context, onRequestHandled]);

  const clearChat = () => {
    if (!context || !analysis) return;
    sessionRef.current += 1;
    stopAnimation();
    sendingRef.current = false;
    turnsRef.current = 0;
    setSending(false);
    setThinkingStep(0);
    setMessages([makeBrief(context, analysis)]);
    inputRef.current?.focus();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void sendQuestion(input);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!sendingRef.current) void sendQuestion(input);
    }
  };

  const muted = !context;
  const biasClass = context ? `bias-${context.bias.toLowerCase()}` : '';
  const score = context?.score ?? 50;
  const external = aiMode !== null && aiMode !== 'local';
  const aiLabel = aiMode ? AI_SOURCE_LABELS[aiMode] : 'Local';

  return (
    <div className="pulse-panel">
      <aside className="pulse-context">
        {context ? (
          <>
            <div className="pulse-symbol-card">
              <div className="pulse-symbol-top">
                <div>
                  <strong>{shortSymbol(context.symbol)}</strong>
                  <span>
                    {context.timeframe} · {context.name}
                  </span>
                </div>
                <span className={cn('bias-chip', biasClass)}>{context.bias}</span>
              </div>
              <div className="pulse-price-line">
                <strong>{formatPrice(context.price)}</strong>
                <span className={context.changePercent >= 0 ? 'up-text' : 'down-text'}>
                  {context.changePercent >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                  {formatSigned(context.price * (context.changePercent / 100))} ({formatPercent(context.changePercent)})
                </span>
              </div>
              <div className="score-wrap">
                <div className="score-labels">
                  <span>Venta</span>
                  <strong>Score técnico {score}/100</strong>
                  <span>Compra</span>
                </div>
                <div className="score-bar">
                  <span className="score-marker" style={{ left: `${Math.max(2, Math.min(98, score))}%` }} />
                </div>
              </div>
              <div className="pulse-mini-stats">
                <div>
                  <span>RSI 14</span>
                  <strong>{context.rsi != null ? context.rsi.toFixed(1) : '—'}</strong>
                </div>
                <div>
                  <span>ATR</span>
                  <strong>{context.atrPct != null ? `${context.atrPct.toFixed(2)} %` : '—'}</strong>
                </div>
                <div>
                  <span>Vol. rel.</span>
                  <strong>{context.volumeRatio.toFixed(2)}x</strong>
                </div>
                <div>
                  <span>Estoc. K</span>
                  <strong>{context.stochK != null ? context.stochK.toFixed(1) : '—'}</strong>
                </div>
              </div>
            </div>

            <div className="pulse-quick">
              <span className="pulse-quick-title">Preguntas rápidas</span>
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt.label}
                  type="button"
                  className="quick-prompt"
                  disabled={sending || muted}
                  onClick={() => void sendQuestion(prompt.make(context.symbol, context.timeframe))}
                >
                  {prompt.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="pulse-context-empty">
            <Loader2 size={18} className="spin" />
            <span>{loading ? 'Cargando velas e indicadores…' : 'Selecciona un activo para analizarlo.'}</span>
          </div>
        )}
      </aside>

      <div className="pulse-chat-col">
        <div className="pulse-chat-head">
          <div className="pulse-chat-title">
            <BrainCircuit size={16} />
            <strong>Copiloto de mercados</strong>
            <span className="pulse-chat-sub">
              {symbol ? `${shortSymbol(symbol)} · ${timeframe}` : 'Sin activo'}
            </span>
          </div>
          <div className="pulse-chat-actions">
            <span
              className="source-pill"
              title={
                external
                  ? `Preguntas y señales con ${aiLabel}; si falla, responde el motor local`
                  : 'Regla técnica de tu extensión pulso-ai + análisis local con datos reales del gráfico'
              }
            >
              <span className={cn('status-dot', external && 'live')} />
              {aiLabel}
            </span>
            <button
              type="button"
              className="icon-btn small"
              onClick={clearChat}
              title="Reiniciar conversación"
              aria-label="Reiniciar conversación"
              disabled={!context}
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </div>

        <div className="pulse-messages" ref={chatRef} aria-live="polite">
          <SignalCard
            signal={signal}
            loading={signalLoading}
            error={signalError}
            onRetry={() => setSignalNonce((n) => n + 1)}
            onAsk={(question) => void sendQuestion(question)}
          />

          {!messages.length && !signal ? (
            <div className="pulse-empty-chat">
              <span className="pulse-orb lg">
                <Sparkles size={20} />
              </span>
              <strong>Pulse AI está listo</strong>
              <span>
                {loading
                  ? 'Cargando el contexto técnico del activo…'
                  : 'Pide un análisis técnico, niveles clave, escenarios o noticias del activo que tengas abierto.'}
              </span>
            </div>
          ) : null}

          {messages.map((message) => {
            if (message.role === 'user') {
              return (
                <div className="msg-row user" key={message.id}>
                  <div className="msg-bubble user">{message.content}</div>
                </div>
              );
            }
            if (message.pending) {
              return (
                <div className="msg-row assistant" key={message.id}>
                  <span className="msg-avatar">
                    <Sparkles size={14} />
                  </span>
                  <div className="msg-bubble assistant pending">
                    <Loader2 size={14} className="spin" />
                    <span>{THINKING_STEPS[thinkingStep % THINKING_STEPS.length]}</span>
                  </div>
                </div>
              );
            }
            return (
              <div className="msg-row assistant" key={message.id}>
                <span className="msg-avatar">
                  <Sparkles size={14} />
                </span>
                <div className="msg-bubble assistant">
                  <RichText text={message.content} />
                  {message.animating ? <span className="typing-caret" aria-hidden="true" /> : null}
                  {message.notice ? <div className="msg-notice">{message.notice}</div> : null}
                  {!message.animating ? (
                    <div className="msg-meta">
                      <span>
                        <Sparkles size={11} /> Pulse AI
                      </span>
                      <span>
                        {message.source && message.source !== 'local'
                          ? `${AI_SOURCE_LABELS[message.source]}${message.model ? ` · ${message.model}` : ''}`
                          : 'Motor local'}
                      </span>
                      <span>No es asesoramiento financiero</span>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <form className="pulse-input-row" onSubmit={submit}>
          <div className="pulse-input-wrap">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder={context ? `Pregunta a Pulse AI sobre ${shortSymbol(context.symbol)}…` : 'Cargando contexto…'}
              disabled={!context}
              aria-label="Pregunta para Pulse AI"
            />
            <span className="pulse-input-hint">
              <kbd>Enter</kbd> enviar · <kbd>Shift</kbd>+<kbd>Enter</kbd> nueva línea
            </span>
          </div>
          <button type="submit" className="send-btn" disabled={!context || sending || !input.trim()} aria-label="Enviar pregunta">
            {sending ? <Loader2 size={17} className="spin" /> : <Send size={17} />}
          </button>
        </form>
      </div>
    </div>
  );
}
