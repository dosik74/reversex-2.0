import { GameTop } from "@/components/GameActions";
import "./games.css";
import { Score } from "@/components/ui/Score";
import { steamDetails, steamGame, steamId } from "@/utils/steam";
import { useQuery } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { useParams, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { descriptionText, getGameDescriptionRu } from "@/lib/translationToggle";
import BackButton from "@/components/BackButton";
import ContentActionsButton from "@/components/ContentActionsButton";
import { gameGenreRu, formatVotes, fetchRawg, RAWG_API_KEY } from "@/utils/rawgApi";
import CommentsList from "@/components/CommentsList";
import WatchSocialBar from "@/components/WatchSocialBar";

interface GameDetails {
  id: number;
  name: string;
  description: string;
  released?: string;
  rating?: number;
  ratings_count?: number;
  background_image: string;
  genres: Array<{ id: number; name: string }>;
  platforms: Array<{ platform: { id: number; name: string } }>;
  developers: Array<{ id?: number; name: string; slug?: string }>;
  publishers: Array<{ id?: number; name: string; slug?: string }>;
  website?: string;
  metacritic?: number;
  playtime?: number;
}

const GameDetail = () => {
  const { id } = useParams<{ id: string }>();
  const gameId = Number(id);
  const valid = Number.isSafeInteger(gameId) && gameId > 0 && gameId < 1_100_000_000;
  const rawg = useQuery<GameDetails>({
    queryKey:["rawg-detail",gameId], enabled:valid && gameId < 1_000_000_000,
    staleTime:3600000, retry:false,
    queryFn:async()=>{
      const data = await fetchRawg("https://api.rawg.io/api/games/"+gameId+"?key="+RAWG_API_KEY);
      if(data?.id!==gameId) throw Error("Игра не найдена");
      return data;
    },
  });
  const store = useQuery({
    queryKey:["steam-detail",gameId], enabled:valid && (!!steamId(gameId)||!!rawg.data),
    staleTime:3600000, retry:steamId(gameId)?1:0,
    queryFn:({signal})=>steamDetails(gameId,signal),
  });
  const steam = store.data;
  const game:GameDetails|undefined = rawg.data ?? (steam ? steamGame(gameId,steam) : undefined);
  const original = useMemo(()=>descriptionText(rawg.data?.description || ""),[rawg.data]) || steam?.description || "";
  const localized = steam?.description && /[а-яё]/i.test(steam.description) ? steam.description : "";
  const translation = useQuery({
    queryKey:["game-translation",gameId,original],
    enabled:!!original && !localized && !store.isPending, retry:false, staleTime:3600000,
    queryFn:()=>getGameDescriptionRu(original),
  });
  const [originalId, setOriginalId] = useState<number>();
  const translated = localized || translation.data;
  const showOriginal = originalId === gameId;
  const error = "Не удалось загрузить игру. Попробуйте обновить страницу.";
  if (!game && (rawg.isLoading || store.isLoading)) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="text-center">
          <div className="inline-block">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          </div>
          <p className="mt-4 text-muted-foreground">Загружаем игру...</p>
        </div>
      </div>
    );
  }

  if (!game) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="text-center">
          <p className="text-red-500 mb-4">{error || 'Игра не найдена'}</p>
          {valid && <Button className="m-4" onClick={()=>{
            if(rawg.isError) void rawg.refetch();
            if(store.isError) void store.refetch();
          }}>Повторить</Button>}
          <BackButton fallback="/games" label="Вернуться к играм" />
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8 font-ui">
      {/* Back Button */}
      <div className="mb-6 inline-block">
        <BackButton fallback="/games" label="Вернуться к играм" />
      </div>

      {/* Hero Section */}
      <div className="mb-8">
        <div className="relative min-h-[300px] sm:h-[400px] rounded-lg mb-8 overflow-hidden">
          <img
            src={game.background_image}
            alt={game.name}
            className="w-full h-full min-h-[300px] object-cover rounded-lg"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/55 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-4 sm:p-6">
            <h1 className="text-3xl sm:text-5xl md:text-7xl font-black tracking-tight text-white mb-4 drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] leading-[1.15] break-words">{game.name}</h1>
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <GameTop game={game}/>
              <ContentActionsButton
                contentId={game.id.toString()}
                contentType="game"
                top50MediaType="game"
                title={game.name}
                posterUrl={game.background_image}
                externalRating={game.rating ?? 0}
                genre={game.genres?.map((g) => g.name).join(', ')}
                synopsis={localized || original || game.description}
                variant="detail"
              />
              <WatchSocialBar kind="game" tmdbId={gameId} title={game.name} />
              <div className="flex items-center gap-2 bg-black/50 px-4 py-2 rounded-lg">
                {!!game.rating && <Score value={game.rating} source="RAWG" max={5} className="text-xl text-white"/>}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Content */}
        <div className="lg:col-span-2 min-w-0 space-y-8">
          {/* Description */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>Описание</CardTitle>
              {original && translated && original!==translated && (
                <Button variant="outline" size="sm" onClick={()=>setOriginalId(showOriginal?undefined:gameId)}>
                  {showOriginal?"По-русски":"Оригинал"}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-line leading-relaxed">{(!showOriginal && translated) || original || steam?.description || "Описание недоступно"}</p>
              {!showOriginal && translated && <small className="text-muted-foreground">{localized?"Описание из Steam":"Автоматический перевод"}</small>}
            </CardContent>
          </Card>

          {steam && <Card>
            <CardHeader><CardTitle><a href={"https://store.steampowered.com/app/"+steam.app+"/"} target="_blank" rel="noreferrer" className="hover:text-primary">Steam ↗</a></CardTitle></CardHeader>
            <CardContent className="space-y-5">
              {!!steam.shots.length && <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
                {steam.shots.map((shot,i)=><a key={shot.full} href={shot.full} target="_blank" rel="noreferrer" className="shrink-0 w-2/3 sm:w-2/5 snap-start">
                  <img className="rounded-xl aspect-video object-cover w-full" loading="lazy" src={shot.thumb} alt={steam.name+" · Скриншот "+(i+1)}/>
                </a>)}
              </div>}
              <div className="flex flex-wrap gap-2">
                {!!steam.achievements && <strong className="text-primary py-1">Достижения · {steam.achievements}</strong>}
                {steam.features.map(feature=><span key={feature} className="text-sm rounded-full bg-muted px-3 py-1">{feature}</span>)}
              </div>
              {steam.release && <p>Релиз в Steam · {steam.release}</p>}
              {[["Системные требования · Минимальные", steam.minimum],["Системные требования · Рекомендуемые",steam.recommended],["Языки",steam.languages]].map(([label,text])=>text&&
                <details className="border-t pt-3" key={label}><summary className="font-bold cursor-pointer">{label}</summary>
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{text}</p></details>)}
            </CardContent>
          </Card>}

          {/* Genres */}
          {game.genres && game.genres.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Жанры</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {game.genres.map((genre) => (
                    <span
                      key={genre.id}
                      className="px-3 py-1 bg-primary/20 text-primary rounded-full text-sm font-medium"
                    >
                      {gameGenreRu(genre.name)}
                    </span>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Platforms */}
          {game.platforms && game.platforms.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Платформы</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {game.platforms.map((p, idx) => (
                    <span
                      key={idx}
                      className="px-3 py-1 bg-accent/20 text-accent rounded-full text-sm font-medium"
                    >
                      {p.platform.name}
                    </span>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <div id="game-comments" className="scroll-mt-24">
            <CommentsList targetKey={`game:${gameId}`} title="Комментарии к игре" />
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Info Card */}
          <Card>
            <CardHeader>
              <CardTitle>Информация</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {game.released && (
                <div>
                  <p className="text-sm text-muted-foreground">Дата выпуска</p>
                  <p className="font-semibold">{new Date(game.released).toLocaleDateString('ru-RU')}</p>
                </div>
              )}

              {game.metacritic && (
                <div>
                  <p className="text-sm text-muted-foreground">Metacritic</p>
                  <p className="font-semibold">{game.metacritic}/100</p>
                </div>
              )}

              {(game.ratings_count || 0) > 0 && (
                <div>
                  <p className="text-sm text-muted-foreground">Оценок игроков</p>
                  <p className="font-semibold">{formatVotes(game.ratings_count)}</p>
                </div>
              )}

              {game.playtime && (
                <div>
                  <p className="text-sm text-muted-foreground">Среднее время прохождения</p>
                  <p className="font-semibold">{game.playtime} часов</p>
                </div>
              )}

              {game.website && (
                <div>
                  <p className="text-sm text-muted-foreground">Официальный сайт</p>
                  <a
                    href={game.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline break-all text-sm"
                  >
                    Посетить сайт
                  </a>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Developers */}
          {game.developers && game.developers.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Разработчик</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {game.developers.map((d, i) => (
                  d.id ? (
                    <Link
                      key={d.id}
                      to={`/studio/developer/${d.id}`}
                      className="block font-semibold hover:text-primary hover:underline transition-colors"
                    >
                      {d.name}
                    </Link>
                  ) : (
                    <p key={i} className="font-semibold">{d.name}</p>
                  )
                ))}
              </CardContent>
            </Card>
          )}

          {/* Publishers */}
          {game.publishers && game.publishers.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Издатель</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {game.publishers.map((p, i) => (
                  p.id ? (
                    <Link
                      key={p.id}
                      to={`/studio/publisher/${p.id}`}
                      className="block font-semibold hover:text-primary hover:underline transition-colors"
                    >
                      {p.name}
                    </Link>
                  ) : (
                    <p key={i} className="font-semibold">{p.name}</p>
                  )
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};

export default GameDetail;
