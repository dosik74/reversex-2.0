import { ChoiceMenu } from '@/components/ui/ChoiceMenu';
import { Film, Tv, UsersRound, Layers3, ListOrdered, List, Gauge } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowDown, ArrowUp, Check, Globe, Lock, Trash2, X } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { toast } from 'sonner';
import {
  blank,
  code,
  deleteList,
  identity,
  kinds,
  localId,
  saveList,
  type Draft,
  type Item,
  type Kind,
  type Saved,
} from './data';
import { Cover } from './Common';
import Picker from './Picker';

export default function Editor({ old, uid }: { old?: Saved; uid: string }) {
  const [initial] = useState(old);
  const [draft, set] = useState<Draft>(initial ?? blank);
  const [tags, tag] = useState(draft.tags.join(', '));
  const [busy, wait] = useState(false);
  const [error, report] = useState('');
  const client = useQueryClient();
  const navigate = useNavigate();
  const { state } = useLocation();
  const reduced = useReducedMotion();
  const { items } = draft;
  const dirty = draft !== (initial ?? blank) || tags !== draft.tags.join(', ');
  const importing = uid && initial && localId(initial.id);
  const patch = (fields: Partial<Draft>) => set((prev) => ({ ...prev, ...fields }));
  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy, dirty]);

  function add(item: Item) {
    if (items.length >= 500) return toast.error('В списке уже 500 позиций');
    if (items.some((e) => identity(e) === identity(item))) return;
    patch({ items: [...items, item] });
  }
  function move(from: number, to: number) {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    patch({ items: next });
  }
  async function finish(remove = false) {
    if (busy) return;
    if (remove && !window.confirm('Удалить список «' + initial.title + '» со всеми заметками?')) return;
    const parsed = [
      ...new Set(
        tags
          .split(/[,#\n]+/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ];
    if (!remove && (parsed.length > 12 || parsed.some((t) => t.length > 30)))
      return report('Можно добавить до 12 тегов по 30 символов.');
    wait(true);
    report('');
    try {
      const id = remove
        ? await deleteList(initial)
        : await saveList(uid, { ...draft, tags: parsed }, initial);
      // Detail and edit share the same active query across route transitions.
      await client.invalidateQueries({
        queryKey: ['lists', uid],
        refetchType: id && id === initial?.id ? 'active' : 'none',
      });
      navigate(id ? '/lists/' + id : '/lists', { replace: true, state });
    } catch (err) {
      report(
        err instanceof Error && err.message.startsWith('Список')
          ? err.message
          : 'Не удалось ' + (remove ? 'удалить' : 'сохранить') + ' список. Попробуйте ещё раз.',
      );
      wait(false);
    }
  }
  return (
    <div className="editor enter">
      <button
        className="line return"
        onClick={() => {
          if (!dirty || window.confirm('Выйти без сохранения?'))
            navigate(initial ? '/lists/' + initial.id : '/lists', { state, replace: true });
        }}
      >
        <ArrowLeft /> Назад
      </button>
      <div className="headline">
        <h1>{initial ? 'Редактирование' : 'Новый список'}</h1>
        <button className="btn primary" disabled={busy || !draft.title.trim()} onClick={() => finish()}>
          <Check />
          {busy ? 'Подождите…' : importing ? 'В аккаунт' : 'Сохранить'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="edit-grid">
        <section className="glass panel settings">
          <label>
            Название
            <input
              value={draft.title}
              autoFocus
              maxLength={120}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder="Например, лучшие финалы сезонов"
            />
          </label>
          <label>
            Описание
            <textarea
              rows={2}
              maxLength={1200}
              value={draft.description}
              onChange={(e) => patch({ description: e.target.value })}
              placeholder="О чём этот список?"
            />
          </label>
          <div className="pair">
            <label>
              Тип
              <ChoiceMenu
                label="Тип"
                value={draft.kind}
                onChange={(v) => patch({ kind: v as Kind })}
                choices={Object.entries(kinds).map(([key, label]) => [
                  key,
                  label,
                  { title: Film, episode: Tv, character: UsersRound, mixed: Layers3 }[key],
                  key !== 'mixed' && items.some((e) => e.kind !== key),
                ])}
              />
            </label>
            <label>
              Формат
              <ChoiceMenu
                label="Формат"
                value={draft.ranked ? 'top' : 'plain'}
                onChange={(v) => patch({ ranked: v === 'top' })}
                choices={[
                  ['top', 'С местами', ListOrdered],
                  ['plain', 'Без мест', List],
                ]}
              />
            </label>
          </div>
          <label>
            Теги
            <input
              value={tags}
              maxLength={400}
              onChange={(e) => tag(e.target.value)}
              placeholder="Введите теги через запятую"
            />
          </label>
          {uid ? (
            <>
              <div className="switcher">
                <button aria-pressed={!draft.is_public} onClick={() => patch({ is_public: false })}>
                  <Lock /> Приватный
                </button>
                <button aria-pressed={draft.is_public} onClick={() => patch({ is_public: true })}>
                  <Globe /> Публичный
                </button>
              </div>
              {!items.length && <small>Пустой список виден только вам.</small>}
            </>
          ) : (
            <small>
              Черновик сохранится в этом браузере. <Link to="/auth">Войдите</Link>, чтобы опубликовать список.
            </small>
          )}
        </section>
        <Picker key={draft.kind} kind={draft.kind} items={items} add={add} />
        <section className="glass panel contents">
          <h2>
            Позиции <span className="position-count">{items.length}</span>
          </h2>
          {!items.length && <p className="muted">Добавьте первую позицию из поиска.</p>}
          {items.map((e, i) => (
            <motion.div
              className="edit-item"
              layout={reduced ? false : 'position'}
              transition={{ duration: 0.22 }}
              key={identity(e)}
            >
              {draft.ranked && <strong>#{i + 1}</strong>}
              <Cover item={e} />
              <div className="grow">
                <b>
                  {e.kind === 'episode' && code(e) + ' · '}
                  {e.name}
                </b>
                {e.kind !== 'title' && <small>{e.source}</small>}
                {e.kind === 'character' && (
                  <ChoiceMenu
                    label={'Оценка персонажа — ' + e.name}
                    value={e.rating ?? ''}
                    onChange={(v) =>
                      patch({
                        items: items.map((o, n) => (i === n ? { ...o, rating: Number(v) || null } : o)),
                      })
                    }
                    icon={Gauge}
                    choices={[
                      ['', 'Без оценки'],
                      ...Array.from(
                        { length: 10 },
                        (_, n) => [10 - n, 'Оценка автора · ' + (10 - n) + '/10'] as const,
                      ),
                    ]}
                  />
                )}
                <input
                  value={e.note}
                  aria-label={'Заметка — ' + e.name}
                  maxLength={280}
                  placeholder="Добавить заметку"
                  onChange={(ev) =>
                    patch({ items: items.map((o, n) => (i === n ? { ...o, note: ev.target.value } : o)) })
                  }
                />
              </div>
              <div className="actions">
                <button aria-label={'Выше — ' + e.name} disabled={!i} onClick={() => move(i, i - 1)}>
                  <ArrowUp />
                </button>
                <button
                  aria-label={'Ниже — ' + e.name}
                  disabled={i === items.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  aria-label={'Убрать — ' + e.name}
                  onClick={() => patch({ items: items.filter((_, n) => i !== n) })}
                >
                  <X />
                </button>
              </div>
            </motion.div>
          ))}
        </section>
      </fieldset>
      <div className="bottom">
        {initial && (
          <button className="line danger" disabled={busy} onClick={() => finish(true)}>
            <Trash2 /> Удалить список
          </button>
        )}
        <button className="btn primary" disabled={busy || !draft.title.trim()} onClick={() => finish()}>
          {importing ? 'Сохранить в аккаунт' : 'Сохранить список'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
