import { Score } from "@/components/ui/Score";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import ContentActionsButton from "@/components/ContentActionsButton";
import { formatVotes } from "@/utils/rawgApi";
import PosterImage from "@/components/PosterImage";

interface Game {
  id: number;
  title: string;
  year: string;
  rating: number;
  ratingsCount?: number;
  poster: string;
  description: string;
}


const GameCard = ({ game }: { game: Game }) => {

  const posterUrl = useMemo(() => {
    if (!game.poster) return null;
    return game.poster.replace('/w500/', '/w342/');
  }, [game.poster]);

  return (
    <Link to={`/game/${game.id}`}>
      <Card className="rx-poster overflow-hidden hover-lift cursor-pointer group relative">
        <div className="aspect-[2/3] relative overflow-hidden bg-zinc-950">
          <PosterImage
            src={posterUrl}
            alt={game.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          {/* Бейдж — только если оценок достаточно, иначе это шум */}
          {(game.ratingsCount || 0) >= 10 && <Score value={game.rating} source="RAWG" max={5} className="rx-poster-score absolute bottom-2 right-2 z-10 group-hover:opacity-0 transition-opacity"/>}
          <div className="absolute top-2 right-2 z-10 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity duration-200">
            <ContentActionsButton
              contentId={game.id.toString()}
              contentType="game"
              top50MediaType="game"
              title={game.title}
              posterUrl={posterUrl}
              externalRating={game.rating}
              releaseYear={game.year}
              synopsis={game.description}
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/0 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          <div className="absolute bottom-0 left-0 right-0 p-3 transform translate-y-full group-hover:translate-y-0 transition-transform duration-300">
            <div className="flex items-center gap-1 text-white mb-1">
              <Score value={game.rating} source="RAWG" max={5} className="text-sm"/>
              {(game.ratingsCount || 0) > 0 && (
                <span className="text-xs text-white/60">· {formatVotes(game.ratingsCount)} оценок</span>
              )}
            </div>
            <h3 className="text-base font-semibold text-white line-clamp-2">{game.title}</h3>
            <p className="text-xs text-white/70">{game.year}</p>
          </div>
        </div>
      </Card>
    </Link>
  );
};

export default GameCard;
