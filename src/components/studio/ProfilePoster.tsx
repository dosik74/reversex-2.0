import { ProfilePeople, type PeopleList } from "./ProfilePeople";
import { usePosterEditor, type PosterControls } from "./PosterEditor";
import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { animate, motion, MotionConfig, useReducedMotion } from "framer-motion";
import {
  ArrowDownWideNarrow, ArrowUpRight, Bookmark, Check, ChevronDown, Film, Heart,
  LayoutTemplate, Pencil, Plus, Search, Send, Share2, SlidersHorizontal,
  Star, Trash2, UserPlus, Users, X, Zap,
} from "lucide-react";
import type { StudioProfile, StudioWallComment } from "./types";
import "./poster.css";

export interface ProfileActions {
  following: boolean;
  follow: () => Promise<boolean>;
  share: () => void;
}

interface Props {
  pending: boolean;
  profile: StudioProfile;
  presence: string;
  online: boolean;
  viewerId: string | null;
  edit: () => void;
  controls: PosterControls;
  actions: ProfileActions;
  wall: StudioWallComment[];
  draft: string;
  setDraft: (value: string) => void;
  posting: boolean;
  post: (event: FormEvent) => void;
  remove: (id: string) => void;
}

const categories = ["Все", "Фильмы", "Сериалы", "Аниме", "Игры"];
const tabs = ["Закладки", "Оценки", "Комментарии", "Топ 50"] as const;
type Tab = typeof tabs[number];

function DisplayName({ name, block, font }: { name: string; block: ReturnType<ReturnType<typeof usePosterEditor>["block"]>; font?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = heading.current!;
    if (block.style.fontSize) return;
    const text = el.firstElementChild as HTMLElement;
    const fit = () => {
      text.style.whiteSpace = "pre";
      text.style.width = "max-content";
      text.style.fontSize = "100px";
      const fitSize = Math.floor(el.clientWidth * 98 / Math.max(text.scrollWidth, 1));
      el.style.fontSize = Math.max(28, Math.min(el.clientWidth * .23, 136, fitSize)) + "px";
      text.style.fontSize = "";
      text.style.width = "";
      text.style.whiteSpace = "";
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    let active = true;
    document.fonts.ready.then(() => { if (active) fit(); });
    return () => { active = false; observer.disconnect(); };
  }, [name, font, block.style.fontSize, block.style.fontWeight, block.style.letterSpacing, block.style.textTransform]);
  return <h1 {...block} ref={heading} className="pp-name"><span>{name}</span></h1>;
}

function Counter({ value }: { value: number }) {
  const ref = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const previous = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (reduced || previous.current === value) {
      el.textContent = value.toLocaleString("ru-RU");
      previous.current = value;
      return;
    }
    const sequence = animate(previous.current, value, {
      duration: .75, ease: "easeOut",
      onUpdate: n => { el.textContent = Math.round(n).toLocaleString("ru-RU"); },
    });
    previous.current = value;
    return () => sequence.stop();
  }, [value, reduced]);
  return <dd ref={ref} aria-label={String(value)} />;
}

function Empty({ text, children }: { text: string; children?: React.ReactNode }) {
  return <div className="pp-empty">
    <div className="pp-stack" aria-hidden>
      <i/><i/><i><Bookmark fill="currentColor"/></i>
    </div>
    <div><h3>{text}</h3>{children}</div>
  </div>;
}

function Comments({ profile, wall, viewerId, draft, setDraft, post, posting, remove, editor: {block} }: Props & {editor: Editor}) {
  return <div className="pp-comments">
    {viewerId && <form {...block("form")} onSubmit={post}>
      <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Написать на стене" aria-label="Написать на стене"/>
      <button disabled={posting || !draft.trim()} aria-label="Отправить"><Send size={20}/></button>
    </form>}
    {wall.map(c => <article {...block(`comment-wall-${c.id}`)} key={c.id}>
      <div><Link to={'/profile/' + c.authorId}>{c.authorDisplayName || c.authorUsername || "Пользователь"}</Link>
        <time>{new Date(c.createdAt).toLocaleDateString("ru-RU")}</time>
        {(viewerId === profile.id || viewerId === c.authorId) && <button onClick={() => remove(c.id)} aria-label="Удалить комментарий"><Trash2 size={18}/></button>}
      </div>
      <p>{c.content}</p>
    </article>)}
    {profile.titleComments.length > 0 && <h3>Комментарии к фильмам</h3>}
    {profile.titleComments.map(c => <article {...block(`comment-title-${c.id}`)} key={c.id}>
      <div><Link to={'/movie/' + c.movieId}>Фильм №{c.movieId} <ArrowUpRight size={15}/></Link>
        <time>{new Date(c.createdAt).toLocaleDateString("ru-RU")}</time></div>
      <p>{c.content}</p>
    </article>)}
    {!wall.length && !profile.titleComments.length && <Empty text="Комментариев пока нет"/>}
  </div>;
}

type Editor = ReturnType<typeof usePosterEditor>;
function Collection(props: Props & { editor: Editor }) {
  const {block,layout} = props.editor;
  const { profile: p, wall, viewerId } = props;
  const [tab, setTab] = useState<Tab>("Закладки");
  const [category, setCategory] = useState("Все");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("");
  const [listIndex, setListIndex] = useState(0);
  const counts = [p.stats.bookmarks, p.stats.rated, p.titleComments.length + wall.length];
  const top = tab === "Топ 50";
  const library = tab === "Закладки";
  const route = (top ? "/top50/" : library ? "/bookmarks/" : "/rated/") + encodeURIComponent(p.username);
  const filtered = !!(category !== "Все" || query || status);
  function reset() { setCategory("Все"); setQuery(""); setStatus(""); setSort(""); }

  const items = useMemo(() => {
    const list = p.topLists[listIndex];
    if (top) return (list?.items ?? []).map(item => ({
      ...item, contentType: list.mediaType, userRating: undefined, year: "", cat: "",
    }));
    const results = (library ? p.media : p.rated).filter(item =>
      (category === "Все" || category === item.cat) &&
      (!status || ("status" in item && item.status === status)) &&
      item.title.toLowerCase().includes(query.trim().toLowerCase())
    );
    if (sort === "name") results.sort((a,b) => a.title.localeCompare(b.title, "ru"));
    if (sort === "rating") results.sort((a,b) => (b.userRating || 0) - (a.userRating || 0));
    if (sort === "year") results.sort((a,b) => Number(b.year || 0) - Number(a.year || 0));
    return results;
  }, [p, top, listIndex, library, category, status, query, sort]);

  const grid = top ? "topGrid" : library ? "grid" : "ratedGrid";
  return <section {...block("collection")} className="pp-collection pp-width">
    <div {...block("tabs")} className="pp-tabs" aria-label="Разделы профиля">
      {tabs.map((title, i) => <button {...block(`tab-${i}`,title)} key={title} aria-pressed={tab === title} onClick={() => { setTab(title); reset(); }}>
        {layout[`tab-${i}`]?.label || title}{counts[i] != null && <sup>{counts[i]}</sup>}
        {tab === title && <motion.span layoutId="profile-underline" transition={{type:"spring", stiffness:430, damping:35}}/>}
      </button>)}
      {tab !== "Комментарии" && <Link {...block("open","Открыть полностью")} to={route} className="pp-all">{layout.open?.label || "Открыть полностью"} <ArrowUpRight size={20}/></Link>}
    </div>
    <div key={tab} className="pp-panel">
      {tab === "Комментарии" ? <div {...block("comments")}><Comments {...props}/></div> : <>
        {top ? <div {...block("lists")} className="pp-filters">
          {p.topLists.map((list, i) => <button key={i} aria-pressed={listIndex === i} onClick={() => setListIndex(i)}>{list.title}</button>)}
        </div> : <div className="pp-tools">
          <div {...block("filters")} className="pp-filters" aria-label="Категории">
            {categories.map((cat,i) => <button {...block(`category-${i}`,cat)} key={cat} aria-pressed={category === cat} onClick={() => setCategory(cat)}>{layout[`category-${i}`]?.label || cat}</button>)}
          </div>
          <div className="pp-inputs">
            <label {...block("search","Поиск")} className="pp-search"><Search size={17}/>
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder={layout.search?.label || "Поиск"} aria-label="Поиск по названию"/>
              {query && <button onClick={() => setQuery("")} aria-label="Очистить поиск"><X size={16}/></button>}
            </label>
            {library && <label {...block("status","Все статусы")} className="pp-select">
              <SlidersHorizontal size={16}/>{status || layout.status?.label || "Все статусы"}<ChevronDown size={14}/>
              <select aria-label="Статус" value={status} onChange={e => setStatus(e.target.value)}>
                <option value="">Все статусы</option>
                {Object.entries(p.statusCounts).map(([s,n]) => <option key={s} value={s}>{s} ({n})</option>)}
              </select>
            </label>}
            <label {...block("sort")} className="pp-select" title="Сортировка"><ArrowDownWideNarrow size={19}/>
              <select aria-label="Сортировка" value={sort} onChange={e => setSort(e.target.value)}>
                <option value="">{library ? "Сначала новые" : "По оценке"}</option>
                {library && <option value="rating">По оценке</option>}
                <option value="name">По названию</option><option value="year">По году выхода</option>
              </select>
            </label>
          </div>
        </div>}
        {items.length ? <div {...block(grid)} className="pp-grid" key={category+status+sort}>
          {items.map((item, i) => {
            const type = item.contentType === "game" ? "game" : ["tv","series","anime","dorama"].includes(item.contentType) ? "series" : "movie";
            const card = block(`card-${grid}-${type}-${item.id}`);
            return <Link {...card} key={type + ":" + item.id + ":" + i} to={'/' + type + '/' + item.id} className="pp-card" style={{...card.style,animationDelay: Math.min(i,10)*38+'ms'}}>
              <div>
                {item.poster && <img loading="lazy" src={item.poster} alt="" onError={e => {e.currentTarget.hidden = true; }}/>}
                <Film className="pp-fallback" size={36}/>
                {top && <strong>{i+1}</strong>}
                {!!item.userRating && <b><Star size={13} fill="currentColor"/>{item.userRating}</b>}
                <span><ArrowUpRight/></span>
              </div>
              <h3>{item.title}</h3>
              <small>{[item.cat, item.year || "", "status" in item ? item.status : ""].filter(Boolean).join(" · ")}</small>
            </Link>;
          })}
        </div> : <div {...block(grid)}><Empty text={filtered ? "Ничего не найдено" : top ? "Топ пока пуст" : library ? "Пока нет закладок" : "Пока нет оценок"}>
          {filtered ? <button onClick={reset}>Сбросить фильтры <X size={16}/></button> :
            viewerId === p.id && <Link to={top ? route : "/movies"}>{top ? "Составить топ" : "Выбрать фильм"} <ArrowUpRight size={17}/></Link>}
        </Empty></div>}
        {!!items.length && <Link {...block("more","Открыть полностью")} className="pp-more" to={route}>{layout.more?.label || "Открыть полностью"} <ArrowUpRight size={18}/></Link>}
      </>}
    </div>
  </section>;
}

export default function ProfilePoster(props: Props) {
  const { profile: p, presence, online, viewerId, actions, edit } = props;
  const own = viewerId === p.id;
  const editor = usePosterEditor(props.controls, p);
  const { layout, panel, block, layers } = editor;
  const avatar = layout.avatar ?? p.avatar_url;
  const editing = props.controls.editing;
  const bio = layout.description ?? p.bio;
  const paper = /^#[a-f0-9]{6}$/i.test(layout.paper || "") ? layout.paper! : "#ffffff";
  const rgb = [1,3,5].map(i => parseInt(paper.slice(i,i+2),16));
  const dark = rgb[0]*.299 + rgb[1]*.587 + rgb[2]*.114 < 125;
  const reduced = useReducedMotion();
  const [pending, setPending] = useState(false);
  const [people, setPeople] = useState<PeopleList | null>(null);
  const [showXp, setShowXp] = useState(false);
  const [adjustment, setAdjustment] = useState(0);
  const [brokenAvatar, setBrokenAvatar] = useState("");
  const follow = async () => {
    if (pending) return;
    setPending(true);
    try {
      if (await actions.follow()) setAdjustment(n => n + (actions.following ? -1 : 1));
    } finally { setPending(false); }
  };
  const stats = [
    { label: "Закладки", value: p.stats.bookmarks, Icon: Bookmark },
    { label: "Оценки", value: p.stats.rated, Icon: Star },
    { label: "Подписчики", value: Math.max(0,p.stats.followers + adjustment), Icon: Users },
    { label: "Подписки", value: p.stats.following, Icon: Heart },
    { label: "Друзья", value: p.friendsCount, Icon: UserPlus },
  ];
  return <MotionConfig reducedMotion="user"><div className="pp" data-static={editing || layout.still} data-editing={editing} data-dark={dark}
    style={{"--paper":paper, "--orange": layout.accent, "--poster-font": layout.font} as React.CSSProperties}>
    {panel}
    {people && <ProfilePeople id={p.id} list={people} close={() => setPeople(null)}/> }
    <div className="pp-canvas">
    <div>
    <header className="pp-hero pp-width" onPointerMove={e => {
      if (editing || layout.still || reduced || e.pointerType !== "mouse") return;
      const {x, width} = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty("--lean", ((e.clientX - x) / width) * 15 + "px");
    }} onPointerLeave={e => e.currentTarget.style.removeProperty("--lean")}>
      <div {...block("art")} className={layout.cover ? "pp-art pp-custom" : "pp-art"} aria-hidden>
        <img src={layout.cover || "/profile-poster.webp"} alt="" width="1536" height="1024" fetchPriority="high"/>
      </div>
      <div className="pp-badge" {...block("badge")}>
        <div {...block("portrait")} className="pp-avatar">
          {avatar && avatar !== brokenAvatar ? <img alt="" src={avatar} onError={() => setBrokenAvatar(avatar)}/> : p.display_name.charAt(0)}
        </div>
        <div {...block("identity")} className="pp-identity">
          <div><b>@{p.username}</b>
            <button {...block("level")} className="pp-level" aria-expanded={showXp} aria-label={"Уровень " + p.level + ", опыт"}
              onClick={editing ? undefined : () => setShowXp(v => !v)} onBlur={() => setShowXp(false)}>
              <Zap size={14} fill="currentColor"/>LV. {p.level}
              {showXp && <span>{p.xp % 500} / 500 XP</span>}
            </button>
          </div>
          <span {...block("presence")} className="pp-presence" data-online={online}>{presence}</span>
        </div>
      </div>
      <DisplayName name={layout.title ?? p.display_name} block={block("name")} font={layout.name?.fontFamily || layout.font}/>
      {bio && <p className="pp-bio" {...block("bio")}>{bio}</p>}
      <div className="pp-actions" {...block("actions")}>
        {own ? <>
          <Link to={'/profile/'+p.id+'/edit'} className="pp-primary"><Pencil/>Редактировать</Link>
          <button onClick={edit}><LayoutTemplate/>Конструктор</button>
        </> : viewerId ? <button disabled={pending} className="pp-primary" onClick={follow}>
          {actions.following ? <Check/> : <Plus/>}{actions.following ? "Подписаны" : "Подписаться"}
        </button> : <Link className="pp-primary" to="/auth"><Plus/>Подписаться</Link>}
        <button onClick={() => actions.share()} aria-label="Поделиться" title="Поделиться"><Share2/>{!own && "Поделиться"}</button>
      </div>
      {layers.map(key => <div key={key} className="pp-layer" {...block(key)}>
        {layout[key]?.image ? <img src={layout[key].image} alt=""/> : layout[key]?.caption}
      </div>)}
    </header></div>
    {props.pending ? <div className="pp-wait" role="status" aria-label="Загрузка коллекции"/> : <>
    {!layout.hideStats && <div {...block("band")} className="pp-band">
      <dl className="pp-width">{stats.map(({label, value, Icon}, i) => {
        const key = (["bookmarks","ratings","followers","following","friends"] as const)[i];
        const counter = block(key,label);
        const title = layout[key]?.label || label;
        const accessible = title + " · " + value;
        const action = key === "bookmarks" || key === "ratings"
          ? <Link aria-label={accessible} to={(key === "bookmarks" ? "/bookmarks/" : "/rated/") + encodeURIComponent(p.username || p.id)}>{title}</Link>
          : <button type="button" aria-label={accessible} aria-haspopup="dialog" onClick={() => setPeople(key)}>{title}</button>;
        return <div key={key} {...counter} style={{...counter.style,animationDelay: (220 + i*55)+'ms'}}>
          <dt><Icon aria-hidden/>{editing ? title : action}</dt><Counter value={value}/>
        </div>;
      })}</dl>
    </div>}
    <Collection {...props} editor={editor}/>
    </>}
    </div>
    {own && !editing && layout.actions && <button className="pp-reopen" onClick={edit}><LayoutTemplate size={16}/> Конструктор</button>}
  </div></MotionConfig>;
}
