import { useEffect, useState } from 'react';
import type { InfoContent } from '@kidsplace/shared';
import { api } from './api';

type Tab = 'faq' | 'changes' | 'todos';

const LABELS = {
  de: { tabs: { faq: 'FAQ für Eltern', changes: 'Änderungen', todos: 'To-Dos' }, parent: 'Für Eltern', child: 'Für Kinder', readonly: 'Schreibgeschützt', loading: 'Lade Infos …', error: 'Infos konnten nicht geladen werden.' },
  en: { tabs: { faq: 'Parent FAQ', changes: 'Changes', todos: 'To-dos' }, parent: 'For parents', child: 'For children', readonly: 'Read-only', loading: 'Loading info …', error: 'Could not load info.' },
};

export function InfoPanel({ lang }: { lang: 'de' | 'en' }) {
  const [info, setInfo] = useState<InfoContent | null>(null);
  const [tab, setTab] = useState<Tab>('faq');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const labels = LABELS[lang];

  useEffect(() => {
    let alive = true;
    setInfo(null);
    setError('');
    api<InfoContent>(`/info?lang=${lang}`)
      .then((data) => { if (alive) setInfo(data); })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : labels.error); });
    return () => { alive = false; };
  }, [lang]);

  const toggle = async (todoId: string) => {
    setBusy(true);
    try {
      const data = await api<InfoContent>(`/info/todos/${todoId}/toggle?lang=${lang}`, { method: 'POST' });
      setInfo(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : labels.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="info-panel">
      <header className="channel-hero">
        <div className="hero-left">
          <div className="hero-ico teal"><span className="msr">info</span></div>
          <div className="hero-meta">
            <div className="hero-title-row">
              <h1>BuddyBase Info</h1>
              <span className="pill-mini teal"><span className="msr">lock</span> {labels.readonly}</span>
            </div>
            <p className="muted">FAQ, Änderungen und To-Dos für eure Familie.</p>
          </div>
        </div>
      </header>

      <div className="info-body">
        {info?.notice && (
          <div className={`system-notice ${info.notice.kind}`} role="status">
            <span className="msr">campaign</span>
            <div className="system-notice-copy">
              <div className="system-notice-head">
                <strong>{info.notice.title}</strong>
                <span>Systemmeldung · keine Antwort möglich</span>
              </div>
              <p>{info.notice.body}</p>
            </div>
          </div>
        )}
        <div className="info-tabs">
          <button type="button" className={tab === 'faq' ? 'active' : ''} onClick={() => setTab('faq')}>{labels.tabs.faq}</button>
          <button type="button" className={tab === 'changes' ? 'active' : ''} onClick={() => setTab('changes')}>{labels.tabs.changes}</button>
          <button type="button" className={tab === 'todos' ? 'active' : ''} onClick={() => setTab('todos')}>{labels.tabs.todos}</button>
        </div>

        {error && <div className="alert">{error}</div>}
        {!info && !error && <p className="muted">{labels.loading}</p>}

        {info && tab === 'faq' && (
          <div className="info-list">
            {info.faq.map((item) => (
              <details key={item.id} className="info-faq">
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        )}

        {info && tab === 'changes' && (
          <div className="info-list">
            {info.changes.map((change) => (
              <div key={change.version} className="info-change">
                <div className="info-change-head">
                  <strong>v{change.version}</strong>
                  <span className="muted">{change.date}</span>
                </div>
                <ul>
                  {change.items.map((entry) => <li key={entry}>{entry}</li>)}
                </ul>
              </div>
            ))}
          </div>
        )}

        {info && tab === 'todos' && (
          <div className="info-todos">
            <section>
              <h3>{labels.parent}</h3>
              {info.todos.parent.map((todo) => (
                <label key={todo.id} className={`info-todo ${todo.done ? 'done' : ''}`}>
                  <input type="checkbox" checked={todo.done} disabled={busy} onChange={() => void toggle(todo.id)} />
                  <span>{todo.label}</span>
                </label>
              ))}
            </section>
            <section>
              <h3>{labels.child}</h3>
              {info.todos.child.map((todo) => (
                <label key={todo.id} className={`info-todo ${todo.done ? 'done' : ''}`}>
                  <input type="checkbox" checked={todo.done} disabled={busy} onChange={() => void toggle(todo.id)} />
                  <span>{todo.label}</span>
                </label>
              ))}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
